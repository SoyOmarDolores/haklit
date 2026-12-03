const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('recorderAPI', {
  getSources: () => ipcRenderer.invoke('get-sources'),
  startRecordingFile: () => ipcRenderer.invoke('start-recording-file'),
  appendRecordingChunk: (chunk) => ipcRenderer.invoke('append-recording-chunk', chunk),
  discardRecordingFile: () => ipcRenderer.invoke('discard-recording-file'),
  saveRecording: () => ipcRenderer.invoke('save-recording'),
  checkMacPermissions: () => ipcRenderer.invoke('check-mac-permissions'),
  openSoundSettings: () => ipcRenderer.invoke('open-sound-settings'),

  // Avisar al proceso principal para mostrar/ocultar la barra flotante
  notifyRecordingStarted: () => ipcRenderer.send('recording-started'),
  notifyRecordingStopped: () => ipcRenderer.send('recording-stopped'),
  sendTimerUpdate: (timeStr) => ipcRenderer.send('timer-update', timeStr),
  sendPauseState: (isPaused) => ipcRenderer.send('pause-state-update', isPaused),

  // Escuchar acciones disparadas desde la barra flotante
  onTriggerPause: (callback) => ipcRenderer.on('trigger-pause', callback),
  onTriggerStop: (callback) => ipcRenderer.on('trigger-stop', callback)
});
