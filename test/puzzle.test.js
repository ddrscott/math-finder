import { describe, it, expect } from 'vitest';
import { generatePuzzle, normalizeConfig, lineKey, lineBetween, checkBond, scanBonds, dailyConfig, dailyNumber, parseOps, opsToParam, configToQuery, factOf } from '../public/math-finder/js/game/puzzle.js';
import { findPoints, comboMult, nextStreak, formatMs, finishBonus, missGuard, idleHinter } from '../public/math-finder/js/game/scoring.js';

const OPSETS = [['+'], ['-'], ['x'], ['/']];

describe('puzzle generation', () => {
  it('is deterministic for the same config', () => {
    const a = generatePuzzle({ seed: 'ABC', size: 8, ops: ['x'], level: 2 });
    const b = generatePuzzle(JSON.parse(JSON.stringify({ seed: 'abc', size: 8, ops: 'm', level: 2 })));
    expect(b.grid).toEqual(a.grid);
    expect(b.bonds.map(x => x.key)).toEqual(a.bonds.map(x => x.key));
  });

  it('differs across seeds', () => {
    expect(generatePuzzle({ seed: 'A' }).grid).not.toEqual(generatePuzzle({ seed: 'B' }).grid);
  });

  it('every bond is a true, in-bounds, straight line with a unique key', () => {
    for (const ops of OPSETS) for (const level of [1, 2, 3]) for (let i = 0; i < 15; i++) {
      const p = generatePuzzle({ seed: `T${i}`, size: 8, ops, level });
      const keys = new Set();
      for (const b of p.bonds) {
        expect(ops).toContain(b.op);
        expect(checkBond(b.op, b.values)).toBe(true);
        b.cells.forEach(([r, c], k) => expect(p.grid[r][c]).toBe(b.values[k]));
        expect(lineBetween(b.cells[0], b.cells.at(-1))).toEqual(b.cells);
        expect(keys.has(b.key)).toBe(false);
        keys.add(b.key);
      }
    }
  });

  it('finds every true line in the grid (no hidden bonds the server would reject)', () => {
    for (const ops of OPSETS) {
      const p = generatePuzzle({ seed: 'FULL', size: 6, ops, level: 1 });
      const again = scanBonds(p.grid, ops);
      expect(new Set(again.map(b => b.key))).toEqual(new Set(p.bonds.map(b => b.key)));
    }
  });

  it('lands in a playable range of bonds', () => {
    for (const ops of OPSETS) for (let i = 0; i < 20; i++) {
      const p = generatePuzzle({ seed: `R${i}`, size: 8, ops, level: 1 });
      expect(p.total).toBeGreaterThanOrEqual(8);
      expect(p.total).toBeLessThanOrEqual(32);
    }
  });

  it('long sums count at any level, any length', () => {
    const grid = [
      [1, 1, 1, 1, 4, 9],
      [9, 9, 9, 9, 9, 9],
      [9, 9, 9, 9, 9, 9],
      [9, 9, 9, 9, 9, 9],
      [9, 9, 9, 9, 9, 9],
      [9, 9, 9, 9, 9, 9],
    ];
    const texts = scanBonds(grid, ['+']).map(b => b.text);
    expect(texts).toContain('1 + 1 + 1 + 1 = 4');
    let long = 0;
    for (let i = 0; i < 20; i++) long += generatePuzzle({ seed: `E${i}`, size: 8, ops: ['+'], level: 1 }).bonds.filter(b => b.cells.length > 3).length;
    expect(long).toBeGreaterThan(0);
  });

  it('crowded easy boards stay under the cap', () => {
    for (let i = 0; i < 20; i++) expect(generatePuzzle({ seed: `C${i}`, size: 10, ops: ['+'], level: 1 }).total).toBeLessThanOrEqual(36);
  });

  it('never mixes operations on one board, even when asked to', () => {
    for (let i = 0; i < 5; i++) {
      const p = generatePuzzle({ seed: `M${i}`, size: 8, ops: ['+', '-', 'x', '/'], level: 2 });
      expect(p.cfg.ops).toEqual(['+']);
      expect(new Set(p.bonds.map(b => b.op))).toEqual(new Set(['+']));
    }
  });
});

