// DailyBoard: one Durable Object per date, holding that day's speed-run times.
// A submission lists every bond the player circled; the server rebuilds the
// day's puzzle from its seed and only accepts a run that found all of them.
// Times are still reported by the client, so this is a friendly board, not an
// anti-cheat system.

import { DurableObject } from 'cloudflare:workers';
import { generatePuzzle, dailyConfig } from '../public/math-finder/js/game/puzzle.js';

const KEEP = 100;
const MIN_MS_PER_BOND = 350;

export class DailyBoard extends DurableObject {
  async top(date, me) {
    const entries = (await this.ctx.storage.get('entries')) ?? [];
    const idx = me ? entries.findIndex(e => e.id === me) : -1;
    return {
      date,
      count: entries.length,
      top: entries.slice(0, 20).map(publicEntry),
      you: idx >= 0 ? { rank: idx + 1, ...publicEntry(entries[idx]) } : null,
    };
  }

  async submit(date, body) {
    const puzzle = generatePuzzle(dailyConfig(date));
    const found = new Set(Array.isArray(body.found) ? body.found.map(String) : []);
    if (found.size !== puzzle.total || !puzzle.bonds.every(b => found.has(b.key))) {
      return { ok: false, error: 'incomplete run' };
    }
    const ms = Math.round(Number(body.ms));
    if (!Number.isFinite(ms) || ms < puzzle.total * MIN_MS_PER_BOND || ms > 6 * 60 * 60 * 1000) {
      return { ok: false, error: 'implausible time' };
    }
    const id = String(body.id ?? '').slice(0, 40);
    if (!id) return { ok: false, error: 'missing id' };
    const name = String(body.name ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || 'Player';
    const entry = { id, name, ms, misses: Math.max(0, Number(body.misses) | 0), hints: Math.max(0, Number(body.hints) | 0), at: Date.now() };

    const entries = (await this.ctx.storage.get('entries')) ?? [];
    const prev = entries.findIndex(e => e.id === id);
    if (prev >= 0) {
      if (entries[prev].ms <= ms) { entries[prev].name = name; } else { entries[prev] = entry; }
    } else {
      entries.push(entry);
    }
    entries.sort((a, b) => a.ms - b.ms || a.at - b.at);
    entries.length = Math.min(entries.length, KEEP);
    await this.ctx.storage.put('entries', entries);
    return { ok: true, ...(await this.top(date, id)) };
  }
}

function publicEntry(e) {
  return { name: e.name, ms: e.ms, misses: e.misses, hints: e.hints };
}
