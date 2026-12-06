const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { Worker } = require('node:worker_threads');
const { autoUpdater } = require('electron-updater');

let win = null;
let tracer = null;
let seq = 0;
const pending = new Map();

function startTracer() {
  tracer = new Worker(path.join(__dirname, 'tracer.js'));
  tracer.on('message', (msg) => {
    const job = pending.get(msg.id);
    if (!job) return;
    pending.delete(msg.id);
    msg.error ? job.reject(new Error(msg.error)) : job.resolve(msg.svg);
  });
  tracer.on('error', (err) => {
    for (const job of pending.values()) job.reject(err);
    pending.clear();
  });
  tracer.on('exit', () => { tracer = null; });
}

function trace(bytes, opts) {
  if (!tracer) startTracer();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    tracer.postMessage({ id, bytes, opts }, [bytes]);
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1040,
    height: 760,
    minWidth: 720,
    minHeight: 560,
    show: false,
    backgroundColor: '#0a0b0d',
    title: 'Cutline',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!process.env.CUTLINE_SMOKE) win.show(); });

  // Never let the app navigate away or spawn windows.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

app.whenReady().then(() => {
  startTracer();
  if (process.env.CUTLINE_EXP) {
    require('../test/exp')(__dirname).then((code) => app.exit(code));
    return;
  }
  if (process.env.CUTLINE_SWEEP) {
    require('../test/sweep')(__dirname).then((code) => app.exit(code));
    return;
  }
  if (process.env.CUTLINE_TRIAL_FILE) {
    require('../test/trial')(__dirname).then((code) => app.exit(code));
    return;
  }
  if (process.env.CUTLINE_UPDCHECK) {
    require('../test/update-check')().then((code) => app.exit(code));
    return;
  }
  if (process.env.CUTLINE_ICON) {
    require('../test/icon')(__dirname).then((code) => app.exit(code));
    return;
  }
  if (process.env.CUTLINE_SHOTS) {
    require('../test/shots')(__dirname).then((code) => app.exit(code));
    return;
  }
  createWindow();
  if (process.env.CUTLINE_SMOKE) {
    require('../test/smoke')(win).then((code) => app.exit(code));
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (tracer) tracer.terminate();
  if (process.platform !== 'darwin') app.quit();
});

/* ── auto update ──────────────────────────────────────────────
   Downloads quietly in the background. The window gets a pill it can
   click to restart now; otherwise it installs on next quit. */
function wireUpdater() {
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-downloaded', (info) => {
    if (win && !win.isDestroyed()) win.webContents.send('update-ready', info.version);
  });
  autoUpdater.on('error', (err) => {
    console.error('[updater]', (err && err.message) || err);
  });

  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  check();
  setInterval(check, 6 * 60 * 60 * 1000).unref();
}

ipcMain.handle('install-update', () => {
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
});

ipcMain.handle('trace', async (_e, { bytes, opts }) => {
  return trace(bytes, opts);
});

ipcMain.handle('save', async (_e, { suggestedName, ext, data }) => {
  const filters = ext === 'svg'
    ? [{ name: 'SVG image', extensions: ['svg'] }]
    : [{ name: 'PNG image', extensions: ['png'] }];

  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: ext === 'svg' ? 'Save SVG' : 'Save PNG',
    defaultPath: suggestedName,
    filters
  });
  if (canceled || !filePath) return { saved: false };

  const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
  await fs.writeFile(filePath, buf);
  return { saved: true, filePath };
});

ipcMain.handle('reveal', async (_e, filePath) => {
  shell.showItemInFolder(filePath);
});

ipcMain.handle('pick-image', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Choose an image',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }]
  });
  if (canceled || !filePaths.length) return null;
  const p = filePaths[0];
  const buf = await fs.readFile(p);
  return { name: path.basename(p), bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
});
