import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCooldown, tryAcquire, prune } from '../server/cooldown.js';

test('primeira pintura de um usuário é permitida', () => {
  const cd = createCooldown(3000);
  assert.deepEqual(tryAcquire(cd, 'alice', 1000), { ok: true });
});

test('pintura dentro da janela é bloqueada com remainingMs', () => {
  const cd = createCooldown(3000);
  tryAcquire(cd, 'alice', 1000);
  assert.deepEqual(tryAcquire(cd, 'alice', 2000), { ok: false, remainingMs: 2000 });
  assert.deepEqual(tryAcquire(cd, 'alice', 3999), { ok: false, remainingMs: 1 });
});

test('pintura bloqueada não reinicia a janela', () => {
  const cd = createCooldown(3000);
  tryAcquire(cd, 'alice', 1000);
  tryAcquire(cd, 'alice', 3900); // bloqueada — não deve estender o cooldown
  assert.deepEqual(tryAcquire(cd, 'alice', 4000), { ok: true });
});

test('após a janela expirar, pintura é permitida de novo', () => {
  const cd = createCooldown(3000);
  tryAcquire(cd, 'alice', 1000);
  assert.deepEqual(tryAcquire(cd, 'alice', 4000), { ok: true });
});

test('usuários têm cooldowns independentes', () => {
  const cd = createCooldown(3000);
  tryAcquire(cd, 'alice', 1000);
  assert.deepEqual(tryAcquire(cd, 'bob', 1001), { ok: true });
  assert.equal(tryAcquire(cd, 'alice', 1002).ok, false);
});

test('cooldown de 0ms sempre permite', () => {
  const cd = createCooldown(0);
  assert.deepEqual(tryAcquire(cd, 'alice', 1000), { ok: true });
  assert.deepEqual(tryAcquire(cd, 'alice', 1000), { ok: true });
});

test('prune remove entradas expiradas e mantém ativas', () => {
  const cd = createCooldown(3000);
  tryAcquire(cd, 'alice', 1000);
  tryAcquire(cd, 'bob', 3000);
  prune(cd, 4500); // alice expirou (1000+3000), bob ainda ativo (3000+3000)
  assert.equal(cd.lastPaint.has('alice'), false);
  assert.equal(cd.lastPaint.has('bob'), true);
});
