const sourcesEl = document.getElementById('screen-sources');
const windowSourcesEl = document.getElementById('window-sources');
const webcamToggle = document.getElementById('webcamToggle');
const micToggle = document.getElementById('micToggle');
const micSelect = document.getElementById('micSelect');
const systemAudioToggle = document.getElementById('systemAudioToggle');
const qualitySelect = document.getElementById('qualitySelect');
const preview = document.getElementById('preview');
const webcamPreview = document.getElementById('webcam-preview');
const startBtn = document.getElementById('startBtn');
const pauseBtn = document.getElementById('pauseBtn');
const stopBtn = document.getElementById('stopBtn');
const statusEl = document.getElementById('statusText');
const timerEl = document.getElementById('timer');
const refreshBtn = document.getElementById('refreshBtn');

let selectedSourceId = null;
let screenStream = null;
let webcamStream = null;
let micStream = null;
let mediaRecorder = null;
let writeQueue = Promise.resolve(); // escrituras a disco, en orden
let writeError = null;
let audioWarning = '';
let canvasStream = null;
let animationFrameId = null;
let timerInterval = null;
let elapsedSeconds = 0;
let isPaused = false;
let audioContext = null;

const camSelect = document.getElementById('camSelect');
const camSizeSelect = document.getElementById('camSizeSelect');
const camPosSelect = document.getElementById('camPosSelect');
const countdownToggle = document.getElementById('countdownToggle');
const countdownEl = document.getElementById('countdown');
const countdownNumber = document.getElementById('countdownNumber');
const progressEl = document.getElementById('progress');
const progressLabel = document.getElementById('progressLabel');
const progressBar = document.getElementById('progressBar');

const afterEl = document.getElementById('after');
const afterMessage = document.getElementById('afterMessage');
const saveBtn = document.getElementById('saveBtn');
const shareBtn = document.getElementById('shareBtn');
const closeAfterBtn = document.getElementById('closeAfterBtn');
const sharePanel = document.getElementById('sharePanel');
let wasShared = false;
let progressText = '';

let busy = false; // desde que se pulsa Grabar hasta que el video queda guardado
let previewRun = 0; // invalida las vistas previas que quedaron a medio abrir
let cancelCountdown = null;

const regionBtn = document.getElementById('regionBtn');
const regionRatio = document.getElementById('regionRatio');
let region = null; // sección elegida: fracciones del monitor + sourceId
let screenSources = [];

const canvas = document.getElementById('compose');
const ctx = canvas.getContext('2d');

// Presets de calidad: altura objetivo (px) y bitrate de video (bps)
const QUALITY_PRESETS = {
  fullhd: { height: 1080, bitrate: 8_000_000 },
  hd: { height: 720, bitrate: 5_000_000 },
  sd: { height: 480, bitrate: 2_500_000 }
};

async function loadSources() {
  const sources = await window.recorderAPI.getSources();
  const screens = sources.filter((s) => s.type === 'screen');
  const windows = sources.filter((s) => s.type === 'window');

  // Si la fuente elegida ya no existe (p. ej. se cerró la ventana), se vuelve a la predeterminada
  if (!sources.some((s) => s.id === selectedSourceId)) selectedSourceId = null;
  if (!selectedSourceId && screens.length) selectedSourceId = screens[0].id;

  screenSources = screens;
  if (region && region.sourceId !== selectedSourceId) region = null;
  showRegion();

  renderSourceList(sourcesEl, screens, 'No se detectaron pantallas.');
  renderSourceList(windowSourcesEl, windows, 'No hay ventanas abiertas.');
}

async function refreshSources() {
  refreshBtn.disabled = true;
  try {
    await loadSources();
    updatePreview();
  } catch (err) {
    console.error(err);
    statusEl.textContent = 'No se pudo cargar la lista: ' + err.message;
  } finally {
    refreshBtn.disabled = busy;
  }
}

