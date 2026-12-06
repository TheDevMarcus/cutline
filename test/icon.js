// Renders the Cutline mark to build/icon.png (512px) for electron-builder.
const { BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

const SVG = `
<div style="margin:0;width:512px;height:512px">
<svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#20242c"/>
      <stop offset="1" stop-color="#0d0f13"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="512" height="512" rx="112" fill="url(#bg)"/>
  <rect x="3" y="3" width="506" height="506" rx="110" fill="none"
        stroke="rgba(255,255,255,.09)" stroke-width="6"/>
  <g stroke="#ff5f45" stroke-width="34" stroke-linecap="round" fill="none">
    <path d="M150 372 L268 136"/>
    <path d="M386 372 L300 200"/>
  </g>
  <circle cx="268" cy="412" r="29" fill="#ff5f45"/>
</svg>
</div>`;

module.exports = async function icon(srcDir) {
  const win = new BrowserWindow({
    width: 512, height: 512, show: false, frame: false,
    transparent: true, backgroundColor: '#00000000',
    webPreferences: { offscreen: true }
  });
  await win.loadURL('data:text/html;charset=utf-8,' +
    encodeURIComponent('<style>html,body{margin:0;background:transparent}</style>' + SVG));
  await new Promise((r) => setTimeout(r, 900));
  const img = await win.webContents.capturePage();
  const out = path.join(srcDir, '..', 'build', 'icon.png');
  await fs.writeFile(out, img.toPNG());
  const s = img.getSize();
  console.log(`icon.png written ${s.width}x${s.height}`);
  return 0;
};
