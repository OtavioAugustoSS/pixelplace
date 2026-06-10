const $ = (id) => document.getElementById(id);

export function initPalette(palette, onSelect) {
  const el = $('palette');
  let selected = 5; // vermelho da paleta clássica como cor inicial
  const swatches = palette.map((hex, i) => {
    const b = document.createElement('button');
    b.className = 'swatch' + (i === selected ? ' selected' : '');
    b.style.background = hex;
    b.title = hex;
    b.dataset.color = i;
    b.addEventListener('click', () => {
      swatches[selected].classList.remove('selected');
      selected = i;
      b.classList.add('selected');
      onSelect(i);
    });
    el.appendChild(b);
    return b;
  });
  onSelect(selected);
}

let cooldownTimer = null;

export function showCooldown(ms) {
  const box = $('cooldown');
  const fill = $('cooldown-fill');
  const text = $('cooldown-text');
  const until = performance.now() + ms;
  box.hidden = false;
  clearInterval(cooldownTimer);
  cooldownTimer = setInterval(() => {
    const left = until - performance.now();
    if (left <= 0) {
      clearInterval(cooldownTimer);
      box.hidden = true;
      return;
    }
    fill.style.transform = `scaleX(${left / ms})`;
    text.textContent = `próximo pixel em ${(left / 1000).toFixed(1)}s`;
  }, 50);
}

export function isCoolingDown() {
  return !$('cooldown').hidden;
}

export function setOnline(count) {
  $('online-count').textContent = count;
}

export function setCoords(cell) {
  $('coords').textContent = cell ? `${cell.x} , ${cell.y}` : '— , —';
}

export function showTooltip(clientX, clientY, html) {
  const tip = $('tooltip');
  tip.innerHTML = html;
  tip.hidden = false;
  const stage = $('stage').getBoundingClientRect();
  let left = clientX - stage.left + 14;
  let top = clientY - stage.top + 14;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
  const r = tip.getBoundingClientRect();
  if (r.right > stage.right) tip.style.left = `${left - r.width - 28}px`;
  if (r.bottom > stage.bottom) tip.style.top = `${top - r.height - 28}px`;
}

export function hideTooltip() {
  $('tooltip').hidden = true;
}

let toastTimer = null;

export function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
}

export function setConnected(ok) {
  $('conn-overlay').hidden = ok;
}

export function timeAgo(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 5) return 'agora mesmo';
  if (s < 60) return `há ${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  return `há ${h}h`;
}
