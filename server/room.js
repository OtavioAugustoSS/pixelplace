// Uma "sala" é um canvas colaborativo independente: tem seus próprios pixels,
// cooldown, autoria (meta), histórico, clientes conectados e template opcional.
// Segue o estilo do resto do código (fábricas que retornam objetos de estado).
import { createCanvas } from './canvas.js';
import { createCooldown } from './cooldown.js';
import { createStore, loadState, readHistory, repairLog, loadTemplate } from './store.js';

const DEFAULT_COOLDOWN_MS = 1500;

export function createRoom({ id, name, width, height, bg = 0, dir, createdAt = Date.now() }, { cooldownMs = DEFAULT_COOLDOWN_MS } = {}) {
  return {
    id,
    name,
    width,
    height,
    bg,
    dir,
    createdAt,
    store: createStore(dir, { width, height }),
    canvas: createCanvas(width, height, bg),
    cooldown: createCooldown(cooldownMs),
    meta: new Map(), // "x,y" -> { user, nick, ts }
    history: [], // entradas em memória (timelapse / /api/history)
    clients: new Set(), // websockets conectados a esta sala
    template: null, // Uint8Array de índices da paleta, opcional
    entryCount: 0,
    snapshotCount: 0,
  };
}

// createRoom + reidrata o estado persistido (snapshot + replay do log).
export function loadRoom(spec, opts = {}) {
  const room = createRoom(spec, opts);
  repairLog(room.store); // sana linha parcial deixada por um crash
  const loaded = loadState(room.store, { fill: room.bg });
  room.canvas = loaded.canvas;
  room.meta = loaded.meta;
  room.entryCount = loaded.entryCount;
  room.snapshotCount = loaded.entryCount;
  room.history = readHistory(room.store);
  room.template = loadTemplate(room.store);
  return room;
}

// Lista dos jogadores conectados (nick + cor) para o painel de online.
export function playerList(room) {
  return [...room.clients].map((ws) => ({
    userId: ws.userId,
    nick: ws.nick,
    color: ws.color,
  }));
}

// Envia um objeto JSON a todos os clientes abertos da sala.
export function broadcastToRoom(room, obj, WebSocket) {
  const msg = JSON.stringify(obj);
  for (const client of room.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(msg);
  }
}
