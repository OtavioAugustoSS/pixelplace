import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { PALETTE, inBounds, isValidColor, setPixel, encodeSnapshot } from './canvas.js';
import { tryAcquire, prune } from './cooldown.js';
import { appendPixel, saveSnapshot, closeStore, saveTemplate, clearTemplate } from './store.js';
import { playerList } from './room.js';
import { loadRooms, addRoom, removeRoom, renameRoom, persistIndex, validateRoomSpec } from './rooms.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT ?? 3000);
const COOLDOWN_MS = Number(process.env.COOLDOWN_MS ?? 500);
const DATA_DIR = process.env.DATA_DIR ?? join(__dirname, '..', 'data');
const SNAPSHOT_INTERVAL_MS = 60_000;
const DEFAULT_COLOR = 5; // vermelho — bate com o default da paleta no front

// Todas as salas vivas (Map id -> room). Cria a "principal" no primeiro boot.
const rooms = loadRooms(DATA_DIR, { cooldownMs: COOLDOWN_MS });

const app = express();
app.use(express.json());
app.use(express.static(join(__dirname, '..', 'public')));

// paleta/cooldown são globais; dimensões vêm por sala (no hello)
app.get('/api/config', (_req, res) => {
  res.json({ palette: PALETTE, cooldownMs: COOLDOWN_MS });
});

// lobby: lista de salas com contagem de online ao vivo
app.get('/api/rooms', (_req, res) => {
  res.json(
    [...rooms.values()].map((r) => ({
      id: r.id,
      name: r.name,
      width: r.width,
      height: r.height,
      bg: r.bg,
      online: r.clients.size,
      pixels: r.entryCount,
    })),
  );
});

// criação de sala por qualquer jogador
app.post('/api/rooms', (req, res) => {
  const spec = {
    name: req.body?.name,
    width: Number(req.body?.width) || 512,
    height: Number(req.body?.height) || 512,
    bg: Number(req.body?.bg) || 0,
  };
  const err = validateRoomSpec(spec);
  if (err) {
    res.status(400).json({ error: err });
    return;
  }
  const room = addRoom(DATA_DIR, rooms, spec, { cooldownMs: COOLDOWN_MS });
  res.status(201).json({ id: room.id, name: room.name });
});

// renomear sala (qualquer um pode — app sem login)
app.patch('/api/rooms/:id', (req, res) => {
  const name = req.body?.name;
  if (!name || !String(name).trim()) {
    res.status(400).json({ error: 'nome obrigatório' });
    return;
  }
  if (String(name).trim().length > 24) {
    res.status(400).json({ error: 'nome muito longo (máx 24)' });
    return;
  }
  const room = renameRoom(DATA_DIR, rooms, req.params.id, name);
  if (!room) {
    res.status(404).json({ error: 'sala inexistente' });
    return;
  }
  broadcast(room, { type: 'room-renamed', name: room.name });
  res.json({ ok: true, name: room.name });
});

// excluir sala (qualquer um pode) — desconecta quem estiver nela
app.delete('/api/rooms/:id', (req, res) => {
  const room = rooms.get(req.params.id);
  if (!room) {
    res.status(404).json({ error: 'sala inexistente' });
    return;
  }
  broadcast(room, { type: 'room-deleted' });
  for (const ws of room.clients) {
    try { ws.close(); } catch { /* ignora */ }
  }
  removeRoom(DATA_DIR, rooms, req.params.id);
  res.json({ ok: true });
});

app.get('/api/history', (req, res) => {
  const room = rooms.get(req.query.room);
  res.json(room ? room.history : []);
});

// Template compartilhado da sala (array de índices da paleta, tamanho do canvas).
// Sobe por HTTP (corpo binário) porque pode passar do maxPayload do WebSocket.
app.post('/api/rooms/:id/template', express.raw({ type: '*/*', limit: '8mb' }), (req, res) => {
  const room = rooms.get(req.params.id);
  if (!room) {
    res.status(404).json({ error: 'sala inexistente' });
    return;
  }
  const expected = room.width * room.height;
  if (!req.body || req.body.length !== expected) {
    res.status(400).json({ error: `template deve ter ${expected} bytes` });
    return;
  }
  room.template = new Uint8Array(req.body);
  saveTemplate(room.store, room.template);
  broadcast(room, { type: 'template', has: true });
  res.json({ ok: true });
});

app.post('/api/rooms/:id/template/clear', (req, res) => {
  const room = rooms.get(req.params.id);
  if (!room) {
    res.status(404).json({ error: 'sala inexistente' });
    return;
  }
  room.template = null;
  clearTemplate(room.store);
  broadcast(room, { type: 'template', has: false });
  res.json({ ok: true });
});

app.get('/api/rooms/:id/template', (req, res) => {
  const room = rooms.get(req.params.id);
  if (!room || !room.template) {
    res.status(404).end();
    return;
  }
  res.set('content-type', 'application/octet-stream');
  res.send(Buffer.from(room.template));
});

