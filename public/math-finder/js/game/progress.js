// Progress sync rules, shared by the browser (store.js, account.js) and the Worker
// (src/progress.js). Pure functions, no storage.
//
// Each device keeps its own counters in localStorage (album stickers and stats),
// and an account keeps one slot per device. Totals are the sum of the slots, so
// playing on a phone and a tablet adds up instead of one overwriting the other,
// and syncing twice never double counts: a slot only ever grows, and merging two
// copies of the same slot takes the larger of each number.
//
// Stored per account:
//   { devices: { <device id>: { facts, stats, at } }, bests: { <key>: {ms,…} }, name }
// A device sends:
//   { device, facts, stats, bests, name, named }
// and gets back the other devices' totals, the merged bests, and the account's name.

export const MAX_DEVICES = 30;
export const MAX_BESTS = 3000;
export const ARCHIVE = 'archived';

const FACT = /^[+\-x/]:\d{1,2},\d{1,2}$/;
const BEST = /^(pb-[\w|.\-+/]{1,80}|daily-\d{4}-\d{2}-\d{2}|hi-rush-(?:[asmd]|am)-L[1-3])$/;
const DEVICE = /^[\w-]{1,64}$/;
const OPS = ['+', '-', 'x', '/'];

const count = (v) => (Number.isFinite(v) && v > 0 ? Math.min(Math.floor(v), 1e9) : 0);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

export const emptyStats = () => ({ bonds: 0, games: 0, wins: 0, bestStreak: 0, byOp: {} });

export function isBestKey(k) { return BEST.test(k); }

export function cleanFacts(raw) {
  const out = {};
  if (isObj(raw)) for (const [k, v] of Object.entries(raw)) if (FACT.test(k) && count(v)) out[k] = count(v);
  return out;
}

export function cleanStats(raw) {
  const s = emptyStats();
  if (!isObj(raw)) return s;
  for (const k of ['bonds', 'games', 'wins', 'bestStreak']) s[k] = count(raw[k]);
  if (isObj(raw.byOp)) for (const op of OPS) if (count(raw.byOp[op])) s.byOp[op] = count(raw.byOp[op]);
  return s;
}

// hi-* keys are high scores (higher wins); the rest are times (faster wins).
const isScore = (k) => k.startsWith('hi-');
export const better = (k, a, b) => (isScore(k) ? a.score > b.score : a.ms < b.ms);

function cleanBest(v, k) {
  if (isScore(k)) {
    if (!isObj(v) || !Number.isFinite(v.score) || v.score <= 0) return null;
    const b = { score: count(v.score), at: count(v.at) };
    for (const f of ['finds', 'top']) if (v[f] != null) b[f] = count(v[f]);
    return b;
  }
  if (!isObj(v) || !Number.isFinite(v.ms) || v.ms <= 0) return null;
  const b = { ms: Math.round(v.ms), at: count(v.at) };
  if (Array.isArray(v.splits) && v.splits.length <= 200) b.splits = v.splits.map(count);
  for (const k of ['misses', 'hints']) if (v[k] != null) b[k] = count(v[k]);
  return b;
}

export function cleanBests(raw) {
  const out = {};
  if (isObj(raw)) for (const [k, v] of Object.entries(raw)) { const b = BEST.test(k) && cleanBest(v, k); if (b) out[k] = b; }
  return out;
}

// Two copies of the same device's counters: the larger of each number.
export function maxSlot(a = {}, b = {}) {
  const facts = { ...a.facts };
  for (const [k, v] of Object.entries(b.facts || {})) facts[k] = Math.max(facts[k] || 0, v);
  const sa = a.stats || emptyStats(), sb = b.stats || emptyStats();
  const stats = emptyStats();
  for (const k of ['bonds', 'games', 'wins', 'bestStreak']) stats[k] = Math.max(sa[k] || 0, sb[k] || 0);
  for (const op of OPS) { const v = Math.max(sa.byOp?.[op] || 0, sb.byOp?.[op] || 0); if (v) stats.byOp[op] = v; }
  return { facts, stats, at: Math.max(a.at || 0, b.at || 0) };
}

// Different devices' counters: added up (a best combo is the best of them).
export function sumSlots(slots) {
  const facts = {}, stats = emptyStats();
  let at = 0;
  for (const s of slots) {
    for (const [k, v] of Object.entries(s.facts || {})) facts[k] = (facts[k] || 0) + v;
    const st = s.stats || {};
    for (const k of ['bonds', 'games', 'wins']) stats[k] += st[k] || 0;
    stats.bestStreak = Math.max(stats.bestStreak, st.bestStreak || 0);
    for (const op of OPS) if (st.byOp?.[op]) stats.byOp[op] = (stats.byOp[op] || 0) + st.byOp[op];
    at = Math.max(at, s.at || 0);
  }
  return { facts, stats, at };
}

// The faster time or higher score wins; a tie keeps the earlier one.
export function mergeBests(a = {}, b = {}) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) if (!out[k] || better(k, v, out[k])) out[k] = v;
  const keys = Object.keys(out);
  if (keys.length > MAX_BESTS) {
    keys.sort((x, y) => (out[y].at || 0) - (out[x].at || 0));
    for (const k of keys.slice(MAX_BESTS)) delete out[k];
  }
  return out;
}

// Server side of a sync: fold one device's report into the account.
export function syncProgress(stored, incoming, now = Date.now()) {
  const acct = {
    devices: isObj(stored?.devices) ? { ...stored.devices } : {},
    bests: isObj(stored?.bests) ? stored.bests : {},
    name: typeof stored?.name === 'string' ? stored.name : '',
  };
  const device = typeof incoming?.device === 'string' && DEVICE.test(incoming.device) && incoming.device !== ARCHIVE ? incoming.device : null;
  if (device) {
    const mine = { facts: cleanFacts(incoming.facts), stats: cleanStats(incoming.stats), at: now };
    acct.devices[device] = maxSlot(acct.devices[device], mine);
  }
  // Too many devices: the oldest are added into one archive slot, so nothing is lost.
  const ids = Object.keys(acct.devices).filter(id => id !== ARCHIVE);
  if (ids.length > MAX_DEVICES) {
    ids.sort((x, y) => (acct.devices[x].at || 0) - (acct.devices[y].at || 0));
    const old = ids.slice(0, ids.length - MAX_DEVICES);
    acct.devices[ARCHIVE] = sumSlots([acct.devices[ARCHIVE] || {}, ...old.map(id => acct.devices[id])]);
    for (const id of old) delete acct.devices[id];
  }
  acct.bests = mergeBests(acct.bests, cleanBests(incoming?.bests));
  const name = typeof incoming?.name === 'string' ? incoming.name.trim().slice(0, 16) : '';
  if (name && (incoming.named || !acct.name)) acct.name = name;

  const others = sumSlots(Object.entries(acct.devices).filter(([id]) => id !== device).map(([, s]) => s));
  return { acct, reply: { others: { facts: others.facts, stats: others.stats }, bests: acct.bests, name: acct.name } };
}
