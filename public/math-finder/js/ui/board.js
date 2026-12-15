// The board: a grid of number tiles plus an SVG layer for pencil rings.
//
// Three ways to circle a bond, so it works for every hand:
//   drag  — press a number and slide to the other end (snaps to the 8 directions)
//   tap   — tap one end, then tap the other end
//   keys  — arrows move, Enter/Space marks the first end, then the last; Esc cancels
// onSelect(a, b) receives the two endpoints as [row, col]; the caller decides
// whether it's a bond. onPointer({ p, a, b }) reports where the pointer is (p in
// board units, fractional) and the drag in progress, or null when it leaves, so a
// room can show it to the other players. showPeer() draws theirs.

import { h } from '../dom.js';
import { lineBetween } from '../game/puzzle.js';

const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

// The white space around the board, too: a drag that starts beside the grid must not
// turn into the browser's swipe-back. Only bare space is cancelled, so buttons in the
// overlay still work, and the Rush start card (prestart) still scrolls.
export function guardSwipes(wrap) {
  const stop = (e) => {
    if (e.target === wrap && e.cancelable && !wrap.classList.contains('prestart')) e.preventDefault();
  };
  wrap.addEventListener('touchstart', stop, { passive: false });
  wrap.addEventListener('touchmove', stop, { passive: false });
  return wrap;
}

