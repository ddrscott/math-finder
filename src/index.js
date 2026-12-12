// Worker entry. The app owns only askscottpierce.com/math-finder/*; static files
// are served by the assets binding before this code runs, so only /api/* (room
// API, room sockets, daily board) wakes the Worker.

import { CODE_ALPHABET } from '../public/math-finder/js/game/rng.js';
import { isDateString } from '../public/math-finder/js/game/puzzle.js';

import { handleAuth } from './auth.js';
import { handleProgress } from './progress.js';

export { GameRoom } from './room.js';
export { DailyBoard } from './daily.js';

const BASE = '/math-finder';
const CODE_LEN = 4;

function randomCode() {
  const buf = new Uint8Array(CODE_LEN);
  crypto.getRandomValues(buf);
  let code = '';
  for (const b of buf) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return code;
}

const validCode = (c) => new RegExp(`^[${CODE_ALPHABET}]{${CODE_LEN}}$`).test(c);
const json = (obj, status = 200) => Response.json(obj, { status, headers: { 'cache-control': 'no-store' } });

// Daily boards accept today (in any time zone) plus a day either side.
function dateIsCurrent(date) {
  const diff = Math.abs(Date.parse(date + 'T12:00:00Z') - Date.now());
  return diff <= 36 * 60 * 60 * 1000;
}

async function handleApi(request, env, sub) {
  // A form on another site can post here, and only a same-origin page may change things.
  if (request.method === 'POST') {
    const origin = request.headers.get('Origin');
    if (origin && origin !== new URL(request.url).origin) return json({ error: 'cross-origin' }, 403);
  }

  const auth = await handleAuth(request, env, sub);
  if (auth) return auth;
  if (sub === '/api/progress') return handleProgress(request, env);

  if (sub === '/api/rooms' && request.method === 'POST') {
    for (let i = 0; i < 8; i++) {
      const code = randomCode();
      if (await env.ROOM.getByName(code).create(code)) return json({ code });
    }
    return json({ error: 'could not allocate room' }, 503);
  }

  let m = sub.match(/^\/api\/rooms\/([A-Za-z0-9]+)$/);
  if (m && request.method === 'GET') {
    const code = m[1].toUpperCase();
    if (!validCode(code)) return json({ ok: false }, 404);
    const info = await env.ROOM.getByName(code).info();
    return json(info, info.ok ? 200 : 404);
  }

  m = sub.match(/^\/api\/ws\/([A-Za-z0-9]+)$/);
  if (m) {
    const code = m[1].toUpperCase();
    if (!validCode(code)) return new Response('bad code', { status: 400 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    return env.ROOM.getByName(code).fetch(request);
  }

  m = sub.match(/^\/api\/daily\/(\d{4}-\d{2}-\d{2})$/);
  if (m) {
    const date = m[1];
    if (!isDateString(date)) return json({ error: 'bad date' }, 400);
    const board = env.DAILY.getByName(date);
    if (request.method === 'GET') {
      const me = new URL(request.url).searchParams.get('me');
      return json(await board.top(date, me));
    }
    if (request.method === 'POST') {
      if (!dateIsCurrent(date)) return json({ ok: false, error: 'that daily is closed' }, 400);
      let body;
      try { body = await request.json(); } catch { return json({ ok: false, error: 'bad json' }, 400); }
      const res = await board.submit(date, body);
      return json(res, res.ok ? 200 : 400);
    }
  }

  return json({ error: 'not found' }, 404);
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path !== BASE && !path.startsWith(`${BASE}/`)) return new Response('Not found', { status: 404 });
    const sub = path.slice(BASE.length) || '/';
    if (sub.startsWith('/api/')) return handleApi(request, env, sub);
    return env.ASSETS.fetch(request);
  },
};
