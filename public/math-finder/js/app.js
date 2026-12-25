// Client router. Every page is a view: mount(root, params) → cleanup().
//
//   /math-finder/            home
//   /math-finder/play?…      solo puzzle (seeded, speed-run timer)
//   /math-finder/daily       today's puzzle + leaderboard
//   /math-finder/r/CODE      a multiplayer room
//   /math-finder/classic     printable worksheets
//   /math-finder/album       your lifetime collection
//   /math-finder/rush?op=…   endless Rush / Zen for a high score
//
// Any page also takes ?email=…&code=… (the sign-in email's link; account.js).

import { BASE } from './base.js';
import { clear } from './dom.js';
import { sfx, toast } from './ui/fx.js';
import { initAccount } from './account.js';
import { applyTheme } from './theme.js';

const routes = [
  [/^\/?$/, () => import('./views/home.js')],
  [/^\/play\/?$/, () => import('./views/solo.js')],
  [/^\/daily\/?$/, () => import('./views/solo.js'), { daily: true }],
  [/^\/r\/([A-Za-z0-9]{4})\/?$/, () => import('./views/room.js')],
  [/^\/rush\/?$/, () => import('./views/rush.js')],
  [/^\/classic\/?$/, () => import('./views/classic.js')],
  [/^\/album\/?$/, () => import('./views/album.js')],
];

const root = document.getElementById('app');
let cleanup = null;
let seq = 0;

async function render() {
  const my = ++seq;
  applyTheme();
  let path = location.pathname;
  if (path.startsWith(BASE)) path = path.slice(BASE.length);
  let match = null, loader = routes[0][1], extra = {};
  for (const [re, load, ex] of routes) {
    const m = path.match(re);
    if (m) { match = m; loader = load; extra = ex || {}; break; }
  }
  if (!match) { history.replaceState(null, '', BASE + '/'); }
  const mod = await loader();
  if (my !== seq) return;
  try { cleanup?.(); } catch (e) { console.error(e); }
  cleanup = null;
  clear(root);
  window.scrollTo(0, 0);
  const params = { ...extra, match, query: new URLSearchParams(location.search) };
  cleanup = mod.mount(root, params) || null;
}

export function navigate(to, { replace = false } = {}) {
  const full = to.startsWith(BASE) ? to : BASE + to;
  if (replace) history.replaceState(null, '', full); else history.pushState(null, '', full);
  render();
}
window.mfNavigate = navigate;

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0) return;
  const href = a.getAttribute('href');
  if (!href.startsWith(BASE) || a.hasAttribute('download')) return;
  e.preventDefault();
  navigate(href);
});

// iOS only lets audio start inside a user gesture.
document.addEventListener('pointerdown', () => sfx.unlock(), { once: true });

// a tab left open past midnight picks up the season's start or end
document.addEventListener('visibilitychange', () => { if (!document.hidden) applyTheme(); });

addEventListener('popstate', render);
render();
initAccount({ toast });
