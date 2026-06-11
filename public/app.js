import { createView } from './canvas-view.js';
import * as ui from './ui.js';
import { openTimelapse } from './timelapse.js';
import { initLobby } from './lobby.js';
import { createCursors } from './cursors.js';
import { renderPlayers } from './players.js';
import { initTemplate, refreshTemplate } from './template.js';
import { createMinimap } from './minimap.js';
import { setupDaltonSelect } from './dalton.js';

const ROOM_ID = new URLSearchParams(location.search).get('room');

let ws = null;
let view = null;
let cursors = null;
let minimap = null;
let selectColor = null;
let config = null;
let myUserId = null;
let selectedColor = 5;
let pendingSnapshot = null;
let hoverTimer = null;
let lastHoverPos = null;
let lastCursorTs = 0;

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

// atalhos de teclado: 1–9 e 0 selecionam as 10 primeiras cores; 'i' = conta-gotas
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || !selectColor) return;
  if (e.key >= '0' && e.key <= '9') {
    selectColor(e.key === '0' ? 9 : Number(e.key) - 1);
  } else if (e.key === 'i' || e.key === 'I') {
    eyedrop(view?.getHover());
  }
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
  myUserId = msg.userId;
  document.getElementById('current-room').textContent = msg.roomName ? `# ${msg.roomName}` : '';
  send({ type: 'join', nick: myNick });
  if (!paletteBuilt) {
    paletteBuilt = true;
    selectColor = ui.initPalette(msg.palette, (c) => { selectedColor = c; send({ type: 'setcolor', color: c }); });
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
      onEyedrop: eyedrop,
      onRender: () => { cursors?.reposition(); minimap?.update(); },
    });
    cursors = createCursors(document.getElementById('stage'), msg.palette, () => view);
    minimap = createMinimap(document.getElementById('stage'), view);
    initTemplate(msg, view);
    window.__pixelplace.view = view;
  }
  refreshTemplate(msg, view, msg.hasTemplate);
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

// conta-gotas: seleciona a cor da célula indicada (Alt+clique ou tecla 'i')
function eyedrop(cell) {
  if (!cell || !selectColor) return;
  const c = view?.getCell(cell.x, cell.y);
  if (c != null) selectColor(c);
}

function handleHover(cell, clientX, clientY) {
  ui.setCoords(cell);
  sendCursor(cell);
  clearTimeout(hoverTimer);
  ui.hideTooltip();
  if (!cell) {
    lastHoverPos = null; // sem isto, um 'who' em trânsito reabriria um tooltip órfão
    return;
  }
  lastHoverPos = { clientX, clientY, cell };
  hoverTimer = setTimeout(() => send({ type: 'who', x: cell.x, y: cell.y }), 350);
}

// envia a posição do cursor pra sala (throttle ~50ms; a saída é imediata)
function sendCursor(cell) {
  if (!cell) { send({ type: 'cursor', x: null, y: null }); return; }
  const now = performance.now();
  if (now - lastCursorTs < 50) return;
  lastCursorTs = now;
  send({ type: 'cursor', x: cell.x, y: cell.y });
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
    case 'players': renderPlayers(msg.list, config.palette, myUserId); break;
    case 'cursor': cursors?.update(msg.userId, msg.nick, msg.color, msg.x, msg.y); break;
    case 'cursor-leave': cursors?.remove(msg.userId); break;
    case 'template': refreshTemplate(config, view, msg.has); break;
    case 'room-renamed':
      config.roomName = msg.name;
      document.getElementById('current-room').textContent = `# ${msg.name}`;
      break;
    case 'room-deleted':
      ui.showToast('esta sala foi excluída — voltando ao lobby');
      setTimeout(() => { location.href = '/'; }, 900);
      break;
    case 'ack': ui.showCooldown(msg.cooldownMs); break;
    case 'cooldown':
      ui.showCooldown(msg.remainingMs);
      ui.showToast(`calma! faltam ${(msg.remainingMs / 1000).toFixed(1)}s`);
      break;
    case 'who': onWho(msg); break;
    case 'error':
      if (msg.message === 'sala inexistente') { location.href = '/'; return; }
      ui.showToast(msg.message);
      break;
  }
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/?room=${encodeURIComponent(ROOM_ID)}`);
  ws.binaryType = 'arraybuffer';
  ws.onmessage = handleMessage;
  ws.onclose = () => {
    ui.setConnected(false);
    cursors?.clear();
    delete document.body.dataset.ready;
    setTimeout(connect, 1500);
  };
}

// Instrumentação para testes e2e (Playwright)
window.__pixelplace = {
  get ready() { return document.body.dataset.ready === '1'; },
  getCell: (x, y) => view?.getCell(x, y),
  cellToScreen: (x, y) => view?.cellToScreen(x, y),
  getTemplateActive: () => view?.hasTemplate?.() ?? false,
  get config() { return config; },
};

// Roteamento: sem ?room= mostra o lobby; com ?room= entra no jogo daquela sala.
if (!ROOM_ID) {
  initLobby();
} else {
  document.getElementById('game').hidden = false;
  setupDaltonSelect(document.getElementById('dalton-mode'), document.getElementById('game'));
  connect();
}
