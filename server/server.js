import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { PALETTE, inBounds, isValidColor, setPixel, encodeSnapshot } from './canvas.js';
import { createCooldown, tryAcquire, prune } from './cooldown.js';
import { createStore, appendPixel, loadState, saveSnapshot, readHistory, repairLog, closeStore } from './store.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT ?? 3000);
const COOLDOWN_MS = Number(process.env.COOLDOWN_MS ?? 3000);
const WIDTH = Number(process.env.CANVAS_W ?? 256);
const HEIGHT = Number(process.env.CANVAS_H ?? 256);
const DATA_DIR = process.env.DATA_DIR ?? join(__dirname, '..', 'data');
const SNAPSHOT_INTERVAL_MS = 60_000;

const store = createStore(DATA_DIR, { width: WIDTH, height: HEIGHT });
repairLog(store); // sana linha parcial deixada por um crash antes de qualquer append
const loaded = loadState(store);
const canvas = loaded.canvas;
const meta = loaded.meta;
let entryCount = loaded.entryCount;
let snapshotCount = entryCount;
// histórico em memória (alimenta /api/history e o timelapse) — evita reler+parsear
// o log inteiro de forma síncrona a cada request, que bloquearia o event loop
const history = readHistory(store);
const cooldown = createCooldown(COOLDOWN_MS);

const app = express();
app.use(express.static(join(__dirname, '..', 'public')));
app.get('/api/config', (_req, res) => {
  res.json({ width: WIDTH, height: HEIGHT, palette: PALETTE, cooldownMs: COOLDOWN_MS });
});
app.get('/api/history', (_req, res) => {
  res.json(history);
});

const server = createServer(app);
// maxPayload baixo: mensagens legítimas têm poucas dezenas de bytes;
// frames gigantes só serviriam para DoS de memória
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });
// erro a nível de servidor não pode derrubar o processo
wss.on('error', (err) => console.error('wss error:', err.message));

function broadcast(obj) {
  const msg = JSON.stringify(obj);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(msg);
  }
}

wss.on('connection', (ws) => {
  ws.userId = randomUUID().slice(0, 8);
  ws.nick = 'anônimo';
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  // CRÍTICO: sem este handler, um frame malformado (UTF-8 inválido, RSV setado,
  // close frame inválido) emitiria 'error' sem listener e mataria o processo inteiro
  ws.on('error', (err) => console.error('ws error:', err.message));

  ws.send(encodeSnapshot(canvas), { binary: true });
  ws.send(JSON.stringify({
    type: 'hello',
    userId: ws.userId,
    cooldownMs: COOLDOWN_MS,
    palette: PALETTE,
    width: WIDTH,
    height: HEIGHT,
  }));
  broadcast({ type: 'online', count: wss.clients.size });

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
      return;
    }

    if (msg.type === 'who') {
      const info = meta.get(`${msg.x},${msg.y}`) ?? null;
      ws.send(JSON.stringify({ type: 'who', x: msg.x, y: msg.y, info }));
      return;
    }

    if (msg.type === 'paint') {
      const { x, y, color } = msg;
      if (!inBounds(canvas, x, y) || !isValidColor(color)) {
        ws.send(JSON.stringify({ type: 'error', message: 'pixel inválido' }));
        return;
      }
      const verdict = tryAcquire(cooldown, ws.userId, Date.now());
      if (!verdict.ok) {
        ws.send(JSON.stringify({ type: 'cooldown', remainingMs: verdict.remainingMs }));
        return;
      }
      const ts = Date.now();
      const entry = { x, y, color, user: ws.userId, nick: ws.nick, ts };
      setPixel(canvas, x, y, color);
      meta.set(`${x},${y}`, { user: ws.userId, nick: ws.nick, ts });
      appendPixel(store, entry);
      history.push(entry);
      entryCount++;
      broadcast({ type: 'pixel', x, y, color, user: ws.userId, nick: ws.nick, ts });
      ws.send(JSON.stringify({ type: 'ack', cooldownMs: COOLDOWN_MS }));
    }
  });

  ws.on('close', () => {
    broadcast({ type: 'online', count: wss.clients.size });
  });
});

// Mata conexões mortas (sem pong) e limpa cooldowns expirados
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
  prune(cooldown, Date.now());
}, 30_000);

const snapshotTimer = setInterval(() => {
  if (entryCount > snapshotCount) {
    saveSnapshot(store, canvas, entryCount);
    snapshotCount = entryCount;
  }
}, SNAPSHOT_INTERVAL_MS);

function shutdown() {
  clearInterval(heartbeat);
  clearInterval(snapshotTimer);
  if (entryCount > snapshotCount) saveSnapshot(store, canvas, entryCount);
  closeStore(store);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, () => {
  console.log(`pixelplace ouvindo em http://localhost:${PORT} (canvas ${WIDTH}x${HEIGHT}, cooldown ${COOLDOWN_MS}ms)`);
});
