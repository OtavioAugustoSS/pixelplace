import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { slugify, validateRoomSpec, loadRooms, addRoom, removeRoom, renameRoom, indexPath } from '../server/rooms.js';

function tmp() {
  return mkdtempSync(join(tmpdir(), 'pp-rooms-'));
}
const OPTS = { cooldownMs: 1500 };

test('slugify normaliza o nome em um id seguro', () => {
  assert.equal(slugify('Sala do Zé!'), 'sala-do-ze');
  assert.equal(slugify('  Pixel WAR  '), 'pixel-war');
  assert.equal(slugify('***'), 'sala'); // fallback quando não sobra nada
});

test('validateRoomSpec aceita válido e rejeita inválido', () => {
  assert.equal(validateRoomSpec({ name: 'Memes', width: 256, height: 256, bg: 0 }), null);
  assert.match(validateRoomSpec({ name: '', width: 256, height: 256 }), /nome/i);
  assert.match(validateRoomSpec({ name: 'X', width: 5000, height: 256 }), /tamanho|width|dimens/i);
  assert.match(validateRoomSpec({ name: 'X', width: 256, height: 256, bg: 999 }), /cor|fundo|bg/i);
});

test('loadRooms num dir vazio cria a sala padrão "principal" 512² e persiste o índice', () => {
  const dir = tmp();
  try {
    const rooms = loadRooms(dir, OPTS);
    assert.equal(rooms.size, 1);
    const principal = rooms.get('principal');
    assert.ok(principal);
    assert.equal(principal.width, 512);
    assert.equal(principal.height, 512);
    assert.ok(existsSync(indexPath(dir)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('addRoom cria a sala, persiste e um loadRooms novo relê do disco', () => {
  const dir = tmp();
  try {
    const rooms = loadRooms(dir, OPTS);
    const r = addRoom(dir, rooms, { name: 'Memes', width: 256, height: 256, bg: 3 }, OPTS);
    assert.equal(r.id, 'memes');
    assert.equal(rooms.size, 2);

    const rooms2 = loadRooms(dir, OPTS);
    assert.equal(rooms2.size, 2);
    const m = rooms2.get('memes');
    assert.equal(m.name, 'Memes');
    assert.equal(m.width, 256);
    assert.equal(m.bg, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('salas com o mesmo nome recebem ids distintos', () => {
  const dir = tmp();
  try {
    const rooms = loadRooms(dir, OPTS);
    const a = addRoom(dir, rooms, { name: 'Memes' }, OPTS);
    const b = addRoom(dir, rooms, { name: 'Memes' }, OPTS);
    assert.notEqual(a.id, b.id);
    assert.ok(a.id.startsWith('memes'));
    assert.ok(b.id.startsWith('memes'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('removeRoom apaga a sala do map, do disco e do índice', () => {
  const dir = tmp();
  try {
    const rooms = loadRooms(dir, OPTS);
    const r = addRoom(dir, rooms, { name: 'lixo', width: 8, height: 8 }, OPTS);
    assert.ok(existsSync(r.dir));
    assert.equal(removeRoom(dir, rooms, r.id), true);
    assert.equal(rooms.has(r.id), false);
    assert.equal(existsSync(r.dir), false);
    const rooms2 = loadRooms(dir, OPTS);
    assert.equal(rooms2.has(r.id), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('removeRoom em sala inexistente retorna false', () => {
  const dir = tmp();
  try {
    const rooms = loadRooms(dir, OPTS);
    assert.equal(removeRoom(dir, rooms, 'nao-existe'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('renameRoom muda o nome (aparado) e persiste', () => {
  const dir = tmp();
  try {
    const rooms = loadRooms(dir, OPTS);
    const r = addRoom(dir, rooms, { name: 'velho' }, OPTS);
    const renamed = renameRoom(dir, rooms, r.id, '  Novo Nome  ');
    assert.equal(renamed.name, 'Novo Nome');
    const rooms2 = loadRooms(dir, OPTS);
    assert.equal(rooms2.get(r.id).name, 'Novo Nome');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stores e canvases de salas diferentes são isolados', () => {
  const dir = tmp();
  try {
    const rooms = loadRooms(dir, OPTS);
    const a = addRoom(dir, rooms, { name: 'A', width: 8, height: 8 }, OPTS);
    const b = addRoom(dir, rooms, { name: 'B', width: 8, height: 8 }, OPTS);
    assert.notEqual(a.store.dir, b.store.dir);
    assert.notEqual(a.canvas, b.canvas);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
