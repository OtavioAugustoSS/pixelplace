// Renderização do canvas com zoom/pan. Mantém um offscreen canvas no tamanho
// real do tabuleiro e desenha escalado com transform (sem suavização).
export function createView({ canvas, width, height, palette, onCellClick, onHover }) {
  const stage = canvas.parentElement;
  const ctx = canvas.getContext('2d');
  const off = document.createElement('canvas');
  off.width = width;
  off.height = height;
  const offCtx = off.getContext('2d');

  const cells = new Uint8Array(width * height);
  const state = { scale: 1, ox: 0, oy: 0, hover: null };
  let renderQueued = false;
  let dpr = window.devicePixelRatio || 1;

  function syncBackingStore() {
    canvas.width = Math.round(stage.clientWidth * dpr);
    canvas.height = Math.round(stage.clientHeight * dpr);
  }

  // fit-and-center: só no boot
  function fitToStage() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    syncBackingStore();
    state.scale = Math.min(w / width, h / height) * 0.9;
    state.ox = (w - width * state.scale) / 2;
    state.oy = (h - height * state.scale) / 2;
    requestRender();
  }

  // resize/DPR: atualiza o backing store mas PRESERVA o viewport do usuário,
  // re-ancorando no ponto de mundo que estava no centro antes do resize
  function handleResize() {
    const prevW = canvas.width / dpr;
    const prevH = canvas.height / dpr;
    const worldCx = (prevW / 2 - state.ox) / state.scale;
    const worldCy = (prevH / 2 - state.oy) / state.scale;
    dpr = window.devicePixelRatio || 1;
    syncBackingStore();
    state.ox = stage.clientWidth / 2 - worldCx * state.scale;
    state.oy = stage.clientHeight / 2 - worldCy * state.scale;
    requestRender();
  }

  function requestRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      render();
    });
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr * state.scale, 0, 0, dpr * state.scale, dpr * state.ox, dpr * state.oy);
    ctx.imageSmoothingEnabled = false;

    // sombra/borda do tabuleiro
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 18 / state.scale;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    ctx.drawImage(off, 0, 0);

    if (state.hover) {
      const { x, y } = state.hover;
      const lw = Math.max(0.08, 2 / state.scale / dpr);
      ctx.lineWidth = lw * 2;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeRect(x, y, 1, 1);
      ctx.lineWidth = lw;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeRect(x, y, 1, 1);
    }
  }

  function setAll(data) {
    cells.set(data);
    const img = offCtx.createImageData(width, height);
    for (let i = 0; i < data.length; i++) {
      const rgb = rgbCache[data[i]] ?? rgbCache[0];
      const o = i * 4;
      img.data[o] = rgb[0];
      img.data[o + 1] = rgb[1];
      img.data[o + 2] = rgb[2];
      img.data[o + 3] = 255;
    }
    offCtx.putImageData(img, 0, 0);
    requestRender();
  }

  function setCell(x, y, color) {
    cells[y * width + x] = color;
    offCtx.fillStyle = palette[color];
    offCtx.fillRect(x, y, 1, 1);
    requestRender();
  }

  const rgbCache = palette.map((hex) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ]);

  function screenToCell(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((clientX - rect.left - state.ox) / state.scale);
    const y = Math.floor((clientY - rect.top - state.oy) / state.scale);
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    return { x, y };
  }

  // ---------- interação ----------
  let down = null; // { x, y, ox, oy, panned }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    down = { x: e.clientX, y: e.clientY, ox: state.ox, oy: state.oy, panned: false };
  });

  canvas.addEventListener('pointermove', (e) => {
    if (down) {
      const dx = e.clientX - down.x;
      const dy = e.clientY - down.y;
      if (down.panned || Math.hypot(dx, dy) > 4) {
        down.panned = true;
        canvas.classList.add('panning');
        state.ox = down.ox + dx;
        state.oy = down.oy + dy;
        requestRender();
      }
    }
    const cell = screenToCell(e.clientX, e.clientY);
    const prev = state.hover;
    if ((cell?.x !== prev?.x || cell?.y !== prev?.y)) {
      state.hover = cell;
      onHover?.(cell, e.clientX, e.clientY);
      requestRender();
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!down) return;
    const wasPan = down.panned;
    down = null;
    canvas.classList.remove('panning');
    if (!wasPan) {
      const cell = screenToCell(e.clientX, e.clientY);
      if (cell) onCellClick?.(cell);
    }
  });

  canvas.addEventListener('pointerleave', () => {
    state.hover = null;
    onHover?.(null);
    requestRender();
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
    const minScale = Math.min(stage.clientWidth / width, stage.clientHeight / height) * 0.3;
    const newScale = Math.min(Math.max(state.scale * factor, minScale), 60);
    state.ox = mx - ((mx - state.ox) / state.scale) * newScale;
    state.oy = my - ((my - state.oy) / state.scale) * newScale;
    state.scale = newScale;
    requestRender();
  }, { passive: false });

  window.addEventListener('resize', handleResize);

  fitToStage();

  function cellToScreen(x, y) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + state.ox + (x + 0.5) * state.scale,
      y: rect.top + state.oy + (y + 0.5) * state.scale,
    };
  }

  return {
    width,
    height,
    setAll,
    setCell,
    getCell: (x, y) => cells[y * width + x],
    screenToCell,
    cellToScreen,
    requestRender,
  };
}
