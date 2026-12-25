// Juice: sound, haptics, confetti, floating text, and toasts. No assets: the
// sounds are synthesized with WebAudio and the confetti is math symbols.

import { h } from '../dom.js';
import { get, set } from '../store.js';
import { currentTheme } from '../theme.js';

let ctx = null;
let muted = get('muted', false);

function ac() {
  if (muted) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, at, dur, { type = 'triangle', gain = 0.12, slide = 0 } = {}) {
  const a = ac();
  if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];

export const sfx = {
  isMuted: () => muted,
  toggle() { muted = !muted; set('muted', muted); if (!muted) sfx.pop(); return muted; },
  unlock() { ac(); },
  grow(n) { tone(300 + n * 70, 0, 0.05, { type: 'sine', gain: 0.05 }); },
  find(streak = 1) {
    const base = Math.min(streak - 1, 4);
    [0, 2, 4].forEach((s, i) => tone(SCALE[Math.min(base + s, SCALE.length - 1)], i * 0.07, 0.18, { gain: 0.13 }));
  },
  theirs() { tone(392, 0, 0.12, { type: 'sine', gain: 0.06 }); },
  miss() { tone(180, 0, 0.22, { type: 'square', gain: 0.05, slide: 0.6 }); },
  taken() { tone(330, 0, 0.12, { type: 'square', gain: 0.05 }); tone(247, 0.1, 0.2, { type: 'square', gain: 0.05 }); },
  tick() { tone(660, 0, 0.09, { type: 'sine', gain: 0.1 }); },
  go() { tone(990, 0, 0.3, { type: 'triangle', gain: 0.14 }); tone(1320, 0.05, 0.3, { type: 'sine', gain: 0.08 }); },
  pop() { tone(700, 0, 0.06, { type: 'sine', gain: 0.08, slide: 1.6 }); },
  hint() { tone(880, 0, 0.1, { type: 'sine', gain: 0.07 }); tone(660, 0.1, 0.14, { type: 'sine', gain: 0.07 }); },
  win() { [0, 2, 4, 5, 7].forEach((s, i) => tone(SCALE[Math.min(s, 7)], i * 0.11, 0.3, { gain: 0.13 })); },
  done() { [4, 2, 4, 7].forEach((s, i) => tone(SCALE[s], i * 0.1, 0.25, { gain: 0.12 })); },
};

export function haptic(pattern) {
  if (!muted && navigator.vibrate) { try { navigator.vibrate(pattern); } catch { /* ignore */ } }
}

// ---- confetti made of + − × ÷ ----
const CONFETTI_COLORS = ['#E85D00', '#FFC83D', '#1FA463', '#7C4DFF', '#E8458B', '#0E9AA7'];
const SYMS = ['+', '−', '×', '÷', '=', '■'];

export function confetti({ count = 90, origin = null, colors, syms } = {}) {
  const look = currentTheme()?.confetti;
  colors ||= look?.colors || CONFETTI_COLORS;
  syms ||= look?.syms || SYMS;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = h('canvas', { class: 'confetti' });
  const dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  document.body.append(cv);
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  const ox = origin?.x ?? innerWidth / 2, oy = origin?.y ?? innerHeight * 0.35;
  const parts = Array.from({ length: count }, () => {
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3;
    const sp = 6 + Math.random() * 9;
    return {
      x: ox, y: oy, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
      rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
      size: 14 + Math.random() * 14, color: colors[Math.floor(Math.random() * colors.length)],
      sym: syms[Math.floor(Math.random() * syms.length)],
    };
  });
  const start = performance.now();
  function frame(t) {
    const age = t - start;
    g.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.32; p.vx *= 0.985; p.vy *= 0.985;
      p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      g.save();
      g.translate(p.x, p.y); g.rotate(p.rot);
      g.globalAlpha = Math.max(0, 1 - age / 2400);
      g.fillStyle = p.color;
      g.font = `700 ${p.size}px Fredoka, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(p.sym, 0, 0);
      g.restore();
    }
    if (age < 2400) requestAnimationFrame(frame); else cv.remove();
  }
  requestAnimationFrame(frame);
}

export function floatText(x, y, text, color = '#E85D00', { emoji = false } = {}) {
  const el = h('div', { class: `floaty${emoji ? ' emoji' : ''}`, style: { left: x + 'px', top: y + 'px', color } }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 1200);
}

let toastBox = null;
export function toast(text) {
  if (!toastBox || !toastBox.isConnected) { toastBox = h('div', { class: 'toasts', 'aria-live': 'polite' }); document.body.append(toastBox); }
  const el = h('div', { class: 'toast' }, text);
  toastBox.append(el);
  setTimeout(() => el.remove(), 2700);
}

// Auto-hints: after a quiet spell, glow where an equation starts. Off unless the
// player turns it on; the choice is kept per device.
let autoHint = get('auto-hints', false);
export const autoHintsOn = () => autoHint;
export function autoHintButton() {
  const b = h('button', { class: 'btn sm', type: 'button', title: 'When you get stuck, glow where an equation starts' });
  const sync = () => { b.textContent = autoHint ? '✨ Auto-hints: on' : '✨ Auto-hints: off'; b.setAttribute('aria-pressed', String(autoHint)); };
  b.addEventListener('click', () => { autoHint = !autoHint; set('auto-hints', autoHint); sync(); });
  sync();
  return b;
}

export function muteButton() {
  const b = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Sound on or off' });
  const sync = () => { b.textContent = sfx.isMuted() ? '🔇' : '🔊'; b.title = sfx.isMuted() ? 'Sound off' : 'Sound on'; };
  b.addEventListener('click', () => { sfx.toggle(); sync(); });
  sync();
  return b;
}
