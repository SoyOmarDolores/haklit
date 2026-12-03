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

const canvas = document.createElement('canvas');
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

  renderSourceList(sourcesEl, screens, 'No se detectaron pantallas.');
  renderSourceList(windowSourcesEl, windows, 'No hay ventanas abiertas.');
}

async function refreshSources() {
  refreshBtn.disabled = true;
  try {
    await loadSources();
  } catch (err) {
    console.error(err);
    statusEl.textContent = 'No se pudo cargar la lista: ' + err.message;
  } finally {
    refreshBtn.disabled = false;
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
    div.append(img, span);
    div.addEventListener('click', () => selectSource(s.id, div));
    container.appendChild(div);
  });
}

function selectSource(id, el) {
  selectedSourceId = id;
  document.querySelectorAll('.source').forEach((n) => n.classList.remove('selected'));
  el.classList.add('selected');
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

async function startRecording() {
  if (!selectedSourceId) {
    statusEl.textContent = 'Selecciona una fuente para grabar.';
    return;
  }

  startBtn.disabled = true; // evita un segundo arranque con doble clic
  refreshBtn.disabled = true;

  if (window.recorderAPI.checkMacPermissions) {
    await window.recorderAPI.checkMacPermissions();
  }

  // Captura de pantalla/ventana seleccionada (+ audio del sistema si está activado)
  const desktop = {
    mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: selectedSourceId }
  };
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
    webcamStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    webcamPreview.srcObject = webcamStream;
    webcamPreview.style.display = 'block';
    await webcamPreview.play();
  } else {
    webcamPreview.style.display = 'none';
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

  // Composición en canvas: pantalla + círculo de webcam superpuesto,
  // escalada a la calidad elegida (sin agrandar más allá de la resolución nativa)
  const track = screenStream.getVideoTracks()[0];
  const settings = track.getSettings();
  const nativeWidth = settings.width || 1280;
  const nativeHeight = settings.height || 720;

  const preset = QUALITY_PRESETS[qualitySelect.value] || QUALITY_PRESETS.hd;
  const targetHeight = Math.min(preset.height, nativeHeight);
  const targetWidth = Math.round((nativeWidth / nativeHeight) * targetHeight);

  canvas.width = targetWidth;
  canvas.height = targetHeight;

  function drawFrame() {
    ctx.drawImage(preview, 0, 0, canvas.width, canvas.height);
    if (webcamToggle.checked && webcamStream) {
      const size = Math.round(canvas.height * 0.22);
      const margin = 24;
      const x = canvas.width - size - margin;
      const y = canvas.height - size - margin;
      ctx.save();
      ctx.beginPath();
      ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(webcamPreview, x, y, size, size);
      ctx.restore();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#e05656';
      ctx.beginPath();
      ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    animationFrameId = requestAnimationFrame(drawFrame);
  }
  drawFrame();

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
  mediaRecorder.start(1000);

  elapsedSeconds = 0;
  isPaused = false;
  timerEl.textContent = formatTime(0);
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
  qualitySelect.disabled = true;
  statusEl.textContent = `Grabando… ${audioWarning}`;

  window.recorderAPI.notifyRecordingStarted();
}

function togglePause() {
  if (!mediaRecorder) return;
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
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
  }
  releaseCapture();
  // "Grabar" se reactiva en handleStop, cuando el archivo ya quedó guardado
  pauseBtn.disabled = true;
  pauseBtn.textContent = 'Pausar';
  stopBtn.disabled = true;
  qualitySelect.disabled = false;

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
  webcamPreview.style.display = 'none';
}

async function handleStop() {
  statusEl.textContent = 'Guardando… (convertir a MP4 puede tardar un poco)';
  try {
    await writeQueue;
    const result = await window.recorderAPI.saveRecording();
    let message = 'Guardado cancelado.';
    if (result.saved) message = `Guardado en: ${result.path}`;
    else if (result.conversionFailed) message = `No se pudo convertir a MP4. El .webm quedó en: ${result.path}`;
    else if (result.path) message = `Guardado cancelado. La grabación quedó en: ${result.path}`;
    if (writeError) message = `Error al escribir, video incompleto. ${message}`;
    statusEl.textContent = `${message} ${audioWarning}`;
  } catch (err) {
    console.error(err);
    statusEl.textContent = 'Error al guardar: ' + err.message;
  } finally {
    startBtn.disabled = false;
    refreshBtn.disabled = false;
  }
}

startBtn.addEventListener('click', () => startRecording().catch(async (err) => {
  console.error(err);
  releaseCapture();
  await window.recorderAPI.discardRecordingFile();
  startBtn.disabled = false;
  refreshBtn.disabled = false;
  statusEl.textContent = 'Error: ' + err.message;
}));
pauseBtn.addEventListener('click', togglePause);
stopBtn.addEventListener('click', stopRecording);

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
  });
});

refreshBtn.addEventListener('click', refreshSources);

refreshSources();
populateMicDevices();
