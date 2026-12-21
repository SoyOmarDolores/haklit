const { app, BrowserWindow, ipcMain, desktopCapturer, dialog, systemPreferences, screen, shell, globalShortcut, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
// En la app empaquetada el ejecutable queda fuera del archivo .asar
const ffmpegPath = require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked');

let mainWindow;
let toolbarWindow;
let frameWindow = null; // recuadro sobre la zona que se graba
let frameState = null; // { displayId, region }
let isRecording = false;
let frameSuppressed = false; // true mientras se muestra "Grabación lista"
let recording = null; // { fd, partialPath, baseName }
let isSaving = false;
let pending = null; // grabación terminada que aún no se guardó
let sharedPath = null; // último video preparado para WhatsApp

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 480,
    height: Math.min(780, screen.getPrimaryDisplay().workAreaSize.height),
    minWidth: 480,
    minHeight: 480,
    maximizable: false,
    fullscreenable: false, // también desactiva F11
    title: 'Haklit PC',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false // sigue grabando aunque la ventana esté oculta
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile('index.html');

  // El recuadro acompaña a la app: se oculta al minimizarla
  mainWindow.on('minimize', hideFrame);
  mainWindow.on('restore', () => {
    if (!frameSuppressed) updateFrame();
  });

  // Cerrar a mitad de una conversión dejaría el video a medias
  mainWindow.on('close', (event) => {
    if (!isSaving) return;
    event.preventDefault();
    dialog.showMessageBox(mainWindow, { message: 'Espera a que termine de guardarse el video.' });
  });

  // Sin ventana principal no hay forma de usar la barra: se destruye para que la app pueda cerrarse
  mainWindow.on('closed', () => {
    mainWindow = null;
    closeRecordingFile();
    hideFrame();
    if (toolbarWindow) toolbarWindow.destroy();
  });
}

function createToolbarWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: screenWidth } = primaryDisplay.workArea;
  const toolbarWidth = 260;
  const toolbarHeight = 56;

  toolbarWindow = new BrowserWindow({
    width: toolbarWidth,
    height: toolbarHeight,
    x: Math.round((screenWidth - toolbarWidth) / 2),
    y: 20,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    hasShadow: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload-toolbar.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  toolbarWindow.setAlwaysOnTop(true, 'screen-saver');
  toolbarWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  toolbarWindow.loadFile('toolbar.html');

  // Si la barra se cierra (p. ej. con Alt+F4), vuelve a mostrar la ventana principal
  toolbarWindow.on('closed', () => {
    toolbarWindow = null;
    if (mainWindow) mainWindow.show();
  });

  // Evita que la propia barra flotante aparezca dentro de la grabación (Windows 10 2004+ / macOS)
  try {
    toolbarWindow.setContentProtection(true);
  } catch (e) {
    console.warn('setContentProtection no soportado en este sistema:', e.message);
  }
}

app.whenReady().then(() => {
  cleanSharedFolder();
  createMainWindow();
  createToolbarWindow();

  // Atajos globales: funcionan aunque otra aplicación tenga el foco
  registerShortcut('CommandOrControl+Alt+R', 'shortcut-record');
  registerShortcut('CommandOrControl+Alt+P', 'trigger-pause');

  app.on('activate', () => {
    if (!mainWindow) {
      createMainWindow();
      if (!toolbarWindow) createToolbarWindow();
    }
  });
});

function registerShortcut(keys, channel) {
  const ok = globalShortcut.register(keys, () => {
    if (mainWindow) mainWindow.webContents.send(channel);
  });
  if (!ok) console.warn(`No se pudo registrar el atajo ${keys}: otra aplicación lo está usando.`);
}

app.on('will-quit', () => globalShortcut.unregisterAll());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// --- Fuentes de captura ---
ipcMain.handle('get-sources', async () => {
  const sources = await desktopCapturer.getSources({
    types: ['window', 'screen'],
    thumbnailSize: { width: 300, height: 200 },
    fetchWindowIcons: true
  });
  return sources.map((s) => ({
    id: s.id,
    name: s.name,
    type: s.id.startsWith('screen:') ? 'screen' : 'window',
    displayId: s.display_id,
    // Tamaño del monitor, para dibujar sobre la miniatura la zona que se grabará
    display: s.id.startsWith('screen:')
      ? (screen.getAllDisplays().find((d) => String(d.id) === s.display_id) || screen.getPrimaryDisplay()).size
      : null,
    thumbnail: s.thumbnail.toDataURL()
  }));
});

// --- Recuadro de la zona a grabar (como en Camtasia) ---
// Es transparente, deja pasar los clics y queda fuera de la grabación
function displayById(displayId) {
  return screen.getAllDisplays().find((d) => String(d.id) === String(displayId)) || screen.getPrimaryDisplay();
}

function hideFrame() {
  if (frameWindow) frameWindow.destroy();
  frameWindow = null;
}

function updateFrame() {
  if (!frameState) return hideFrame();
  const { bounds } = displayById(frameState.displayId);
  const send = () => frameWindow && frameWindow.webContents.send('frame-update', {
    region: frameState.region,
    recording: isRecording
  });

  if (frameWindow) {
    frameWindow.setBounds(bounds);
    return send();
  }
  frameWindow = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-frame.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  frameWindow.setContentProtection(true);
  frameWindow.setIgnoreMouseEvents(true);
  frameWindow.setAlwaysOnTop(true, 'screen-saver');
  frameWindow.setBounds(bounds);
  const created = frameWindow;
  created.webContents.once('did-finish-load', () => {
    if (created !== frameWindow) return;
    send();
    created.showInactive();
  });
  created.loadFile('frame.html');
}

ipcMain.on('set-frame', (event, state) => {
  frameState = state;
  frameSuppressed = false;
  updateFrame();
});

// --- Selección de una sección de la pantalla ---
// Abre una capa transparente sobre el monitor elegido y devuelve el rectángulo marcado (o null)
ipcMain.handle('select-region', async (event, { displayId, ratio }) => {
  const display = screen.getAllDisplays().find((d) => String(d.id) === String(displayId))
    || screen.getPrimaryDisplay();
  const { bounds } = display;

  hideFrame();
  if (mainWindow) mainWindow.hide();
  const overlay = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload-region.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setBounds(bounds);

  const rect = await new Promise((resolve) => {
    const onDone = (e, result) => {
      if (e.sender !== overlay.webContents) return;
      resolve(result);
      overlay.destroy();
    };
    ipcMain.on('region-done', onDone);
    overlay.on('closed', () => {
      ipcMain.removeListener('region-done', onDone);
      resolve(null);
    });
    overlay.webContents.once('did-finish-load', () => {
      overlay.webContents.send('region-setup', { bounds, ratio });
      overlay.focus();
    });
    overlay.loadFile('region.html');
  });

  if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
  }
  updateFrame(); // si se canceló, vuelve el recuadro anterior
  return rect;
});

// --- Guardado de archivo ---
// El video se escribe en disco mientras se graba, en un archivo ".parcial.webm" dentro de la
// carpeta de datos de la app. Así no se acumula en memoria y no se pierde si se cancela el guardado.
// No se usa la carpeta de videos: el "Acceso controlado a carpetas" de Windows puede bloquearla.
function closeRecordingFile() {
  if (!recording) return null;
  const finished = recording;
  recording = null;
  fs.closeSync(finished.fd);
  return finished;
}

function moveFile(from, to) {
  try {
    fs.renameSync(from, to);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e; // otro disco: hay que copiar y borrar
    fs.copyFileSync(from, to);
    fs.unlinkSync(from);
  }
}

ipcMain.handle('start-recording-file', () => {
  closeRecordingFile();
  pending = null;
  const baseName = `haklit-pc-${Date.now()}`;
  const partialDir = path.join(app.getPath('userData'), 'grabaciones');
  fs.mkdirSync(partialDir, { recursive: true });
  const partialPath = path.join(partialDir, `${baseName}.parcial.webm`);
  recording = { fd: fs.openSync(partialPath, 'w'), partialPath, baseName };
});

