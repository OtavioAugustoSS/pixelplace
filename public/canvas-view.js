// Renderização do canvas com zoom/pan. Mantém um offscreen canvas no tamanho
// real do tabuleiro e desenha escalado com transform (sem suavização).
export function createView({ canvas, width, height, palette, onCellClick, onHover, onRender, onEyedrop }) {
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
  let templateCanvas = null; // overlay de referência (imagem quantizada na paleta)
  let templateOpacity = 0.5;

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

  // retângulo do mundo (em células) atualmente visível, recortado ao tabuleiro
  function visibleRect() {
    const cssW = canvas.width / dpr;
    const cssH = canvas.height / dpr;
    return {
      x0: Math.max(0, (0 - state.ox) / state.scale),
      y0: Math.max(0, (0 - state.oy) / state.scale),
      x1: Math.min(width, (cssW - state.ox) / state.scale),
      y1: Math.min(height, (cssH - state.oy) / state.scale),
    };
  }

  // animações de "pop" ao pintar (um quadrado branco que cresce e some)
  const POP_MS = 350;
  const pops = [];
  let popRaf = null;
  function addPop(x, y) {
    pops.push({ x, y, t0: performance.now() });
    if (!popRaf) popRaf = requestAnimationFrame(popTick);
  }
  function popTick() {
    requestRender();
    popRaf = pops.length ? requestAnimationFrame(popTick) : null;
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

    if (templateCanvas) {
      ctx.globalAlpha = templateOpacity;
      ctx.drawImage(templateCanvas, 0, 0);
      ctx.globalAlpha = 1;
    }

    // grade fina quando bem ampliado, pra acertar o pixel certo
    if (state.scale > 8) {
      const v = visibleRect();
      ctx.save();
      ctx.globalAlpha = Math.min(0.22, (state.scale - 8) / 50);
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1 / state.scale / dpr;
      ctx.beginPath();
      for (let gx = Math.ceil(v.x0); gx <= Math.floor(v.x1); gx++) { ctx.moveTo(gx, v.y0); ctx.lineTo(gx, v.y1); }
      for (let gy = Math.ceil(v.y0); gy <= Math.floor(v.y1); gy++) { ctx.moveTo(v.x0, gy); ctx.lineTo(v.x1, gy); }
      ctx.stroke();
      ctx.restore();
    }

    // pops de pintura
    if (pops.length) {
      const now = performance.now();
      for (let i = pops.length - 1; i >= 0; i--) {
        const age = now - pops[i].t0;
        if (age >= POP_MS) { pops.splice(i, 1); continue; }
        const k = age / POP_MS;
        const r = 0.5 * (1 + k * 1.8);
        const { x, y } = pops[i];
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = Math.max(0.06, 2 / state.scale / dpr);
        ctx.strokeRect(x + 0.5 - r, y + 0.5 - r, r * 2, r * 2);
        ctx.restore();
      }
    }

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

    onRender?.(); // permite a camadas externas (cursores) reposicionarem por cima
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
    addPop(x, y);
    requestRender();
  }

  // template: array de índices da paleta (mesmo tamanho do canvas) ou null
  function setTemplate(data) {
    if (!data) {
      templateCanvas = null;
      requestRender();
      return;
    }
    const t = document.createElement('canvas');
    t.width = width;
    t.height = height;
    const tctx = t.getContext('2d');
    const img = tctx.createImageData(width, height);
    for (let i = 0; i < data.length; i++) {
      if (data[i] === 255) continue; // 255 = transparente (fora da imagem)
      const rgb = rgbCache[data[i]] ?? rgbCache[0];
      const o = i * 4;
      img.data[o] = rgb[0];
      img.data[o + 1] = rgb[1];
      img.data[o + 2] = rgb[2];
      img.data[o + 3] = 255;
    }
    tctx.putImageData(img, 0, 0);
    templateCanvas = t;
    requestRender();
  }

  function setTemplateOpacity(a) {
    templateOpacity = a;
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
      if (cell) (e.altKey ? onEyedrop : onCellClick)?.(cell);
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
    setTemplate,
    setTemplateOpacity,
    hasTemplate: () => !!templateCanvas,
    getCell: (x, y) => cells[y * width + x],
    getHover: () => state.hover,
    getOffscreen: () => off,
    getViewport: () => {
      const v = visibleRect();
      return { x: v.x0, y: v.y0, w: v.x1 - v.x0, h: v.y1 - v.y0 };
    },
    centerOn: (wx, wy) => {
      state.ox = canvas.width / dpr / 2 - wx * state.scale;
      state.oy = canvas.height / dpr / 2 - wy * state.scale;
      requestRender();
    },
    screenToCell,
    cellToScreen,
    requestRender,
  };
}
