// The puzzle engine, shared by the browser and the Worker.
//
// A puzzle is a grid of numbers. A "bond" is a straight line of 3 or more cells
// (any of the 8 directions) that reads as a true equation, e.g. 4 3 7 → 4 + 3 = 7.
// The last cell is the answer. Players circle a bond by dragging from one end
// to the other, in either direction.
//
// Generation plants bonds like a word search, fills the gaps, then scans the
// whole grid so accidental bonds count too. It is fully deterministic from the
// config, so a seed is all anyone needs to share a board.

import { makeRng, hashString } from './rng.js';

export const OPS = ['+', '-', 'x', '/'];
export const OP_SYMBOL = { '+': '+', '-': '−', 'x': '×', '/': '÷' };
export const OP_NAME = { '+': 'Plus', '-': 'Minus', 'x': 'Times', '/': 'Divide' };
// URL-safe letters for ops ('+' turns into a space in a query string).
const OP_LETTER = { '+': 'a', '-': 's', 'x': 'm', '/': 'd' };
const LETTER_OP = { a: '+', s: '-', m: 'x', d: '/', '+': '+', '-': '-', x: 'x', '/': '/', '*': 'x', '×': 'x', '÷': '/' };

export const SIZES = { S: 6, M: 8, L: 10 };
export const LEVELS = {
  1: { label: 'Easy', addMax: 10, mulMax: 5, longSums: 0.15 },
  2: { label: 'Medium', addMax: 20, mulMax: 9, longSums: 0.3 },
  3: { label: 'Hard', addMax: 40, mulMax: 12, longSums: 0.3 },
};

export const DIRS = [[0, 1], [1, 0], [1, 1], [-1, 1], [0, -1], [-1, 0], [-1, -1], [1, -1]];
// A sum can run as long as the line does: 1 1 1 1 4 is 1 + 1 + 1 + 1 = 4.
// + and × chain (1 + 1 + 1 + 1 = 4, 2 × 3 × 4 = 24) as long as the line;
// − and ÷ stay two numbers and an answer.
const MAX_CELLS = { '+': 15, '-': 3, 'x': 15, '/': 3 };

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export function opsToParam(ops) { return ops.map(o => OP_LETTER[o]).join(''); }
// One operation per puzzle, plus one mix: + and × together (ops=am). Other
// mixes were too confusing: 5 1 5 and 5 1 4 sit side by side and you can't
// tell which sign the game wants. Old links with other letter sets (ops=as)
// keep the first one in OPS order.
export const OP_CHOICES = [['+'], ['-'], ['x'], ['/'], ['+', 'x']];
export function parseOps(v) {
  const list = Array.isArray(v) ? v : String(v ?? '').split('');
  const set = new Set(list.map(ch => LETTER_OP[ch]).filter(Boolean));
  if (set.size === 2 && set.has('+') && set.has('x')) return ['+', 'x'];
  return [OPS.find(o => set.has(o)) ?? '+'];
}

export function normalizeConfig(input = {}) {
  const seed = String(input.seed ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24) || 'MATH';
  let rows = parseInt(input.rows, 10), cols = parseInt(input.cols, 10);
  if (!rows || !cols) {
    const n = SIZES[input.size] || parseInt(input.size, 10) || SIZES.M;
    rows = cols = n;
  }
  return {
    seed,
    rows: clamp(rows, 4, 15),
    cols: clamp(cols, 4, 15),
    ops: parseOps(input.ops ?? '+'),
    level: clamp(parseInt(input.level, 10) || 1, 1, 3),
  };
}

export function configKey(cfg) {
  return `${cfg.seed}|${cfg.rows}x${cfg.cols}|${opsToParam(cfg.ops)}|L${cfg.level}`;
}

export function configToQuery(cfg) {
  const q = new URLSearchParams({ seed: cfg.seed, ops: opsToParam(cfg.ops), level: String(cfg.level) });
  if (cfg.rows === cfg.cols) q.set('size', String(cfg.rows));
  else { q.set('rows', String(cfg.rows)); q.set('cols', String(cfg.cols)); }
  return q.toString();
}

// Unordered endpoint key: dragging either way finds the same bond.
export function lineKey(a, b) {
  const [p, q] = (a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1])) ? [a, b] : [b, a];
  return `${p[0]},${p[1]}-${q[0]},${q[1]}`;
}

// The cells strictly on the straight line from a to b, or null if not aligned.
export function lineBetween(a, b) {
  const dr = b[0] - a[0], dc = b[1] - a[1];
  if (dr === 0 && dc === 0) return null;
  if (dr !== 0 && dc !== 0 && Math.abs(dr) !== Math.abs(dc)) return null;
  const n = Math.max(Math.abs(dr), Math.abs(dc));
  const sr = Math.sign(dr), sc = Math.sign(dc);
  const cells = [];
  for (let i = 0; i <= n; i++) cells.push([a[0] + sr * i, a[1] + sc * i]);
  return cells;
}

