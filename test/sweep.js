// Traces two very different images under several option sets and reports the
// shape of the output, so the defaults are chosen from evidence.
const { BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

const CANDIDATES = [
  { name: 'A current   ', speckleDiv: 110, simplify: 0.9 },
  { name: 'B ld28       ', speckleDiv: 220, simplify: 0.7, layerDifference: 28 },
  { name: 'C ld32 low sp', speckleDiv: 300, simplify: 0.6, layerDifference: 32 },
  { name: 'D ld24       ', speckleDiv: 220, simplify: 0.7, layerDifference: 24 },
  { name: 'E ld40       ', speckleDiv: 220, simplify: 0.7, layerDifference: 40 }
];

module.exports = async function sweep(srcDir) {
  const root = path.join(srcDir, '..');
  const poem = (await fs.readFile(path.join(root, 'test', 'input', 'images.jpg'))).toString('base64');

  const win = new BrowserWindow({
    width: 900, height: 700, show: false,
    webPreferences: {
      preload: path.join(srcDir, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false, offscreen: true
    }
  });
  const run = (c) => win.webContents.executeJavaScript(c, true);
  win.loadFile(path.join(srcDir, 'renderer', 'index.html'));
  await new Promise((r) => win.webContents.once('did-finish-load', r));

  // two test subjects: a clean flat graphic, and the low-res poem jpg
  await run(`
    (() => {
      const c = document.createElement('canvas');
      c.width = 600; c.height = 600;
      const x = c.getContext('2d');
      x.fillStyle='#fff'; x.fillRect(0,0,600,600);
      x.fillStyle='#2b5adc'; x.beginPath(); x.arc(300,270,200,0,7); x.fill();
      x.fillStyle='#dc283c'; x.beginPath(); x.arc(300,270,110,0,7); x.fill();
      x.fillStyle='#141414'; x.fillRect(120,500,360,58);
      window.__flat = c;
      const bin = atob(${JSON.stringify(poem)});
      const u8 = new Uint8Array(bin.length);
      for (let i=0;i<bin.length;i++) u8[i]=bin.charCodeAt(i);
      window.__poemBlob = new Blob([u8], {type:'image/jpeg'});
      return 1;
    })()
  `);

  const measure = async (which, opts) => {
    await run(`
      (async () => {
        const src = ${which === 'flat'
          ? `window.__flat`
          : `await createImageBitmap(window.__poemBlob).then(b => { const c=document.createElement('canvas'); c.width=b.width;c.height=b.height;c.getContext('2d').drawImage(b,0,0); b.close(); return c; })`};
        S.canvas = src;
        const tc = traceCanvas(src);
        const blob = await new Promise(r => tc.toBlob(r,'image/png'));
        const bytes = await blob.arrayBuffer();
        const raw = await window.cutline.trace(bytes, ${JSON.stringify(opts)});
        const res = sanitize(raw, 4);
        window.__r = { paths: res.paths, colors: res.colors, bytes: res.svg.length, bg: res.droppedBg, svg: res.svg };
        return 1;
      })()
    `);
    return run('({paths:__r.paths,colors:__r.colors,bytes:__r.bytes,bg:__r.bg})');
  };

  // characterise the two sources first
  const profile = await run(`
    (() => {
      const stat = (c) => {
        const x = c.getContext('2d', { willReadFrequently: true });
        const d = x.getImageData(0,0,c.width,c.height).data;
        const seen = new Set();
        let uniform = 0, total = 0;
        for (let y = 0; y < c.height - 1; y += 2) {
          for (let xx = 0; xx < c.width - 1; xx += 2) {
            const i = (y*c.width+xx)*4, r = (y*c.width+xx+1)*4, dn = ((y+1)*c.width+xx)*4;
            seen.add(((d[i]>>5)<<10)|((d[i+1]>>5)<<5)|(d[i+2]>>5));
            const same = (a,b) => Math.abs(d[a]-d[b])<10 && Math.abs(d[a+1]-d[b+1])<10 && Math.abs(d[a+2]-d[b+2])<10;
            if (same(i,r) && same(i,dn)) uniform++;
            total++;
          }
        }
        return { colors: seen.size, flatness: +(uniform/total).toFixed(3) };
      };
      const pc = document.createElement('canvas');
      return Promise.resolve(createImageBitmap(window.__poemBlob)).then(b => {
        pc.width=b.width; pc.height=b.height; pc.getContext('2d').drawImage(b,0,0); b.close();
        return { flat: stat(window.__flat), poem: stat(pc) };
      });
    })()
  `);
  console.log('\n  source characteristics:');
  console.log('    flat graphic : distinct colours =', profile.flat.colors, ' flatness =', profile.flat.flatness);
  console.log('    poem jpg     : distinct colours =', profile.poem.colors, ' flatness =', profile.poem.flatness);

  console.log('\n                     flat graphic          poem jpg');
  console.log('  candidate          paths/layers          paths/layers   kb');
  for (const c of CANDIDATES) {
    const mk = (longest) => {
      const o = { maxColors: 4, mode: 'spline', simplify: c.simplify, pathPrecision: 2, optimize: 2,
                  filterSpeckle: Math.max(4, Math.round(longest / c.speckleDiv)) };
      if (c.layerDifference) o.layerDifference = c.layerDifference;
      return o;
    };
    const f = await measure('flat', mk(1500));
    const p = await measure('poem', mk(1400));
    console.log(`  ${c.name}        ${String(f.paths).padStart(4)}/${f.colors}   bg=${f.bg}` +
                `        ${String(p.paths).padStart(4)}/${p.colors}   ${Math.round(p.bytes/1024)}kb`);
    if (c.name.startsWith('B') || c.name.startsWith('D')) {
      const svg = await run('__r.svg');
      await fs.writeFile(path.join(root,'test','trial',`sweep-${c.name.trim().split(' ')[0]}.svg`), svg);
    }
  }
  console.log('');
  return 0;
};
