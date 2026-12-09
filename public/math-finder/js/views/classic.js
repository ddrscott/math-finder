// Classic mode: the original printable worksheet. Build a puzzle, play it on
// screen at your own pace, or print it (with an optional answer key page).

import { h } from '../dom.js';
import { url } from '../base.js';
import { generatePuzzle, normalizeConfig, configToQuery, lineKey, OPS, OP_SYMBOL, OP_NAME, LEVELS } from '../game/puzzle.js';
import { randomSeed } from '../game/rng.js';
import { createBoard } from '../ui/board.js';
import { topbar, OP_CLASS } from '../ui/parts.js';
import { chipGroup } from '../dom.js';
import { sfx, toast, confetti } from '../ui/fx.js';
import { get, set } from '../store.js';

export function mount(root, { query }) {
  const saved = get('classic', {});
  const q = Object.fromEntries(query);
  let cfg = normalizeConfig(q.seed ? q : { rows: 8, cols: 8, ops: ['+'], level: 1, ...saved, seed: randomSeed() });
  const opts = { bank: true, hints: false, answers: false, key: true, ...get('classic-opts', {}) };

  const sheetHost = h('div');
  const controls = h('aside', { class: 'card stack no-print' });
  root.append(h('div', { class: 'page' }, topbar('Printable worksheets'), h('div', { class: 'classic-layout' }, controls, sheetHost)));

  let board, keyBoard, found;

  function build() {
    history.replaceState(null, '', url('/classic?' + configToQuery(cfg)));
    set('classic', { rows: cfg.rows, cols: cfg.cols, ops: cfg.ops, level: cfg.level });
    set('classic-opts', opts);
    const puzzle = generatePuzzle(cfg);
    found = new Set();
    board = createBoard({
      puzzle, color: '#E85D00', onGrow: (n) => sfx.grow(n),
      onSelect(a, b, { tooShort } = {}) {
        if (tooShort) return;
        const bond = puzzle.byKey.get(lineKey(a, b));
        if (!bond) { board.miss(a, b); sfx.miss(); return; }
        if (found.has(bond.key)) return;
        found.add(bond.key);
        board.ring(bond.key, bond.cells, '#E85D00');
        bank.querySelector(`[data-key="${bond.key}"]`)?.classList.add('done');
        count.textContent = `${puzzle.total - found.size} left`;
        sfx.find(1);
        if (found.size === puzzle.total) { confetti(); toast('You found them all!'); }
      },
    });
    if (opts.hints) puzzle.bonds.forEach(b => board.hint(b.cells[0]));
    if (opts.answers) puzzle.bonds.forEach(b => board.ring(b.key, b.cells, '#7C4DFF', { animate: false }));

    const bank = h('ul', { class: 'wordbank' }, ...puzzle.bonds.map(b => h('li', { 'data-key': b.key }, b.text)));
    const count = h('span', { class: 'tag orange no-print' }, `${puzzle.total} left`);
    keyBoard = createBoard({ puzzle, interactive: false });
    puzzle.bonds.forEach(b => keyBoard.ring(b.key, b.cells, '#000', { animate: false }));
    const ops = cfg.ops.map(o => OP_NAME[o].toLowerCase());

    sheetHost.replaceChildren(
      h('div', { class: 'sheet' },
        h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'flex-end' } },
          h('div', null, h('h1', null, 'Math Finder'), h('div', { class: 'muted' }, `Puzzle ${cfg.seed} · ${cfg.rows}×${cfg.cols} · ${LEVELS[cfg.level].label}`)),
          count),
        h('div', { class: 'namebar' }, h('span', null, 'Name:'), h('span', { style: { flex: '.5' } }, 'Date:')),
        h('p', { style: { margin: '0 0 12px' } }, `Find all `, h('b', null, `${puzzle.total} bonds`), `: ${ops.join(', ')}. Numbers in a straight line (across, down, or diagonal, either way) that make a true equation. Circle them!`),
        board.el,
        opts.bank ? h('div', null, h('h3', { style: { marginTop: '18px' } }, 'Bonds to find'), bank) : null),
      opts.key ? h('div', { class: 'sheet print-only answer-page' },
        h('h1', null, 'Answer key'), h('div', { class: 'muted', style: { marginBottom: '12px' } }, `Puzzle ${cfg.seed} · ${cfg.rows}×${cfg.cols} · ${LEVELS[cfg.level].label}`),
        keyBoard.el,
        h('ul', { class: 'wordbank' }, ...puzzle.bonds.map(b => h('li', null, b.text)))) : null);
  }

  // ---- controls ----
  const num = (label, key) => {
    const inp = h('input', { class: 'input', type: 'number', min: 4, max: 15, value: cfg[key], inputmode: 'numeric' });
    inp.addEventListener('change', () => { cfg = normalizeConfig({ ...cfg, [key]: inp.value }); inp.value = cfg[key]; build(); });
    return h('label', { class: 'field grow' }, h('span', null, label), inp);
  };
  const seedIn = h('input', { class: 'input', value: cfg.seed, maxlength: 24, autocapitalize: 'characters', spellcheck: 'false' });
  seedIn.addEventListener('change', () => { cfg = normalizeConfig({ ...cfg, seed: seedIn.value }); seedIn.value = cfg.seed; build(); });
  const check = (label, key) => {
    const c = h('input', { type: 'checkbox', checked: opts[key] });
    c.addEventListener('change', () => { opts[key] = c.checked; build(); });
    return h('label', { class: 'check' }, c, label);
  };

  controls.append(
    h('h2', null, 'Make a worksheet'),
    h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, num('Rows', 'rows'), num('Columns', 'cols')),
    h('div', { class: 'setting' }, h('div', { class: 'label' }, 'Math'), chipGroup({
      multi: true, value: cfg.ops, label: 'Operations',
      options: OPS.map(o => ({ value: o, cls: OP_CLASS[o], label: [h('span', { class: 'op' }, OP_SYMBOL[o])], title: OP_NAME[o] })),
      onChange: (v) => { cfg = normalizeConfig({ ...cfg, ops: v }); build(); },
    })),
    h('div', { class: 'setting' }, h('div', { class: 'label' }, 'Numbers'), chipGroup({
      value: cfg.level, label: 'Difficulty',
      options: Object.entries(LEVELS).map(([k, l]) => ({ value: Number(k), label: l.label })),
      onChange: (v) => { cfg = normalizeConfig({ ...cfg, level: v }); build(); },
    })),
    h('label', { class: 'field' }, h('span', null, 'Puzzle number (seed)'), h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, seedIn,
      h('button', { class: 'btn icon', type: 'button', title: 'New random puzzle', onclick: () => { cfg = { ...cfg, seed: randomSeed() }; seedIn.value = cfg.seed; build(); } }, '🎲'))),
    check('List the bonds to find', 'bank'),
    check('Show hints (first numbers)', 'hints'),
    check('Show answers on screen', 'answers'),
    check('Print an answer key page', 'key'),
    h('button', { class: 'btn primary big wide', type: 'button', onclick: () => window.print() }, '🖨️ Print'),
    h('p', { class: 'muted small', style: { margin: 0 } }, 'Tip: the link in your address bar rebuilds this exact worksheet. Bookmark it, or send it to a teacher.'));

  build();
}
