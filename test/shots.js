// Renders the UI into an offscreen window and writes PNGs so the design
// can actually be looked at instead of assumed.
const { BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

module.exports = async function shots(srcDir) {
  const outDir = path.join(srcDir, '..', 'test', 'shots');
  await fs.mkdir(outDir, { recursive: true });

  const win = new BrowserWindow({
    width: 1040, height: 760,
    show: false,
    backgroundColor: '#0a0b0d',
    webPreferences: {
      preload: path.join(srcDir, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      offscreen: true
    }
  });

  const run = (c) => win.webContents.executeJavaScript(c, true);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const grab = async (name) => {
    await wait(700);
    const img = await win.webContents.capturePage();
    const png = img.toPNG();
    await fs.writeFile(path.join(outDir, name), png);
    console.log(`  ${name}  ${png.length} bytes  ${img.getSize().width}x${img.getSize().height}`);
  };

  try {
    win.loadFile(path.join(srcDir, 'renderer', 'index.html'));
    await new Promise((r) => win.webContents.once('did-finish-load', r));
    win.webContents.on('console-message', (e) => {
      if (e.level === 'error') console.log('  [renderer error]', e.message);
    });

    console.log('\n── capturing ──');
    await grab('1-idle.png');

    // hover/drag-over state
    await run("document.getElementById('drop').dataset.state='over'");
    await grab('2-dragover.png');
    await run("document.getElementById('drop').dataset.state='idle'");

    // a more representative test graphic
    await run(`
      (() => {
        const c = document.createElement('canvas');
        c.width = 700; c.height = 520;
        const x = c.getContext('2d');
        x.fillStyle='#fff'; x.fillRect(0,0,700,520);
        x.fillStyle='#1f6f5c';
        x.beginPath(); x.moveTo(350,60); x.bezierCurveTo(520,60,600,200,520,330);
        x.bezierCurveTo(460,430,240,430,180,330); x.bezierCurveTo(100,200,180,60,350,60); x.fill();
        x.fillStyle='#f2c230';
        x.beginPath(); x.arc(350,230,96,0,7); x.fill();
        x.fillStyle='#d1453b';
        for (let i=0;i<5;i++){ x.beginPath(); x.arc(200+i*75,418,26,0,7); x.fill(); }
        x.fillStyle='#141414'; x.fillRect(150,462,400,26);
        window.__t = c;
        return true;
      })()
    `);

    await run(`new Promise(res => window.__t.toBlob(async b => { await convert(b,'leaf.png'); res(1); },'image/png'))`);
    for (let i = 0; i < 50; i++) { if (await run('S.svg.length>0')) break; await wait(150); }

    // mid-animation, then settled
    await run("el.svgHost.classList.remove('draw'); void el.svgHost.offsetWidth; el.svgHost.classList.add('draw')");
    await wait(380);
    const mid = await win.webContents.capturePage();
    await fs.writeFile(path.join(outDir, '3-drawing.png'), mid.toPNG());
    console.log(`  3-drawing.png  ${mid.toPNG().length} bytes`);

    await grab('4-result-svg.png');

    await run('paintPng()');
    for (let i = 0; i < 50; i++) { if (await run("S.mode==='png' && !!S.pngBlob")) break; await wait(150); }
    await grab('5-result-png.png');

    await run("toast('Saved leaf-cutline.svg')");
    await grab('6-toast.png');

    console.log('');
    return 0;
  } catch (err) {
    console.log('SHOTS FAILED:', err && err.stack ? err.stack : err);
    return 1;
  }
};
