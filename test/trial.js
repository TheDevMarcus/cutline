// Runs a real image file through the real pipeline at several settings and
// screenshots each, so the output can be judged instead of guessed at.
const { BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

module.exports = async function trial(srcDir) {
  const root = path.join(srcDir, '..');
  const outDir = path.join(root, 'test', 'trial');
  await fs.mkdir(outDir, { recursive: true });

  const file = process.env.CUTLINE_TRIAL_FILE;
  const bytes = await fs.readFile(file);
  const b64 = bytes.toString('base64');
  const ext = path.extname(file).slice(1).replace('jpg', 'jpeg');

  const win = new BrowserWindow({
    width: 1040, height: 760, show: false, backgroundColor: '#0a0b0d',
    webPreferences: {
      preload: path.join(srcDir, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false, offscreen: true
    }
  });
  const run = (c) => win.webContents.executeJavaScript(c, true);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  win.loadFile(path.join(srcDir, 'renderer', 'index.html'));
  await new Promise((r) => win.webContents.once('did-finish-load', r));
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') console.log('  [renderer error]', e.message);
  });

  // CSP blocks fetch() of data: URLs, so decode base64 by hand
  await run(`
    (() => {
      const bin = atob(${JSON.stringify(b64)});
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      window.__blob = Promise.resolve(new Blob([u8], { type: 'image/${ext}' }));
      return u8.length;
    })()
  `);

  for (const colors of [2, 4, 6]) {
    await run(`document.getElementById('colorsIn').value = ${colors}`);
    await run(`window.__blob.then(b => convert(b, 'images.jpg'))`);
    for (let i = 0; i < 60; i++) { if (await run('S.svg.length>0')) break; await wait(200); }
    await wait(2700);   // let the draw animation finish

    const info = await run(`({
      paths: (S.svg.match(/<path/g)||[]).length,
      colors: [...new Set(S.svg.match(/fill="(#[0-9A-Fa-f]{6})"/g)||[])],
      meta: document.getElementById('meta').textContent,
      bytes: S.svg.length
    })`);
    console.log(`\n  colors=${colors}  paths=${info.paths}  bytes=${info.bytes}`);
    console.log(`    fills: ${info.colors.join(' ')}`);
    console.log(`    meta:  ${info.meta}`);

    const img = await win.webContents.capturePage();
    await fs.writeFile(path.join(outDir, `svg-${colors}.png`), img.toPNG());

    // Save the real SVG and render it big on white — the only way to judge
    // whether the shapes are actually cuttable.
    const svgText = await run('S.svg');
    await fs.writeFile(path.join(outDir, `out-${colors}.svg`), svgText);
    const shot = new BrowserWindow({
      width: 760, height: 1180, show: false, backgroundColor: '#ffffff',
      webPreferences: { offscreen: true }
    });
    await shot.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
      '<style>html,body{margin:0;background:#fff;display:grid;place-items:center;height:100%}' +
      'svg{width:720px;height:auto}</style>' + svgText.replace(/<\?xml[^>]*\?>/, '')));
    await wait(900);
    const si = await shot.webContents.capturePage();
    await fs.writeFile(path.join(outDir, `flat-${colors}.png`), si.toPNG());
    shot.destroy();
    await run('reset()');
    await wait(250);
  }

  // background removal path
  await run(`document.getElementById('colorsIn').value = 4`);
  await run(`window.__blob.then(b => convert(b, 'images.jpg'))`);
  for (let i = 0; i < 60; i++) { if (await run('S.svg.length>0')) break; await wait(200); }
  await run('paintPng()');
  for (let i = 0; i < 60; i++) { if (await run("S.mode==='png'&&!!S.pngBlob")) break; await wait(200); }
  await wait(900);
  const pngInfo = await run(`({ meta: document.getElementById('meta').textContent })`);
  console.log(`\n  PNG path -> ${pngInfo.meta}`);
  const img2 = await win.webContents.capturePage();
  await fs.writeFile(path.join(outDir, 'png.png'), img2.toPNG());

  console.log('');
  return 0;
};
