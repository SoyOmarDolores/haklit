const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('toolbarAPI', {
  sendPause: () => ipcRenderer.send('toolbar-pause'),
  sendStop: () => ipcRenderer.send('toolbar-stop'),

  onTimerUpdate: (callback) => ipcRenderer.on('timer-update', (event, timeStr) => callback(timeStr)),
  onPauseStateUpdate: (callback) => ipcRenderer.on('pause-state-update', (event, isPaused) => callback(isPaused)),
  onReset: (callback) => ipcRenderer.on('reset-toolbar', callback)
});
