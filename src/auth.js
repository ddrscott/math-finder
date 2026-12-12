// Accounts, so a player's album follows them to another device. Passwordless:
// an emailed 6-digit code (plus a one-click link carrying it), or Google. Either
// way the result is a verified email, which becomes a 30-day session cookie.
// Only hashes of codes and session tokens are stored. Ported from Tasks
// (~/code/todo-agent/src/auth.ts and sso.ts).
//
// Anyone may sign up: there's no allow list. To keep the email form from being
// used to spam strangers, codes are rate limited per address and per IP.

const BASE = '/math-finder';
const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_ATTEMPTS = 5;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const EMAIL_GUESSES_PER_HOUR = 10;
const EMAIL_GUESSES_PER_DAY = 20;
const IP_GUESSES_PER_HOUR = 30;
const IP_SENDS_PER_HOUR = 6;
const EMAIL_SENDS_PER_DAY = 10;
const SESSION_TTL_S = 30 * 24 * 60 * 60;
const COOKIE = 'mf_sid';
const SSO_COOKIE = 'mf_sso';
const SSO_TTL_S = 10 * 60;

const enc = new TextEncoder();
const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });

export async function sha256(s) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomToken = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const sha256b64url = async (s) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))));

export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function randomCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return n.toString().padStart(6, '0');
}

function cookieValue(req, name) {
  for (const part of (req.headers.get('Cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

const secure = (req) => (new URL(req.url).protocol === 'https:' ? '; Secure' : '');
const sessionCookie = (req, token, maxAge) => `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=${BASE}; Max-Age=${maxAge}${secure(req)}`;

async function createSession(req, env, email) {
  const token = randomToken();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (token_hash, email, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .bind(await sha256(token), email, now + SESSION_TTL_S * 1000, now),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM login_limits WHERE window_start < ?').bind(now - DAY_MS),
  ]);
  return sessionCookie(req, token, SESSION_TTL_S);
}

export async function currentUser(req, env) {
  const token = cookieValue(req, COOKIE);
  if (!token || !env.DB) return null;
  const row = await env.DB.prepare('SELECT email FROM sessions WHERE token_hash = ? AND expires_at > ?')
    .bind(await sha256(token), Date.now()).first();
  return row ? { email: row.email } : null;
}

// Count one try against `key` and say whether it's within budget. One atomic
// statement, so parallel requests can't all read the same count.
async function spend(env, key, max, windowMs) {
  const now = Date.now();
  const row = await env.DB.prepare(
    `INSERT INTO login_limits (key, window_start, guesses) VALUES (?1, ?2, 1)
     ON CONFLICT(key) DO UPDATE SET
       guesses = CASE WHEN window_start <= ?3 THEN 1 ELSE guesses + 1 END,
       window_start = CASE WHEN window_start <= ?3 THEN ?2 ELSE window_start END
     RETURNING guesses`,
  ).bind(key, now, now - windowMs).first();
  return !!row && row.guesses <= max;
}

async function start(req, env) {
  const body = await req.json().catch(() => ({}));
  const email = normalizeEmail(body.email);
  if (!email) return json({ error: 'That doesn’t look like an email address.' }, 400);

  const prev = await env.DB.prepare('SELECT sent_at FROM login_codes WHERE email = ?').bind(email).first();
  if (prev && Date.now() - prev.sent_at < RESEND_COOLDOWN_MS) {
    return json({ error: 'A code was just sent. Check your inbox, or try again in a few seconds.' }, 429);
  }
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (!(await spend(env, `send-ip:${ip}`, IP_SENDS_PER_HOUR, HOUR_MS)) || !(await spend(env, `send-email:${email}`, EMAIL_SENDS_PER_DAY, DAY_MS))) {
    return json({ error: 'Too many codes sent. Try again later.' }, 429);
  }

  const code = randomCode();
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO login_codes (email, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, ?, 0, ?)
     ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at,
       attempts = 0, sent_at = excluded.sent_at`,
  ).bind(email, await sha256(`${email}:${code}`), now + CODE_TTL_MS, now).run();

  // The link opens the app, which submits the code from JavaScript. A plain GET
  // that signed you in would be burned by mail scanners that prefetch links.
  const link = `${new URL(req.url).origin}${BASE}/?email=${encodeURIComponent(email)}&code=${code}`;

  if (env.DEV_LOGIN_CODES === '1') {
    console.log(`[dev] login code for ${email}: ${code}  ${link}`);
    return json({ ok: true, devCode: code });
  }
  try {
    await env.EMAIL.send({
      from: { email: env.EMAIL_FROM, name: 'Math Finder' },
      to: email,
      subject: `${code} is your Math Finder code`,
      text: `Your Math Finder sign-in code is ${code}\n\nOr sign in with this link:\n${link}\n\nThe code expires in 10 minutes. If you didn't ask for it, you can ignore this email.`,
      html: emailHtml(code, link),
    });
  } catch (e) {
    console.error('login email failed', e?.code, e?.message);
    return json({ error: 'We couldn’t send the email. Try again in a minute.' }, 502);
  }
  return json({ ok: true });
}

