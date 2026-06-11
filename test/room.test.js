import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRoom, playerList } from '../server/room.js';

function tmp() {
  return mkdtempSync(join(tmpdir(), 'pp-room-'));
}

test('createRoom monta o estado da sala com canvas do tamanho e fundo certos', () => {
  const dir = tmp();
  try {
    const r = createRoom({ id: 'x', name: 'X', width: 8, height: 4, bg: 5, dir }, { cooldownMs: 1500 });
    assert.equal(r.id, 'x');
    assert.equal(r.name, 'X');
    assert.equal(r.width, 8);
    assert.equal(r.height, 4);
    assert.equal(r.bg, 5);
    assert.equal(r.canvas.data.length, 32);
    assert.ok(r.canvas.data.every((v) => v === 5)); // preenchido com a cor de fundo
    assert.equal(r.cooldown.ms, 1500);
    assert.ok(r.clients instanceof Set);
    assert.equal(r.clients.size, 0);
    assert.equal(r.template, null);
    assert.equal(r.entryCount, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createRoom usa fundo branco (0) e cooldown 1500 por padrão', () => {
  const dir = tmp();
  try {
    const r = createRoom({ id: 'y', name: 'Y', width: 4, height: 4, dir }, {});
    assert.ok(r.canvas.data.every((v) => v === 0));
    assert.equal(r.cooldown.ms, 1500);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('playerList reflete nick e cor dos clientes conectados', () => {
  const dir = tmp();
  try {
    const r = createRoom({ id: 'x', name: 'X', width: 4, height: 4, dir }, {});
    r.clients.add({ userId: 'a', nick: 'Alice', color: 5 });
    r.clients.add({ userId: 'b', nick: 'Bob', color: 10 });
    const list = playerList(r);
    assert.equal(list.length, 2);
    assert.deepEqual(
      list.find((p) => p.userId === 'a'),
      { userId: 'a', nick: 'Alice', color: 5 },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
