const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('frameAPI', {
  onUpdate: (callback) => ipcRenderer.on('frame-update', (event, state) => callback(state))
});
