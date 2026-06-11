const $ = (id) => document.getElementById(id);

let raf = null;

export async function openTimelapse({ width, height, palette, roomId }) {
  const modal = $('timelapse-modal');
  const canvas = $('tl-canvas');
  const slider = $('tl-slider');
  const counter = $('tl-counter');
  const playBtn = $('tl-play');

  modal.hidden = false;
  counter.textContent = 'carregando…';

  const entries = await (await fetch(`/api/history?room=${encodeURIComponent(roomId)}`)).json();
  const total = entries.length;

  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  let applied = 0;   // quantas entradas já estão desenhadas
  let playing = false;
  let speed = 1;
  const baseStep = Math.max(1, total / (12 * 60)); // ~12s de duração em 1×

  function reset() {
    ctx.fillStyle = palette[0];
    ctx.fillRect(0, 0, width, height);
    applied = 0;
  }

  function seek(target) {
    target = Math.max(0, Math.min(total, Math.round(target)));
    if (target < applied) reset();
    while (applied < target) {
      const e = entries[applied++];
      ctx.fillStyle = palette[e.color] ?? palette[0];
      ctx.fillRect(e.x, e.y, 1, 1);
    }
    slider.value = applied;
    counter.textContent = `${applied} / ${total}`;
  }

  function stop() {
    playing = false;
    playBtn.textContent = '▶';
    cancelAnimationFrame(raf);
  }

  function tick() {
    if (!playing) return;
    seek(applied + baseStep * speed);
    if (applied >= total) { stop(); return; }
    raf = requestAnimationFrame(tick);
  }

  // speed reseta a 1× a cada abertura; sincroniza o destaque dos botões
  for (const b of document.querySelectorAll('.tl-speeds button')) {
    b.classList.toggle('active', b.dataset.speed === '1');
  }

  slider.max = total;
  reset();
  seek(total); // abre mostrando o estado atual
  slider.oninput = () => { stop(); seek(Number(slider.value)); };

  playBtn.onclick = () => {
    if (playing) { stop(); return; }
    if (applied >= total) seek(0);
    playing = true;
    playBtn.textContent = '⏸';
    raf = requestAnimationFrame(tick);
  };

  for (const b of document.querySelectorAll('.tl-speeds button')) {
    b.onclick = () => {
      document.querySelector('.tl-speeds button.active')?.classList.remove('active');
      b.classList.add('active');
      speed = Number(b.dataset.speed);
    };
  }

  const close = () => { stop(); modal.hidden = true; };
  $('tl-close').onclick = close;
  modal.onclick = (e) => { if (e.target === modal) close(); };
}