export function checkBond(op, v) {
  const n = v.length;
  if (n < 3 || n > MAX_CELLS[op]) return false;
  switch (op) {
    case '+': {
      let sum = 0;
      for (let i = 0; i < n - 1; i++) { if (v[i] < 1) return false; sum += v[i]; }
      return sum === v[n - 1];
    }
    case '-': return v[1] >= 1 && v[2] >= 1 && v[0] - v[1] === v[2];
    case 'x': {
      // any number of factors, and 1 counts: 1 × 7 = 7 is true
      let prod = 1;
      for (let i = 0; i < n - 1; i++) { if (v[i] < 1) return false; prod *= v[i]; }
      return prod === v[n - 1];
    }
    case '/': return v[1] >= 2 && v[2] >= 2 && v[1] * v[2] === v[0];
  }
  return false;
}

export function bondText(op, values) {
  const parts = values.slice(0, -1).join(` ${OP_SYMBOL[op]} `);
  return `${parts} = ${values[values.length - 1]}`;
}

const OP_RANK = { '+': 0, '-': 1, 'x': 2, '/': 3 };

export function makeBondValues(op, lv, rng) {
  switch (op) {
    case '+': {
      if (rng.chance(lv.longSums)) {
        // 3 or 4 addends: split the total into positive parts
        const parts = rng.chance(0.7) ? 3 : 4;
        const c = rng.int(parts, Math.max(parts, lv.addMax));
        const vals = [];
        let left = c;
        for (let k = parts; k > 1; k--) { const x = rng.int(1, left - (k - 1)); vals.push(x); left -= x; }
        vals.push(left);
        return [...vals, c];
      }
      const c = rng.int(3, lv.addMax);
      const a = rng.int(1, c - 1);
      return [a, c - a, c];
    }
    case '-': {
      const a = rng.int(3, lv.addMax);
      const b = rng.int(1, a - 1);
      return [a, b, a - b];
    }
    case 'x': {
      const a = rng.int(2, lv.mulMax), b = rng.int(2, lv.mulMax);
      return [a, b, a * b];
    }
    case '/': {
      const b = rng.int(2, lv.mulMax), c = rng.int(2, lv.mulMax);
      return [b * c, b, c];
    }
  }
}

function plant(cfg, lv, rng, target) {
  const { rows, cols, ops } = cfg;
  const grid = Array.from({ length: rows }, () => new Array(cols).fill(0));
  const pool = [];
  const planted = new Map();
  const bag = [];
  // On the + and × mix, sums also line up by accident, so plant × twice as often.
  const deck = ops.length > 1 ? [...ops, 'x'] : ops;
  while (bag.length < target) bag.push(...rng.shuffle(deck));
  for (let i = 0; i < target; i++) {
    const vals = makeBondValues(bag[i], lv, rng);
    for (let attempt = 0; attempt < 80; attempt++) {
      const [dr, dc] = rng.pick(DIRS);
      const r0 = rng.int(0, rows - 1), c0 = rng.int(0, cols - 1);
      const r1 = r0 + dr * (vals.length - 1), c1 = c0 + dc * (vals.length - 1);
      if (r1 < 0 || r1 >= rows || c1 < 0 || c1 >= cols) continue;
      let ok = true, fresh = 0;
      for (let k = 0; k < vals.length; k++) {
        const cur = grid[r0 + dr * k][c0 + dc * k];
        if (cur === 0) fresh++;
        else if (cur !== vals[k]) { ok = false; break; }
      }
      if (!ok || fresh === 0) continue;
      for (let k = 0; k < vals.length; k++) grid[r0 + dr * k][c0 + dc * k] = vals[k];
      planted.set(lineKey([r0, c0], [r1, c1]), { op: bag[i], from: [r0, c0] });
      pool.push(...vals);
      break;
    }
  }
  const hasAddSub = ops.includes('+') || ops.includes('-');
  const fillMax = hasAddSub ? lv.addMax : lv.mulMax + 3;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c] === 0) grid[r][c] = (pool.length && rng.chance(0.45)) ? rng.pick(pool) : rng.int(1, fillMax);
    }
  }
  return { grid, planted };
}

