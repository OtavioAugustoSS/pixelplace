// Cooldown por usuário com clock injetado (now em ms) para testabilidade
export function createCooldown(ms) {
  return { ms, lastPaint: new Map() };
}

export function tryAcquire(cd, userId, now) {
  if (cd.ms <= 0) return { ok: true };
  const last = cd.lastPaint.get(userId);
  if (last !== undefined) {
    const remainingMs = last + cd.ms - now;
    if (remainingMs > 0) return { ok: false, remainingMs };
  }
  cd.lastPaint.set(userId, now);
  return { ok: true };
}

export function prune(cd, now) {
  for (const [userId, last] of cd.lastPaint) {
    if (last + cd.ms <= now) cd.lastPaint.delete(userId);
  }
}
