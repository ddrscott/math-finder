// Room rules as plain functions over a plain state object, so they can be unit
// tested without a Durable Object. Time is always passed in (`now`), never read.
//
// Modes:
//   race — one shared board. The first player to circle a bond owns it, and
//          everyone sees it go. Scarcity is the fun, so this is the default.
//   side — side by side: everyone collects their own copy of every bond, and
//          rivals' circles stay hidden until the results.
// Rooms before 2026-12-11 called the shared mode 'claim' and the side-by-side
// mode 'race'; anything that isn't 'side' plays as shared.
// time: seconds on the clock, or 0 for "until the board is cleared" (speed run).

import { generatePuzzle, normalizeConfig, lineKey, parseOps, SIZES } from '../public/math-finder/js/game/puzzle.js';
import { findPoints, nextStreak, finishBonus } from '../public/math-finder/js/game/scoring.js';

export const COLORS = ['#E85D00', '#1FA463', '#7C4DFF', '#E8458B', '#0E9AA7', '#D4A100', '#E53935', '#5D6B7A'];
export const MAX_PLAYERS = 8;
export const COUNTDOWN_MS = 3500;
export const SPEEDRUN_CAP_MS = 20 * 60 * 1000;
export const TIMES = [60, 90, 180, 300, 0];
export const MODES = ['race', 'side'];
export const isShared = (mode) => mode !== 'side';

export function defaultSettings() {
  return { mode: 'race', size: 'M', ops: ['+'], level: 1, time: 180, seed: '' };
}

export function newState(code, now) {
  return { code, createdAt: now, nextPid: 1, players: {}, hostPid: null, settings: defaultSettings(), round: null, roundNo: 0, series: {}, emptySince: null };
}

export function cleanName(name) {
  return String(name ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || 'Player';
}

export function sanitizeSettings(input = {}, prev = defaultSettings()) {
  const s = { ...prev };
  if (input.mode === 'claim') s.mode = 'race';
  else if (MODES.includes(input.mode)) s.mode = input.mode;
  if (input.size in SIZES) s.size = input.size;
  if (input.ops != null) s.ops = parseOps(input.ops);
  if ([1, 2, 3].includes(Number(input.level))) s.level = Number(input.level);
  if (TIMES.includes(Number(input.time))) s.time = Number(input.time);
  if (input.seed != null) s.seed = String(input.seed).toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24);
  return s;
}

export function addPlayer(state, { name, token }) {
  const existing = Object.values(state.players).find(p => token && p.token === token);
  if (existing) { if (name) existing.name = cleanName(name); return existing; }
  if (Object.keys(state.players).length >= MAX_PLAYERS) return null;
  const used = new Set(Object.values(state.players).map(p => p.color));
  const pid = state.nextPid++;
  const color = COLORS.find(c => !used.has(c)) ?? COLORS[pid % COLORS.length];
  const p = { pid, name: cleanName(name), color, token };
  state.players[pid] = p;
  return p;
}

// Forget a player who left the lobby (keeps their seat during a round so a
// dropped phone can reconnect with its token and pick up where it left off).
export function removePlayerIfIdle(state, pid) {
  if (state.round && !state.round.endedAt) return false;
  if (state.round?.stats[pid]?.count) return false;
  delete state.players[pid];
  delete state.series[pid];
  return true;
}

// Host is the earliest-joined player who's connected, so a host who refreshes
// (or whose phone drops for a second) gets the crown back on reconnect.
export function electHost(state, connected) {
  const pids = [...connected].filter(p => state.players[p]).sort((a, b) => a - b);
  state.hostPid = pids[0] ?? null;
  return state.hostPid;
}

export function phaseOf(state, now) {
  const r = state.round;
  if (!r) return 'lobby';
  if (r.endedAt) return 'results';
  if (now < r.startAt) return 'countdown';
  return 'playing';
}

export function puzzleFor(round) {
  return generatePuzzle(round.cfg);
}

export function startRound(state, now, freshSeed) {
  const s = state.settings;
  const cfg = normalizeConfig({ seed: s.seed || freshSeed, size: s.size, ops: s.ops, level: s.level });
  const startAt = now + COUNTDOWN_MS;
  state.round = {
    n: ++state.roundNo,
    cfg,
    mode: s.mode,
    time: s.time,
    startAt,
    endAt: startAt + (s.time ? s.time * 1000 : SPEEDRUN_CAP_MS),
    total: generatePuzzle(cfg).total,
    finds: [],
    stats: {},
    endedAt: null,
    results: null,
  };
  return state.round;
}

function statsFor(round, pid) {
  return (round.stats[pid] ??= { score: 0, count: 0, streak: 0, bestStreak: 0, lastAt: null, misses: 0, finishedAt: null });
}

