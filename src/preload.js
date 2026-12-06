const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cutline', {
  trace: (bytes, opts) => ipcRenderer.invoke('trace', { bytes, opts }),
  save: (suggestedName, ext, data) => ipcRenderer.invoke('save', { suggestedName, ext, data }),
  reveal: (filePath) => ipcRenderer.invoke('reveal', filePath),
  pickImage: () => ipcRenderer.invoke('pick-image'),
  onUpdateReady: (cb) => ipcRenderer.on('update-ready', (_e, version) => cb(version)),
  installUpdate: () => ipcRenderer.invoke('install-update')
});
