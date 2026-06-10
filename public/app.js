import { createView } from './canvas-view.js';
import * as ui from './ui.js';
import { openTimelapse } from './timelapse.js';

let ws = null;
let view = null;
let config = null;
let selectedColor = 5;
let pendingSnapshot = null;
let hoverTimer = null;
let lastHoverPos = null;

let myNick = sessionStorage.getItem('pp-nick') || `anon-${Math.random().toString(36).slice(2, 6)}`;
sessionStorage.setItem('pp-nick', myNick);

const nickInput = document.getElementById('nick');
nickInput.value = myNick;
nickInput.addEventListener('change', () => {
  myNick = nickInput.value.trim().slice(0, 24) || myNick;
  nickInput.value = myNick;
  sessionStorage.setItem('pp-nick', myNick);
  send({ type: 'join', nick: myNick });
});

document.getElementById('btn-timelapse').addEventListener('click', () => {
  if (config) openTimelapse(config);
});

function send(obj) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function decodeSnapshot(buf) {
  const dv = new DataView(buf);
  return {
    width: dv.getUint16(0, true),
    height: dv.getUint16(2, true),
    data: new Uint8Array(buf, 4),
  };
}

let paletteBuilt = false;

function onHello(msg) {
  config = msg;
  send({ type: 'join', nick: myNick });
  if (!paletteBuilt) {
    paletteBuilt = true;
    ui.initPalette(msg.palette, (c) => { selectedColor = c; });
  }
  // dimensões mudaram entre reconexões (servidor reiniciou com CANVAS_W/H diferente):
  // a view e a paleta antigas ficariam inconsistentes — um reload recupera tudo
  if (view && (view.width !== msg.width || view.height !== msg.height)) {
    location.reload();
    return;
  }
  if (!view) {
    view = createView({
      canvas: document.getElementById('board'),
      width: msg.width,
      height: msg.height,
      palette: msg.palette,
      onCellClick: handleCellClick,
      onHover: handleHover,
    });
    window.__pixelplace.view = view;
  }
  if (pendingSnapshot) {
    applySnapshot(pendingSnapshot);
    pendingSnapshot = null;
  }
  ui.setConnected(true);
  document.body.dataset.ready = '1';
}

function handleCellClick(cell) {
  if (ui.isCoolingDown()) {
    ui.showToast('aguarde o cooldown para pintar de novo');
    return;
  }
  send({ type: 'paint', x: cell.x, y: cell.y, color: selectedColor });
}

function handleHover(cell, clientX, clientY) {
  ui.setCoords(cell);
  clearTimeout(hoverTimer);
  ui.hideTooltip();
  if (!cell) {
    lastHoverPos = null; // sem isto, um 'who' em trânsito reabriria um tooltip órfão
    return;
  }
  lastHoverPos = { clientX, clientY, cell };
  hoverTimer = setTimeout(() => send({ type: 'who', x: cell.x, y: cell.y }), 350);
}

function onWho(msg) {
  if (!lastHoverPos || lastHoverPos.cell.x !== msg.x || lastHoverPos.cell.y !== msg.y) return;
  const pos = `(${msg.x}, ${msg.y})`;
  const html = msg.info
    ? `${pos} · <span class="who">${escapeHtml(msg.info.nick)}</span> <span class="when">${ui.timeAgo(msg.info.ts)}</span>`
    : `${pos} · <span class="when">pixel virgem</span>`;
  ui.showTooltip(lastHoverPos.clientX, lastHoverPos.clientY, html);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function applySnapshot(snap) {
  // só aplica se a view casa com as dimensões do snapshot; se não, espera o
  // hello recriar a view (e fica como pendingSnapshot)
  if (view && view.width === snap.width && view.height === snap.height) {
    view.setAll(snap.data);
    return true;
  }
  return false;
}

function handleMessage(ev) {
  if (ev.data instanceof ArrayBuffer) {
    const snap = decodeSnapshot(ev.data);
    if (!applySnapshot(snap)) pendingSnapshot = snap;
    return;
  }
  let msg;
  try { msg = JSON.parse(ev.data); } catch { return; }
  switch (msg.type) {
    case 'hello': onHello(msg); break;
    case 'pixel': view?.setCell(msg.x, msg.y, msg.color); break;
    case 'online': ui.setOnline(msg.count); break;
    case 'ack': ui.showCooldown(msg.cooldownMs); break;
    case 'cooldown':
      ui.showCooldown(msg.remainingMs);
      ui.showToast(`calma! faltam ${(msg.remainingMs / 1000).toFixed(1)}s`);
      break;
    case 'who': onWho(msg); break;
    case 'error': ui.showToast(msg.message); break;
  }
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);
  ws.binaryType = 'arraybuffer';
  ws.onmessage = handleMessage;
  ws.onclose = () => {
    ui.setConnected(false);
    delete document.body.dataset.ready;
    setTimeout(connect, 1500);
  };
}

// Instrumentação para testes e2e (Playwright)
window.__pixelplace = {
  get ready() { return document.body.dataset.ready === '1'; },
  getCell: (x, y) => view?.getCell(x, y),
  cellToScreen: (x, y) => view?.cellToScreen(x, y),
  get config() { return config; },
};

connect();
