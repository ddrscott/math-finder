// The signed-in account, if any, and keeping its progress in step with this
// device. Progress always lives in localStorage first; an account copies it to
// the server so it survives a cleared browser and follows the player to other
// devices. Signing in is optional, and the game never waits on it.

import { api } from './base.js';
import { snapshot, applySync, remote, set } from './store.js';

const state = { user: null, google: false, loaded: false };
const listeners = new Set();
let timer = null, inflight = null, again = false;

export const account = () => state;
export function onAccount(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => listeners.forEach(fn => { try { fn(state); } catch (e) { console.error(e); } });

async function post(path, body, opts = {}) {
  const r = await fetch(api(path), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}), credentials: 'same-origin', ...opts });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

export async function sync() {
  if (!state.user) return;
  if (inflight) { again = true; return inflight; }
  inflight = (async () => {
    try {
      const before = JSON.stringify(remote());
      const { ok, status, data } = await post('/api/progress', snapshot());
      if (status === 401) { state.user = null; emit(); return; }
      if (!ok) return;
      applySync(data);
      dispatchEvent(new CustomEvent('mf-synced', { detail: { changed: JSON.stringify(remote()) !== before } }));
    } catch { /* offline: the next change or visit tries again */ }
  })();
  await inflight;
  inflight = null;
  if (again) { again = false; return sync(); }
}

export async function sendCode(email) {
  const { ok, data } = await post('/api/auth/start', { email });
  return ok ? { ok: true, devCode: data.devCode } : { error: data.error || 'Something went wrong. Try again.' };
}

export async function verifyCode(email, code) {
  const { ok, data } = await post('/api/auth/verify', { email, code });
  if (!ok) return { error: data.error || 'Something went wrong. Try again.' };
  state.user = { email: data.email };
  emit();
  await sync();
  return { ok: true };
}

export async function signOut() {
  await post('/api/auth/logout').catch(() => {});
  state.user = null;
  // This device keeps what was played on it; other devices' stickers go away here.
  set('remote', null, { quiet: true });
  emit();
  dispatchEvent(new CustomEvent('mf-synced', { detail: { changed: true } }));
}

export const googleHref = () => api(`/api/auth/google?next=${encodeURIComponent(location.pathname)}`);

function strip(params) {
  const q = new URLSearchParams(location.search);
  params.forEach(p => q.delete(p));
  const s = q.toString();
  history.replaceState(history.state, '', location.pathname + (s ? `?${s}` : '') + location.hash);
}

export async function initAccount({ toast } = {}) {
  // Ask the browser not to clear our storage under pressure. Some grant it quietly
  // (Chrome, for sites in use); Safari keeps it while the site is visited.
  navigator.storage?.persist?.().catch(() => {});

  const q = new URLSearchParams(location.search);
  try {
    const r = await fetch(api('/api/me'), { credentials: 'same-origin' });
    const data = r.ok ? await r.json() : {};
    state.user = data.user || null;
    state.google = !!data.google;
  } catch { /* offline */ }
  state.loaded = true;

  if (q.get('login_error')) { toast?.(q.get('login_error')); strip(['login_error']); }
  if (q.get('signed_in')) { strip(['signed_in']); if (state.user) toast?.('Signed in! Your album is saved.'); }
  // The one-tap link from the sign-in email.
  if (!state.user && q.get('email') && /^\d{6}$/.test(q.get('code') || '')) {
    const res = await verifyCode(q.get('email'), q.get('code'));
    toast?.(res.ok ? 'Signed in! Your album is saved.' : res.error);
  }
  if (q.get('email') || q.get('code')) strip(['email', 'code']);
  emit();
  if (state.user) sync();

  addEventListener('mf-progress', () => {
    if (!state.user) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; sync(); }, 1500);
  });
  // Leaving with a change not yet sent: send it on the way out.
  addEventListener('pagehide', () => {
    if (!timer || !state.user) return;
    clearTimeout(timer); timer = null;
    fetch(api('/api/progress'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(snapshot()), keepalive: true, credentials: 'same-origin' }).catch(() => {});
  });
}
