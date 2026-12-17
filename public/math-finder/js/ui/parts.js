// Shared UI pieces: the collection tray, the settings form, the top bar, the
// logo, and a modal.

import { h, chipGroup } from '../dom.js';
import { OP_SYMBOL, OP_NAME, OPS, OP_CHOICES, LEVELS, SIZES, parseOps, opsToParam } from '../game/puzzle.js';
import { url } from '../base.js';
import { muteButton } from './fx.js';
import { set, funName } from '../store.js';

export const OP_COLOR = { '+': '#1FA463', '-': '#0E9AA7', 'x': '#7C4DFF', '/': '#E8458B' };
export const OP_CLASS = { '+': 'op-add', '-': 'op-sub', 'x': 'op-mul', '/': 'op-div' };

const opsName = (ops) => ops.map(o => OP_NAME[o]).join(' & ');

// The board's operation, big and colored, first thing in the HUD. The + and ×
// mix shows both signs on a split green and purple square.
export function opBadge(ops) {
  ops = [].concat(ops);
  if (ops.length > 1) {
    return h('div', { class: 'hud-box opbadge mix', style: { background: `linear-gradient(135deg, ${OP_COLOR[ops[0]]} 50%, ${OP_COLOR[ops[1]]} 50%)` }, title: `Find ${opsName(ops).toLowerCase()} equations`, 'aria-label': `This board mixes ${opsName(ops).toLowerCase()}` }, ops.map(o => OP_SYMBOL[o]).join(''));
  }
  const op = ops[0];
  return h('div', { class: 'hud-box opbadge', style: { background: OP_COLOR[op] }, title: `Find ${OP_NAME[op].toLowerCase()} equations`, 'aria-label': `This board is all ${OP_NAME[op].toLowerCase()}` }, OP_SYMBOL[op]);
}

// Chip options for picking a board's math: each op, then the + and × mix.
// Values are the URL letters (a, s, m, d, am). named adds the op's name.
export function opChoices({ named = false } = {}) {
  return OP_CHOICES.map(ops => ({
    value: opsToParam(ops),
    cls: ops.length > 1 ? 'op-mix' : OP_CLASS[ops[0]],
    title: opsName(ops),
    label: named ? [h('span', { class: 'op' }, ops.map(o => OP_SYMBOL[o]).join('')), ops.length > 1 ? 'Mix' : OP_NAME[ops[0]]] : h('span', { class: 'op' }, ops.map(o => OP_SYMBOL[o]).join('')),
  }));
}