function renderSourceList(container, sources, emptyMessage) {
  container.innerHTML = '';
  if (!sources.length) {
    container.innerHTML = `<span style="grid-column: 1 / -1; color: var(--muted); font-size: 12px; padding: 8px;">${emptyMessage}</span>`;
    return;
  }
  sources.forEach((s) => {
    const div = document.createElement('div');
    div.className = s.id === selectedSourceId ? 'source selected' : 'source';
    div.dataset.id = s.id;
    const label = s.type === 'screen' ? `Pantalla completa — ${s.name}` : s.name;
    // Los nombres de ventana vienen de otros programas: se insertan como texto, nunca como HTML
    const img = document.createElement('img');
    img.src = s.thumbnail;
    const span = document.createElement('span');
    span.textContent = label;
    if (s.type === 'screen') {
      // La miniatura mantiene la forma del monitor para que la marca coincida
      const thumb = document.createElement('div');
      thumb.className = 'thumb';
      thumb.style.aspectRatio = `${s.display.width} / ${s.display.height}`;
      const mark = document.createElement('div');
      mark.className = 'mark';
      thumb.append(img, mark);
      div.append(thumb, span);
    } else {
      div.append(img, span);
    }
    div.addEventListener('click', () => selectSource(s.id, div));
    container.appendChild(div);
  });
  showRegion();
}

function selectSource(id, el) {
  selectedSourceId = id;
  document.querySelectorAll('.source').forEach((n) => n.classList.remove('selected'));
  el.classList.add('selected');
  if (region && region.sourceId !== id) region = null; // la sección era de otra fuente
  if (!region && id.startsWith('screen:')) region = shapeRegion(id);
  showRegion();
  updatePreview();
}

function showRegion() {
  document.getElementById('regionInfo').hidden = !region;
  if (region) document.getElementById('regionLabel').textContent = `Se grabará solo lo marcado: ${region.width}×${region.height}`;

  // Recuadro sobre el monitor real
  const source = region && screenSources.find((s) => s.id === region.sourceId);
  window.recorderAPI.setFrame(source
    ? { displayId: source.displayId, region: { x: region.x, y: region.y, w: region.w, h: region.h } }
    : null);

  // Dibuja el recuadro sobre la miniatura del monitor elegido
  sourcesEl.querySelectorAll('.source').forEach((el) => {
    const mark = el.querySelector('.mark');
    if (!mark) return;
    const show = !!region && region.sourceId === el.dataset.id;
    mark.style.display = show ? 'block' : 'none';
    if (!show) return;
    Object.assign(mark.style, {
      left: `${region.x * 100}%`,
      top: `${region.y * 100}%`,
      width: `${region.w * 100}%`,
      height: `${region.h * 100}%`
    });
  });
}

// Zona centrada y lo más grande posible con la forma elegida (null si es "Libre")
function shapeRegion(sourceId) {
  const ratio = Number(regionRatio.value);
  const source = screenSources.find((s) => s.id === sourceId);
  if (!ratio || !source) return null;
  const { width: mw, height: mh } = source.display;
  const width = Math.round(Math.min(mw, mh * ratio));
  const height = Math.round(Math.min(mh, mw / ratio));
  return {
    x: (mw - width) / 2 / mw,
    y: (mh - height) / 2 / mh,
    w: width / mw,
    h: height / mh,
    width,
    height,
    sourceId
  };
}

// Al elegir una forma se marca al instante lo que se va a grabar
function applyShape() {
  const target = screenSources.find((s) => s.id === selectedSourceId) || screenSources[0];
  if (!target) return;
  region = shapeRegion(target.id);
  if (region) {
    selectedSourceId = target.id;
    document.querySelectorAll('.source').forEach((el) => el.classList.toggle('selected', el.dataset.id === target.id));
  }
  showRegion();
  updatePreview();
}

function showTab(name) {
  document.querySelector(`.tab[data-tab="${name}"]`).click();
}

async function chooseRegion() {
  if (busy) return;
  // Con una ventana seleccionada, la sección se toma de la pantalla completa
  const target = screenSources.find((s) => s.id === selectedSourceId) || screenSources[0];
  if (!target) return;

  setBusy(true);
  previewRun++;
  releaseCapture();
  let rect = null;
  try {
    rect = await window.recorderAPI.selectRegion({ displayId: target.displayId, ratio: Number(regionRatio.value) });
  } catch (err) {
    console.error(err);
    statusEl.textContent = 'No se pudo elegir la sección: ' + err.message;
  } finally {
    setBusy(false);
  }
  if (rect) {
    selectedSourceId = target.id;
    region = { ...rect, sourceId: target.id };
  }
  await refreshSources();
  if (rect) showTab('video'); // muestra la vista previa del recorte
}