// Every straight line that reads as a true equation. A line can read two ways
// (4 3 7 is 4 + 3 = 7 one way and 7 − 3 = 4 the other), but it is ONE bond with
// one canonical reading: the way it was planted, or a seeded pick for a line
// that happened by accident. Either drag direction still finds it.
export function scanBonds(grid, ops, { planted = new Map(), salt = '' } = {}) {
  const rows = grid.length, cols = grid[0].length;
  const maxLen = Math.max(...ops.map(o => MAX_CELLS[o]));
  const readings = new Map();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      for (const [dr, dc] of DIRS) {
        for (let len = 3; len <= maxLen; len++) {
          const r1 = r + dr * (len - 1), c1 = c + dc * (len - 1);
          if (r1 < 0 || r1 >= rows || c1 < 0 || c1 >= cols) break;
          const cells = [], values = [];
          for (let k = 0; k < len; k++) { cells.push([r + dr * k, c + dc * k]); values.push(grid[r + dr * k][c + dc * k]); }
          for (const op of ops) {
            if (!checkBond(op, values)) continue;
            const key = lineKey(cells[0], cells[len - 1]);
            if (!readings.has(key)) readings.set(key, []);
            readings.get(key).push({ key, op, cells, values, text: bondText(op, values) });
          }
        }
      }
    }
  }
  const bonds = [];
  for (const [key, list] of readings) {
    const p = planted.get(key);
    let pick = p && list.find(x => x.op === p.op && x.cells[0][0] === p.from[0] && x.cells[0][1] === p.from[1]);
    if (!pick) pick = list[hashString(salt + key) % list.length];
    bonds.push(pick);
  }
  return bonds.sort((a, b) =>
    OP_RANK[a.op] - OP_RANK[b.op] || a.values[a.values.length - 1] - b.values[b.values.length - 1] || a.key.localeCompare(b.key));
}

const cache = new Map();

export function generatePuzzle(input) {
  const cfg = normalizeConfig(input);
  const key = configKey(cfg);
  if (cache.has(key)) return cache.get(key);
  const rng = makeRng(key);
  const lv = LEVELS[cfg.level];
  const cellCount = cfg.rows * cfg.cols;
  let target = Math.max(4, Math.round(cellCount / 6));
  const lo = Math.round(target * 0.8), hi = Math.max(lo + 2, Math.round(cellCount * 0.36));
  const miss = (n) => (n < lo ? lo - n : n > hi ? n - hi : 0);
  let best = null;
  for (let attempt = 0; attempt < 16; attempt++) {
    const { grid, planted } = plant(cfg, lv, rng, target);
    const bonds = scanBonds(grid, cfg.ops, { planted, salt: key });
    if (!best || miss(bonds.length) < miss(best.bonds.length)) best = { grid, bonds };
    if (miss(bonds.length) === 0) break;
    // Small numbers on a big board line up by accident; plant fewer next time.
    if (bonds.length > hi) target = Math.max(2, Math.round(target * 0.75));
  }
  best.bonds.forEach((b, i) => { b.id = i; });
  const puzzle = {
    cfg, key,
    rows: cfg.rows, cols: cfg.cols,
    grid: best.grid,
    bonds: best.bonds,
    byKey: new Map(best.bonds.map(b => [b.key, b])),
    total: best.bonds.length,
  };
  if (cache.size > 64) cache.clear();
  cache.set(key, puzzle);
  return puzzle;
}

// Album fact id: times-table style coordinates for a bond, or null if off the table.
export function factOf(bond) {
  if (bond.values.length !== 3) return null;
  const [a, b, c] = bond.values;
  const [x, y] = bond.op === '+' || bond.op === 'x' ? [a, b] : [b, c];
  if (x > 12 || y > 12) return null;
  return `${bond.op}:${x},${y}`;
}

// ---- Daily puzzle ----------------------------------------------------------
export const DAILY_EPOCH = '2026-12-01';
const DAILY_THEMES = [
  { name: 'Sunday Sums', size: 6, ops: ['+'], level: 1 },
  { name: 'Minus Monday', size: 7, ops: ['-'], level: 1 },
  { name: 'Times Tuesday', size: 7, ops: ['x'], level: 1 },
  { name: 'Way-more Wednesday', size: 8, ops: ['+'], level: 2 },
  { name: 'Take-away Thursday', size: 8, ops: ['-'], level: 2 },
  { name: 'Fair-share Friday', size: 8, ops: ['/'], level: 2 },
  { name: 'Big Board Saturday', size: 10, ops: ['x'], level: 2 },
];

export function dailyNumber(date) {
  return Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(DAILY_EPOCH + 'T00:00:00Z')) / 86400000) + 1;
}

export function dailyConfig(date) {
  const dow = new Date(date + 'T00:00:00Z').getUTCDay();
  const t = DAILY_THEMES[dow];
  return { theme: t.name, number: dailyNumber(date), ...normalizeConfig({ seed: `DAY-${date}`, size: t.size, ops: t.ops, level: t.level }) };
}

export function isDateString(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)); }
