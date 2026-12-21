const box = document.getElementById('box');
const hint = document.getElementById('hint');

let bounds = null; // posición y tamaño del monitor
let ratio = 0; // ancho / alto; 0 = libre
let start = null;

window.regionAPI.onSetup((setup) => {
  bounds = setup.bounds;
  ratio = setup.ratio;
});

// Rectángulo entre el punto inicial y el cursor, con la proporción pedida y sin salir del monitor
function rectTo(e) {
  const dx = e.clientX - start.x;
  const dy = e.clientY - start.y;
  const maxW = dx < 0 ? start.x : window.innerWidth - start.x;
  const maxH = dy < 0 ? start.y : window.innerHeight - start.y;
  let width = Math.min(Math.abs(dx), maxW);
  let height = Math.min(Math.abs(dy), maxH);
  if (ratio) {
    width = Math.min(Math.max(width, height * ratio), maxW, maxH * ratio);
    height = width / ratio;
  }
  return {
    left: dx < 0 ? start.x - width : start.x,
    top: dy < 0 ? start.y - height : start.y,
    width,
    height
  };
}

window.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return window.regionAPI.done(null);
  start = { x: e.clientX, y: e.clientY, screenX: e.screenX - e.clientX, screenY: e.screenY - e.clientY };
  document.body.classList.add('drawing');
  hint.style.display = 'none';
});

window.addEventListener('mousemove', (e) => {
  if (!start) return;
  const r = rectTo(e);
  Object.assign(box.style, {
    display: 'block',
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`
  });
});

window.addEventListener('mouseup', (e) => {
  if (!start) return;
  const r = rectTo(e);
  const origin = { x: start.screenX, y: start.screenY };
  start = null;
  if (r.width < 64 || r.height < 64) {
    // Un clic o un rectángulo diminuto: se vuelve a intentar
    box.style.display = 'none';
    document.body.classList.remove('drawing');
    hint.style.display = 'block';
    return;
  }
  // Se devuelve en fracciones del monitor, así no depende de la escala de Windows
  window.regionAPI.done({
    x: Math.max(0, (origin.x + r.left - bounds.x) / bounds.width),
    y: Math.max(0, (origin.y + r.top - bounds.y) / bounds.height),
    w: Math.min(1, r.width / bounds.width),
    h: Math.min(1, r.height / bounds.height),
    width: Math.round(r.width),
    height: Math.round(r.height)
  });
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.regionAPI.done(null);
});
