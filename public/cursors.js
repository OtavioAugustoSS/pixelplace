// Cursores ao vivo dos outros jogadores. Mantém um elemento por usuário sobre o
// #stage e o reposiciona via view.cellToScreen — chamado a cada render da view
// (pan/zoom, através do callback onRender) e a cada atualização recebida.
export function createCursors(stage, palette, getView) {
  const layer = document.createElement('div');
  layer.className = 'cursor-layer';
  stage.appendChild(layer);
  const cursors = new Map(); // userId -> { el, x, y }

  function ensure(userId) {
    let c = cursors.get(userId);
    if (!c) {
      const el = document.createElement('div');
      el.className = 'remote-cursor';
      el.innerHTML = '<span class="rc-dot"></span><span class="rc-name"></span>';
      layer.appendChild(el);
      c = { el };
      cursors.set(userId, c);
    }
    return c;
  }

  function place(c) {
    const view = getView();
    if (!view) return;
    const rect = stage.getBoundingClientRect();
    const p = view.cellToScreen(c.x, c.y);
    c.el.style.transform = `translate(${p.x - rect.left}px, ${p.y - rect.top}px)`;
  }

  function update(userId, nick, color, x, y) {
    if (x == null || y == null) { remove(userId); return; }
    const c = ensure(userId);
    c.x = x;
    c.y = y;
    c.el.querySelector('.rc-name').textContent = nick || 'anônimo';
    c.el.style.setProperty('--rc', palette[color] || '#ffffff');
    place(c);
  }

  function remove(userId) {
    const c = cursors.get(userId);
    if (c) {
      c.el.remove();
      cursors.delete(userId);
    }
  }

  function reposition() {
    for (const c of cursors.values()) place(c);
  }

  function clear() {
    for (const id of [...cursors.keys()]) remove(id);
  }

  return { update, remove, reposition, clear };
}
