import { describe, it, expect } from 'vitest';
import { syncProgress, MAX_DEVICES, ARCHIVE } from '../public/math-finder/js/game/progress.js';

const report = (device, facts, stats, extra = {}) => ({ device, facts, stats, bests: {}, ...extra });

describe('progress sync', () => {
  it('adds up devices and never double counts a repeat sync', () => {
    let acct = null;
    ({ acct } = syncProgress(acct, report('phone', { '+:1,2': 2 }, { bonds: 2, games: 1, wins: 1, bestStreak: 3, byOp: { '+': 2 } })));
    ({ acct } = syncProgress(acct, report('tablet', { '+:1,2': 1, 'x:3,4': 1 }, { bonds: 2, games: 1, wins: 0, bestStreak: 5, byOp: { '+': 1, x: 1 } })));
    // the phone syncs again with nothing new
    const { acct: a2, reply } = syncProgress(acct, report('phone', { '+:1,2': 2 }, { bonds: 2, games: 1, wins: 1, bestStreak: 3, byOp: { '+': 2 } }));
    expect(reply.others.facts).toEqual({ '+:1,2': 1, 'x:3,4': 1 });
    expect(reply.others.stats).toMatchObject({ bonds: 2, games: 1, bestStreak: 5 });
    expect(Object.keys(a2.devices)).toEqual(['phone', 'tablet']);
    expect(a2.devices.phone.stats.bonds).toBe(2);
  });

  it('a stale report never shrinks a device', () => {
    const { acct } = syncProgress(null, report('d', { '+:1,1': 5 }, { bonds: 5 }));
    const { acct: a2 } = syncProgress(acct, report('d', { '+:1,1': 1 }, { bonds: 1 }));
    expect(a2.devices.d.facts['+:1,1']).toBe(5);
    expect(a2.devices.d.stats.bonds).toBe(5);
  });

  it('keeps the faster best time and drops junk', () => {
    let { acct } = syncProgress(null, report('a', {}, {}, { bests: { 'pb-abc|8x8|a|L1': { ms: 9000, at: 1 }, 'daily-2026-12-12': { ms: 5000, at: 1 } } }));
    const { reply } = syncProgress(acct, report('b', { 'evil': 9, '+:1,1': -3 }, { bonds: 'lots' }, { bests: { 'pb-abc|8x8|a|L1': { ms: 7000, at: 2 }, 'daily-2026-12-12': { ms: 6000 }, 'name': { ms: 1 } } }));
    expect(reply.bests['pb-abc|8x8|a|L1'].ms).toBe(7000);
    expect(reply.bests['daily-2026-12-12'].ms).toBe(5000);
    expect(reply.bests.name).toBeUndefined();
    ({ acct } = syncProgress(acct, report('b', { 'evil': 9 }, { bonds: 'lots' })));
    expect(acct.devices.b).toMatchObject({ facts: {}, stats: { bonds: 0 } });
  });

  it('keeps the higher Rush score', () => {
    const { acct } = syncProgress(null, report('a', {}, {}, { bests: { 'hi-rush-m-L2': { score: 900, at: 1 } } }));
    const { reply } = syncProgress(acct, report('b', {}, {}, { bests: { 'hi-rush-m-L2': { score: 400, at: 2 }, 'hi-rush-a-L1': { ms: 5 } } }));
    expect(reply.bests['hi-rush-m-L2'].score).toBe(900);
    expect(reply.bests['hi-rush-a-L1']).toBeUndefined();
  });

  it('folds the oldest devices into an archive instead of losing them', () => {
    let acct = null;
    for (let i = 0; i <= MAX_DEVICES + 2; i++) ({ acct } = syncProgress(acct, report(`d${i}`, { '+:1,1': 1 }, { bonds: 1 }), 1000 + i));
    expect(Object.keys(acct.devices).length).toBe(MAX_DEVICES + 1);
    expect(acct.devices[ARCHIVE].stats.bonds).toBe(3);
    const { reply } = syncProgress(acct, report('new', {}, {}));
    expect(reply.others.stats.bonds).toBe(MAX_DEVICES + 3);
  });

  it('a device that picked a name sets the account name; a fresh one gets it', () => {
    let { acct, reply } = syncProgress(null, report('a', {}, {}, { name: 'Nathan', named: true }));
    expect(reply.name).toBe('Nathan');
    ({ acct, reply } = syncProgress(acct, report('b', {}, {}, { name: 'Zippy Owl', named: false })));
    expect(reply.name).toBe('Nathan');
  });
});
