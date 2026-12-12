import { describe, it, expect } from 'vitest';
import { newState, addPlayer, startRound, tryFind, shouldEnd, endRound, viewFor, phaseOf, sanitizeSettings, electHost, removePlayerIfIdle, COUNTDOWN_MS, MAX_PLAYERS } from '../src/logic.js';
import { generatePuzzle } from '../public/math-finder/js/game/puzzle.js';

function room(settings = {}) {
  const st = newState('ABCD', 0);
  const a = addPlayer(st, { name: 'Ann', token: 'ta' });
  const b = addPlayer(st, { name: 'Bob', token: 'tb' });
  st.settings = sanitizeSettings({ seed: 'TEST', size: 'S', ops: 'a', level: 1, mode: 'side', ...settings }, st.settings);
  const r = startRound(st, 1000, 'UNUSED');
  const t0 = r.startAt;
  const bonds = generatePuzzle(r.cfg).bonds;
  const ends = (bd) => [bd.cells[0], bd.cells.at(-1)];
  return { st, a, b, r, t0, bonds, ends };
}

describe('lobby', () => {
  it('reconnecting with a token keeps the same player', () => {
    const st = newState('ABCD', 0);
    const p = addPlayer(st, { name: 'Ann', token: 't1' });
    expect(addPlayer(st, { name: 'Annie', token: 't1' }).pid).toBe(p.pid);
    expect(st.players[p.pid].name).toBe('Annie');
  });
  it('caps players and gives distinct colors', () => {
    const st = newState('ABCD', 0);
    for (let i = 0; i < MAX_PLAYERS; i++) addPlayer(st, { name: 'p' + i, token: 't' + i });
    expect(new Set(Object.values(st.players).map(p => p.color)).size).toBe(MAX_PLAYERS);
    expect(addPlayer(st, { name: 'late', token: 'zz' })).toBeNull();
  });
  it('host falls to the lowest connected pid', () => {
    const st = newState('ABCD', 0);
    addPlayer(st, { name: 'a', token: 'a' }); addPlayer(st, { name: 'b', token: 'b' });
    expect(electHost(st, new Set([1, 2]))).toBe(1);
    expect(electHost(st, new Set([2]))).toBe(2);
    expect(electHost(st, new Set([1, 2]))).toBe(1); // back on reconnect
  });
  it('sanitizes settings', () => {
    const s = sanitizeSettings({ mode: 'evil', size: 'XL', time: 7, level: 3, ops: 'md', seed: 'a b<c>' });
    expect(s).toMatchObject({ mode: 'race', size: 'M', time: 180, level: 3, ops: ['x'], seed: 'ABC' });
    expect(sanitizeSettings({ mode: 'claim' }).mode).toBe('race'); // old name for the shared board
    expect(sanitizeSettings({ mode: 'side' }).mode).toBe('side');
  });
  it('idle players can be forgotten, but not mid-round', () => {
    const { st, b } = room();
    expect(removePlayerIfIdle(st, b.pid)).toBe(false);
  });
});

