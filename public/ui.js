const $ = (id) => document.getElementById(id);

// nomes legíveis das 32 cores (na ordem da paleta) — acessibilidade: permite
// identificar a cor pelo nome, não só pela aparência
export const PALETTE_NAMES = [
  'branco', 'cinza claro', 'cinza', 'cinza escuro',
  'rosa', 'vermelho', 'laranja', 'marrom',
  'amarelo', 'verde claro', 'verde', 'ciano',
  'azul', 'azul vivo', 'lilás', 'roxo',
  'preto', 'vinho', 'carmim', 'vermelhão',
  'âmbar', 'creme', 'teal', 'esmeralda',
  'verde-limão', 'azul-marinho', 'ciano claro', 'índigo',
  'azul-lavanda', 'rosa-choque', 'salmão', 'ocre',
];

export function initPalette(palette, onSelect) {
  const el = $('palette');
  const nameEl = $('color-name');
  let selected = 5; // vermelho da paleta clássica como cor inicial
  let swatches = [];

  function showName(i) {
    if (nameEl) nameEl.textContent = PALETTE_NAMES[i] ? `cor: ${PALETTE_NAMES[i]}` : '';
  }

  // seleciona uma cor (por clique, atalho de tecla ou conta-gotas)
  function select(i) {
    if (i < 0 || i >= swatches.length) return;
    if (i !== selected) {
      swatches[selected]?.classList.remove('selected');
      selected = i;
      swatches[i].classList.add('selected');
      onSelect(i);
    }
    showName(i);
  }

  swatches = palette.map((hex, i) => {
    const b = document.createElement('button');
    b.className = 'swatch' + (i === selected ? ' selected' : '');
    b.style.background = hex;
    const nm = PALETTE_NAMES[i] ? `${PALETTE_NAMES[i]} (${hex})` : hex;
    // as 10 primeiras cores têm atalho de tecla 1–9, 0
    b.title = i < 10 ? `${nm} — tecla ${(i + 1) % 10}` : nm;
    b.setAttribute('aria-label', PALETTE_NAMES[i] || hex);
    b.dataset.color = i;
    b.addEventListener('click', () => select(i));
    el.appendChild(b);
    return b;
  });

  onSelect(selected);
  showName(selected);
  return select; // permite seleção externa (atalhos/conta-gotas)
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