// Returns { ok:true, find } or { ok:false, reason: 'phase'|'miss'|'taken'|'dupe', by? }
export function tryFind(state, pid, a, b, now) {
  const r = state.round;
  if (!state.players[pid]) return { ok: false, reason: 'phase' };
  if (phaseOf(state, now) !== 'playing' || now >= r.endAt) return { ok: false, reason: 'phase' };
  const puzzle = puzzleFor(r);
  const key = lineKey(a, b);
  const bond = puzzle.byKey.get(key);
  const st = statsFor(r, pid);
  if (!bond) { st.misses++; st.streak = 0; return { ok: false, reason: 'miss' }; }
  if (isShared(r.mode)) {
    const owner = r.finds.find(f => f.key === key);
    if (owner) return { ok: false, reason: 'taken', by: owner.pid };
  } else if (r.finds.some(f => f.key === key && f.pid === pid)) {
    return { ok: false, reason: 'dupe' };
  }
  st.streak = nextStreak(st.streak, st.lastAt, now);
  st.bestStreak = Math.max(st.bestStreak, st.streak);
  st.lastAt = now;
  let pts = findPoints(bond, st.streak);
  st.count++;
  let bonus = 0;
  if (!isShared(r.mode) && st.count === r.total) {
    st.finishedAt = now;
    if (r.time) bonus = finishBonus(r.endAt - now);
  }
  st.score += pts + bonus;
  const find = { key, pid, t: now - r.startAt, pts, bonus, streak: st.streak, op: bond.op };
  r.finds.push(find);
  return { ok: true, find };
}

// Should the round end early? Shared: board cleared. Side by side: every connected player finished.
export function shouldEnd(state, now, connected) {
  const r = state.round;
  if (!r || r.endedAt) return false;
  if (now >= r.endAt) return true;
  if (isShared(r.mode)) return r.finds.length >= r.total;
  const active = [...connected].filter(p => state.players[p]);
  return active.length > 0 && active.every(p => r.stats[p]?.finishedAt != null);
}

export function rankings(state) {
  const r = state.round;
  const speed = !isShared(r.mode) && !r.time;
  const pids = new Set([...Object.keys(r.stats).map(Number)]);
  const rows = [...pids].filter(pid => state.players[pid]).map(pid => {
    const st = r.stats[pid];
    return { pid, score: st.score, count: st.count, finishedAt: st.finishedAt != null ? st.finishedAt - r.startAt : null, bestStreak: st.bestStreak, misses: st.misses };
  });
  const fin = (x) => (x.finishedAt == null ? Infinity : x.finishedAt);
  rows.sort(speed
    ? (a, b) => fin(a) - fin(b) || b.count - a.count || b.score - a.score
    : (a, b) => b.score - a.score || b.count - a.count || fin(a) - fin(b));
  return rows;
}

export function endRound(state, now) {
  const r = state.round;
  if (!r || r.endedAt) return null;
  r.endedAt = Math.min(now, r.endAt);
  const rows = rankings(state);
  const top = rows[0];
  const speed = !isShared(r.mode) && !r.time;
  let winners = [];
  if (top && top.count > 0) {
    winners = rows.filter(x => speed
      ? x.finishedAt === top.finishedAt && x.count === top.count
      : x.score === top.score).map(x => x.pid);
  }
  for (const pid of winners) state.series[pid] = (state.series[pid] ?? 0) + 1;
  r.results = { rows, winners };
  return r.results;
}

export function backToLobby(state) {
  state.round = null;
}

// What one player is allowed to see. Side by side, other players' finds stay
// hidden until the results, so nobody can peek at where a rival circled.
export function viewFor(state, pid, now, connected) {
  const r = state.round;
  const phase = phaseOf(state, now);
  const players = Object.values(state.players).map(p => {
    const st = r?.stats[p.pid];
    return {
      pid: p.pid, name: p.name, color: p.color,
      connected: connected.has(p.pid),
      wins: state.series[p.pid] ?? 0,
      score: st?.score ?? 0, count: st?.count ?? 0, streak: st?.streak ?? 0,
      finishedAt: st?.finishedAt != null ? st.finishedAt - r.startAt : null,
    };
  }).sort((a, b) => a.pid - b.pid);
  let round = null;
  if (r) {
    const showAll = isShared(r.mode) || phase === 'results';
    round = {
      n: r.n, cfg: r.cfg, mode: r.mode, time: r.time, total: r.total,
      startAt: r.startAt, endAt: r.endAt, endedAt: r.endedAt,
      finds: showAll ? r.finds : r.finds.filter(f => f.pid === pid),
      results: r.results,
    };
  }
  return { t: 'state', you: pid, code: state.code, hostPid: state.hostPid, phase, now, settings: state.settings, players, round };
}