describe('side by side', () => {
  it('rejects finds during the countdown', () => {
    const { st, a, bonds, ends } = room();
    expect(phaseOf(st, 1500)).toBe('countdown');
    expect(tryFind(st, a.pid, ...ends(bonds[0]), 1500)).toEqual({ ok: false, reason: 'phase' });
  });
  it('scores, rejects dupes and misses, both players can find the same bond', () => {
    const { st, a, b, t0, bonds, ends } = room();
    const r1 = tryFind(st, a.pid, ...ends(bonds[0]), t0 + 100);
    expect(r1.ok).toBe(true);
    expect(tryFind(st, a.pid, ...ends(bonds[0]).reverse(), t0 + 200).reason).toBe('dupe');
    expect(tryFind(st, b.pid, ...ends(bonds[0]), t0 + 300).ok).toBe(true);
    expect(tryFind(st, a.pid, [0, 0], [0, 0], t0 + 400).reason).toBe('miss');
    expect(st.round.stats[a.pid].misses).toBe(1);
    expect(st.round.stats[a.pid].streak).toBe(0);
  });
  it('hides rivals finds until results', () => {
    const { st, a, b, t0, bonds, ends } = room();
    tryFind(st, a.pid, ...ends(bonds[0]), t0 + 100);
    const live = new Set([a.pid, b.pid]);
    expect(viewFor(st, b.pid, t0 + 200, live).round.finds).toHaveLength(0);
    expect(viewFor(st, a.pid, t0 + 200, live).round.finds).toHaveLength(1);
    expect(viewFor(st, b.pid, t0 + 200, live).players.find(p => p.pid === a.pid).count).toBe(1);
    endRound(st, t0 + 300);
    expect(viewFor(st, b.pid, t0 + 400, live).round.finds).toHaveLength(1);
  });
  it('clearing the board earns a finish bonus and ends when all connected finish', () => {
    const { st, a, b, t0, bonds, ends } = room();
    bonds.forEach((bd, i) => tryFind(st, a.pid, ...ends(bd), t0 + 1000 * (i + 1)));
    const sa = st.round.stats[a.pid];
    expect(sa.finishedAt).not.toBeNull();
    expect(sa.score).toBeGreaterThan(bonds.length * 10 + 50);
    const now = t0 + 1000 * bonds.length;
    expect(shouldEnd(st, now, new Set([a.pid, b.pid]))).toBe(false);
    expect(shouldEnd(st, now, new Set([a.pid]))).toBe(true);
    const res = endRound(st, now);
    expect(res.winners).toEqual([a.pid]);
    expect(st.series[a.pid]).toBe(1);
  });
  it('time up ends the round; nobody scoring means no winner', () => {
    const { st, a, r } = room({ time: 60 });
    expect(shouldEnd(st, r.endAt, new Set([a.pid]))).toBe(true);
    expect(endRound(st, r.endAt + 5).winners).toEqual([]);
    expect(st.round.endedAt).toBe(r.endAt);
    expect(endRound(st, r.endAt + 10)).toBeNull();
  });
  it('speed run ranks by finish time, not score', () => {
    const { st, a, b, t0, bonds, ends } = room({ time: 0 });
    // Ann builds big combos but finishes later; Bob is slow and steady but done first
    bonds.forEach((bd, i) => tryFind(st, b.pid, ...ends(bd), t0 + 8000 * (i + 1)));
    const bobDone = t0 + 8000 * bonds.length;
    bonds.forEach((bd, i) => tryFind(st, a.pid, ...ends(bd), bobDone + 100 * (i + 1)));
    const res = endRound(st, bobDone + 100 * (bonds.length + 1));
    expect(res.rows[0].pid).toBe(b.pid);
    expect(res.winners).toEqual([b.pid]);
  });
});

describe('race (shared board)', () => {
  it('is the default mode', () => {
    expect(newState('ABCD', 0).settings.mode).toBe('race');
  });
  it('first circle owns it; board clear ends the round', () => {
    const { st, a, b, t0, bonds, ends } = room({ mode: 'race' });
    expect(tryFind(st, a.pid, ...ends(bonds[0]), t0 + 10).ok).toBe(true);
    expect(tryFind(st, b.pid, ...ends(bonds[0]), t0 + 20)).toEqual({ ok: false, reason: 'taken', by: a.pid });
    bonds.slice(1).forEach((bd, i) => tryFind(st, b.pid, ...ends(bd), t0 + 100 * (i + 2)));
    expect(shouldEnd(st, t0 + 99999, new Set([a.pid, b.pid]))).toBe(true);
    expect(viewFor(st, a.pid, t0 + 50, new Set([a.pid])).round.finds.length).toBe(bonds.length);
    const res = endRound(st, t0 + 99999);
    expect(res.winners).toEqual([b.pid]);
  });
});

describe('rooms saved before the rename', () => {
  it("a round stored as 'claim' plays as the shared board", () => {
    const { st, a, b, t0, bonds, ends } = room({ mode: 'race' });
    st.round.mode = 'claim';
    expect(tryFind(st, a.pid, ...ends(bonds[0]), t0 + 10).ok).toBe(true);
    expect(tryFind(st, b.pid, ...ends(bonds[0]), t0 + 20).reason).toBe('taken');
    expect(viewFor(st, b.pid, t0 + 30, new Set([a.pid, b.pid])).round.finds).toHaveLength(1);
  });
});
