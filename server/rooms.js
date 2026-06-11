// Registro das salas: mantém o Map de salas vivas em memória e o índice em
// disco (data/rooms.json). Cada sala guarda seus dados em data/rooms/<id>/.
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { PALETTE } from './canvas.js';
import { loadRoom } from './room.js';
import { closeStore } from './store.js';

const INDEX_FILE = 'rooms.json';
const MIN_DIM = 64;
const MAX_DIM = 1000;
const MAX_NAME = 24;

export function indexPath(dataDir) {
  return join(dataDir, INDEX_FILE);
}

function roomDir(dataDir, id) {
  return join(dataDir, 'rooms', id);
}

// Transforma um nome livre em um id seguro p/ URL e sistema de arquivos.
export function slugify(name) {
  const slug = String(name ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^ -~]/g, '') // remove acentos e qualquer não-ASCII (após o NFD)
    .replace(/[^a-z0-9]+/g, '-') // não-alfanumérico -> hífen
    .replace(/^-+|-+$/g, '') // tira hífens das pontas
    .slice(0, MAX_NAME);
  return slug || 'sala'; // fallback quando não sobra nada
}

// Retorna mensagem de erro (string) se inválido, ou null se ok.
export function validateRoomSpec({ name, width, height, bg = 0 }) {
  if (!name || !String(name).trim()) return 'nome obrigatório';
  if (String(name).trim().length > MAX_NAME) return `nome muito longo (máx ${MAX_NAME})`;
  for (const [k, v] of [['width', width], ['height', height]]) {
    if (!Number.isInteger(v) || v < MIN_DIM || v > MAX_DIM) {
      return `tamanho (${k}) inválido: use entre ${MIN_DIM} e ${MAX_DIM}`;
    }
  }
  if (!Number.isInteger(bg) || bg < 0 || bg >= PALETTE.length) {
    return 'cor de fundo (bg) inválida';
  }
  return null;
}

function gen4() {
  return Math.random().toString(36).slice(2, 6);
}

function uniqueId(name, taken) {
  const base = slugify(name);
  let id = base;
  while (taken.has(id)) id = `${base}-${gen4()}`;
  return id;
}

function readIndex(dataDir) {
  const path = indexPath(dataDir);
  if (!existsSync(path)) return [];
  try {
    const arr = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return []; // índice corrompido -> recomeça
  }
}

export function persistIndex(dataDir, rooms) {
  const entries = [...rooms.values()].map((r) => ({
    id: r.id,
    name: r.name,
    width: r.width,
    height: r.height,
    bg: r.bg,
    createdAt: r.createdAt,
  }));
  writeFileSync(indexPath(dataDir), JSON.stringify(entries, null, 2));
}

// Carrega todas as salas do índice. Se não houver nenhuma, cria a "principal".
export function loadRooms(dataDir, opts = {}) {
  mkdirSync(dataDir, { recursive: true });
  const rooms = new Map();
  for (const e of readIndex(dataDir)) {
    const room = loadRoom({ ...e, dir: roomDir(dataDir, e.id) }, opts);
    rooms.set(room.id, room);
  }
  if (rooms.size === 0) {
    addRoom(dataDir, rooms, { name: 'principal', width: 512, height: 512, bg: 0 }, opts);
  }
  return rooms;
}

// Remove a sala: fecha o store, apaga a pasta de dados e atualiza o índice.
export function removeRoom(dataDir, rooms, id) {
  const room = rooms.get(id);
  if (!room) return false;
  closeStore(room.store); // libera o fd antes de apagar (necessário no Windows)
  rmSync(room.dir, { recursive: true, force: true });
  rooms.delete(id);
  persistIndex(dataDir, rooms);
  return true;
}

// Renomeia a sala (nome aparado) e persiste o índice. Retorna a sala ou null.
export function renameRoom(dataDir, rooms, id, name) {
  const room = rooms.get(id);
  if (!room) return null;
  room.name = String(name).trim().slice(0, MAX_NAME);
  persistIndex(dataDir, rooms);
  return room;
}

// Cria uma sala, registra no Map e persiste o índice. Retorna a sala.
export function addRoom(dataDir, rooms, { name, width = 512, height = 512, bg = 0 }, opts = {}) {
  const id = uniqueId(name, new Set(rooms.keys()));
  const dir = roomDir(dataDir, id);
  mkdirSync(dir, { recursive: true });
  const cleanName = String(name).trim().slice(0, MAX_NAME);
  const room = loadRoom({ id, name: cleanName, width, height, bg, dir }, opts);
  rooms.set(id, room);
  persistIndex(dataDir, rooms);
  return room;
}
