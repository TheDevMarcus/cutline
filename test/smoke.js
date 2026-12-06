// Headless self-test: drives the real renderer pipeline end to end.
module.exports = async function smoke(win) {
  const log = (...a) => console.log(...a);
  const run = (code) => win.webContents.executeJavaScript(code, true);

  try {
    await new Promise((r) => win.webContents.once('did-finish-load', r));

    win.webContents.on('console-message', (e) => {
      if (e.level === 'error') log('  [renderer error]', e.message);
    });

    // Build a deterministic 3-colour test graphic in the renderer.
    await run(`
      (() => {
        const c = document.createElement('canvas');
        c.width = 600; c.height = 600;
        const x = c.getContext('2d');
        x.fillStyle = '#ffffff'; x.fillRect(0, 0, 600, 600);
        x.fillStyle = '#2b5adc'; x.beginPath(); x.arc(300, 270, 200, 0, 7); x.fill();
        x.fillStyle = '#dc283c'; x.beginPath(); x.arc(300, 270, 110, 0, 7); x.fill();
        x.fillStyle = '#141414'; x.fillRect(120, 500, 360, 58);
        window.__testCanvas = c;
        return true;
      })()
    `);

    log('\n── trace + sanitize ──');
    await run(`
      new Promise((res) => {
        window.__testCanvas.toBlob(async (b) => { await convert(b, 'smoke.png'); res(true); }, 'image/png');
      })
    `);

    // Wait for the pipeline to settle.
    for (let i = 0; i < 60; i++) {
      if (await run('S.svg.length > 0')) break;
      await new Promise((r) => setTimeout(r, 150));
    }

    const svg = await run('S.svg');
    if (!svg) { log('  FAIL: no SVG produced'); return 1; }

    const checks = [
      ['has viewBox',                 /viewBox="0 0 \d+ \d+"/.test(svg)],
      ['width in inches',             /width="[\d.]+in"/.test(svg)],
      ['height in inches',            /height="[\d.]+in"/.test(svg)],
      ['no stroke attributes',        !/stroke=/.test(svg)],
      ['grouped by colour',           /<g id="layer1" fill="#/.test(svg)],
      ['every path has a fill',       (svg.match(/<path/g) || []).length === (svg.match(/<path fill="#/g) || []).length],
      ['no unsupported elements',     !/<(text|image|clipPath|mask|pattern|style|filter|use)[\s>]/.test(svg)],
      ['under Cricut path limit',     (svg.match(/<path/g) || []).length <= 5000],
      ['white background dropped',    !/fill="#FFFFFF"/i.test(svg)],
      ['found the 3 real colours',    new Set(svg.match(/fill="(#[0-9A-Fa-f]{6})"/g) || []).size === 3]
    ];

    let bad = 0;
    for (const [name, ok] of checks) {
      log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`);
      if (!ok) bad++;
    }

    const stats = await run(`({
      paths: document.querySelectorAll('#svgHost path').length,
      meta: document.getElementById('meta').textContent,
      drawing: document.getElementById('svgHost').classList.contains('draw'),
      dock: !document.getElementById('dock').hidden
    })`);
    log(`  paths=${stats.paths}  draw-animation=${stats.drawing}  dock=${stats.dock}`);
    log(`  meta: ${stats.meta}`);
    log(`  size: ${svg.length} bytes`);
    log('  colours: ' + [...new Set(svg.match(/fill="(#[0-9A-Fa-f]{6})"/g) || [])].join(' '));

    log('\n── background removal ──');
    await run('paintPng()');
    for (let i = 0; i < 60; i++) {
      if (await run("S.mode === 'png' && !!S.pngBlob")) break;
      await new Promise((r) => setTimeout(r, 150));
    }

    const png = await run(`({
      mode: S.mode,
      bytes: S.pngBlob ? S.pngBlob.size : 0,
      meta: document.getElementById('meta').textContent,
      checker: document.getElementById('checker').classList.contains('on'),
      label: document.getElementById('saveLabel').textContent
    })`);

    // Corners must be fully transparent; the centre must survive.
    const alpha = await run(`
      (async () => {
        const img = new Image();
        await new Promise((r) => { img.onload = r; img.src = URL.createObjectURL(S.pngBlob); });
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(img, 0, 0);
        const at = (px, py) => x.getImageData(px, py, 1, 1).data[3];
        return { tl: at(2, 2), tr: at(img.width - 3, 2), br: at(img.width - 3, img.height - 3), mid: at(img.width >> 1, Math.round(img.height * 0.45)) };
      })()
    `);

    const pngChecks = [
      ['switched to png mode',   png.mode === 'png'],
      ['png encoded',            png.bytes > 1000],
      ['checkerboard shown',     png.checker],
      ['save button relabelled', png.label === 'Save PNG'],
      ['top-left transparent',   alpha.tl === 0],
      ['top-right transparent',  alpha.tr === 0],
      ['bottom-right transparent', alpha.br === 0],
      ['subject kept opaque',    alpha.mid === 255]
    ];
    for (const [name, ok] of pngChecks) {
      log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`);
      if (!ok) bad++;
    }
    log(`  meta: ${png.meta}`);
    log(`  png: ${png.bytes} bytes  alpha corners=[${alpha.tl},${alpha.tr},${alpha.br}] centre=${alpha.mid}`);

    log(`\n${bad === 0 ? 'ALL CHECKS PASSED' : bad + ' CHECK(S) FAILED'}\n`);
    return bad === 0 ? 0 : 1;
  } catch (err) {
    log('SMOKE CRASHED:', err && err.stack ? err.stack : err);
    return 1;
  }
};
