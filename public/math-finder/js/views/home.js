import { h } from '../dom.js';
import { url, api, todayStr } from '../base.js';
import { generatePuzzle, dailyConfig, opsToParam, parseOps, OP_SYMBOL, LEVELS } from '../game/puzzle.js';
import { randomSeed } from '../game/rng.js';
import { formatMs } from '../game/scoring.js';
import { createBoard } from '../ui/board.js';
import { logo, settingsForm, modal, howToPlay, helpButton, OP_COLOR } from '../ui/parts.js';
import { muteButton, toast } from '../ui/fx.js';
import { get, set, playerName, funName, totals } from '../store.js';
import { accountCard } from '../ui/signin.js';
import { newsStrip, newsSection } from '../ui/news.js';
import { seasonTheme } from '../theme.js';
import { navigate } from '../app.js';

const PRESETS = [
  { name: 'Little Sums', blurb: 'Adding to 10', size: 6, ops: ['+'], level: 1 },
  { name: 'Take It Away', blurb: 'Minus, small numbers', size: 8, ops: ['-'], level: 1 },
  { name: 'Times Tables', blurb: 'Up to 9 × 9', size: 8, ops: ['x'], level: 2 },
  { name: 'Share It Out', blurb: 'Big board of divides', size: 10, ops: ['/'], level: 2 },
];

function soloHref({ size, ops, level, seed }) {
  return url(`/play?seed=${seed || randomSeed()}&size=${size}&ops=${opsToParam(ops)}&level=${level}`);
}

