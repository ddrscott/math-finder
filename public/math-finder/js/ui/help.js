// "How to play": a four-step walkthrough on a tiny 3×3 board. A ghost pointer
// shows the drag, then the player does it, then finds the rest on their own.

import { h } from '../dom.js';
import { scanBonds, lineKey } from '../game/puzzle.js';
import { createBoard } from './board.js';
import { modal, OP_COLOR } from './parts.js';
import { sfx, haptic, confetti } from './fx.js';

// 3 2 5 across the top; 2 4 6 down the middle; 3 4 7 and 5 4 9 corner to corner.
const GRID = [[3, 2, 5], [1, 4, 8], [9, 6, 7]];
const FIRST = lineKey([0, 0], [0, 2]);
const GREEN = OP_COLOR['+'];

export function openHelp() {
  const bonds = scanBonds(GRID, ['+']);
  const byKey = new Map(bonds.map(b => [b.key, b]));
  const found = new Set();
  let step = 0, demo = 0;

  const text = h('div', { class: 'stack', style: { gap: '6px' } });
  const status = h('div', { class: 'muted small center', 'aria-live': 'polite' });
  const next = h('button', { class: 'btn primary big wide', type: 'button' });
  const skip = h('button', { class: 'btn ghost sm', type: 'button' }, 'Skip');
  const dots = h('div', { class: 'help-dots', 'aria-hidden': 'true' }, ...[0, 1, 2, 3].map(() => h('span')));

  const board = createBoard({ puzzle: { rows: 3, cols: 3, grid: GRID }, color: GREEN, onSelect, onGrow: (n) => sfx.grow(n) });
  board.el.style.setProperty('--board-h', 'min(240px, 42dvh)');
  board.el.style.margin = '0 auto';

  const m = modal(h('div', { class: 'stack help' },
    h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'center' } }, dots, skip),
    text, board.el, status, next), { onClose: stopDemo });
  skip.addEventListener('click', () => m.close());
  next.addEventListener('click', () => (step === 3 ? m.close() : go(step + 1)));

  function onSelect(a, b, { tooShort } = {}) {
    if (step === 0) return;
    const key = lineKey(a, b);
    const bond = byKey.get(key);
    if (tooShort || !bond || (step === 1 && key !== FIRST)) {
      board.miss(a, b); sfx.miss(); haptic([20, 40, 20]);
      status.textContent = step === 1 ? 'Not quite. Start on the 3 and slide to the 5.' : 'Not that one. Look for two numbers that add up to the third.';
      return;
    }
    if (found.has(key)) { status.textContent = 'Already got that one!'; return; }
    found.add(key);
    board.ring(key, bond.cells, GREEN);
    sfx.find(found.size); haptic(15);
    status.textContent = `${bond.text}. Nice!`;
    if (step === 1) { stopDemo(); setTimeout(() => go(2), 900); }
    else if (found.size === bonds.length) { confetti({ count: 60 }); setTimeout(() => go(3), 900); }
    else status.textContent = `${bond.text}. ${bonds.length - found.size} to go!`;
  }

  function go(n) {
    step = n;
    [...dots.children].forEach((d, i) => d.classList.toggle('on', i <= n));
    status.textContent = '';
    board.setEnabled(n === 1 || n === 2);
    next.classList.toggle('hidden', n === 1 || n === 2);
    if (n === 0) {
      text.replaceChildren(
        h('h2', null, 'Find the hidden math'),
        h('p', { style: { margin: 0 } }, 'Math Finder is a word search made of numbers. True equations hide in straight lines, like 3 2 5 across the top: 3 + 2 = 5.'));
      board.hint([0, 0]); board.hint([0, 1]); board.hint([0, 2]);
      next.textContent = 'Show me how';
    } else if (n === 1) {
      text.replaceChildren(
        h('h2', null, 'Circle it'),
        h('p', { style: { margin: 0 } }, 'Put your finger (or mouse) on the 3 and slide to the 5, then let go.'));
      startDemo();
    } else if (n === 2) {
      text.replaceChildren(
        h('h2', null, 'Now you try'),
        h('p', { style: { margin: 0 } }, 'Lines go across, down, and corner to corner, either way. Find the other 3! Tapping one end and then the other works too.'));
      status.textContent = `${bonds.length - found.size} to go`;
    } else {
      text.replaceChildren(
        h('h2', null, 'You’ve got it! 🎉'),
        h('ul', { class: 'help-list' },
          h('li', null, 'Every board uses one kind of math: +, −, ×, or ÷. The colored square at the top tells you which.'),
          h('li', null, 'Quick finds in a row build a combo for bonus points.'),
          h('li', null, 'A wrong circle is no big deal. It just bounces off, so try again.'),
          h('li', null, 'Stuck? Turn on ✨ Auto-hints and a number will glow after a few quiet seconds to show where an equation starts.'),
          h('li', null, 'In a Race with friends, whoever circles an equation first keeps it. Be quick!')));
      next.textContent = 'Let’s play!';
    }
  }

  // A ghost hand drags 3 → 5 on a loop until the player does it.
  function startDemo() {
    const t0 = performance.now();
    const frame = (t) => {
      const k = ((t - t0) % 2200) / 1400;
      if (k <= 1) {
        const x = 0.5 + 2 * Math.min(1, Math.max(0, (k - 0.15) / 0.75));
        board.showPeer('demo', { color: GREEN, name: '👆', p: [x, 0.5], a: [0, 0], b: [0, Math.round(x - 0.5)] });
      } else board.showPeer('demo', {});
      demo = requestAnimationFrame(frame);
    };
    demo = requestAnimationFrame(frame);
  }
  function stopDemo() { cancelAnimationFrame(demo); demo = 0; board.showPeer('demo', {}); }

  go(0);
  return m;
}
