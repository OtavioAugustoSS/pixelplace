import {
  mkdirSync,
  appendFileSync,
  readFileSync,
  writeFileSync,
  renameSync,
  openSync,
  writeSync,
  closeSync,
  fstatSync,
  ftruncateSync,
  existsSync,
  statSync,
  unlinkSync,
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

export function createStore(dir, { width = 512, height = 512 } = {}) {
  mkdirSync(dir, { recursive: true });
  return {
    dir,
    logPath: join(dir, 'pixels.jsonl'),
    snapPath: join(dir, 'snapshot.bin'),
    width,
    height,
    fd: null,
  };
}

// Repara uma linha parcial deixada por um crash no meio de um append:
// se o log não termina em '\n', trunca até o último '\n' (descartando a cauda
// incompleta) para que o próximo append não se funda com ela. Retorna true se reparou.
export function repairLog(store) {
  if (!existsSync(store.logPath)) return false;
  const size = statSync(store.logPath).size;
  if (size === 0) return false;
  const buf = readFileSync(store.logPath);
  if (buf[buf.length - 1] === 0x0a) return false; // já termina em '\n'
  const lastNl = buf.lastIndexOf(0x0a);
  const fd = openSync(store.logPath, 'r+');
  try {
    ftruncateSync(fd, lastNl + 1); // mantém tudo até e incluindo o último '\n'
  } finally {
    closeSync(fd);
  }
  store.fd = null; // força reabertura do fd de append na próxima escrita
  return true;
}

function ensureFd(store) {
  if (store.fd == null) store.fd = openSync(store.logPath, 'a');
  return store.fd;
}

export function appendPixel(store, entry) {
  // fd persistente evita open/write/close por pixel (caro no NTFS)
  writeSync(ensureFd(store), JSON.stringify(entry) + '\n');
}

export function closeStore(store) {
  if (store.fd != null) {
    closeSync(store.fd);
    store.fd = null;
  }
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
  // write atômico: grava no .tmp e renomeia por cima — um crash no meio
  // nunca destrói o snapshot bom anterior (rename é atômico no mesmo FS)
  const tmp = store.snapPath + '.tmp';
  writeFileSync(tmp, buf);
  renameSync(tmp, store.snapPath);
}

// Template (imagem de referência da sala): array de índices da paleta, mesmo
// tamanho do canvas. Guardado em template.bin no diretório da sala.
function templatePath(store) {
  return join(store.dir, 'template.bin');
}

export function saveTemplate(store, data) {
  writeFileSync(templatePath(store), Buffer.from(data));
}

export function loadTemplate(store) {
  const p = templatePath(store);
  return existsSync(p) ? new Uint8Array(readFileSync(p)) : null;
}

export function clearTemplate(store) {
  const p = templatePath(store);
  if (existsSync(p)) unlinkSync(p);
}

export function loadState(store, { fill = 0 } = {}) {
  const entries = readHistory(store);
  let canvas = createCanvas(store.width, store.height, fill);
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