describe('helpers', () => {
  it('lineKey ignores direction', () => {
    expect(lineKey([2, 3], [0, 1])).toBe(lineKey([0, 1], [2, 3]));
  });
  it('lineBetween rejects knight moves and single cells', () => {
    expect(lineBetween([0, 0], [1, 2])).toBeNull();
    expect(lineBetween([1, 1], [1, 1])).toBeNull();
    expect(lineBetween([2, 2], [0, 0])).toEqual([[2, 2], [1, 1], [0, 0]]);
  });
  it('checkBond rules', () => {
    expect(checkBond('+', [4, 3, 7])).toBe(true);
    expect(checkBond('+', [1, 2, 3, 6])).toBe(true);
    expect(checkBond('+', [1, 1, 1, 1, 4])).toBe(true);
    expect(checkBond('+', [1, 1, 1, 1, 5])).toBe(false);
    expect(checkBond('-', [7, 3, 4])).toBe(true);
    expect(checkBond('-', [7, 7, 0])).toBe(false);
    expect(checkBond('x', [3, 4, 12])).toBe(true);
    expect(checkBond('/', [12, 4, 3])).toBe(true);
    expect(checkBond('/', [5, 5, 1])).toBe(false);
  });

  it('times: 1 is a real factor, either side', () => {
    expect(checkBond('x', [1, 4, 4])).toBe(true);
    expect(checkBond('x', [7, 1, 7])).toBe(true);
    expect(checkBond('x', [1, 1, 1])).toBe(true);
    expect(checkBond('x', [1, 4, 5])).toBe(false);
  });

  it('times: chains of more than two factors', () => {
    expect(checkBond('x', [2, 2, 2, 8])).toBe(true);
    expect(checkBond('x', [2, 3, 4, 24])).toBe(true);
    expect(checkBond('x', [4, 3, 2, 24])).toBe(true);
    expect(checkBond('x', [2, 2, 2, 2, 16])).toBe(true);
    expect(checkBond('x', [3, 1, 2, 6])).toBe(true);
    expect(checkBond('x', [2, 2, 2, 6])).toBe(false);
    expect(checkBond('x', [2, 3, 4, 10])).toBe(false);
  });

  it('times chains turn up on a scanned board', () => {
    const grid = [[2, 2, 2, 8], [9, 9, 9, 9], [2, 3, 4, 24], [9, 9, 9, 9]];
    const texts = scanBonds(grid, ['x']).map(b => b.text);
    expect(texts).toContain('2 × 2 × 2 = 8');
    expect(texts).toContain('2 × 3 × 4 = 24');
  });
  it('ops round-trip through the URL', () => {
    expect(parseOps(opsToParam(['/']))).toEqual(['/']);
    expect(parseOps('')).toEqual(['+']);
    expect(parseOps('dm')).toEqual(['x']); // old multi-op links keep the first in OPS order
    expect(parseOps('am')).toEqual(['+', 'x']); // the one mix we allow
    expect(parseOps('ma')).toEqual(['+', 'x']);
    expect(parseOps('ams')).toEqual(['+']);
  });
  it('a + and × board has both kinds of equations, all true', () => {
    const p = generatePuzzle({ seed: 'MIX', size: 8, ops: 'am', level: 1 });
    const ops = new Set(p.bonds.map(b => b.op));
    expect([...ops].sort()).toEqual(['+', 'x']);
    for (const b of p.bonds) expect(checkBond(b.op, b.values)).toBe(true);
    const cfg = normalizeConfig({ seed: 'x y!', rows: 5, cols: 9, ops: 'd', level: 9 });
    expect(cfg).toEqual({ seed: 'XY', rows: 5, cols: 9, ops: ['/'], level: 3 });
    expect(normalizeConfig(Object.fromEntries(new URLSearchParams(configToQuery(cfg))))).toEqual(cfg);
  });
  it('daily config rotates themes and is numbered from the epoch', () => {
    expect(dailyNumber('2026-12-01')).toBe(1);
    expect(dailyNumber('2026-12-09')).toBe(9);
    expect(dailyConfig('2026-12-09').seed).toBe('DAY-2026-12-09');
    expect(dailyConfig('2026-12-06').ops).toEqual(['+']); // a Sunday
    for (let d = 1; d <= 7; d++) expect(dailyConfig(`2026-12-0${d}`).ops).toHaveLength(1);
  });
  it('factOf maps bonds onto a 12x12 table', () => {
    expect(factOf({ op: 'x', values: [3, 4, 12] })).toBe('x:3,4');
    expect(factOf({ op: '/', values: [12, 4, 3] })).toBe('/:4,3');
    expect(factOf({ op: '+', values: [1, 2, 3, 6] })).toBeNull();
  });
});

describe('scoring', () => {
  const bond = { op: 'x', cells: [[0, 0], [0, 1], [0, 2]] };
  it('combo builds within the window and caps at x2', () => {
    expect(nextStreak(0, null, 1000)).toBe(1);
    expect(nextStreak(1, 1000, 5000)).toBe(2);
    expect(nextStreak(5, 1000, 9000)).toBe(1);
    expect(comboMult(1)).toBe(1);
    expect(comboMult(9)).toBe(2);
    expect(findPoints(bond, 3)).toBe(30);
  });
  it('finish bonus and time format', () => {
    expect(finishBonus(12_900)).toBe(62);
    expect(formatMs(83_456)).toBe('1:23.4');
    expect(formatMs(5_000, { tenths: false })).toBe('0:05');
  });
});

describe('missGuard', () => {
  it('lets slips go and cools down a burst of random circles', () => {
    const g = missGuard();
    expect(g.miss(0)).toBe(0);
    expect(g.miss(4000)).toBe(0);      // slips spread out: free
    expect(g.miss(5000)).toBe(0);
    expect(g.miss(6000)).toBe(2000);   // 3 inside 3 s: cool down
    expect(g.locked(7000)).toBe(true);
    expect(g.locked(8000)).toBe(false);
    expect(g.miss(8100)).toBe(0);      // the count starts over
  });
});

describe('idleHinter', () => {
  const bonds = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];
  it('nudges after 5 quiet seconds, sticks to one bond, and resets on a find', () => {
    const h = idleHinter(5000, () => 0.5);
    expect(h.due(0, () => bonds)).toBe(null);          // starts the clock
    expect(h.due(4999, () => bonds)).toBe(null);
    expect(h.due(5000, () => bonds).key).toBe('b');
    expect(h.due(9000, () => bonds)).toBe(null);       // waits again
    expect(h.due(10000, () => bonds).key).toBe('b');   // same one
    h.reset(11000);
    expect(h.due(15000, () => bonds)).toBe(null);
    expect(h.due(16000, () => [bonds[0], bonds[2]]).key).toBe('c'); // b got found
    expect(h.due(99999, () => [])).toBe(null);
  });
});
