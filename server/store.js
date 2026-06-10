import {
  mkdirSync,
  appendFileSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  createCanvas,
  setPixel,
  inBounds,
  isValidColor,
  encodeSnapshot,
  decodeSnapshot,
} from './canvas.js';

export function createStore(dir, { width = 256, height = 256 } = {}) {
  mkdirSync(dir, { recursive: true });
  return {
    dir,
    logPath: join(dir, 'pixels.jsonl'),
    snapPath: join(dir, 'snapshot.bin'),
    width,
    height,
  };
}

export function appendPixel(store, entry) {
  appendFileSync(store.logPath, JSON.stringify(entry) + '\n');
}

export function readHistory(store) {
  if (!existsSync(store.logPath)) return [];
  const out = [];
  for (const line of readFileSync(store.logPath, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // linha corrompida (ex.: crash no meio do append) — ignora
    }
  }
  return out;
}

// Snapshot em disco: uint32 LE com nº de entradas do log já incluídas + snapshot do canvas
export function saveSnapshot(store, canvas, entryCount) {
  const snap = encodeSnapshot(canvas);
  const buf = new Uint8Array(4 + snap.length);
  new DataView(buf.buffer).setUint32(0, entryCount, true);
  buf.set(snap, 4);
  writeFileSync(store.snapPath, buf);
}

export function loadState(store) {
  const entries = readHistory(store);
  let canvas = createCanvas(store.width, store.height);
  let startIndex = 0;

  if (existsSync(store.snapPath)) {
    try {
      const raw = readFileSync(store.snapPath);
      const count = new DataView(raw.buffer, raw.byteOffset, raw.byteLength).getUint32(0, true);
      const decoded = decodeSnapshot(
        new Uint8Array(raw.buffer, raw.byteOffset + 4, raw.byteLength - 4),
      );
      if (decoded.width === store.width && decoded.height === store.height && count <= entries.length) {
        canvas = decoded;
        startIndex = count;
      }
    } catch {
      // snapshot corrompido — cai no replay completo do log
    }
  }

  for (let i = startIndex; i < entries.length; i++) {
    const e = entries[i];
    setPixel(canvas, e.x, e.y, e.color);
  }

  const meta = new Map();
  for (const e of entries) {
    if (inBounds(canvas, e.x, e.y) && isValidColor(e.color)) {
      meta.set(`${e.x},${e.y}`, { user: e.user, nick: e.nick, ts: e.ts });
    }
  }

  return { canvas, meta, entryCount: entries.length };
}