async function populateMicDevices() {
  try {
    // Pide permiso de micrófono una vez para que los nombres de los dispositivos no salgan vacíos
    const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    tempStream.getTracks().forEach((t) => t.stop());

    const devices = await navigator.mediaDevices.enumerateDevices();
    const mics = devices.filter((d) => d.kind === 'audioinput');
    const outputs = devices.filter((d) => d.kind === 'audiooutput');

    micSelect.innerHTML = '<option value="">Predeterminado</option>';
    mics.forEach((d, i) => {
      const option = document.createElement('option');
      option.value = d.deviceId;
      option.textContent = d.label || `Micrófono ${i + 1}`;
      micSelect.appendChild(option);
    });

    // Solo informativo: Chromium no permite elegir un dispositivo de salida distinto
    // al predeterminado del sistema para la captura de audio del sistema.
    const activeOutputLabel = document.getElementById('activeOutputLabel');
    const defaultOutput = outputs.find((d) => d.deviceId === 'default') || outputs[0];
    if (activeOutputLabel) {
      activeOutputLabel.textContent = `Salida activa: ${defaultOutput ? defaultOutput.label || 'Predeterminada' : '—'}`;
    }
  } catch (e) {
    console.warn('No se pudo listar micrófonos:', e);
  }
}

function formatTime(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function desktopConstraints(sourceId) {
  return { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId } };
}

async function openWebcam() {
  const video = camSelect.value ? { deviceId: { exact: camSelect.value } } : true;
  return navigator.mediaDevices.getUserMedia({ video, audio: false });
}

async function listCameras() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const current = camSelect.value;
  const cameras = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
  camSelect.innerHTML = '<option value="">Predeterminada</option>';
  cameras.forEach((d, i) => {
    const option = document.createElement('option');
    option.value = d.deviceId;
    option.textContent = d.label || `Cámara ${i + 1}`;
    camSelect.appendChild(option);
  });
  if (cameras.some((d) => d.deviceId === current)) camSelect.value = current;
}

// Dibuja en el canvas la pantalla y, encima, el círculo de la webcam
// Zona del video capturado que va a la grabación, en píxeles
function cropArea() {
  const vw = preview.videoWidth;
  const vh = preview.videoHeight;
  if (!region || region.sourceId !== selectedSourceId) return { x: 0, y: 0, width: vw, height: vh };
  return { x: region.x * vw, y: region.y * vh, width: region.w * vw, height: region.h * vh };
}