export function logo(small = false) {
  const mark = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="3" y="3" width="58" height="58" rx="3" fill="#fff" stroke="#2A2118" stroke-width="4"/><g font-family="Fredoka, sans-serif" font-weight="700" font-size="17" text-anchor="middle" fill="#2A2118"><text x="14" y="38">4</text><text x="32" y="38">3</text><text x="50" y="38">7</text></g><rect x="6" y="20" width="52" height="24" rx="12" fill="#E85D00" fill-opacity=".18" stroke="#E85D00" stroke-width="4" transform="rotate(-4 32 32)"/></svg>`;
  return h('a', { class: 'logo', href: url('/'), 'aria-label': 'Math Finder home', html: mark + (small ? '' : '<b>Math Finder</b>') });
}

export function topbar(title, ...right) {
  return h('header', { class: 'topbar' },
    h('a', { class: 'btn icon', href: url('/'), 'aria-label': 'Home', title: 'Home' }, '‹'),
    logo(true),
    h('div', { class: 'title grow' }, title),
    ...right,
    helpButton(),
    muteButton());
}

export function helpButton() {
  const b = h('button', { class: 'btn icon', type: 'button', title: 'How to play', 'aria-label': 'How to play' }, '?');
  // loaded on demand: it's only needed when asked, and help.js imports this file
  b.addEventListener('click', () => import('./help.js').then(m => m.openHelp()));
  return b;
}

// First time in a room: ask for a name before taking a seat, with a dice roll
// for kids who'd rather be a Cosmic Narwhal. Resolves with the name.
export function askName({ initial = '' } = {}) {
  return new Promise((resolve) => {
    const inp = h('input', { class: 'input', value: initial, maxlength: 16, placeholder: 'Type your name', 'aria-label': 'Your name', autocomplete: 'nickname', enterkeyhint: 'go' });
    const dice = h('button', { class: 'btn icon', type: 'button', title: 'Random name', 'aria-label': 'Random name' }, '🎲');
    dice.addEventListener('click', () => { inp.value = funName(); inp.focus(); });
    const form = h('form', { class: 'stack' },
      h('h2', null, 'What’s your name?'),
      h('p', { class: 'muted', style: { margin: 0 } }, 'Your friends see it on the scoreboard. Roll the dice for a silly one.'),
      h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, inp, dice),
      h('button', { class: 'btn primary big wide', type: 'submit' }, 'Let’s play!'));
    let m = null;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = inp.value.trim().slice(0, 16) || funName();
      set('name', name);
      set('named', true);
      m.close();
      resolve(name);
    });
    m = modal(form, { dismissable: false });
    setTimeout(() => inp.focus(), 50);
  });
}

// The collection: every bond on the board as a slot, filled in when found.
export function createTray(puzzle, { title = 'Your collection', onPick } = {}) {
  const el = h('section', { class: 'tray', 'aria-label': title });
  const count = h('span', { class: 'muted small' });
  const bar = h('div');
  el.append(h('div', { class: 'tray-head' }, h('h3', null, title), count), h('div', { class: 'tray-progress' }, bar));
  const slots = new Map();
  for (const op of OPS) {
    const bonds = puzzle.bonds.filter(b => b.op === op);
    if (!bonds.length) continue;
    const gcount = h('span');
    const group = h('div', { class: 'tray-group' },
      h('div', { class: 'gh' }, h('span', { class: 'sym', style: { background: OP_COLOR[op] } }, OP_SYMBOL[op]), OP_NAME[op], gcount));
    const wrap = h('div', { class: 'slots' });
    for (const b of bonds) {
      const blank = b.values.slice(0, -1).map(() => '?').join(` ${OP_SYMBOL[op]} `) + ' = ?';
      const s = h('button', { type: 'button', class: 'slot', tabindex: -1, 'aria-label': 'Not found yet' }, blank);
      s.addEventListener('click', () => { if (s.classList.contains('got')) onPick?.(b); });
      slots.set(b.key, { el: s, bond: b, group: op });
      wrap.append(s);
    }
    group.append(wrap);
    group.count = gcount;
    group.total = bonds.length;
    el.append(group);
    group.dataset.op = op;
  }
  let got = 0;
  function sync() {
    got = [...slots.values()].filter(s => s.el.classList.contains('got')).length;
    count.textContent = `${got} / ${puzzle.total}`;
    bar.style.width = `${(got / puzzle.total) * 100}%`;
    for (const g of el.querySelectorAll('.tray-group')) {
      const n = [...slots.values()].filter(s => s.group === g.dataset.op && s.el.classList.contains('got')).length;
      g.count.textContent = `· ${n}/${g.total}`;
    }
  }
  sync();
  return {
    el,
    fill(key, color, { theirs = false } = {}) {
      const s = slots.get(key);
      if (!s || s.el.classList.contains('got')) return;
      s.el.textContent = s.bond.text;
      s.el.classList.add('got');
      s.el.classList.toggle('theirs', theirs);
      s.el.style.setProperty('--c', color);
      s.el.tabIndex = 0;
      s.el.setAttribute('aria-label', s.bond.text);
      sync();
    },
    reveal(key) {
      const s = slots.get(key);
      if (!s || s.el.classList.contains('got')) return;
      s.el.textContent = s.bond.text;
      s.el.classList.add('missed');
    },
    count: () => got,
  };
}

// Puzzle settings form. fields: which to show. value is mutated via onChange.
export function settingsForm(value, { onChange, disabled = false, fields = ['size', 'ops', 'level', 'seed'] } = {}) {
  const v = { ...value };
  const emit = () => onChange?.({ ...v });
  const wrap = h('div', { class: 'stack' });
  const section = (label, control, hint) => h('div', { class: 'setting' }, h('div', { class: 'label' }, label), control, hint ? h('div', { class: 'hint' }, hint) : null);

  if (fields.includes('time')) {
    wrap.append(section('Clock', chipGroup({
      label: 'Clock', disabled, value: v.time,
      options: [{ value: 60, label: '1:00' }, { value: 90, label: '1:30' }, { value: 180, label: '3:00' }, { value: 300, label: '5:00' }, { value: 0, label: '⏱ Speed run', title: 'No clock: first to clear the board wins' }],
      onChange: (x) => { v.time = x; emit(); },
    })));
  }
  if (fields.includes('size')) {
    wrap.append(section('Board', chipGroup({
      label: 'Board size', disabled, value: v.size,
      options: Object.entries(SIZES).map(([k, n]) => ({ value: k, label: `${n}×${n}`, title: { S: 'Small', M: 'Medium', L: 'Large' }[k] })),
      onChange: (x) => { v.size = x; emit(); },
    })));
  }
  if (fields.includes('ops')) {
    v.ops = parseOps(v.ops);
    wrap.append(section('Math', chipGroup({
      label: 'Operation', disabled, value: opsToParam(v.ops),
      options: opChoices({ named: true }),
      onChange: (x) => { v.ops = parseOps(x); emit(); },
    }), 'One kind of math per board, or mix + and ×.'));
  }
  if (fields.includes('level')) {
    wrap.append(section('Numbers', chipGroup({
      label: 'Difficulty', disabled, value: v.level,
      options: Object.entries(LEVELS).map(([k, l]) => ({ value: Number(k), label: l.label, title: `Sums up to ${l.addMax}, times tables up to ${l.mulMax}` })),
      onChange: (x) => { v.level = x; emit(); },
    }), 'Easy: sums to 10 · Medium: sums to 20 · Hard: big numbers, 12× tables. Long sums like 1 + 1 + 1 + 1 = 4 always count.'));
  }
  if (fields.includes('seed')) {
    const inp = h('input', { class: 'input', placeholder: 'Random', value: v.seed || '', disabled, maxlength: 24, autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Puzzle seed' });
    inp.addEventListener('input', () => { inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''); v.seed = inp.value; emit(); });
    wrap.append(section('Puzzle seed', inp, 'Same seed + same settings = the exact same board. Leave blank for a surprise.'));
  }
  return wrap;
}

export function modal(content, { onClose, dismissable = true } = {}) {
  const back = h('div', { class: 'modal-back' });
  const box = h('div', { class: 'card modal', role: 'dialog', 'aria-modal': 'true' }, content);
  back.append(box);
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); onClose?.(); };
  const onKey = (e) => { if (e.key === 'Escape' && dismissable) close(); };
  if (dismissable) back.addEventListener('click', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', onKey);
  document.body.append(back);
  return { el: box, close };
}

export function howToPlay() {
  return h('div', { class: 'steps' },
    h('div', { class: 'step' }, h('div', null, h('b', null, 'Spot a true equation'), h('div', { class: 'muted small' }, 'Every board uses one kind of math. On a + board, 4  3  7 in a straight line, any direction, means 4 + 3 = 7.'))),
    h('div', { class: 'step' }, h('div', null, h('b', null, 'Circle it'), h('div', { class: 'muted small' }, 'Drag from the first number to the last. Or tap one end, then the other.'))),
    h('div', { class: 'step' }, h('div', null, h('b', null, 'Collect them all'), h('div', { class: 'muted small' }, 'Quick finds build a combo. Clear the board before the clock (or your friends) do.'))));
}

export function shareOrCopy({ title, text, link }) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    return navigator.share({ title, text, url: link }).then(() => 'shared').catch(() => 'cancelled');
  }
  const full = link ? `${text}\n${link}` : text;
  return navigator.clipboard.writeText(full).then(() => 'copied').catch(() => 'failed');
}
