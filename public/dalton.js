// Acessibilidade para daltonismo. Cada pessoa escolhe seu tipo e o app aplica
// uma CORREÇÃO de cores (daltonização) via filtro SVG feColorMatrix, deixando
// as cores mais distinguíveis. É puramente visual e local (salvo por navegador):
// não altera os pixels — eles são guardados por índice da paleta no servidor.
//
// As matrizes são a daltonização combinada D = I + C - C·S, onde S simula a
// visão do dicromata e C redistribui o erro vermelho-verde para azul-amarelo.
// Cada linha soma 1 → tons de cinza ficam intactos (a UI neutra não muda).
const FILTERS = {
  protanopia: '1 0 0 0 0  -0.2549 1.2549 0 0 0  0.3031 -0.5451 1.242 0 0  0 0 0 1 0',
  deuteranopia: '1 0 0 0 0  -0.4375 1.4375 0 0 0  0.2625 -0.5625 1.3 0 0  0 0 0 1 0',
  tritanopia: '1 0 0 0 0  0.035 1.532 -0.567 0 0  0.035 -0.51 1.475 0 0  0 0 0 1 0',
};

export const DALTON_MODES = [
  { id: 'none', label: 'Nenhum' },
  { id: 'protanopia', label: 'Protanopia (vermelho)' },
  { id: 'deuteranopia', label: 'Deuteranopia (verde)' },
  { id: 'tritanopia', label: 'Tritanopia (azul)' },
];

const KEY = 'pp-dalton';
export const getDaltonMode = () => localStorage.getItem(KEY) || 'none';
export const setDaltonMode = (m) => localStorage.setItem(KEY, m);

// injeta os <filter> SVG no documento uma única vez
function ensureFilters() {
  if (document.getElementById('dalton-filters')) return;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.id = 'dalton-filters';
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('style', 'position:absolute;width:0;height:0');
  for (const [id, values] of Object.entries(FILTERS)) {
    const filter = document.createElementNS(ns, 'filter');
    filter.id = `dalton-${id}`;
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    const fe = document.createElementNS(ns, 'feColorMatrix');
    fe.setAttribute('type', 'matrix');
    fe.setAttribute('values', values);
    filter.appendChild(fe);
    svg.appendChild(filter);
  }
  document.body.appendChild(svg);
}

export function applyDalton(el, mode) {
  el.style.filter = mode && mode !== 'none' && FILTERS[mode] ? `url(#dalton-${mode})` : '';
}

// popula o <select> com os modos, aplica o salvo a `target` e liga o onchange
export function setupDaltonSelect(selectEl, target) {
  if (!selectEl) return;
  ensureFilters();
  selectEl.innerHTML = DALTON_MODES.map((m) => `<option value="${m.id}">${m.label}</option>`).join('');
  const mode = getDaltonMode();
  selectEl.value = mode;
  applyDalton(target, mode);
  selectEl.addEventListener('change', () => {
    setDaltonMode(selectEl.value);
    applyDalton(target, selectEl.value);
  });
}
