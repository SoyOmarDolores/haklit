const timerEl = document.getElementById('timer');
const pauseBtn = document.getElementById('pauseBtn');
const pauseIcon = document.getElementById('pauseIcon');
const playIcon = document.getElementById('playIcon');
const stopBtn = document.getElementById('stopBtn');
const dot = document.getElementById('dot');

let paused = false;

pauseBtn.addEventListener('click', () => {
  window.toolbarAPI.sendPause();
});

stopBtn.addEventListener('click', () => {
  window.toolbarAPI.sendStop();
});

window.toolbarAPI.onTimerUpdate((timeStr) => {
  timerEl.textContent = timeStr;
});

window.toolbarAPI.onPauseStateUpdate((isPaused) => {
  paused = isPaused;
  pauseIcon.style.display = paused ? 'none' : 'block';
  playIcon.style.display = paused ? 'block' : 'none';
  dot.style.animationPlayState = paused ? 'paused' : 'running';
  pauseBtn.title = paused ? 'Reanudar' : 'Pausar';
});

window.toolbarAPI.onReset(() => {
  timerEl.textContent = '00:00';
  paused = false;
  pauseIcon.style.display = 'block';
  playIcon.style.display = 'none';
  dot.style.animationPlayState = 'running';
});