export function createBoard({ puzzle, onSelect, onGrow, onPointer, color = '#E85D00', interactive = true, gravity = false }) {
  const { rows, cols, grid } = puzzle;
  const root = h('div', { class: `board${gravity ? ' gravity' : ''}`, tabindex: interactive ? 0 : -1, role: 'grid', 'aria-label': `Number grid, ${rows} by ${cols}` });
  root.style.setProperty('--rows', rows);
  root.style.setProperty('--cols', cols);
  const cellsEl = h('div', { class: 'board-cells' });
  const cells = [];
  for (let r = 0; r < rows; r++) {
    cells.push([]);
    for (let c = 0; c < cols; c++) {
      const v = grid[r][c];
      const el = h('div', { class: `cell d${String(v).length}`, role: 'gridcell' }, h('i', null, String(v)));
      cells[r].push(el);
      cellsEl.append(el);
    }
  }
  const ink = svg('svg', { class: 'board-ink', viewBox: `0 0 ${cols} ${rows}`, preserveAspectRatio: 'none' });
  const gFound = svg('g'), gPeers = svg('g', { class: 'peers' }), gLive = svg('g');
  ink.append(gFound, gPeers, gLive);
  root.append(cellsEl, ink);

  const rings = new Map();   // key -> svg element
  let enabled = interactive;
  let myColor = color;
  let drag = null;
  let tapAnchor = null;
  let liveEl = null;
  let hot = [];
  const peers = new Map(); // other players' pointers, by id

  // ---- geometry ----
  function ringEl(a, b, stroke, cls = '') {
    const ax = a[1] + 0.5, ay = a[0] + 0.5, bx = b[1] + 0.5, by = b[0] + 0.5;
    const dist = Math.hypot(bx - ax, by - ay);
    const thick = 0.8;
    const len = dist + thick;
    const cx = (ax + bx) / 2, cy = (ay + by) / 2;
    // a little wobble so rings look hand-drawn, stable per line
    const wob = ((a[0] * 7 + a[1] * 13 + b[0] * 3 + b[1] * 5) % 7 - 3) * 0.6;
    const ang = Math.atan2(by - ay, bx - ax) * 180 / Math.PI + wob;
    const el = svg('rect', {
      x: cx - len / 2, y: cy - thick / 2, width: len, height: thick, rx: thick / 2,
      transform: `rotate(${ang} ${cx} ${cy})`, pathLength: 1,
      class: `ring ${cls}`, stroke, fill: stroke,
    });
    return el;
  }

  function cellAt(e) {
    const rect = cellsEl.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width * cols;
    const fy = (e.clientY - rect.top) / rect.height * rows;
    return { r: Math.max(0, Math.min(rows - 1, Math.floor(fy))), c: Math.max(0, Math.min(cols - 1, Math.floor(fx))), fx, fy };
  }

  // Snap the pointer to the nearest of 8 directions from the anchor.
  function snapEnd(a, fx, fy) {
    const dc = fx - (a[1] + 0.5), dr = fy - (a[0] + 0.5);
    if (Math.hypot(dr, dc) < 0.55) return a;
    const oct = Math.round(Math.atan2(dr, dc) / (Math.PI / 4));
    const sr = Math.round(Math.sin(oct * Math.PI / 4)), sc = Math.round(Math.cos(oct * Math.PI / 4));
    let len = sr && sc ? Math.round((Math.abs(dr) + Math.abs(dc)) / 2) : Math.round(Math.abs(sr ? dr : dc));
    while (len > 0) {
      const r = a[0] + sr * len, c = a[1] + sc * len;
      if (r >= 0 && r < rows && c >= 0 && c < cols) return [r, c];
      len--;
    }
    return a;
  }

  function setHot(list) {
    for (const [r, c] of hot) cells[r][c].classList.remove('hot');
    hot = list || [];
    for (const [r, c] of hot) cells[r][c].classList.add('hot');
  }

  function drawLive(a, b) {
    liveEl?.remove();
    liveEl = ringEl(a, b, myColor, 'live');
    gLive.append(liveEl);
    setHot(lineBetween(a, b) || [a]);
  }
  function clearLive() { liveEl?.remove(); liveEl = null; setHot([]); }

  function setAnchor(cell) {
    if (tapAnchor) cells[tapAnchor[0]][tapAnchor[1]].classList.remove('anchor');
    tapAnchor = cell;
    if (cell) cells[cell[0]][cell[1]].classList.add('anchor');
  }

  function commit(a, b) {
    const line = lineBetween(a, b);
    clearLive();
    if (line && line.length >= 3) onSelect?.(a, b);
    else if (line) onSelect?.(a, b, { tooShort: true });
  }

  // A short lock after a burst of random circles: dims the board and ignores drags.
  let coolTimer = 0;
  function coolDown(ms) {
    root.classList.add('cooling');
    clearTimeout(coolTimer);
    coolTimer = setTimeout(() => root.classList.remove('cooling'), ms);
  }

  // ---- pointer ----
  // touch-action: none stops scrolling but not Safari's edge swipe-back.
  // Cancelling the touch itself does; pointer events still fire.
  const stopTouch = (e) => { if (e.cancelable) e.preventDefault(); };
  root.addEventListener('touchstart', stopTouch, { passive: false });
  root.addEventListener('touchmove', stopTouch, { passive: false });
  root.addEventListener('pointerdown', (e) => {
    if (!enabled || e.button > 0) return;
    e.preventDefault();
    const { r, c } = cellAt(e);
    drag = { a: [r, c], b: [r, c], id: e.pointerId, moved: false };
    try { root.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    drawLive(drag.a, drag.a);
  });
  root.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { fx, fy } = cellAt(e);
    const b = snapEnd(drag.a, fx, fy);
    if (b[0] !== drag.b[0] || b[1] !== drag.b[1]) {
      drag.b = b;
      drag.moved = true;
      drawLive(drag.a, b);
      onGrow?.((lineBetween(drag.a, b) || [0]).length);
    }
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { a, b, moved } = drag;
    drag = null;
    if (moved && (a[0] !== b[0] || a[1] !== b[1])) { setAnchor(null); commit(a, b); return; }
    // a tap: first tap sets an anchor, second tap closes the ring
    clearLive();
    if (e.type === 'pointercancel') return;
    if (!tapAnchor) { setAnchor(a); return; }
    const first = tapAnchor;
    setAnchor(null);
    if (first[0] === a[0] && first[1] === a[1]) return;
    if (lineBetween(first, a)) commit(first, a);
    else setAnchor(a);
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);

  // ---- pointer reporting (for other players to see) ----
  if (onPointer) {
    root.addEventListener('pointermove', (e) => {
      if (!enabled) return;
      const { fx, fy } = cellAt(e);
      const a = drag?.a || tapAnchor || null;
      const b = drag ? drag.b : null;
      onPointer({ p: [Math.max(0, Math.min(cols, fx)), Math.max(0, Math.min(rows, fy))], a, b });
    });
    root.addEventListener('pointerleave', () => { if (!drag) onPointer(null); });
    // after a drag ends (end() ran first), so the line disappears for everyone
    root.addEventListener('pointerup', (e) => {
      if (!enabled) return;
      const { fx, fy } = cellAt(e);
      onPointer(e.pointerType === 'mouse' ? { p: [fx, fy], a: tapAnchor, b: null } : (tapAnchor ? { p: [fx, fy], a: tapAnchor, b: null } : null));
    });
  }

  // ---- keyboard ----
  let cursor = null, kAnchor = null, cursorEl = null;
  function drawCursor() {
    cursorEl?.remove();
    if (!cursor) return;
    cursorEl = svg('rect', { x: cursor[1] + 0.06, y: cursor[0] + 0.06, width: 0.88, height: 0.88, class: 'kcursor' });
    gLive.append(cursorEl);
    if (kAnchor) {
      const line = lineBetween(kAnchor, cursor);
      if (line) drawLive(kAnchor, cursor); else drawLive(kAnchor, kAnchor);
    }
  }
  root.addEventListener('keydown', (e) => {
    if (!enabled) return;
    const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (mv) {
      e.preventDefault();
      cursor = cursor ? [Math.max(0, Math.min(rows - 1, cursor[0] + mv[0])), Math.max(0, Math.min(cols - 1, cursor[1] + mv[1]))] : [0, 0];
      drawCursor();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!cursor) { cursor = [0, 0]; drawCursor(); return; }
      if (!kAnchor) { kAnchor = cursor; drawLive(cursor, cursor); return; }
      const a = kAnchor; kAnchor = null;
      if (lineBetween(a, cursor)) commit(a, cursor); else clearLive();
    } else if (e.key === 'Escape') {
      kAnchor = null; clearLive(); setAnchor(null);
    }
  });
  root.addEventListener('blur', () => { cursorEl?.remove(); cursorEl = null; });
  root.addEventListener('focus', () => { if (cursor) drawCursor(); });

  // ---- public API ----
  function centerOf(a, b) {
    const rect = cellsEl.getBoundingClientRect();
    return {
      x: rect.left + ((a[1] + b[1]) / 2 + 0.5) / cols * rect.width,
      y: rect.top + ((a[0] + b[0]) / 2 + 0.5) / rows * rect.height,
    };
  }

  return {
    el: root,
    has(key) { return rings.has(key); },
    ring(key, cellsList, stroke, { animate = true, pending = false, ghost = false } = {}) {
      const prev = rings.get(key);
      if (prev && !prev.classList.contains('pending') && !pending) return;
      prev?.remove();
      const a = cellsList[0], b = cellsList[cellsList.length - 1];
      const el = ringEl(a, b, stroke, pending ? 'pending' : ghost ? 'ghost' : animate ? 'draw' : '');
      gFound.append(el);
      rings.set(key, el);
      if (!pending && !ghost && animate) {
        cellsList.forEach(([r, c], i) => setTimeout(() => {
          cells[r][c].classList.remove('pop'); void cells[r][c].offsetWidth; cells[r][c].classList.add('pop');
        }, i * 50));
      }
    },
    unring(key) { rings.get(key)?.remove(); rings.delete(key); },
    clearRings() { for (const el of rings.values()) el.remove(); rings.clear(); },
    focusRing(key) {
      const el = rings.get(key);
      if (!el) return;
      el.classList.remove('focus'); void el.getBBox(); el.classList.add('focus');
    },
    coolDown,
    miss(a, b) {
      const line = lineBetween(a, b);
      const el = ringEl(a, line ? b : a, '#E53935', 'miss');
      gLive.append(el);
      setTimeout(() => el.remove(), 600);
    },
    hint([r, c]) {
      const el = cells[r][c];
      el.classList.remove('hint'); void el.offsetWidth; el.classList.add('hint');
      setTimeout(() => el.classList.remove('hint'), 3200);
    },
    centerOf,
    // Rush: the circled numbers pop away...
    vanish(cellsList) {
      for (const [r, c] of cellsList) cells[r][c].classList.add('vanish');
    },
    // ...and the board takes its new numbers, each tile sliding down the rows it
    // fell (new ones from above the top edge, which the board clips).
    setGrid(next, fell) {
      setAnchor(null); clearLive(); kAnchor = null;
      const moved = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const el = cells[r][c], v = next[r][c];
          el.className = `cell d${String(v).length}`;
          el.firstChild.textContent = String(v);
          const d = fell?.[r]?.[c] || 0;
          el.style.transition = 'none';
          el.style.transform = d ? `translateY(${-d * 100}%)` : '';
          if (d) moved.push([el, d]);
        }
      }
      void cellsEl.offsetWidth;
      for (const [el, d] of moved) {
        el.style.transition = `transform ${0.16 + 0.06 * d}s cubic-bezier(.5,0,.75,0)`;
        el.style.transform = '';
      }
      setTimeout(() => moved.forEach(([el]) => el.classList.add('land')), 160 + 60 * Math.max(0, ...moved.map(m => m[1])));
    },
    setEnabled(v) { enabled = v; root.classList.toggle('locked', !v); if (!v) { drag = null; clearLive(); setAnchor(null); } },
    setMasked(v) { root.classList.toggle('masked', v); },
    setColor(c) { myColor = c; },
    // Another player's pointer: the same one-letter dot as the scoreboard, small
    // enough not to cover the numbers, and their drag if any. Presence matters
    // more than names; there are only a few people in a room.
    showPeer(id, { color: c, name, p, a, b } = {}) {
      let g = peers.get(id);
      if (!p) { g?.el.remove(); peers.delete(id); return; }
      if (!g) {
        const el = svg('g', { class: 'peer' });
        const line = svg('g');
        const dot = svg('circle', { r: 0.15, fill: c, stroke: '#2A2118', 'stroke-width': 0.03 });
        const label = svg('text', { 'font-size': 0.19, fill: '#fff', 'text-anchor': 'middle', 'dominant-baseline': 'central' });
        label.textContent = (Array.from(String(name || '?'))[0] || '?').toUpperCase();
        el.append(line, dot, label);
        gPeers.append(el);
        g = { el, line, dot, label, timer: 0 };
        peers.set(id, g);
      }
      g.dot.setAttribute('cx', p[0]); g.dot.setAttribute('cy', p[1]);
      g.label.setAttribute('x', p[0]); g.label.setAttribute('y', p[1] + 0.01);
      g.line.replaceChildren();
      if (a) g.line.append(ringEl(a, b && lineBetween(a, b) ? b : a, c, 'peerline'));
      clearTimeout(g.timer);
      g.timer = setTimeout(() => this.showPeer(id, {}), 3000);
    },
    clearPeers() { for (const id of [...peers.keys()]) this.showPeer(id, {}); },
  };
}