function drawFrame() {
  const crop = cropArea();
  if (crop.width && crop.height) {
    ctx.drawImage(preview, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
  }
  const vw = webcamPreview.videoWidth;
  const vh = webcamPreview.videoHeight;
  if (webcamStream && vw && vh) {
    const short = Math.min(canvas.width, canvas.height); // también sirve para videos verticales
    const size = Math.round(short * Number(camSizeSelect.value));
    const margin = Math.round(short * 0.033);
    const pos = camPosSelect.value;
    const x = pos.endsWith('l') ? margin : canvas.width - size - margin;
    const y = pos.startsWith('t') ? margin : canvas.height - size - margin;
    const side = Math.min(vw, vh); // recorte cuadrado para no deformar la cara
    ctx.save();
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(webcamPreview, (vw - side) / 2, (vh - side) / 2, side, side, x, y, size, size);
    ctx.restore();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#e05656';
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  animationFrameId = requestAnimationFrame(drawFrame);
}

// Ajusta el canvas a la calidad elegida (sin agrandar la resolución nativa) y empieza a dibujar
function startDrawing() {
  const preset = QUALITY_PRESETS[qualitySelect.value] || QUALITY_PRESETS.hd;
  const settings = screenStream.getVideoTracks()[0].getSettings();
  const crop = cropArea();
  const width = crop.width || settings.width || 1280;
  const height = crop.height || settings.height || 720;
  // La calidad limita el lado corto (la altura en horizontal), sin agrandar lo capturado
  const scale = Math.min(1, preset.height / Math.min(width, height));
  canvas.width = Math.round((width * scale) / 2) * 2;
  canvas.height = Math.round((height * scale) / 2) * 2;
  cancelAnimationFrame(animationFrameId);
  drawFrame();
  return preset;
}

// Vista previa en vivo: solo mientras la pestaña Video está abierta y no se graba
async function updatePreview() {
  if (busy) return;
  const run = ++previewRun;
  releaseCapture();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!selectedSourceId || !document.getElementById('panel-video').classList.contains('active')) return;

  let source = null;
  let camera = null;
  try {
    source = await navigator.mediaDevices.getUserMedia({ audio: false, video: desktopConstraints(selectedSourceId) });
    if (webcamToggle.checked) {
      camera = await openWebcam().catch((e) => {
        statusEl.textContent = 'No se pudo abrir la cámara: ' + e.message;
        return null;
      });
    }
    if (run !== previewRun) return stopTracks(source, camera);
    screenStream = source;
    webcamStream = camera;
    preview.srcObject = source;
    await preview.play();
    if (camera) {
      webcamPreview.srcObject = camera;
      await webcamPreview.play();
      await listCameras(); // con la cámara abierta ya se conocen los nombres
    }
    if (run === previewRun) startDrawing();
  } catch (e) {
    console.warn('No se pudo mostrar la vista previa:', e);
    if (run === previewRun) releaseCapture();
    else stopTracks(source, camera);
  }
}

// Devuelve false si se cancela
function runCountdown() {
  if (!countdownToggle.checked) return Promise.resolve(true);
  return new Promise((resolve) => {
    let left = 3;
    countdownNumber.textContent = left;
    countdownEl.hidden = false;
    const finish = (ok) => {
      clearInterval(interval);
      cancelCountdown = null;
      countdownEl.hidden = true;
      resolve(ok);
    };
    const interval = setInterval(() => {
      left--;
      if (left === 0) finish(true);
      else countdownNumber.textContent = left;
    }, 1000);
    cancelCountdown = () => finish(false);
  });
}

function setBusy(value) {
  busy = value;
  [startBtn, refreshBtn, qualitySelect, webcamToggle, camSelect, regionBtn, regionRatio].forEach((el) => { el.disabled = value; });
}

async function startRecording() {
  if (busy) return;
  if (!selectedSourceId) {
    statusEl.textContent = 'Selecciona una fuente para grabar.';
    return;
  }

  setBusy(true); // evita un segundo arranque con doble clic
  document.getElementById('about').hidden = true;
  previewRun++;
  releaseCapture();
  timerEl.textContent = '';
  statusEl.textContent = '';

  if (window.recorderAPI.checkMacPermissions) {
    await window.recorderAPI.checkMacPermissions();
  }

  // Captura de pantalla/ventana seleccionada (+ audio del sistema si está activado)
  const desktop = desktopConstraints(selectedSourceId);
  const wantsSystemAudio = systemAudioToggle.checked;
  // El audio del sistema solo se pide en Windows y grabando una pantalla completa
  const canCaptureSystemAudio =
    navigator.userAgent.includes('Windows') && selectedSourceId.startsWith('screen:');
  audioWarning = wantsSystemAudio && !canCaptureSystemAudio
    ? 'Sin audio del sistema: solo está disponible en Windows al grabar "Pantalla completa".'
    : '';

  if (wantsSystemAudio && canCaptureSystemAudio) {
    try {
      screenStream = await navigator.mediaDevices.getUserMedia({ audio: desktop, video: desktop });
    } catch (e) {
      console.warn('No se pudo capturar el audio del sistema:', e);
      audioWarning = 'Sin audio del sistema: no se pudo capturar.';
    }
  }
  if (!screenStream) {
    screenStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: desktop });
  }

  preview.srcObject = screenStream;
  await preview.play();

  // Webcam opcional
  if (webcamToggle.checked) {
    webcamStream = await openWebcam();
    webcamPreview.srcObject = webcamStream;
    await webcamPreview.play();
  }

  // Micrófono opcional (usa el dispositivo elegido en el selector)
  if (micToggle.checked) {
    try {
      const micConstraints = micSelect.value
        ? { audio: { deviceId: { exact: micSelect.value } } }
        : { audio: true };
      micStream = await navigator.mediaDevices.getUserMedia(micConstraints);
    } catch (e) {
      console.warn('No se pudo acceder al micrófono:', e);
    }
  }

  const preset = startDrawing();
  canvasStream = canvas.captureStream(30);

  // Mezcla el audio del sistema y el del micrófono (si ambos están activos) en una sola pista
  const systemAudioTrack = screenStream.getAudioTracks()[0];
  const micAudioTrack = micStream ? micStream.getAudioTracks()[0] : null;

  if (systemAudioTrack || micAudioTrack) {
    audioContext = new AudioContext();
    const destination = audioContext.createMediaStreamDestination();

    if (systemAudioTrack) {
      audioContext.createMediaStreamSource(new MediaStream([systemAudioTrack])).connect(destination);
    }
    if (micAudioTrack) {
      audioContext.createMediaStreamSource(new MediaStream([micAudioTrack])).connect(destination);
    }

    destination.stream.getAudioTracks().forEach((t) => canvasStream.addTrack(t));
  }

  if (!(await runCountdown())) {
    releaseCapture();
    setBusy(false);
    statusEl.textContent = 'Grabación cancelada.';
    updatePreview();
    return;
  }

  writeQueue = Promise.resolve();
  writeError = null;
  mediaRecorder = new MediaRecorder(canvasStream, {
    mimeType: 'video/webm; codecs=vp9,opus',
    videoBitsPerSecond: preset.bitrate
  });
  mediaRecorder.ondataavailable = (e) => {
    if (e.data.size === 0) return;
    writeQueue = writeQueue.then(async () => {
      if (writeError) return;
      try {
        await window.recorderAPI.appendRecordingChunk(await e.data.arrayBuffer());
      } catch (err) {
        writeError = err;
        console.error(err);
        stopRecording();
      }
    });
  };
  mediaRecorder.onstop = handleStop;
  await window.recorderAPI.startRecordingFile();

  elapsedSeconds = 0;
  isPaused = false;
  timerEl.textContent = formatTime(0);
  statusEl.textContent = `Grabando… ${audioWarning}`;
  window.recorderAPI.notifyRecordingStarted();
  // Da tiempo a que la ventana se oculte para que no salga en el primer cuadro
  await new Promise((resolve) => setTimeout(resolve, 300));
  mediaRecorder.start(1000);

  timerInterval = setInterval(() => {
    if (!isPaused) {
      elapsedSeconds++;
      const formatted = formatTime(elapsedSeconds);
      timerEl.textContent = formatted;
      window.recorderAPI.sendTimerUpdate(formatted);
    }
  }, 1000);

  pauseBtn.disabled = false;
  stopBtn.disabled = false;
}

