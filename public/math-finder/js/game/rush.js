// Rush: an endless board. Circle a bond and its numbers drop out, the numbers
// above fall down, and new ones roll in from the top. Pure functions on plain
// data, seeded like everything else, so the same seed and the same finds always
// make the same boards.
//
// The board never runs dry. Every clear leaves a straight run of empty cells at
// the top (a row or a diagonal empties one cell in each of its columns; a column
// empties the top of that one column), so the refill can always plant a fresh
// bond there, and it keeps trying until the board has at least MIN_BONDS.

import { makeRng } from './rng.js';
import { LEVELS, scanBonds, checkBond, makeBondValues, normalizeConfig, generatePuzzle, opsToParam, lineKey } from './puzzle.js';
import { comboMult } from './scoring.js';

export const RUSH_SIZE = 7;
export const MIN_BONDS = 3;
export const START_MS = 60_000;
export const MAX_CLOCK_MS = 120_000;
export const HINT_MS = 5000;

// Points: how many numbers, times the biggest one. 2 + 5 = 7 is 3 × 7 = 21,
// 9 − 5 = 4 is 3 × 9 = 27. The quick-find combo multiplies on top.
export const rushPoints = (bond, streak = 1) =>
  Math.round(bond.values.length * Math.max(...bond.values) * comboMult(streak));

// Time back for a find: 2 s, plus a second for each number past three.
export const timeBonus = (bond) => 2000 + 1000 * (bond.values.length - 3);

export const bestKey = (ops, level) => `hi-rush-${opsToParam([].concat(ops))}-L${level}`;

// ops: one op, or the + and × mix (['+', 'x']).
export function createRush({ seed, ops = ['+'], level = 1 }) {
  const cfg = normalizeConfig({ seed, size: RUSH_SIZE, ops: [].concat(ops), level });
  const start = generatePuzzle(cfg);
  const state = {
    cfg, ops: cfg.ops, level: cfg.level,
    rows: cfg.rows, cols: cfg.cols,
    grid: start.grid.map(row => row.slice()),
    rng: makeRng(`rush|${start.key}`),
    turn: 0,
  };
  setBonds(state, start.bonds);
  return state;
}

function setBonds(state, bonds) {
  state.bonds = bonds;
  state.byKey = new Map(bonds.map(b => [b.key, b]));
}

function fillValue(state, rng, pool) {
  const lv = LEVELS[state.level];
  const add = state.ops.includes('+') || state.ops.includes('-');
  const max = add ? lv.addMax : lv.mulMax + 3;
  return pool.length && rng.chance(0.4) ? rng.pick(pool) : rng.int(1, max);
}

// Remove a bond's cells, let the columns fall, and refill from the top.
// Returns the moves for the animation: every cell's new value and how many rows
// it fell (new cells fall in from above the board).
export function clearBond(state, bond) {
  const { rows, cols, rng } = state;
  const gone = new Set(bond.cells.map(([r, c]) => `${r},${c}`));
  const next = Array.from({ length: rows }, () => new Array(cols).fill(0));
  const fell = Array.from({ length: rows }, () => new Array(cols).fill(0));
  const empty = [];          // the cells to refill, in order along the run
  for (let c = 0; c < cols; c++) {
    let w = rows - 1;
    for (let r = rows - 1; r >= 0; r--) {
      if (gone.has(`${r},${c}`)) continue;
      next[w][c] = state.grid[r][c];
      fell[w][c] = w - r;
      w--;
    }
    for (let r = w; r >= 0; r--) { empty.push([r, c]); fell[r][c] = w + 1; }
  }
  // the run of empty cells, as a line: top-down for one column, left-right for a row
  empty.sort((a, b) => a[1] - b[1] || a[0] - b[0]);

  const pool = state.bonds.flatMap(b => b.values);
  const salt = `rush|${state.cfg.seed}|${++state.turn}`;
  let best = refill(state, next, [empty], empty, pool, salt);
  // Running low (times and divide boards thin out): the whole top row rolls in
  // fresh too, with room to plant two bonds.
  if (best.bonds.length < MIN_BONDS) {
    const top = [];
    for (let c = 0; c < cols; c++) {
      top.push([0, c]);
      if (fell[0][c] === 0) { fell[0][c] = 1; next[0][c] = 0; }
    }
    const half = Math.floor(cols / 2);
    const cells = [...new Map([...empty, ...top].map(x => [x.join(), x])).values()];
    const more = refill(state, next, [top.slice(0, half), top.slice(half)], cells, pool, salt);
    if (more.bonds.length > best.bonds.length) best = more;
  }
  state.grid = best.grid;
  best.bonds.forEach((b, i) => { b.id = i; });
  setBonds(state, best.bonds);
  return { grid: state.grid, fell };
}

