// Rush: endless play for a high score. Circle a bond and its numbers drop out,
// the rest fall, and new numbers roll in from the top (game/rush.js). A find is
// worth how many numbers × the biggest number, times the combo.
//   Rush: a 60 s clock; every find buys time back, a wrong circle costs 3 s.
//   Zen:  no clock; stop whenever you like.
// High scores are kept per math type and difficulty, and sync with an account.

import { h, chipGroup } from '../dom.js';
import { url } from '../base.js';
import { OPS, OP_SYMBOL, OP_NAME, LEVELS, parseOps, opsToParam, lineKey } from '../game/puzzle.js';
import { randomSeed } from '../game/rng.js';
import { missGuard, idleHinter, COMBO_WINDOW_MS, nextStreak, comboMult, formatMs } from '../game/scoring.js';
import { createRush, clearBond, rushPoints, timeBonus, bestKey, START_MS, MAX_CLOCK_MS, HINT_MS } from '../game/rush.js';
import { createBoard, guardSwipes } from '../ui/board.js';
import { topbar, modal, shareOrCopy, opBadge, OP_CLASS } from '../ui/parts.js';
import { sfx, haptic, confetti, floatText, toast, autoHintsOn, autoHintButton } from '../ui/fx.js';
import { get, set, recordFind, recordGame } from '../store.js';
import { navigate } from '../app.js';

const ME = '#E85D00';
const POP_MS = 260, DROP_MS = 220;

