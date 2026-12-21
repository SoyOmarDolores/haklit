const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('recorderAPI', {
  getSources: () => ipcRenderer.invoke('get-sources'),
  selectRegion: (options) => ipcRenderer.invoke('select-region', options),
  startRecordingFile: () => ipcRenderer.invoke('start-recording-file'),
  appendRecordingChunk: (chunk) => ipcRenderer.invoke('append-recording-chunk', chunk),
  discardRecordingFile: () => ipcRenderer.invoke('discard-recording-file'),
  saveRecording: (durationSec) => ipcRenderer.invoke('save-recording', durationSec),
  onSaveProgress: (callback) => ipcRenderer.on('save-progress', (event, percent) => callback(percent)),
  onShortcutRecord: (callback) => ipcRenderer.on('shortcut-record', () => callback()),
  shareRecording: (durationSec) => ipcRenderer.invoke('share-recording', durationSec),
  dragShared: () => ipcRenderer.send('drag-shared'),
  showShared: () => ipcRenderer.invoke('show-shared'),
  openWhatsappWeb: () => ipcRenderer.invoke('open-whatsapp-web'),
  finishRecording: (shared) => ipcRenderer.invoke('finish-recording', shared),
  setFrame: (state) => ipcRenderer.send('set-frame', state),
  getVersion: () => ipcRenderer.invoke('app-version'),
  openAboutLink: (name) => ipcRenderer.invoke('open-about-link', name),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onUpdateProgress: (callback) => ipcRenderer.on('update-progress', (event, percent) => callback(percent)),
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
