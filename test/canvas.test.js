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

test('PALETTE tem 16 cores em formato #rrggbb', () => {
  assert.equal(PALETTE.length, 16);
  for (const color of PALETTE) {
    assert.match(color, /^#[0-9a-f]{6}$/);
  }
});

test('createCanvas padrão é 256x256 com todos os pixels na cor 0', () => {
  const c = createCanvas();
  assert.equal(c.width, 256);
  assert.equal(c.height, 256);
  assert.equal(c.data.length, 256 * 256);
  assert.ok(c.data.every((v) => v === 0));
});

test('createCanvas aceita dimensões customizadas', () => {
  const c = createCanvas(8, 4);
  assert.equal(c.width, 8);
  assert.equal(c.height, 4);
  assert.equal(c.data.length, 32);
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
  assert.equal(setPixel(c, 0, 0, 16), false);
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
