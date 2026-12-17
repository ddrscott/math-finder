// The album: every math fact you've ever circled, as a sticker on a 12×12
// table per operation. This is the long-game "collect them all".

import { h, clear, chipGroup } from '../dom.js';
import { url } from '../base.js';
import { OPS, OP_SYMBOL, OP_NAME } from '../game/puzzle.js';
import { topbar, OP_CLASS, OP_COLOR } from '../ui/parts.js';
import { totals as lifetime } from '../store.js';
import { accountCard } from '../ui/signin.js';
import { navigate } from '../app.js';

// axis ranges: + and − use 1..12, × and ÷ use 2..12 (×1 and ÷1 never appear)
const RANGE = { '+': [1, 12], '-': [1, 12], 'x': [1, 12], '/': [2, 12] };
const AXES = { '+': ['first number', 'second number'], '-': ['take away', 'answer'], 'x': ['first number', 'second number'], '/': ['divide by', 'answer'] };

function factText(op, x, y) {
  switch (op) {
    case '+': return `${x} + ${y} = ${x + y}`;
    case '-': return `${x + y} − ${x} = ${y}`;
    case 'x': return `${x} × ${y} = ${x * y}`;
    case '/': return `${x * y} ÷ ${x} = ${y}`;
  }
}

export function mount(root) {
  const { facts, stats } = lifetime();
  const album = { facts };
  const gridHost = h('div');
  const caption = h('p', { class: 'muted small' });

  const totals = Object.fromEntries(OPS.map(op => {
    const [lo, hi] = RANGE[op];
    const size = (hi - lo + 1) ** 2;
    const got = Object.keys(album.facts).filter(k => k.startsWith(op + ':')).length;
    return [op, { got, size }];
  }));

  function show(op) {
    const [lo, hi] = RANGE[op];
    const n = hi - lo + 1;
    const g = h('div', { class: 'album-grid', role: 'table', 'aria-label': `${OP_NAME[op]} facts collected` });
    g.style.setProperty('--n', n);
    g.append(h('div', { class: 'hdr' }, OP_SYMBOL[op]));
    for (let c = lo; c <= hi; c++) g.append(h('div', { class: 'hdr' }, c));
    for (let r = lo; r <= hi; r++) {
      g.append(h('div', { class: 'hdr' }, r));
      for (let c = lo; c <= hi; c++) {
        const count = album.facts[`${op}:${r},${c}`] || 0;
        const cell = h('div', { class: `f${count ? ' got' : ''}`, title: count ? `${factText(op, r, c)} · found ${count}×` : '?' }, count ? (op === '+' ? r + c : op === 'x' ? r * c : c) : '');
        if (count) cell.style.setProperty('--c', OP_COLOR[op]);
        g.append(cell);
      }
    }
    clear(gridHost).append(g);
    caption.textContent = `${totals[op].got} of ${totals[op].size} ${OP_NAME[op].toLowerCase()} facts collected. Rows: ${AXES[op][0]} · columns: ${AXES[op][1]}. Tap a sticker to see its fact.`;
  }

  const firstOp = OPS.find(op => totals[op].got) || '+';
  const totalGot = OPS.reduce((s, op) => s + totals[op].got, 0);
  const totalSize = OPS.reduce((s, op) => s + totals[op].size, 0);

  root.append(h('div', { class: 'page' },
    topbar('Your album'),
    h('div', { class: 'statgrid' },
      h('div', { class: 'stat' }, h('b', null, `${totalGot}/${totalSize}`), h('span', null, 'facts collected')),
      h('div', { class: 'stat' }, h('b', null, stats.bonds), h('span', null, 'bonds circled')),
      h('div', { class: 'stat' }, h('b', null, stats.games), h('span', null, 'games played')),
      h('div', { class: 'stat' }, h('b', null, stats.wins), h('span', null, 'wins & clears')),
      h('div', { class: 'stat' }, h('b', null, stats.bestStreak), h('span', null, 'best combo'))),
    h('section', { class: 'card stack', style: { marginTop: '18px' } },
      chipGroup({
        value: firstOp, label: 'Operation',
        options: OPS.map(op => ({ value: op, cls: OP_CLASS[op], label: [h('span', { class: 'op' }, OP_SYMBOL[op]), `${totals[op].got}/${totals[op].size}`] })),
        onChange: show,
      }),
      gridHost,
      caption,
      totalGot === 0 ? h('div', { class: 'center' }, h('p', null, 'Your album is empty. Every bond you circle adds a sticker!'), h('a', { class: 'btn primary', href: url('/') }, 'Go find some math')) : null),
    h('div', { style: { marginTop: '18px' } }, accountCard())));

  // a sync that brought in stickers from another device redraws the page
  const redraw = (e) => { if (e.detail?.changed) navigate(location.pathname + location.search, { replace: true }); };
  addEventListener('mf-synced', redraw);

  // tap support for touch screens (title tooltips don't show on phones)
  gridHost.addEventListener('click', (e) => {
    const f = e.target.closest('.f.got');
    if (f) caption.textContent = f.title;
  });
  show(firstOp);
  return () => removeEventListener('mf-synced', redraw);
}
