const frame = document.getElementById('frame');

window.frameAPI.onUpdate(({ region, recording }) => {
  // El borde va por fuera de la zona (salvo en los límites del monitor) para no taparla
  const left = Math.max(0, region.x * window.innerWidth - 3);
  const top = Math.max(0, region.y * window.innerHeight - 3);
  const right = Math.min(window.innerWidth, (region.x + region.w) * window.innerWidth + 3);
  const bottom = Math.min(window.innerHeight, (region.y + region.h) * window.innerHeight + 3);
  Object.assign(frame.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${right - left}px`,
    height: `${bottom - top}px`
  });
  frame.classList.toggle('recording', recording);
});