function togglePause() {
  if (!mediaRecorder || mediaRecorder.state === 'inactive') return;
  if (isPaused) {
    mediaRecorder.resume();
    isPaused = false;
    pauseBtn.textContent = 'Pausar';
    statusEl.textContent = 'Grabando…';
  } else {
    mediaRecorder.pause();
    isPaused = true;
    pauseBtn.textContent = 'Reanudar';
    statusEl.textContent = 'En pausa';
  }
  window.recorderAPI.sendPauseState(isPaused);
}

function stopRecording() {
  if (!mediaRecorder || mediaRecorder.state === 'inactive') return;
  mediaRecorder.stop();
  releaseCapture();
  // "Grabar" se reactiva en handleStop, cuando el archivo ya quedó guardado
  pauseBtn.disabled = true;
  pauseBtn.textContent = 'Pausar';
  stopBtn.disabled = true;

  window.recorderAPI.notifyRecordingStopped();
}

function releaseCapture() {
  cancelAnimationFrame(animationFrameId);
  clearInterval(timerInterval);
  [screenStream, webcamStream, micStream].forEach((s) => {
    if (s) s.getTracks().forEach((t) => t.stop());
  });
  screenStream = webcamStream = micStream = null;
  if (audioContext) {
    audioContext.close();
    audioContext = null;
  }
}