export function mount(root, { query }) {
  const op = parseOps(query.get('op') || get('rush-op') || 'a')[0];
  const level = Math.min(3, Math.max(1, parseInt(query.get('level') || get('rush-level') || '1', 10) || 1));
  const zen = (query.get('mode') || get('rush-mode')) === 'zen';
  const href = (o = op, l = level, z = zen) => `/rush?op=${opsToParam([o])}&level=${l}${z ? '&mode=zen' : ''}`;

  const state = createRush({ seed: randomSeed(), op, level });
  const key = bestKey(op, level);
  const best = get(key);

  // ---- run state ----
  let startAt = null, deadline = 0, over = false, busy = false;
  let score = 0, finds = 0, streak = 0, bestStreak = 0, lastAt = null;
  const guard = missGuard();
  const idle = idleHinter();
  let top = null, raf = 0;
  const timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));

  // ---- UI ----
  const timeBox = h('div', { class: 'hud-box timer' }, h('div', { class: 'k' }, zen ? 'Zen' : 'Time'), h('div', { class: 'v' }, zen ? '∞' : formatMs(START_MS, { tenths: false })));
  const scoreV = h('div', { class: 'v' }, '0');
  const comboBox = h('div', { class: 'hud-box combo' }, h('div', { class: 'k' }, 'Combo'), h('div', { class: 'v' }, '×1'), h('div', { class: 'bar' }));
  const bestV = h('div', { class: 'v', style: { fontSize: '20px' } }, best ? best.score.toLocaleString() : '—');
  const findsV = h('div', { class: 'v', style: { fontSize: '20px' } }, '0');
  const log = h('ol', { class: 'rush-log', 'aria-label': 'Your finds' });

  const board = createBoard({ puzzle: state, color: ME, onSelect, onGrow: (n) => sfx.grow(n), gravity: true });
  const overlay = h('div', { class: 'board-overlay' });

  const hintBtn = h('button', { class: 'btn sm', type: 'button', onclick: giveHint }, zen ? '💡 Hint' : `💡 Hint −${HINT_MS / 1000}s`);
  const endBtn = h('button', { class: 'btn sm', type: 'button', onclick: () => end('Done!') }, '🏁 Stop');
  const againBtn = h('a', { class: 'btn sm', href: url(href()) }, '↻ Restart');

  root.append(h('div', { class: 'page' },
    topbar(zen ? 'Zen' : 'Rush'),
    h('div', { class: 'game' },
      h('div', { class: 'game-main' },
        h('div', { class: 'hud' },
          opBadge(op),
          timeBox,
          h('div', { class: 'hud-box score' }, h('div', { class: 'k' }, 'Score'), scoreV),
          comboBox),
        guardSwipes(h('div', { class: 'board-wrap prestart' }, board.el, overlay)),
        h('div', { class: 'tool-row' }, hintBtn, autoHintButton(), zen ? endBtn : null, againBtn)),
      h('aside', { class: 'game-side' },
        h('div', { class: 'hud' },
          h('div', { class: 'hud-box grow' }, h('div', { class: 'k' }, zen ? 'Rush high score' : 'High score'), bestV),
          h('div', { class: 'hud-box' }, h('div', { class: 'k' }, 'Finds'), findsV)),
        h('section', { class: 'tray' },
          h('div', { class: 'tray-head' }, h('h3', null, 'Points')),
          h('p', { class: 'muted small', style: { margin: '0 0 8px' } }, 'Numbers in the line × the biggest number. 2 + 5 = 7 is 3 × 7 = 21. Quick finds multiply it.'),
          log)))));

  // ---- start card: pick the math, then go ----
  board.setEnabled(false);
  board.setMasked(true);
  const go = h('button', { class: 'btn primary big wide', type: 'button' }, '▶ Go!');
  overlay.append(h('div', { class: 'rush-start' },
    h('h2', null, zen ? '🧘 Zen' : '⚡ Rush'),
    h('p', { class: 'muted', style: { margin: 0 } }, zen
      ? 'No clock. Circle lines, watch new numbers fall in, and stop whenever you like.'
      : 'Circle as many as you can! Every find adds time, numbers fall in from the top, and the board never runs out.'),
    chipGroup({ label: 'Math', value: op, options: OPS.map(o => ({ value: o, cls: OP_CLASS[o], label: h('span', { class: 'op' }, OP_SYMBOL[o]), title: OP_NAME[o] })), onChange: (o) => { set('rush-op', opsToParam([o])); navigate(href(o), { replace: true }); } }),
    chipGroup({ label: 'Difficulty', value: level, options: [1, 2, 3].map(l => ({ value: l, label: LEVELS[l].label })), onChange: (l) => { set('rush-level', String(l)); navigate(href(op, l), { replace: true }); } }),
    chipGroup({ label: 'Mode', value: zen ? 'zen' : 'rush', options: [{ value: 'rush', label: '⚡ Rush' }, { value: 'zen', label: '🧘 Zen' }], onChange: (m) => { set('rush-mode', m); navigate(href(op, level, m === 'zen'), { replace: true }); } }),
    go,
    best && !zen ? h('p', { class: 'muted small', style: { margin: 0 } }, `High score: ${best.score.toLocaleString()}`) : null));
  go.addEventListener('click', () => {
    board.el.parentElement.classList.remove('prestart');
    let n = 3;
    const show = () => {
      overlay.replaceChildren(h('div', { class: 'countdown-num' }, n ? String(n) : 'Go!'));
      if (n) { sfx.tick(); n--; later(show, 600); return; }
      sfx.go(); haptic(30);
      board.setMasked(false); board.setEnabled(true); board.el.focus({ preventScroll: true });
      startAt = performance.now();
      deadline = startAt + START_MS;
      later(() => overlay.replaceChildren(), 500);
      loop();
    };
    show();
  });

  function loop() {
    const now = performance.now();
    if (!zen) {
      const left = Math.max(0, deadline - now);
      timeBox.querySelector('.v').textContent = formatMs(left, { tenths: left < 10_000 });
      timeBox.classList.toggle('low', left < 10_000);
      if (left <= 0 && !over) { end('Time’s up!'); return; }
    }
    const since = lastAt == null ? Infinity : now - lastAt;
    const alive = streak >= 2 && since < COMBO_WINDOW_MS;
    comboBox.classList.toggle('on', alive);
    comboBox.querySelector('.v').textContent = alive ? `×${comboMult(streak)}` : '×1';
    comboBox.querySelector('.bar').style.width = alive ? `${100 - (since / COMBO_WINDOW_MS) * 100}%` : '0';
    const nudge = !over && !busy && autoHintsOn() && idle.due(now, () => state.bonds);
    if (nudge) board.hint(nudge.cells[0]);
    if (!over) raf = requestAnimationFrame(loop);
  }

  function addTime(ms, at) {
    if (zen) return;
    const now = performance.now();
    deadline = Math.min(now + MAX_CLOCK_MS, deadline + ms);
    if (at) floatText(at.x, at.y + 34, `${ms > 0 ? '+' : '−'}${Math.abs(ms) / 1000}s`, ms > 0 ? '#1FA463' : '#E53935');
  }

  function onSelect(a, b, { tooShort } = {}) {
    if (startAt == null || over || busy) return;
    const now = performance.now();
    if (tooShort) { toast('A line needs at least 3 numbers.'); return; }
    if (guard.locked(now)) return;
    const bond = state.byKey.get(lineKey(a, b));
    if (!bond) {
      board.miss(a, b); sfx.miss(); haptic(10);
      const cool = guard.miss(now);
      if (cool) { board.coolDown(cool); toast('Whoa, slow down! Look first, then circle. 🐢'); }
      return;
    }
    streak = nextStreak(streak, lastAt, now); lastAt = now; idle.reset(now);
    bestStreak = Math.max(bestStreak, streak);
    const pts = rushPoints(bond, streak);
    score += pts; finds++;
    if (!top || pts > top.pts) top = { pts, text: bond.text };
    scoreV.textContent = score.toLocaleString();
    findsV.textContent = String(finds);
    const p = board.centerOf(bond.cells[0], bond.cells.at(-1));
    floatText(p.x, p.y, `+${pts}`, ME);
    addTime(timeBonus(bond), p);
    log.prepend(h('li', null, h('span', null, bond.text), h('b', null, `${bond.values.length} × ${Math.max(...bond.values)}${streak >= 2 ? ` × ${comboMult(streak)}` : ''} = ${pts}`)));
    while (log.children.length > 30) log.lastChild.remove();
    if (recordFind(bond)) later(() => toast(`New sticker for your album: ${bond.text}`), 300);
    sfx.find(streak); haptic(15);

    // ring it, pop the numbers out, let the rest fall
    busy = true;
    board.ring(bond.key, bond.cells, ME);
    later(() => board.vanish(bond.cells), POP_MS);
    later(() => {
      const { grid, fell } = clearBond(state, bond);
      board.clearRings();
      board.setGrid(grid, fell);
      busy = false;
    }, POP_MS + DROP_MS);
  }

  function giveHint() {
    if (startAt == null || over || busy) return;
    const b = state.bonds[Math.floor(Math.random() * state.bonds.length)];
    if (!b) return;
    board.hint(b.cells[0]);
    sfx.hint();
    addTime(-HINT_MS, board.centerOf(b.cells[0], b.cells[0]));
  }

  function end(note) {
    if (over || startAt == null) return;
    over = true;
    cancelAnimationFrame(raf);
    loop();
    board.setEnabled(false);
    overlay.replaceChildren(h('div', { class: 'endnote' }, note));
    const isBest = !zen && score > 0 && (!best || score > best.score);
    if (isBest) set(key, { score, finds, top: top?.pts || 0, at: Date.now() });
    recordGame({ won: false, streak: bestStreak });
    sfx.done();
    later(() => results(isBest), 1600);
  }

  function results(isBest) {
    overlay.replaceChildren();
    if (isBest) confetti({ count: 140 });
    const shareText = `Math Finder ${zen ? 'Zen' : 'Rush'} ${OP_SYMBOL[op]} ${LEVELS[level].label}: ${score.toLocaleString()} points, ${finds} finds${top ? `, best ${top.text}` : ''}`;
    const m = modal(h('div', { class: 'stack' },
      h('div', { class: 'winner' }, h('span', { class: 'trophy' }, isBest ? '🏆' : '⚡'), h('h2', null, isBest ? (best ? 'New high score!' : 'First high score!') : zen ? 'Nice session!' : 'Time’s up!')),
      h('div', { class: 'bigtime' }, score.toLocaleString()),
      h('p', { class: 'center muted', style: { margin: 0 } },
        `${finds} find${finds === 1 ? '' : 's'}`,
        top ? ` · best: ${top.text} for ${top.pts}` : '',
        best && !isBest && !zen ? ` · high score ${best.score.toLocaleString()}` : ''),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary grow', type: 'button', onclick: () => { m.close(); navigate(href(), { replace: true }); } }, '↻ Play again'),
        h('button', { class: 'btn grow', type: 'button', onclick: async () => { const r = await shareOrCopy({ title: 'Math Finder', text: shareText, link: `${location.origin}${url(href())}` }); if (r === 'copied') toast('Copied! Paste it to your friends.'); } }, '📣 Share')),
      h('a', { class: 'btn wide', href: url('/'), onclick: () => m.close() }, 'Home')));
  }

  return () => { over = true; cancelAnimationFrame(raf); timers.forEach(clearTimeout); };
}
