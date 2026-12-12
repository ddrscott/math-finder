// localStorage is shared across askscottpierce.com, so every key is prefixed.
import { factOf } from './game/puzzle.js';
import { isBestKey, emptyStats, sumSlots, better } from './game/progress.js';

const P = 'math-finder-';
const PROGRESS = new Set(['album', 'stats', 'name', 'named']);

export function get(key, fallback = null) {
  try { const v = localStorage.getItem(P + key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
}
export function set(key, value, { quiet = false } = {}) {
  try { localStorage.setItem(P + key, JSON.stringify(value)); } catch { /* private mode */ }
  // account.js syncs progress to a signed-in account when this fires
  if (!quiet && (PROGRESS.has(key) || isBestKey(key))) dispatchEvent(new Event('mf-progress'));
}

const ADJ = ['Speedy', 'Clever', 'Sneaky', 'Mighty', 'Happy', 'Brave', 'Zippy', 'Lucky', 'Jolly', 'Cosmic', 'Sunny', 'Turbo', 'Fuzzy', 'Super'];
const ANIMAL = ['Otter', 'Panda', 'Fox', 'Koala', 'Tiger', 'Gecko', 'Owl', 'Llama', 'Narwhal', 'Hedgehog', 'Penguin', 'Moose', 'Badger', 'Axolotl'];

export function funName() {
  const r = (a) => a[Math.floor(Math.random() * a.length)];
  return `${r(ADJ)} ${r(ANIMAL)}`.slice(0, 16);
}

export function playerName() {
  let n = get('name');
  if (!n) { n = funName(); set('name', n); }
  return n;
}

export function uid() {
  let id = get('uid');
  if (!id) { id = crypto.randomUUID(); set('uid', id); }
  return id;
}

// ---- lifetime collection ----
// `album` and `stats` count what was played on this device. `remote` is what the
// signed-in account has from its other devices (game/progress.js); the album
// page shows the two added up.
export const remote = () => get('remote') || { facts: {}, stats: emptyStats() };

export function totals() {
  const r = remote();
  return sumSlots([{ facts: get('album', { facts: {} }).facts, stats: get('stats', emptyStats()) }, r]);
}

// Everything a device reports when it syncs.
export function snapshot() {
  const bests = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(P) && isBestKey(k.slice(P.length))) bests[k.slice(P.length)] = get(k.slice(P.length));
  }
  return { device: uid(), facts: get('album', { facts: {} }).facts, stats: get('stats', emptyStats()), bests, name: get('name', ''), named: !!get('named') };
}

// Take in what the account sent back, without setting off another sync.
export function applySync({ others, bests, name }) {
  if (others) set('remote', others, { quiet: true });
  for (const [k, v] of Object.entries(bests || {})) {
    const mine = get(k);
    if (!mine || better(k, v, mine)) set(k, v, { quiet: true });
  }
  if (name && !get('named')) { set('name', name, { quiet: true }); set('named', true, { quiet: true }); }
}

export function recordFind(bond) {
  const album = get('album', { facts: {} });
  const f = factOf(bond);
  let fresh = false;
  if (f) { fresh = !album.facts[f] && !remote().facts[f]; album.facts[f] = (album.facts[f] || 0) + 1; }
  set('album', album);
  const stats = get('stats', { bonds: 0, games: 0, wins: 0, bestStreak: 0, byOp: {} });
  stats.bonds++;
  stats.byOp[bond.op] = (stats.byOp[bond.op] || 0) + 1;
  set('stats', stats);
  return fresh;
}

export function recordGame({ won = false, streak = 0 } = {}) {
  const stats = get('stats', { bonds: 0, games: 0, wins: 0, bestStreak: 0, byOp: {} });
  stats.games++;
  if (won) stats.wins++;
  stats.bestStreak = Math.max(stats.bestStreak, streak);
  set('stats', stats);
}
