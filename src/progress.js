// POST /api/progress: a signed-in device reports its counters and bests and gets
// back everything the account has from its other devices. The merge rules live in
// public/math-finder/js/game/progress.js, shared with the browser.

import { currentUser } from './auth.js';
import { syncProgress } from '../public/math-finder/js/game/progress.js';

const MAX_BODY = 256 * 1024;
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export async function handleProgress(req, env) {
  if (req.method !== 'POST') return json({ error: 'not found' }, 404);
  if (!env.DB) return json({ error: 'accounts are not set up' }, 503);
  const user = await currentUser(req, env);
  if (!user) return json({ error: 'sign in first' }, 401);
  const text = await req.text();
  if (text.length > MAX_BODY) return json({ error: 'too big' }, 413);
  let incoming;
  try { incoming = JSON.parse(text); } catch { return json({ error: 'bad json' }, 400); }

  const row = await env.DB.prepare('SELECT data FROM progress WHERE email = ?').bind(user.email).first();
  let stored = null;
  try { stored = row ? JSON.parse(row.data) : null; } catch { stored = null; }
  const { acct, reply } = syncProgress(stored, incoming);
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO progress (email, data, created_at, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  ).bind(user.email, JSON.stringify(acct), now, now).run();
  return json({ ok: true, email: user.email, ...reply });
}