// Fill the empty cells: plant a bond in each run, fill the rest, and if that
// isn't enough, choose the new numbers to complete bonds (boost).
function refill(state, next, runs, empty, pool, salt) {
  const { rng } = state;
  let best = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const grid = next.map(row => row.slice());
    for (const [r, c] of empty) grid[r][c] = 0;
    const planted = new Map();
    // the first tries let luck decide; after that, always plant
    if (attempt >= 3 || rng.chance(0.5)) for (const run of runs) plantInto(state, grid, run, planted, rng);
    for (const [r, c] of empty) if (!grid[r][c]) grid[r][c] = fillValue(state, rng, pool);
    let bonds = scanBonds(grid, state.ops, { planted, salt });
    if (bonds.length < MIN_BONDS && attempt >= 3) bonds = boost(state, grid, empty, planted, salt, rng, bonds);
    if (!best || bonds.length > best.bonds.length) best = { grid, bonds };
    if (bonds.length >= MIN_BONDS) break;
  }
  return best;
}

function plantInto(state, grid, run, planted, rng) {
  if (run.length < 3) return;
  const lv = LEVELS[state.level];
  let vals = null, op = null;
  for (let i = 0; i < 10 && !vals; i++) {
    op = rng.pick(state.ops.length > 1 ? [...state.ops, 'x'] : state.ops); // × twice as often on the mix
    const v = makeBondValues(op, lv, rng);
    if (v.length <= run.length) vals = v;
  }
  if (!vals) return;
  const at = rng.int(0, run.length - vals.length);
  let cells = run.slice(at, at + vals.length);
  if (rng.chance(0.5)) cells = cells.reverse();
  cells.forEach(([r, c], k) => { grid[r][c] = vals[k]; });
  planted.set(lineKey(cells[0], cells[cells.length - 1]), { op, from: cells[0] });
}

// Still short: pick each new number, one at a time, as the value that completes
// the most bonds with the numbers already around it. Only lines through that
// cell can change, so only those are counted.
const AXES = [[0, 1], [1, 0], [1, 1], [1, -1]];

function linesThrough(state, grid, r, c) {
  const { rows, cols, ops } = state;
  const maxLen = ops.includes('+') || ops.includes('x') ? Math.max(rows, cols) : 3;
  const ok = (v) => ops.some(op => checkBond(op, v));
  let n = 0;
  for (const [dr, dc] of AXES) {
    for (let len = 3; len <= maxLen; len++) {
      for (let k = 0; k < len; k++) {
        const r0 = r - dr * k, c0 = c - dc * k, r1 = r0 + dr * (len - 1), c1 = c0 + dc * (len - 1);
        if (r0 < 0 || r0 >= rows || c0 < 0 || c0 >= cols || r1 < 0 || r1 >= rows || c1 < 0 || c1 >= cols) continue;
        const v = [];
        for (let j = 0; j < len; j++) v.push(grid[r0 + dr * j][c0 + dc * j]);
        if (ok(v) || ok(v.reverse())) n++;
      }
    }
  }
  return n;
}

function boost(state, grid, empty, planted, salt, rng, bonds) {
  const lv = LEVELS[state.level];
  const max = Math.max(...state.ops.map(op => (op === '+' || op === '-' ? lv.addMax : lv.mulMax * lv.mulMax)));
  for (const [r, c] of rng.shuffle(empty)) {
    let top = linesThrough(state, grid, r, c), pick = [grid[r][c]];
    const keep = grid[r][c];
    for (let v = 1; v <= max; v++) {
      if (v === keep) continue;
      grid[r][c] = v;
      const n = linesThrough(state, grid, r, c);
      if (n > top) { top = n; pick = [v]; } else if (n === top) pick.push(v);
    }
    grid[r][c] = rng.pick(pick);
  }
  return scanBonds(grid, state.ops, { planted, salt });
}