const server = createServer(app);
// maxPayload baixo: mensagens legítimas têm poucas dezenas de bytes;
// frames gigantes só serviriam para DoS de memória (template vai por HTTP, não WS)
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });
wss.on('error', (err) => console.error('wss error:', err.message));

function broadcast(room, obj) {
  const msg = JSON.stringify(obj);
  for (const client of room.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(msg);
  }
}

function broadcastPresence(room) {
  broadcast(room, { type: 'online', count: room.clients.size });
  broadcast(room, { type: 'players', list: playerList(room) });
}

wss.on('connection', (ws, req) => {
  // a sala vem na query da URL do upgrade: ws://host/?room=<id>
  const roomId = new URL(req.url, 'http://localhost').searchParams.get('room');
  const room = rooms.get(roomId);
  if (!room) {
    ws.send(JSON.stringify({ type: 'error', message: 'sala inexistente' }));
    ws.close();
    return;
  }

  ws.userId = randomUUID().slice(0, 8);
  ws.nick = 'anônimo';
  ws.color = DEFAULT_COLOR;
  ws.room = room;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  // CRÍTICO: sem este handler, um frame malformado mataria o processo inteiro
  ws.on('error', (err) => console.error('ws error:', err.message));

  room.clients.add(ws);

  ws.send(encodeSnapshot(room.canvas), { binary: true });
  ws.send(JSON.stringify({
    type: 'hello',
    userId: ws.userId,
    cooldownMs: COOLDOWN_MS,
    palette: PALETTE,
    width: room.width,
    height: room.height,
    bg: room.bg,
    roomId: room.id,
    roomName: room.name,
    hasTemplate: !!room.template,
  }));
  broadcastPresence(room);

  ws.on('message', (raw, isBinary) => {
    if (isBinary) return;
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'join') {
      ws.nick = String(msg.nick ?? '').trim().slice(0, 24) || 'anônimo';
      broadcast(room, { type: 'players', list: playerList(room) });
      return;
    }

    if (msg.type === 'setcolor') {
      if (isValidColor(msg.color)) {
        ws.color = msg.color;
        broadcast(room, { type: 'players', list: playerList(room) });
      }
      return;
    }

    if (msg.type === 'who') {
      const info = room.meta.get(`${msg.x},${msg.y}`) ?? null;
      ws.send(JSON.stringify({ type: 'who', x: msg.x, y: msg.y, info }));
      return;
    }

    if (msg.type === 'cursor') {
      // relay leve da posição do cursor para a sala (não persiste); x/y null = saiu
      const out = JSON.stringify({
        type: 'cursor', userId: ws.userId, nick: ws.nick, color: ws.color, x: msg.x, y: msg.y,
      });
      for (const client of room.clients) {
        if (client !== ws && client.readyState === WebSocket.OPEN) client.send(out);
      }
      return;
    }

    if (msg.type === 'paint') {
      const { x, y, color } = msg;
      if (!inBounds(room.canvas, x, y) || !isValidColor(color)) {
        ws.send(JSON.stringify({ type: 'error', message: 'pixel inválido' }));
        return;
      }
      const verdict = tryAcquire(room.cooldown, ws.userId, Date.now());
      if (!verdict.ok) {
        ws.send(JSON.stringify({ type: 'cooldown', remainingMs: verdict.remainingMs }));
        return;
      }
      const ts = Date.now();
      const entry = { x, y, color, user: ws.userId, nick: ws.nick, ts };
      setPixel(room.canvas, x, y, color);
      room.meta.set(`${x},${y}`, { user: ws.userId, nick: ws.nick, ts });
      appendPixel(room.store, entry);
      room.history.push(entry);
      room.entryCount++;
      broadcast(room, { type: 'pixel', x, y, color, user: ws.userId, nick: ws.nick, ts });
      ws.send(JSON.stringify({ type: 'ack', cooldownMs: COOLDOWN_MS }));
    }
  });

  ws.on('close', () => {
    room.clients.delete(ws);
    broadcast(room, { type: 'cursor-leave', userId: ws.userId });
    broadcastPresence(room);
  });
});

// Mata conexões mortas (sem pong) e limpa cooldowns expirados de todas as salas
const heartbeat = setInterval(() => {
  for (const room of rooms.values()) {
    for (const ws of room.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
    prune(room.cooldown, Date.now());
  }
}, 30_000);

const snapshotTimer = setInterval(() => {
  for (const room of rooms.values()) {
    if (room.entryCount > room.snapshotCount) {
      saveSnapshot(room.store, room.canvas, room.entryCount);
      room.snapshotCount = room.entryCount;
    }
  }
}, SNAPSHOT_INTERVAL_MS);

function shutdown() {
  clearInterval(heartbeat);
  clearInterval(snapshotTimer);
  for (const room of rooms.values()) {
    if (room.entryCount > room.snapshotCount) saveSnapshot(room.store, room.canvas, room.entryCount);
    closeStore(room.store);
  }
  persistIndex(DATA_DIR, rooms);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, () => {
  console.log(`pixelplace ouvindo em http://localhost:${PORT} (${rooms.size} sala(s), cooldown ${COOLDOWN_MS}ms)`);
});