function stopTracks(...streams) {
  streams.forEach((s) => {
    if (s) s.getTracks().forEach((t) => t.stop());
  });
}

// Al terminar se pregunta qué hacer: guardar, enviar o ambas cosas
async function handleStop() {
  statusEl.textContent = 'Preparando…';
  await writeQueue;
  wasShared = false;
  sharePanel.hidden = true;
  progressEl.hidden = true;
  afterMessage.textContent = writeError
    ? 'Hubo un error al escribir: el video puede estar incompleto.'
    : audioWarning;
  setAfterButtons(true);
  afterEl.hidden = false;
  statusEl.textContent = '';
}

function setAfterButtons(enabled) {
  [saveBtn, shareBtn, closeAfterBtn].forEach((b) => { b.disabled = !enabled; });
}

async function runAfterAction(label, action) {
  setAfterButtons(false);
  progressText = label;
  afterMessage.textContent = '';
  try {
    await action();
  } catch (err) {
    console.error(err);
    afterMessage.textContent = 'Error: ' + err.message;
  } finally {
    progressEl.hidden = true;
    setAfterButtons(true);
  }
}

function saveRecording() {
  return runAfterAction('Convirtiendo a MP4…', async () => {
    const result = await window.recorderAPI.saveRecording(elapsedSeconds);
    if (result.saved) return closeAfter(`Guardado en: ${result.path}`);
    afterMessage.textContent = result.conversionFailed
      ? 'No se pudo convertir a MP4. Puedes reintentar y elegir WebM.'
      : 'Guardado cancelado. La grabación sigue disponible.';
  });
}

function shareRecording() {
  return runAfterAction('Comprimiendo para WhatsApp…', async () => {
    afterMessage.textContent = 'Comprimiendo…';
    const result = await window.recorderAPI.shareRecording(elapsedSeconds);
    if (!result.ok) {
      afterMessage.textContent = 'No se pudo preparar el video. Puedes guardarlo.';
      return;
    }
    wasShared = true;
    sharePanel.hidden = false;
    const lines = [`Video listo: ${result.sizeMB.toFixed(1)} MB.`];
    lines.push(result.copied
      ? 'Ya está copiado: abre el chat y pulsa Ctrl+V.'
      : 'No se pudo copiar: arrástralo al chat.');
    if (result.tooBig) lines.push('Pasa de 16 MB: envíalo como documento.');
    else if (result.lowQuality) lines.push('Es un video largo y puede verse borroso. Para más calidad, guárdalo y envíalo como documento.');
    afterMessage.textContent = lines.join(' ');
  });
}

async function closeAfter(message) {
  const leftover = await window.recorderAPI.finishRecording(wasShared);
  afterEl.hidden = true;
  statusEl.textContent = message || (leftover ? `La grabación quedó en: ${leftover}` : '');
  setBusy(false);
  showRegion(); // la zona sigue elegida: vuelve el recuadro
  updatePreview();
}

saveBtn.addEventListener('click', saveRecording);
shareBtn.addEventListener('click', shareRecording);
closeAfterBtn.addEventListener('click', () => closeAfter(''));
document.getElementById('openWhatsappBtn').addEventListener('click', () => window.recorderAPI.openWhatsappWeb());
document.getElementById('showSharedBtn').addEventListener('click', () => window.recorderAPI.showShared());
document.getElementById('dragCard').addEventListener('dragstart', (e) => {
  e.preventDefault(); // el arrastre lo hace el proceso principal, con el archivo real
  window.recorderAPI.dragShared();
});

function record() {
  return startRecording().catch(async (err) => {
    console.error(err);
    releaseCapture();
    await window.recorderAPI.discardRecordingFile();
    window.recorderAPI.notifyRecordingStopped();
    setBusy(false);
    showRegion();
    statusEl.textContent = 'Error: ' + err.message;
  });
}

function mediaRecorderActive() {
  return !!mediaRecorder && mediaRecorder.state !== 'inactive';
}

