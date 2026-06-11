import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PALETTE,
  createCanvas,
  getPixel,
  setPixel,
  encodeSnapshot,
  decodeSnapshot,
} from '../server/canvas.js';

test('PALETTE tem 32 cores em formato #rrggbb', () => {
  assert.equal(PALETTE.length, 32);
  for (const color of PALETTE) {
    assert.match(color, /^#[0-9a-f]{6}$/);
  }
});

test('as 16 cores clássicas permanecem nos índices 0–15 (compat. com pixels salvos)', () => {
  assert.deepEqual(PALETTE.slice(0, 16), [
    '#ffffff', '#e4e4e4', '#888888', '#222222',
    '#ffa7d1', '#e50000', '#e59500', '#a06a42',
    '#e5d900', '#94e044', '#02be01', '#00d3dd',
    '#0083c7', '#0000ea', '#cf6ee4', '#820080',
  ]);
});

test('createCanvas padrão é 512x512 com todos os pixels na cor 0', () => {
  const c = createCanvas();
  assert.equal(c.width, 512);
  assert.equal(c.height, 512);
  assert.equal(c.data.length, 512 * 512);
  assert.ok(c.data.every((v) => v === 0));
});

test('createCanvas aceita dimensões customizadas', () => {
  const c = createCanvas(8, 4);
  assert.equal(c.width, 8);
  assert.equal(c.height, 4);
  assert.equal(c.data.length, 32);
});

test('createCanvas aceita cor de preenchimento inicial (fundo da sala)', () => {
  const c = createCanvas(4, 4, 7);
  assert.equal(c.data.length, 16);
  assert.ok(c.data.every((v) => v === 7));
});

test('setPixel grava e getPixel lê de volta', () => {
  const c = createCanvas(8, 8);
  assert.equal(setPixel(c, 3, 5, 12), true);
  assert.equal(getPixel(c, 3, 5), 12);
  assert.equal(getPixel(c, 0, 0), 0);
});

test('setPixel rejeita coordenadas fora dos limites sem alterar o canvas', () => {
  const c = createCanvas(8, 8);
  assert.equal(setPixel(c, -1, 0, 1), false);
  assert.equal(setPixel(c, 8, 0, 1), false);
  assert.equal(setPixel(c, 0, 8, 1), false);
  assert.equal(setPixel(c, 2.5, 0, 1), false);
  assert.equal(setPixel(c, '3', 0, 1), false);
  assert.ok(c.data.every((v) => v === 0));
});

test('setPixel rejeita cor fora da paleta', () => {
  const c = createCanvas(8, 8);
  assert.equal(setPixel(c, 0, 0, 32), false);
  assert.equal(setPixel(c, 0, 0, -1), false);
  assert.equal(setPixel(c, 0, 0, 1.5), false);
  assert.equal(setPixel(c, 0, 0, NaN), false);
  assert.equal(getPixel(c, 0, 0), 0);
});

test('encodeSnapshot gera binário com header de dimensões + dados', () => {
  const c = createCanvas(8, 4);
  setPixel(c, 1, 0, 7);
  const buf = encodeSnapshot(c);
  assert.ok(buf instanceof Uint8Array);
  assert.equal(buf.length, 4 + 32);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  assert.equal(view.getUint16(0, true), 8); // width LE
  assert.equal(view.getUint16(2, true), 4); // height LE
  assert.equal(buf[4 + 1], 7); // pixel (1,0)
});

test('decodeSnapshot reconstrói o canvas (round-trip)', () => {
  const c = createCanvas(16, 16);
  setPixel(c, 0, 0, 1);
  setPixel(c, 15, 15, 15);
  setPixel(c, 7, 9, 4);
  const restored = decodeSnapshot(encodeSnapshot(c));
  assert.equal(restored.width, 16);
  assert.equal(restored.height, 16);
  assert.deepEqual(restored.data, c.data);
});

test('decodeSnapshot rejeita buffer truncado', () => {
  const c = createCanvas(8, 8);
  const buf = encodeSnapshot(c);
  assert.throws(() => decodeSnapshot(buf.slice(0, 10)));
  assert.throws(() => decodeSnapshot(new Uint8Array(2)));
});
