const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('regionAPI', {
  onSetup: (callback) => ipcRenderer.on('region-setup', (event, setup) => callback(setup)),
  done: (rect) => ipcRenderer.send('region-done', rect)
});
