import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import {
  createStore,
  appendPixel,
  readHistory,
  loadState,
  saveSnapshot,
  repairLog,
  saveTemplate,
  loadTemplate,
  clearTemplate,
} from '../server/store.js';
import { getPixel } from '../server/canvas.js';

function tempStore(opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pixelplace-'));
  return createStore(dir, { width: 16, height: 16, ...opts });
}

test('appendPixel + readHistory faz round-trip preservando ordem', () => {
  const store = tempStore();
  const a = { x: 1, y: 2, color: 5, user: 'u1', nick: 'Alice', ts: 100 };
  const b = { x: 3, y: 4, color: 7, user: 'u2', nick: 'Bob', ts: 200 };
  appendPixel(store, a);
  appendPixel(store, b);
  assert.deepEqual(readHistory(store), [a, b]);
  rmSync(store.dir, { recursive: true, force: true });
});

test('saveTemplate/loadTemplate/clearTemplate persistem e removem o template', () => {
  const store = tempStore({ width: 4, height: 4 });
  assert.equal(loadTemplate(store), null);
  const data = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  saveTemplate(store, data);
  assert.deepEqual(loadTemplate(store), data);
  clearTemplate(store);
  assert.equal(loadTemplate(store), null);
  rmSync(store.dir, { recursive: true, force: true });
});

test('loadState em store vazio retorna canvas em branco e meta vazio', () => {
  const store = tempStore();
  const { canvas, meta, entryCount } = loadState(store);
  assert.equal(canvas.width, 16);
  assert.equal(canvas.height, 16);
  assert.ok(canvas.data.every((v) => v === 0));
  assert.equal(meta.size, 0);
  assert.equal(entryCount, 0);
  rmSync(store.dir, { recursive: true, force: true });
});

test('loadState reaplica o log: último pixel vence e meta guarda o último pintor', () => {
  const store = tempStore();
  appendPixel(store, { x: 5, y: 5, color: 3, user: 'u1', nick: 'Alice', ts: 100 });
  appendPixel(store, { x: 5, y: 5, color: 9, user: 'u2', nick: 'Bob', ts: 200 });
  appendPixel(store, { x: 0, y: 1, color: 14, user: 'u1', nick: 'Alice', ts: 300 });
  const { canvas, meta, entryCount } = loadState(store);
  assert.equal(getPixel(canvas, 5, 5), 9);
  assert.equal(getPixel(canvas, 0, 1), 14);
  assert.deepEqual(meta.get('5,5'), { user: 'u2', nick: 'Bob', ts: 200 });
  assert.deepEqual(meta.get('0,1'), { user: 'u1', nick: 'Alice', ts: 300 });
  assert.equal(entryCount, 3);
  rmSync(store.dir, { recursive: true, force: true });
});

test('readHistory ignora linhas corrompidas', () => {
  const store = tempStore();
  appendPixel(store, { x: 1, y: 1, color: 2, user: 'u1', nick: 'A', ts: 1 });
  appendFileSync(store.logPath, 'isto nao e json\n');
  appendPixel(store, { x: 2, y: 2, color: 3, user: 'u2', nick: 'B', ts: 2 });
  const history = readHistory(store);
  assert.equal(history.length, 2);
  assert.equal(history[1].x, 2);
  rmSync(store.dir, { recursive: true, force: true });
});

test('loadState ignora entradas inválidas no log (fora dos limites / cor inválida)', () => {
  const store = tempStore();
  appendPixel(store, { x: 999, y: 0, color: 2, user: 'u1', nick: 'A', ts: 1 });
  appendPixel(store, { x: 0, y: 0, color: 99, user: 'u1', nick: 'A', ts: 2 });
  appendPixel(store, { x: 1, y: 1, color: 4, user: 'u1', nick: 'A', ts: 3 });
  const { canvas, meta } = loadState(store);
  assert.equal(getPixel(canvas, 1, 1), 4);
  assert.equal(meta.size, 1);
  rmSync(store.dir, { recursive: true, force: true });
});

test('repairLog trunca linha parcial no fim (sem newline) preservando as completas', () => {
  const store = tempStore();
  appendPixel(store, { x: 1, y: 1, color: 2, user: 'u1', nick: 'A', ts: 1 });
  appendPixel(store, { x: 2, y: 2, color: 3, user: 'u1', nick: 'A', ts: 2 });
  // simula crash no meio de um append: cauda parcial sem '\n'
  appendFileSync(store.logPath, '{"x":3,"y":3,"color":4,"user":"u1"');
  const removed = repairLog(store);
  assert.equal(removed, true);
  // arquivo agora termina em '\n' e o próximo append não funde com a cauda
  assert.equal(readFileSync(store.logPath, 'utf8').endsWith('\n'), true);
  appendPixel(store, { x: 5, y: 5, color: 6, user: 'u2', nick: 'B', ts: 5 });
  const history = readHistory(store);
  assert.equal(history.length, 3);
  assert.deepEqual(history.map((e) => e.x), [1, 2, 5]);
  rmSync(store.dir, { recursive: true, force: true });
});

test('repairLog é no-op quando o log já termina em newline', () => {
  const store = tempStore();
  appendPixel(store, { x: 1, y: 1, color: 2, user: 'u1', nick: 'A', ts: 1 });
  assert.equal(repairLog(store), false);
  assert.equal(readHistory(store).length, 1);
  rmSync(store.dir, { recursive: true, force: true });
});

test('repairLog é no-op quando o log não existe', () => {
  const store = tempStore();
  assert.equal(repairLog(store), false);
  rmSync(store.dir, { recursive: true, force: true });
});

test('saveSnapshot + entradas posteriores do log resultam no estado completo', () => {
  const store = tempStore();
  appendPixel(store, { x: 0, y: 0, color: 1, user: 'u1', nick: 'A', ts: 1 });
  appendPixel(store, { x: 1, y: 0, color: 2, user: 'u1', nick: 'A', ts: 2 });
  const first = loadState(store);
  saveSnapshot(store, first.canvas, first.entryCount);
  appendPixel(store, { x: 2, y: 0, color: 3, user: 'u2', nick: 'B', ts: 3 });
  const { canvas, meta, entryCount } = loadState(store);
  assert.equal(getPixel(canvas, 0, 0), 1);
  assert.equal(getPixel(canvas, 1, 0), 2);
  assert.equal(getPixel(canvas, 2, 0), 3);
  assert.equal(entryCount, 3);
  assert.deepEqual(meta.get('2,0'), { user: 'u2', nick: 'B', ts: 3 });
  rmSync(store.dir, { recursive: true, force: true });
});
