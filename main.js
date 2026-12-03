const { app, BrowserWindow, ipcMain, desktopCapturer, dialog, systemPreferences, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
// En la app empaquetada el ejecutable queda fuera del archivo .asar
const ffmpegPath = require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked');

let mainWindow;
let toolbarWindow;
let recording = null; // { fd, partialPath, baseName }
let isSaving = false;

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 480,
    height: 640,
    minWidth: 480,
    minHeight: 480,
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
  createMainWindow();
  createToolbarWindow();

  app.on('activate', () => {
    if (!mainWindow) {
      createMainWindow();
      if (!toolbarWindow) createToolbarWindow();
    }
  });
});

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
    thumbnail: s.thumbnail.toDataURL()
  }));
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

function convertToMp4(input, output) {
  const args = [
    '-y', '-i', input,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', // H.264 exige dimensiones pares
    '-r', '30', // el .webm de MediaRecorder no trae una tasa de cuadros fiable
    '-c:a', 'aac', '-b:a', '160k',
    '-movflags', '+faststart',
    output
  ];
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(ffmpegPath, args, { windowsHide: true });
    let log = '';
    ffmpeg.stderr.on('data', (data) => { log = (log + data).slice(-2000); });
    ffmpeg.on('error', reject);
    ffmpeg.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg terminó con código ${code}: ${log}`));
    });
  });
}

async function saveFinishedRecording({ partialPath, baseName }) {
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
          await convertToMp4(partialPath, convertedPath);
          converted = true;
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

ipcMain.handle('save-recording', async () => {
  const finished = closeRecordingFile();
  if (!finished) return { saved: false };

  isSaving = true;
  try {
    return await saveFinishedRecording(finished);
  } finally {
    isSaving = false;
  }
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
});

ipcMain.on('recording-stopped', () => {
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
