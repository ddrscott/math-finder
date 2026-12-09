// localStorage is shared across askscottpierce.com, so every key is prefixed.
import { factOf } from './game/puzzle.js';

const P = 'math-finder-';

export function get(key, fallback = null) {
  try { const v = localStorage.getItem(P + key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
}
export function set(key, value) {
  try { localStorage.setItem(P + key, JSON.stringify(value)); } catch { /* private mode */ }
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
export function recordFind(bond) {
  const album = get('album', { facts: {} });
  const f = factOf(bond);
  let fresh = false;
  if (f) { fresh = !album.facts[f]; album.facts[f] = (album.facts[f] || 0) + 1; }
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
