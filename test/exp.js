// Compare tracing strategies on one real image and render each big on white.
const { BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

module.exports = async function exp(srcDir) {
  const root = path.join(srcDir, '..');
  const outDir = path.join(root, 'test', 'exp');
  await fs.mkdir(outDir, { recursive: true });
  const b64 = (await fs.readFile(path.join(root, 'test', 'input', 'images.jpg'))).toString('base64');

  const win = new BrowserWindow({
    width: 900, height: 700, show: false,
    webPreferences: {
      preload: path.join(srcDir, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false, offscreen: true
    }
  });
  const run = (c) => win.webContents.executeJavaScript(c, true);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  win.loadFile(path.join(srcDir, 'renderer', 'index.html'));
  await new Promise((r) => win.webContents.once('did-finish-load', r));
  win.webContents.on('console-message', (e) => { if (e.level==='error') console.log('  [err]', e.message); });

  await run(`
    (async () => {
      const bin = atob(${JSON.stringify(b64)});
      const u8 = new Uint8Array(bin.length);
      for (let i=0;i<bin.length;i++) u8[i]=bin.charCodeAt(i);
      const bmp = await createImageBitmap(new Blob([u8],{type:'image/jpeg'}));
      const c = document.createElement('canvas');
      c.width=bmp.width; c.height=bmp.height;
      c.getContext('2d').drawImage(bmp,0,0); bmp.close();
      window.__src = c;

      // unsharp mask: JPEG blur is what merges adjacent letters
      window.__sharpen = (src, amount) => {
        const w=src.width,h=src.height;
        const ctx=src.getContext('2d',{willReadFrequently:true});
        const img=ctx.getImageData(0,0,w,h), d=img.data;
        const o=new Uint8ClampedArray(d);
        const k=[0,-1,0,-1,5,-1,0,-1,0];
        for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
          for(let ch=0;ch<3;ch++){
            let s=0,n=0;
            for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
              s+=o[((y+dy)*w+(x+dx))*4+ch]*k[n++];
            }
            const i=(y*w+x)*4+ch;
            d[i]=o[i]+(s-o[i])*amount;
          }
        }
        const out=document.createElement('canvas');
        out.width=w;out.height=h;
        out.getContext('2d').putImageData(img,0,0);
        return out;
      };
      return 1;
    })()
  `);

  const CASES = [
    ['a-color2',        `{maxColors:2, mode:'spline', filterSpeckle:5, simplify:0.6, pathPrecision:2, optimize:2}`, false],
    ['b-binary',        `{clustering:'bw', adaptive:true, mode:'spline', filterSpeckle:5, simplify:0.6, pathPrecision:2}`, false],
    ['c-binary-sharp',  `{clustering:'bw', adaptive:true, mode:'spline', filterSpeckle:5, simplify:0.6, pathPrecision:2}`, true],
    ['d-color2-sharp',  `{maxColors:2, mode:'spline', filterSpeckle:5, simplify:0.6, pathPrecision:2, optimize:2}`, true],
    ['e-binary-fixed',  `{clustering:'bw', binaryThreshold:110, mode:'spline', filterSpeckle:5, simplify:0.6, pathPrecision:2}`, true]
  ];

  for (const [name, opts, sharp] of CASES) {
    await run(`
      (async () => {
        S.canvas = window.__src;
        let tc = traceCanvas(window.__src);
        if (${sharp}) tc = window.__sharpen(tc, 1.0);
        const blob = await new Promise(r => tc.toBlob(r,'image/png'));
        const raw = await window.cutline.trace(await blob.arrayBuffer(), ${opts});
        const res = sanitize(raw, 4);
        window.__o = res;
        return 1;
      })()
    `);
    const info = await run('({paths:__o.paths,colors:__o.colors,bg:__o.droppedBg,kb:Math.round(__o.svg.length/1024)})');
    console.log(`  ${name.padEnd(16)} paths=${String(info.paths).padStart(4)}  layers=${info.colors}  bgdropped=${info.bg}  ${info.kb}kb`);

    const svg = await run('__o.svg');
    const shot = new BrowserWindow({ width:780, height:1200, show:false, backgroundColor:'#ffffff',
      webPreferences:{ offscreen:true } });
    await shot.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
      '<style>html,body{margin:0;background:#fff;display:grid;place-items:center;height:100%}svg{width:740px;height:auto}' +
      'svg path{fill:#222 !important}</style>' + svg.replace(/<\?xml[^>]*\?>/,'')));
    await wait(800);
    await fs.writeFile(path.join(outDir, `${name}.png`), (await shot.webContents.capturePage()).toPNG());
    shot.destroy();
  }
  console.log('');
  return 0;
};
