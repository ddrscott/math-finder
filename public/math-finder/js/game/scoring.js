// Scoring rules, shared by solo play and the room server.

export const OP_POINTS = { '+': 10, '-': 15, 'x': 20, '/': 25 };
export const COMBO_WINDOW_MS = 7000;   // find again within this window to build a combo
// A wrong circle costs nothing in any mode: it's usually a slip of the finger.
// Only a burst of them (someone dragging at random) earns a short cool-down.
export const SPAM_MISSES = 3;          // this many wrong circles...
export const SPAM_WINDOW_MS = 3000;    // ...inside this window...
export const SPAM_COOLDOWN_MS = 2000;  // ...locks the board this long

// Stuck? After this long with no find, flash where a bond starts. Free, in every mode.
export const IDLE_HINT_MS = 5000;

// Call due(now, left) every frame: left() lists the bonds still to find. It returns
// a bond to flash once the board has been quiet for IDLE_HINT_MS, then waits again.
// It keeps pointing at the same bond until that one is found. reset(now) on a find.
export function idleHinter(ms = IDLE_HINT_MS, rand = Math.random) {
  let since = null, target = null;
  return {
    reset(now) { since = now; },
    due(now, left) {
      if (since == null) since = now;
      if (now - since < ms) return null;
      since = now;
      const bonds = left();
      if (!bonds.length) return null;
      const keep = bonds.find(b => b.key === target);
      const b = keep || bonds[Math.floor(rand() * bonds.length)];
      target = b.key;
      return b;
    },
  };
}

// Tracks wrong circles. miss(now) returns the cool-down it starts (0 for none).
export function missGuard() {
  let recent = [], until = 0;
  return {
    locked: (now) => now < until,
    miss(now) {
      recent = recent.filter(t => now - t < SPAM_WINDOW_MS);
      recent.push(now);
      if (recent.length < SPAM_MISSES) return 0;
      recent = [];
      until = now + SPAM_COOLDOWN_MS;
      return SPAM_COOLDOWN_MS;
    },
  };
}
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
