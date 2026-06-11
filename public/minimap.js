// Minimapa: visão reduzida do canvas inteiro com um retângulo mostrando a
// viewport atual. Clicar/arrastar nele recentra a câmera naquela posição.
// Atualizado a cada render da view (via callback onRender).
export function createMinimap(stage, view) {
  const MAX = 160;
  const k = MAX / Math.max(view.width, view.height);
  const w = Math.max(1, Math.round(view.width * k));
  const h = Math.max(1, Math.round(view.height * k));

  const wrap = document.createElement('div');
  wrap.className = 'minimap';
  const mc = document.createElement('canvas');
  mc.width = w;
  mc.height = h;
  mc.style.width = `${w}px`;
  mc.style.height = `${h}px`;
  wrap.appendChild(mc);
  stage.appendChild(wrap);
  const ctx = mc.getContext('2d');

  function update() {
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(view.getOffscreen(), 0, 0, w, h);
    const vp = view.getViewport();
    const sx = w / view.width;
    const sy = h / view.height;
    ctx.strokeStyle = 'rgba(124, 158, 255, 0.95)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vp.x * sx, vp.y * sy, Math.max(1, vp.w * sx), Math.max(1, vp.h * sy));
  }

  function jump(e) {
    const rect = mc.getBoundingClientRect();
    const wx = ((e.clientX - rect.left) / rect.width) * view.width;
    const wy = ((e.clientY - rect.top) / rect.height) * view.height;
    view.centerOn(wx, wy);
  }
  let dragging = false;
  mc.addEventListener('pointerdown', (e) => { dragging = true; mc.setPointerCapture(e.pointerId); jump(e); });
  mc.addEventListener('pointermove', (e) => { if (dragging) jump(e); });
  mc.addEventListener('pointerup', () => { dragging = false; });

  return { update };
}