regionBtn.addEventListener('click', chooseRegion);
regionRatio.addEventListener('change', applyShape);
document.getElementById('clearRegionBtn').addEventListener('click', () => {
  regionRatio.value = '0';
  region = null;
  showRegion();
  updatePreview();
});

startBtn.addEventListener('click', record);
pauseBtn.addEventListener('click', togglePause);
stopBtn.addEventListener('click', stopRecording);

// Ctrl+Alt+R: graba, cancela la cuenta regresiva o detiene
window.recorderAPI.onShortcutRecord(() => {
  if (busy && !mediaRecorderActive() && !cancelCountdown) return; // eligiendo sección o guardando
  if (cancelCountdown) cancelCountdown();
  else if (busy) stopRecording();
  else record();
});
document.getElementById('cancelCountdownBtn').addEventListener('click', () => cancelCountdown && cancelCountdown());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && cancelCountdown) cancelCountdown();
});

window.recorderAPI.onSaveProgress((percent) => {
  progressEl.hidden = percent === null;
  if (percent === null) return;
  progressBar.value = percent;
  progressLabel.textContent = `${progressText} ${percent}%`;
});

webcamToggle.addEventListener('change', () => {
  document.getElementById('webcamOptions').hidden = !webcamToggle.checked;
  updatePreview();
});
camSelect.addEventListener('change', updatePreview);
qualitySelect.addEventListener('change', updatePreview);

// Acciones disparadas desde la barra flotante
window.recorderAPI.onTriggerPause(() => togglePause());
window.recorderAPI.onTriggerStop(() => stopRecording());

micToggle.addEventListener('change', () => {
  document.getElementById('micDeviceRow').style.display = micToggle.checked ? 'flex' : 'none';
});

document.getElementById('openSoundSettingsBtn').addEventListener('click', () => {
  window.recorderAPI.openSoundSettings();
});

// Pestañas: solo se muestra el panel elegido
document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${tab.dataset.tab}`));
    updatePreview();
  });
});

refreshBtn.addEventListener('click', refreshSources);
// Al volver a la app se actualiza la lista: las miniaturas y títulos muestran la pestaña actual
window.addEventListener('focus', () => {
  if (!busy && !refreshBtn.disabled) refreshSources();
});

// Acerca de
const aboutEl = document.getElementById('about');
document.getElementById('aboutBtn').addEventListener('click', async () => {
  document.getElementById('appVersion').textContent = await window.recorderAPI.getVersion();
  aboutEl.hidden = false;
});
document.getElementById('closeAboutBtn').addEventListener('click', () => { aboutEl.hidden = true; });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') aboutEl.hidden = true;
});
aboutEl.querySelectorAll('[data-link]').forEach((button) => {
  button.addEventListener('click', () => window.recorderAPI.openAboutLink(button.dataset.link));
});

// Actualizaciones: el botón solo aparece si hay una versión nueva
const updateBtn = document.getElementById('updateBtn');
let updateLabel = '';
let updating = false;

window.recorderAPI.checkUpdate().then((version) => {
  if (!version) return;
  updateLabel = `⬇ Actualizar a la versión ${version}`;
  updateBtn.textContent = updateLabel;
  updateBtn.hidden = false;
});

window.recorderAPI.onUpdateProgress((percent) => {
  if (updating) updateBtn.textContent = `Descargando actualización… ${percent}%`;
});

updateBtn.addEventListener('click', async () => {
  if (busy || updating) return;
  updating = true;
  updateBtn.disabled = true;
  updateBtn.textContent = 'Descargando actualización…';
  statusEl.textContent = '';
  try {
    const installing = await window.recorderAPI.installUpdate();
    updateBtn.textContent = installing ? 'Instalando…' : updateLabel;
    if (!installing) statusEl.textContent = 'La actualización está descargada: termina primero tu grabación.';
    updateBtn.disabled = installing;
  } catch (err) {
    console.error(err);
    updateBtn.textContent = updateLabel;
    updateBtn.disabled = false;
    statusEl.textContent = 'No se pudo actualizar. Inténtalo más tarde.';
  }
  updating = false;
});

refreshSources();
populateMicDevices();
listCameras();
