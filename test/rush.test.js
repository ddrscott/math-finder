import { describe, it, expect } from 'vitest';
import { createRush, clearBond, rushPoints, MIN_BONDS } from '../public/math-finder/js/game/rush.js';
import { checkBond } from '../public/math-finder/js/game/puzzle.js';

function play(seed, op, level, turns) {
  const ops = op === '+x' ? ['+', 'x'] : [op];
  const s = createRush({ seed, ops, level });
  const log = [];
  for (let t = 0; t < turns; t++) {
    const b = s.bonds[t % s.bonds.length];
    const { fell } = clearBond(s, b);
    log.push({ count: s.bonds.length, grid: s.grid.map(r => r.join(' ')).join('/'), fell });
    for (const x of s.bonds) {
      expect(ops).toContain(x.op);
      expect(checkBond(x.op, x.cells.map(([r, c]) => s.grid[r][c]))).toBe(true);
    }
  }
  return log;
}

describe('rush', () => {
  it('scores numbers × biggest number', () => {
    expect(rushPoints({ values: [2, 5, 7] })).toBe(21);
    expect(rushPoints({ values: [9, 5, 4] })).toBe(27);
    expect(rushPoints({ values: [1, 1, 1, 1, 4] })).toBe(20);
    expect(rushPoints({ values: [2, 5, 7] }, 5)).toBe(42);
  });

  for (const op of ['+', '-', 'x', '/', '+x']) {
    it(`never runs dry on ${op} over 300 clears`, () => {
      for (const level of [1, 2, 3]) {
        const log = play(`T${op}${level}`, op, level, 300);
        expect(Math.min(...log.map(l => l.count))).toBeGreaterThanOrEqual(MIN_BONDS);
      }
    });
  }

  it('is deterministic from the seed and the finds', () => {
    expect(play('SAME', '+', 2, 40).map(l => l.grid)).toEqual(play('SAME', '+', 2, 40).map(l => l.grid));
  });

  it('a cleared cell is filled by what was above it', () => {
    const s = createRush({ seed: 'GRAV', ops: ['+'], level: 1 });
    const before = s.grid.map(r => r.slice());
    const b = s.bonds.find(x => x.cells[0][1] === x.cells.at(-1)[1]) || s.bonds[0];
    const { fell } = clearBond(s, b);
    for (let c = 0; c < s.cols; c++) for (let r = 0; r < s.rows; r++) {
      const from = r - fell[r][c];
      if (from >= 0) expect(s.grid[r][c]).toBe(before[from][c]);
    }
  });
});