async function verify(req, env) {
  const body = await req.json().catch(() => ({}));
  const email = normalizeEmail(body.email);
  const code = String(body.code ?? '').trim();
  if (!email || !/^\d{6}$/.test(code)) return json({ error: 'Enter the 6-digit code from the email.' }, 400);
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
  const within = (await spend(env, `ip:${ip}`, IP_GUESSES_PER_HOUR, HOUR_MS))
    && (await spend(env, `email:${email}`, EMAIL_GUESSES_PER_HOUR, HOUR_MS))
    && (await spend(env, `email-day:${email}`, EMAIL_GUESSES_PER_DAY, DAY_MS));
  if (!within) return json({ error: 'Too many tries. Wait a while and send a new code.' }, 429);

  // Claim one attempt on this code atomically; an expired or used-up code claims nothing.
  const row = await env.DB.prepare(
    `UPDATE login_codes SET attempts = attempts + 1
     WHERE email = ? AND expires_at > ? AND attempts < ?
     RETURNING code_hash, attempts`,
  ).bind(email, Date.now(), MAX_ATTEMPTS).first();
  if (!row) return json({ error: 'That code expired. Send a new one.' }, 400);
  if ((await sha256(`${email}:${code}`)) !== row.code_hash) {
    const left = MAX_ATTEMPTS - row.attempts;
    return json({ error: left > 0 ? `That code isn’t right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many tries. Send a new code.' }, 400);
  }
  // Single use: only the request that deletes the row gets a session.
  const used = await env.DB.prepare('DELETE FROM login_codes WHERE email = ? AND code_hash = ?').bind(email, row.code_hash).run();
  if (used.meta.changes !== 1) return json({ error: 'That code was just used. Send a new one.' }, 400);
  await env.DB.prepare('DELETE FROM login_limits WHERE key IN (?, ?)').bind(`email:${email}`, `email-day:${email}`).run();
  return json({ ok: true, email }, 200, { 'Set-Cookie': await createSession(req, env, email) });
}

async function logout(req, env) {
  const token = cookieValue(req, COOKIE);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(req, '', 0) });
}

// ---- Google (OpenID Connect, authorization code flow with PKCE) ----

const googleOn = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
const callbackUrl = (req) => `${new URL(req.url).origin}${BASE}/api/auth/google/callback`;
const ssoCookie = (req, value, maxAge) => `${SSO_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=${BASE}/api/auth/google; Max-Age=${maxAge}${secure(req)}`;

// Only paths inside the app, so a crafted link can't bounce a session elsewhere.
function safeNext(raw) {
  if (typeof raw !== 'string') return null;
  const path = raw.split('#')[0];
  if (!path.startsWith(`${BASE}/`) || path.startsWith('//') || /[\\\s]/.test(path) || path.includes('/api/')) return null;
  return path.length <= 500 ? path : null;
}

function back(req, next, error, setCookie) {
  const url = new URL(next ?? `${BASE}/`, req.url);
  url.searchParams.set(error ? 'login_error' : 'signed_in', error || 'google');
  const headers = new Headers({ Location: url.toString(), 'Cache-Control': 'no-store' });
  headers.append('Set-Cookie', ssoCookie(req, '', 0));
  if (setCookie) headers.append('Set-Cookie', setCookie);
  return new Response(null, { status: 302, headers });
}

async function googleStart(req, env) {
  const next = safeNext(new URL(req.url).searchParams.get('next'));
  const state = randomToken(), verifier = randomToken(), nonce = randomToken(16);
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    response_type: 'code',
    redirect_uri: callbackUrl(req),
    scope: 'openid email',
    state, nonce,
    code_challenge: await sha256b64url(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  const saved = b64url(enc.encode(JSON.stringify({ state, verifier, nonce, next })));
  return new Response(null, { status: 302, headers: { Location: url.toString(), 'Set-Cookie': ssoCookie(req, saved, SSO_TTL_S), 'Cache-Control': 'no-store' } });
}

function decodeJwtPayload(jwt) {
  try {
    const part = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), c => c.charCodeAt(0))));
  } catch { return null; }
}

async function googleCallback(req, env) {
  const q = new URL(req.url).searchParams;
  let saved = null;
  try {
    const raw = cookieValue(req, SSO_COOKIE);
    if (raw) saved = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
  } catch { /* treated as missing */ }
  const next = safeNext(saved?.next);
  // The state must match what this browser started with; otherwise someone could
  // push their own account into another person's browser.
  if (!saved || !q.get('state') || q.get('state') !== saved.state) return back(req, next, 'That sign-in expired. Try again.');
  if (q.get('error')) return back(req, next, q.get('error') === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in failed.');
  const code = q.get('code');
  if (!code) return back(req, next, 'Google sign-in failed.');

  // The ID token comes straight from Google's token endpoint over TLS, authenticated
  // with our client secret, so its signature needs no separate check (OIDC Core
  // 3.1.3.7). The claims still do.
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, redirect_uri: callbackUrl(req),
      client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, code_verifier: saved.verifier,
    }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.id_token) {
    console.error('google token exchange failed', r.status, body.error, body.error_description);
    return back(req, next, 'Google sign-in failed. Try again.');
  }
  const c = decodeJwtPayload(body.id_token);
  if (!c || c.aud !== env.GOOGLE_CLIENT_ID || !['https://accounts.google.com', 'accounts.google.com'].includes(c.iss)
    || c.nonce !== saved.nonce || typeof c.exp !== 'number' || c.exp < Date.now() / 1000 - 60) {
    console.error('google id_token rejected', c?.iss, c?.aud);
    return back(req, next, 'Google sign-in failed. Try again.');
  }
  const email = c.email_verified === true ? normalizeEmail(c.email) : null;
  if (!email) return back(req, next, 'Google didn’t share a verified email for that account.');
  return back(req, next, null, await createSession(req, env, email));
}

export async function handleAuth(req, env, sub) {
  if (!sub.startsWith('/api/auth/') && sub !== '/api/me') return null;
  if (!env.DB) return json({ error: 'accounts are not set up' }, 503);
  if (sub === '/api/me' && req.method === 'GET') {
    // Signed out is an answer, not an error: a 200 with null, so no red console line.
    return json({ user: await currentUser(req, env), google: googleOn(env) });
  }
  if (sub === '/api/auth/start' && req.method === 'POST') return start(req, env);
  if (sub === '/api/auth/verify' && req.method === 'POST') return verify(req, env);
  if (sub === '/api/auth/logout' && req.method === 'POST') return logout(req, env);
  if (sub === '/api/auth/google' && req.method === 'GET' && googleOn(env)) return googleStart(req, env);
  if (sub === '/api/auth/google/callback' && req.method === 'GET' && googleOn(env)) return googleCallback(req, env);
  return json({ error: 'not found' }, 404);
}

function emailHtml(code, link) {
  return `<!doctype html><html><body style="margin:0;background:#FFF8EC;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#2A2118">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 16px">
<table width="100%" style="max-width:440px;background:#fff;border:3px solid #2A2118;border-radius:4px" cellpadding="0" cellspacing="0"><tr><td style="padding:32px">
<div style="font-size:24px;font-weight:700;margin-bottom:24px">Math Finder<span style="color:#E85D00">.</span></div>
<div style="font-size:15px;color:#6b6b6b;margin-bottom:8px">Your sign-in code</div>
<div style="font-family:Menlo,Consolas,monospace;font-size:36px;letter-spacing:8px;font-weight:700;margin-bottom:24px">${code}</div>
<a href="${link}" style="display:inline-block;background:#E85D00;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:4px">Sign in with one tap</a>
<p style="font-size:13px;color:#6b6b6b;margin:24px 0 0">The code expires in 10 minutes. If you didn't ask for it, ignore this email.</p>
</td></tr></table></td></tr></table></body></html>`;
}