export function mount(root) {
  const timers = [];

  // ---- hero ----
  const demoPuzzle = generatePuzzle({ seed: 'HELLO', size: 6, ops: ['+'], level: 1 });
  const demo = createBoard({ puzzle: demoPuzzle, interactive: false });
  const demoColors = ['#E85D00', '#1FA463', '#7C4DFF', '#E8458B', '#0E9AA7'];
  let di = 0;
  timers.push(setInterval(() => {
    if (di >= Math.min(7, demoPuzzle.total)) { demo.clearRings(); di = 0; return; }
    const b = demoPuzzle.bonds[(di * 3) % demoPuzzle.total];
    demo.ring(b.key, b.cells, demoColors[di % demoColors.length]);
    di++;
  }, 1100));

  // ---- friends card ----
  const nameIn = h('input', { class: 'input', value: playerName(), maxlength: 16, 'aria-label': 'Your name' });
  nameIn.addEventListener('change', () => set('name', nameIn.value.trim().slice(0, 16) || funName()));
  const dice = h('button', { class: 'btn icon', type: 'button', title: 'Random name', 'aria-label': 'Random name' }, '🎲');
  dice.addEventListener('click', () => { nameIn.value = funName(); set('name', nameIn.value); });
  const createBtn = h('button', { class: 'btn primary big wide', type: 'button' }, 'Start a room');
  createBtn.addEventListener('click', async () => {
    set('name', nameIn.value.trim().slice(0, 16) || funName());
    set('named', true);
    createBtn.disabled = true;
    createBtn.textContent = 'Making a room…';
    try {
      const res = await fetch(api('/api/rooms'), { method: 'POST' });
      const { code } = await res.json();
      if (!code) throw new Error('no code');
      navigate(`/r/${code}`);
    } catch {
      toast('Could not make a room. Try again?');
      createBtn.disabled = false;
      createBtn.textContent = 'Start a room';
    }
  });
  const codeIn = h('input', { class: 'input code', placeholder: 'CODE', maxlength: 4, autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Room code' });
  const joinBtn = h('button', { class: 'btn', type: 'button' }, 'Join');
  const join = async () => {
    const code = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 4) { codeIn.focus(); return; }
    set('name', nameIn.value.trim().slice(0, 16) || funName());
    set('named', true);
    const res = await fetch(api(`/api/rooms/${code}`)).catch(() => null);
    if (!res || !res.ok) { toast(`No room called ${code}. Check the code?`); return; }
    navigate(`/r/${code}`);
  };
  codeIn.addEventListener('input', () => { codeIn.value = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  codeIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  joinBtn.addEventListener('click', join);

  // ---- daily card ----
  const today = todayStr();
  const dcfg = dailyConfig(today);
  const myDaily = get(`daily-${today}`);
  const dailyRank = h('div', { class: 'muted small' }, myDaily ? `Your best today: ${formatMs(myDaily.ms)}` : 'Everyone gets the same board today.');
  fetch(api(`/api/daily/${today}?me=${encodeURIComponent(get('uid') || '')}`)).then(r => r.json()).then(d => {
    if (d.you) dailyRank.textContent = `Your best: ${formatMs(d.you.ms)} · #${d.you.rank} of ${d.count}`;
    else if (d.count) dailyRank.textContent = `${d.count} ${d.count === 1 ? 'player has' : 'players have'} finished today. Fastest: ${formatMs(d.top[0].ms)}`;
  }).catch(() => {});

  // ---- solo card ----
  const custom = { size: 'M', ops: ['+'], level: 1, seed: '', ...get('custom', {}) };
  custom.ops = parseOps(custom.ops);
  const customBtn = h('button', { class: 'btn wide', type: 'button' }, 'Make your own…');
  customBtn.addEventListener('click', () => {
    const m = modal(h('div', { class: 'stack' },
      h('h2', null, 'Make your own puzzle'),
      settingsForm(custom, { onChange: (v) => Object.assign(custom, v) }),
      h('button', {
        class: 'btn primary big wide', type: 'button', onclick: () => {
          set('custom', { ...custom, seed: '' });
          m.close();
          navigate(soloHref({ ...custom, size: { S: 6, M: 8, L: 10 }[custom.size] }).slice(url('').length));
        },
      }, 'Play')));
  });

  const albumStats = totals().stats;
  const greeting = seasonTheme()?.greeting;

  root.append(h('div', { class: 'page' },
    h('header', { class: 'topbar' }, logo(), h('div', { class: 'grow' }), helpButton(), muteButton()),
    newsStrip(),
    h('section', { class: 'home-hero' },
      h('div', null,
        greeting ? h('span', { class: 'tag sun season-only' }, greeting) : null,
        h('h1', null, 'Find the ', h('span', { class: 'accent' }, 'hidden math'), '.'),
        h('p', { class: 'lede' }, 'A word search made of numbers. Circle every true equation before your friends do. Great for kids, grown-ups, and the whole family on one couch.'),
        h('div', { class: 'row' },
          h('a', { class: 'btn primary big', href: '#friends', onclick: (e) => { e.preventDefault(); document.getElementById('friends').scrollIntoView({ behavior: 'smooth' }); nameIn.focus({ preventScroll: true }); } }, 'Play with friends'),
          h('a', { class: 'btn big', href: url('/daily') }, `Daily #${dcfg.number}`))),
      h('div', { class: 'demo' }, demo.el)),
    h('div', { class: 'home-grid' },
      h('section', { class: 'card stack', id: 'friends' },
        h('div', null, h('span', { class: 'tag orange' }, 'Multiplayer'), h('h2', { style: { marginTop: '8px' } }, 'Play with friends')),
        h('p', { class: 'muted', style: { margin: 0 } }, 'Start a room, share the code, and race on the same board. Up to 8 players.'),
        h('label', { class: 'field' }, h('span', null, 'Your name'), h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, nameIn, dice)),
        createBtn,
        h('div', { class: 'field' }, h('span', null, 'Got a code?'), h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, codeIn, joinBtn))),
      h('section', { class: 'card stack' },
        h('div', null, h('span', { class: 'tag sun' }, `Daily #${dcfg.number}`), h('h2', { style: { marginTop: '8px' } }, dcfg.theme)),
        h('div', { class: 'row' }, ...dcfg.ops.map(o => h('span', { class: 'chip', 'aria-pressed': 'true', style: { background: OP_COLOR[o], color: '#fff' } }, h('span', { class: 'op' }, OP_SYMBOL[o]))),
          h('span', { class: 'muted small' }, `${dcfg.rows}×${dcfg.cols} · ${LEVELS[dcfg.level].label}`)),
        dailyRank,
        h('a', { class: 'btn sun big wide', href: url('/daily') }, myDaily ? 'Beat your time' : 'Play today’s puzzle'),
        h('p', { class: 'muted small', style: { margin: 0 } }, 'One new board a day, same for everybody. Fastest clear tops the leaderboard.')),
      h('section', { class: 'card stack' },
        h('div', null, h('span', { class: 'tag' }, 'Solo'), h('h2', { style: { marginTop: '8px' } }, 'Play solo')),
        h('a', { class: 'btn primary wide', href: url('/rush') }, '⚡ Rush: endless, go for a high score'),
        h('div', { class: 'presets' }, ...PRESETS.map(p => h('a', { class: 'preset', href: soloHref(p) },
          h('span', { class: 'ops' }, p.ops.map(o => OP_SYMBOL[o]).join('')), h('b', null, p.name), h('span', null, p.blurb)))),
        customBtn)),
    newsSection(),
    h('h2', { class: 'section-title' }, 'How to play'),
    howToPlay(),
    h('div', { class: 'home-grid', style: { marginTop: '26px' } },
      h('a', { class: 'card preset', href: url('/album'), style: { boxShadow: 'var(--shadow)' } },
        h('b', null, '📒 Your album'), h('span', null, albumStats.bonds ? `${albumStats.bonds} bonds found so far. Fill in every math fact!` : 'Every math fact you find gets a sticker. Collect them all!')),
      h('a', { class: 'card preset', href: url('/classic'), style: { boxShadow: 'var(--shadow)' } },
        h('b', null, '🖨️ Printable worksheets'), h('span', null, 'The classic: make a puzzle, print it, grab a pencil. Answer key included.')),
      accountCard()),
    h('footer', { class: 'footer' }, 'Made by ', h('a', { href: 'https://askscottpierce.com/' }, 'Scott Pierce'), ' for his kids, and yours.')));

  return () => timers.forEach(clearInterval);
}
