// Scoring rules, shared by solo play and the room server.

export const OP_POINTS = { '+': 10, '-': 15, 'x': 20, '/': 25 };
export const COMBO_WINDOW_MS = 7000;   // find again within this window to build a combo
export const MISS_LOCK_MS = 600;       // brief cool-down after a wrong circle (no spamming)
export const MISS_PENALTY_MS = 2000;   // speed runs: a wrong circle adds 2s
export const HINT_PENALTY_MS = 10000;  // speed runs: a hint adds 10s

export function basePoints(bond) {
  return OP_POINTS[bond.op] + 5 * (bond.cells.length - 3);
}

export function nextStreak(prevStreak, lastAt, now) {
  return lastAt != null && now - lastAt <= COMBO_WINDOW_MS ? prevStreak + 1 : 1;
}

// x1, x1.25, x1.5, x1.75, x2 (cap)
export function comboMult(streak) {
  return 1 + 0.25 * Math.min(Math.max(streak - 1, 0), 4);
}

export function findPoints(bond, streak) {
  return Math.round(basePoints(bond) * comboMult(streak));
}

// Clearing the whole board in a timed race: 50 + 1 per second left.
export function finishBonus(remainingMs) {
  return 50 + Math.floor(Math.max(0, remainingMs) / 1000);
}

export function formatMs(ms, { tenths = true } = {}) {
  const neg = ms < 0;
  ms = Math.abs(ms);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const t = Math.floor((ms % 1000) / 100);
  const body = `${m}:${String(s).padStart(2, '0')}${tenths ? '.' + t : ''}`;
  return neg ? '-' + body : body;
}