ipcMain.handle('append-recording-chunk', (event, chunk) => {
  if (!recording) throw new Error('No hay ningún archivo de grabación abierto.');
  fs.writeFileSync(recording.fd, Buffer.from(chunk));
});

ipcMain.handle('discard-recording-file', () => {
  const discarded = closeRecordingFile();
  if (discarded) fs.unlinkSync(discarded.partialPath);
});

function reportProgress(percent) {
  if (!mainWindow) return;
  mainWindow.setProgressBar(percent === null ? -1 : percent / 100); // barra en la barra de tareas
  mainWindow.webContents.send('save-progress', percent);
}

function convertToMp4(input, output, durationSec) {
  return runFfmpeg([
    '-y', '-i', input,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', // H.264 exige dimensiones pares
    '-r', '30', // el .webm de MediaRecorder no trae una tasa de cuadros fiable
    '-c:a', 'aac', '-b:a', '160k',
    '-movflags', '+faststart',
    '-progress', 'pipe:1', '-nostats', // avance legible por la app
    output
  ], durationSec);
}

function runFfmpeg(args, durationSec) {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(ffmpegPath, args, { windowsHide: true });
    let log = '';
    reportProgress(0);
    // El .webm no guarda su duración: el porcentaje se calcula con la que midió el cronómetro
    ffmpeg.stdout.on('data', (data) => {
      const times = [...String(data).matchAll(/out_time_us=(\d+)/g)];
      if (!times.length) return;
      const done = Number(times[times.length - 1][1]) / 1e6;
      reportProgress(Math.min(99, Math.round((done / Math.max(durationSec, 1)) * 100)));
    });
    ffmpeg.stderr.on('data', (data) => { log = (log + data).slice(-2000); });
    ffmpeg.on('error', reject);
    ffmpeg.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg terminó con código ${code}: ${log}`));
    });
  });
}

async function saveFinishedRecording({ partialPath, baseName }, durationSec) {
  const convertedPath = partialPath.replace(/\.parcial\.webm$/, '.convertido.mp4');
  let converted = false;

  try {
    // Se repite el diálogo hasta que se pueda guardar o se cancele
    while (true) {
      const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: 'Guardar grabación',
        defaultPath: path.join(app.getPath('downloads'), `${baseName}.mp4`),
        filters: [
          { name: 'Video MP4', extensions: ['mp4'] },
          { name: 'Video WebM (guardado rápido)', extensions: ['webm'] }
        ]
      });

      if (canceled || !filePath) return { saved: false, path: partialPath };

      const asWebm = path.extname(filePath).toLowerCase() === '.webm';

      // Se convierte en la carpeta de la app y después se mueve al destino
      if (!asWebm && !converted) {
        try {
          await convertToMp4(partialPath, convertedPath, durationSec);
          converted = true;
          reportProgress(100);
        } catch (e) {
          console.error('No se pudo convertir a MP4:', e);
          return { saved: false, path: partialPath, conversionFailed: true };
        }
      }

      try {
        moveFile(asWebm ? partialPath : convertedPath, filePath);
      } catch (e) {
        console.error('No se pudo guardar la grabación:', e);
        dialog.showErrorBox(
          'No se pudo guardar ahí',
          `Windows puede estar bloqueando esa carpeta. Elige otra, por ejemplo Descargas.

${e.message}`
        );
        continue;
      }
      if (!asWebm) fs.rmSync(partialPath, { force: true });
      return { saved: true, path: filePath };
    }
  } finally {
    // Borra el MP4 intermedio (o incompleto) si no llegó a su destino
    fs.rmSync(convertedPath, { force: true });
  }
}

ipcMain.handle('save-recording', async (event, durationSec) => {
  pending = closeRecordingFile() || pending;
  if (!pending) return { saved: false };

  isSaving = true;
  try {
    const result = await saveFinishedRecording(pending, durationSec);
    if (result.saved) pending = null;
    return result;
  } finally {
    isSaving = false;
    reportProgress(null);
  }
});

// --- Compartir por WhatsApp ---
const SHARE_LIMIT = 16 * 1024 * 1024; // tamaño que WhatsApp admite como video sin problemas
const sharedDir = () => path.join(app.getPath('userData'), 'compartir');

// Los videos compartidos son temporales: se borran pasado un día
function cleanSharedFolder() {
  try {
    for (const name of fs.readdirSync(sharedDir())) {
      const file = path.join(sharedDir(), name);
      if (Date.now() - fs.statSync(file).mtimeMs > 24 * 60 * 60 * 1000) fs.rmSync(file, { force: true });
    }
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('No se pudo limpiar la carpeta temporal:', e.message);
  }
}

// Comprime calculando el bitrate para que el archivo quepa en el límite
async function compressForShare(input, output, durationSec) {
  const seconds = Math.max(durationSec + 2, 3); // margen: el cronómetro redondea hacia abajo
  const totalKbps = (15e6 * 8) / seconds / 1000;
  const audioKbps = totalKbps < 400 ? 48 : 96; // en videos largos el audio pesa demasiado
  const videoKbps = Math.round(Math.max(80, Math.min(1800, totalKbps * 0.95 - audioKbps)));
  const side = videoKbps >= 700 ? 720 : 480; // lado corto del video
  await runFfmpeg([
    '-y', '-i', input,
    '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'main', '-pix_fmt', 'yuv420p',
    '-b:v', `${videoKbps}k`, '-maxrate', `${videoKbps}k`, '-bufsize', `${videoKbps * 2}k`,
    '-vf', `scale='if(gt(iw,ih),-2,min(iw,${side}))':'if(gt(iw,ih),min(ih,${side}),-2)',scale=trunc(iw/2)*2:trunc(ih/2)*2`,
    '-r', '30',
    '-c:a', 'aac', '-b:a', `${audioKbps}k`,
    '-movflags', '+faststart',
    '-progress', 'pipe:1', '-nostats',
    output
  ], durationSec);
  return videoKbps;
}

// Copia el archivo (no su ruta) al portapapeles, para pegarlo con Ctrl+V en un chat
function copyFileToClipboard(file) {
  const [command, args] = process.platform === 'darwin'
    ? ['osascript', ['-e', 'on run argv', '-e', 'set the clipboard to (POSIX file (item 1 of argv))', '-e', 'end run', file]]
    : ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -LiteralPath $env:HAKLIT_FILE']];
  return new Promise((resolve) => {
    execFile(command, args, { env: { ...process.env, HAKLIT_FILE: file }, windowsHide: true }, (error) => {
      if (error) console.warn('No se pudo copiar al portapapeles:', error.message);
      resolve(!error);
    });
  });
}

ipcMain.handle('share-recording', async (event, durationSec) => {
  pending = closeRecordingFile() || pending;
  if (!pending) return { ok: false };

  fs.mkdirSync(sharedDir(), { recursive: true });
  const output = path.join(sharedDir(), `${pending.baseName}-whatsapp.mp4`);
  isSaving = true;
  try {
    const videoKbps = await compressForShare(pending.partialPath, output, durationSec);
    sharedPath = output;
    const { size } = fs.statSync(output);
    return {
      ok: true,
      sizeMB: size / 1024 / 1024,
      tooBig: size > SHARE_LIMIT,
      lowQuality: videoKbps < 300,
      copied: await copyFileToClipboard(output)
    };
  } catch (e) {
    console.error('No se pudo comprimir el video:', e);
    fs.rmSync(output, { force: true });
    return { ok: false };
  } finally {
    isSaving = false;
    reportProgress(null);
  }
});

ipcMain.on('drag-shared', (event) => {
  if (!sharedPath || !fs.existsSync(sharedPath)) return;
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 64 });
  event.sender.startDrag({ file: sharedPath, icon });
});

ipcMain.handle('show-shared', () => { if (sharedPath) shell.showItemInFolder(sharedPath); });
ipcMain.handle('open-whatsapp-web', () => shell.openExternal('https://web.whatsapp.com'));

// Cierra la pantalla final: si ya se compartió, el original deja de hacer falta
ipcMain.handle('finish-recording', (event, shared) => {
  const finished = pending;
  pending = null;
  if (!finished) return null;
  if (!shared) return finished.partialPath;
  fs.rmSync(finished.partialPath, { force: true });
  return null;
});

// --- Actualizaciones ---
// Se consultan las releases de GitHub; solo se descarga si el usuario pulsa el botón
let updater = null;

function getUpdater() {
  if (updater) return updater;
  ({ autoUpdater: updater } = require('electron-updater'));
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.on('download-progress', ({ percent }) => {
    if (mainWindow) mainWindow.webContents.send('update-progress', Math.round(percent));
  });
  return updater;
}

// Devuelve la versión nueva, o null si no hay (o no se pudo consultar)
ipcMain.handle('check-update', async () => {
  if (!app.isPackaged) return null;
  try {
    const result = await getUpdater().checkForUpdates();
    return result && result.isUpdateAvailable ? result.updateInfo.version : null;
  } catch (e) {
    console.warn('No se pudo buscar actualizaciones:', e.message);
    return null;
  }
});

ipcMain.handle('install-update', async () => {
  await getUpdater().downloadUpdate();
  // No se interrumpe una grabación ni un guardado que hayan empezado mientras tanto
  if (recording || isSaving || pending) return false;
  getUpdater().quitAndInstall();
  return true;
});

// --- Acerca de ---
// Solo se abren estas direcciones: la ventana no puede pedir otras
const ABOUT_LINKS = {
  web: 'https://omardolores.com/',
  code: 'https://github.com/SoyOmarDolores/haklit'
};
ipcMain.handle('app-version', () => app.getVersion());
ipcMain.handle('open-about-link', (event, name) => {
  if (Object.hasOwn(ABOUT_LINKS, name)) return shell.openExternal(ABOUT_LINKS[name]);
});

// --- Permisos en macOS ---
ipcMain.handle('check-mac-permissions', async () => {
  if (process.platform !== 'darwin') return { screen: true, camera: true };
  const screenAccess = systemPreferences.getMediaAccessStatus('screen');
  const camera = await systemPreferences.askForMediaAccess('camera');
  return { screen: screenAccess === 'granted', camera };
});

// Abre la configuración de sonido del sistema operativo, ya que el audio del sistema
// que se graba siempre es el del dispositivo de reproducción PREDETERMINADO
// (Chromium/Electron no permite elegir otro dispositivo distinto para la captura).
ipcMain.handle('open-sound-settings', async () => {
  if (process.platform === 'win32') {
    await shell.openExternal('ms-settings:sound');
  } else if (process.platform === 'darwin') {
    await shell.openExternal('x-apple.systempreferences:com.apple.preference.sound');
  }
});

// --- Coordinación ventana principal <-> barra flotante ---

// La ventana principal avisa que empezó/terminó a grabar
ipcMain.on('recording-started', () => {
  if (!toolbarWindow) createToolbarWindow();
  if (mainWindow) mainWindow.hide();
  toolbarWindow.show();
  toolbarWindow.webContents.send('reset-toolbar');
  isRecording = true;
  if (frameState) updateFrame(); // pasa a rojo
});

ipcMain.on('recording-stopped', () => {
  isRecording = false;
  frameSuppressed = true; // vuelve cuando la ventana principal lo pida
  hideFrame();
  if (toolbarWindow) toolbarWindow.hide();
  if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
  }
});

// La ventana principal manda actualizaciones de cronómetro/estado a la barra
ipcMain.on('timer-update', (event, timeStr) => {
  if (toolbarWindow) toolbarWindow.webContents.send('timer-update', timeStr);
});

ipcMain.on('pause-state-update', (event, isPaused) => {
  if (toolbarWindow) toolbarWindow.webContents.send('pause-state-update', isPaused);
});

// La barra flotante manda acciones de botones hacia la ventana principal
ipcMain.on('toolbar-pause', () => {
  if (mainWindow) mainWindow.webContents.send('trigger-pause');
});

ipcMain.on('toolbar-stop', () => {
  if (mainWindow) mainWindow.webContents.send('trigger-stop');
});
