// Solo speed run, and the daily puzzle. The clock starts on "Go!", a wrong
// circle adds 2s, a hint adds 10s. Your personal best is saved per exact board
// (seed + settings) along with its splits, so a retry shows live ahead/behind.

import { h } from '../dom.js';
import { url, api } from '../base.js';
import { generatePuzzle, normalizeConfig, configKey, configToQuery, dailyConfig, lineKey, LEVELS, OP_SYMBOL } from '../game/puzzle.js';
import { randomSeed } from '../game/rng.js';
import { missGuard, idleHinter, HINT_PENALTY_MS, COMBO_WINDOW_MS, nextStreak, formatMs } from '../game/scoring.js';
import { createBoard, guardSwipes } from '../ui/board.js';
import { createTray, topbar, modal, shareOrCopy, opBadge } from '../ui/parts.js';
import { sfx, haptic, confetti, floatText, toast, autoHintsOn, autoHintButton } from '../ui/fx.js';
import { get, set, recordFind, recordGame, playerName, uid } from '../store.js';
import { navigate } from '../app.js';
import { todayStr } from './home.js';

const ME = '#E85D00';

export function mount(root, { daily, query }) {
  let cfg, title, date = null, dnum = null;
  if (daily) {
    date = todayStr();
    const d = dailyConfig(date);
    dnum = d.number;
    cfg = normalizeConfig(d);
    title = `Daily #${d.number} · ${d.theme}`;
  } else {
    if (!query.get('seed')) {
      query.set('seed', randomSeed());
      history.replaceState(null, '', url('/play?' + query));
    }
    cfg = normalizeConfig(Object.fromEntries(query));
    title = `Puzzle ${cfg.seed}`;
  }
  const puzzle = generatePuzzle(cfg);
  const pbKey = daily ? `daily-${date}` : `pb-${configKey(cfg)}`;
  const pb = get(pbKey);

  // ---- run state ----
  let startAt = null, endAt = null, penalty = 0, hints = 0;
  let streak = 0, lastAt = null, raf = 0;
  const guard = missGuard();
  const idle = idleHinter();
  const found = new Set();
  const splits = [];
  const elapsed = () => (startAt == null ? 0 : (endAt ?? performance.now()) - startAt + penalty);

  // ---- UI ----
  const timerV = h('div', { class: 'v' }, '0:00.0');
  const foundV = h('div', { class: 'v' }, `0/${puzzle.total}`);
  const deltaEl = h('span', { class: 'delta hidden' });
  const pbV = h('div', { class: 'v', style: { fontSize: '18px' } }, pb ? formatMs(pb.ms) : '—');
  const comboBox = h('div', { class: 'hud-box combo' }, h('div', { class: 'k' }, 'Combo'), h('div', { class: 'v' }, '×1'), h('div', { class: 'bar' }));

  const board = createBoard({ puzzle, color: ME, onSelect, onGrow: (n) => sfx.grow(n) });
  const tray = createTray(puzzle, { onPick: (b) => board.focusRing(b.key) });
  const overlay = h('div', { class: 'board-overlay' });

  const hintBtn = h('button', { class: 'btn sm', type: 'button', title: 'Show where a bond starts (+10s)' }, '💡 Hint +10s');
  hintBtn.addEventListener('click', giveHint);
  const restartBtn = h('button', { class: 'btn sm', type: 'button' }, '↻ Restart');
  restartBtn.addEventListener('click', () => navigate(location.pathname.slice(url('').length) + location.search, { replace: true }));
  const newBtn = daily ? null : h('a', { class: 'btn sm', href: url('/play?' + configToQuery({ ...cfg, seed: randomSeed() })) }, '🎲 New puzzle');
  const shareSeedBtn = daily ? null : h('button', { class: 'btn sm', type: 'button', title: 'Send this exact board to a friend' }, '🔗 Share board');
  shareSeedBtn?.addEventListener('click', async () => {
    const r = await shareOrCopy({ title: 'Math Finder', text: `Can you beat my time on Math Finder puzzle ${cfg.seed}?`, link: location.href });
    if (r === 'copied') toast('Link copied! Same seed = same board.');
  });

  root.append(h('div', { class: 'page' },
    topbar(title),
    h('div', { class: 'game' },
      h('div', { class: 'game-main' },
        h('div', { class: 'hud' },
          opBadge(cfg.ops[0]),
          h('div', { class: 'hud-box timer' }, h('div', { class: 'k' }, 'Time'), timerV),
          h('div', { class: 'hud-box' }, h('div', { class: 'k' }, 'Found'), foundV),
          comboBox),
        guardSwipes(h('div', { class: 'board-wrap' }, board.el, overlay)),
        h('div', { class: 'tool-row' }, hintBtn, autoHintButton(), restartBtn, newBtn, shareSeedBtn)),
      h('aside', { class: 'game-side' },
        h('div', { class: 'hud' },
          h('div', { class: 'hud-box grow' }, h('div', { class: 'k' }, daily ? 'Your best today' : 'Best on this board'), h('div', { class: 'row' }, pbV, deltaEl)),
          h('div', { class: 'hud-box' }, h('div', { class: 'k' }, 'Board'), h('div', { class: 'v', style: { fontSize: '16px' } }, `${cfg.rows}×${cfg.cols} ${cfg.ops.map(o => OP_SYMBOL[o]).join(' ')} · ${LEVELS[cfg.level].label}`))),
        tray.el))));

  // ---- countdown ----
  board.setEnabled(false);
  board.setMasked(true);
  const ready = h('button', { class: 'btn primary big', type: 'button', style: { pointerEvents: 'auto' } }, '▶ Ready? Go!');
  overlay.append(ready);
  const startCountdown = () => {
    ready.remove();
    let n = 3;
    const show = () => {
      overlay.replaceChildren(h('div', { class: 'countdown-num' }, n ? String(n) : 'Go!'));
      if (n) { sfx.tick(); n--; setTimeout(show, 700); } else {
        sfx.go(); haptic(30);
        board.setMasked(false); board.setEnabled(true);
        startAt = performance.now();
        setTimeout(() => overlay.replaceChildren(), 500);
        loop();
      }
    };
    show();
  };
  ready.addEventListener('click', startCountdown);

  function loop() {
    timerV.textContent = formatMs(elapsed());
    const since = lastAt == null ? Infinity : performance.now() - lastAt;
    const alive = streak >= 2 && since < COMBO_WINDOW_MS;
    comboBox.classList.toggle('on', alive);
    comboBox.querySelector('.v').textContent = alive ? `×${1 + 0.25 * Math.min(streak - 1, 4)}` : '×1';
    comboBox.querySelector('.bar').style.width = alive ? `${100 - (since / COMBO_WINDOW_MS) * 100}%` : '0';
    const nudge = endAt == null && autoHintsOn() && idle.due(performance.now(), () => puzzle.bonds.filter(b => !found.has(b.key)));
    if (nudge) board.hint(nudge.cells[0]);
    if (endAt == null) raf = requestAnimationFrame(loop);
  }

  function onSelect(a, b, { tooShort } = {}) {
    if (startAt == null || endAt != null) return;
    const now = performance.now();
    if (tooShort) { toast('A bond needs at least 3 numbers.'); return; }
    if (guard.locked(now)) return;
    const bond = puzzle.byKey.get(lineKey(a, b));
    if (!bond) {
      board.miss(a, b); sfx.miss(); haptic(10);
      const cool = guard.miss(now);
      if (cool) { board.coolDown(cool); toast('Whoa, slow down! Look first, then circle. 🐢'); }
      return;
    }
    if (found.has(bond.key)) { toast('You already got that one!'); return; }
    found.add(bond.key);
    streak = nextStreak(streak, lastAt, now); lastAt = now; idle.reset(now);
    board.ring(bond.key, bond.cells, ME);
    tray.fill(bond.key, ME);
    const fresh = recordFind(bond);
    sfx.find(streak); haptic(15);
    const p = board.centerOf(bond.cells[0], bond.cells.at(-1));
    floatText(p.x, p.y, streak >= 2 ? `${bond.text}  ×${1 + 0.25 * Math.min(streak - 1, 4)}` : bond.text, ME);
    if (fresh) setTimeout(() => toast(`New sticker for your album: ${bond.text}`), 300);
    const t = elapsed();
    splits.push(Math.round(t));
    foundV.textContent = `${found.size}/${puzzle.total}`;
    if (pb?.splits?.[found.size - 1] != null) {
      const d = t - pb.splits[found.size - 1];
      deltaEl.textContent = (d <= 0 ? '−' : '+') + formatMs(Math.abs(d)).replace(/^0:0?/, '');
      deltaEl.className = `delta ${d <= 0 ? 'ahead' : 'behind'}`;
    }
    if (found.size === puzzle.total) finish();
  }

  function giveHint() {
    if (startAt == null || endAt != null) return;
    const left = puzzle.bonds.filter(b => !found.has(b.key));
    if (!left.length) return;
    const b = left[Math.floor(Math.random() * left.length)];
    hints++; penalty += HINT_PENALTY_MS;
    board.hint(b.cells[0]);
    sfx.hint();
  }

  async function finish() {
    endAt = performance.now();
    cancelAnimationFrame(raf);
    loop();
    board.setEnabled(false);
    const ms = Math.round(elapsed());
    const isPb = !pb || ms < pb.ms;
    if (isPb) set(pbKey, { ms, splits, hints, at: Date.now() });
    recordGame({ won: true, streak });
    sfx.done(); haptic([30, 50, 30, 50, 60]);
    setTimeout(() => confetti({ count: isPb ? 140 : 80 }), 150);

    const shareText = daily
      ? `Math Finder Daily #${dnum} ⏱ ${formatMs(ms)}${hints ? ` · ${hints} hint${hints === 1 ? '' : 's'}` : ''}`
      : `I cleared Math Finder puzzle ${cfg.seed} in ${formatMs(ms)}. Your turn!`;
    const shareLink = daily ? `${location.origin}${url('/daily')}` : location.href;
    const board10 = h('div', { class: 'stack' });

    const content = h('div', { class: 'stack' },
      h('div', { class: 'winner' }, h('span', { class: 'trophy' }, isPb ? '🏆' : '🎉'), h('h2', null, isPb ? (pb ? 'New personal best!' : 'Board cleared!') : 'Board cleared!')),
      h('div', { class: 'bigtime' }, formatMs(ms)),
      h('p', { class: 'center muted', style: { margin: 0 } },
        `${puzzle.total} bonds · ${hints} hint${hints === 1 ? '' : 's'}`,
        pb && !isPb ? ` · best ${formatMs(pb.ms)}` : '',
        pb && isPb ? ` · ${formatMs(pb.ms - ms)} faster` : ''),
      board10,
      h('div', { class: 'row' },
        h('button', { class: 'btn primary grow', type: 'button', onclick: async () => { const r = await shareOrCopy({ title: 'Math Finder', text: shareText, link: shareLink }); if (r === 'copied') toast('Copied! Paste it to your friends.'); } }, '📣 Share'),
        h('button', { class: 'btn grow', type: 'button', onclick: () => { m.close(); restartBtn.click(); } }, '↻ Try again')),
      daily ? h('a', { class: 'btn wide', href: url('/'), onclick: () => m.close() }, 'Home')
        : h('a', { class: 'btn wide', href: url('/play?' + configToQuery({ ...cfg, seed: randomSeed() })), onclick: () => m.close() }, '🎲 Next puzzle'));
    const m = modal(content);

    if (daily) {
      board10.append(h('p', { class: 'muted small center' }, 'Posting to today’s leaderboard…'));
      try {
        const res = await fetch(api(`/api/daily/${date}`), {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: uid(), name: playerName(), ms, hints, found: [...found] }),
        });
        const d = await res.json();
        board10.replaceChildren(leaderboard(d));
      } catch {
        board10.replaceChildren(h('p', { class: 'muted small center' }, 'Couldn’t reach the leaderboard. Your time is saved on this device.'));
      }
    }
  }

  // show the daily leaderboard before you play, too
  if (daily) {
    fetch(api(`/api/daily/${date}?me=${encodeURIComponent(uid())}`)).then(r => r.json()).then(d => {
      if (d.count) tray.el.after(h('section', { class: 'tray' }, h('div', { class: 'tray-head' }, h('h3', null, 'Today’s fastest')), leaderboard(d)));
    }).catch(() => {});
  }

  return () => cancelAnimationFrame(raf);
}

function leaderboard(d) {
  if (!d || !d.top) return h('p', { class: 'muted small' }, d?.error || 'No times yet.');
  const rows = d.top.slice(0, 10).map((e, i) => h('tr', { class: d.you && d.you.rank === i + 1 ? 'you' : '' },
    h('td', null, `${['🥇', '🥈', '🥉'][i] || i + 1}`), h('td', null, e.name), h('td', null, formatMs(e.ms))));
  if (d.you && d.you.rank > 10) rows.push(h('tr', { class: 'you' }, h('td', null, d.you.rank), h('td', null, d.you.name), h('td', null, formatMs(d.you.ms))));
  return h('div', null,
    h('table', { class: 'leader' }, h('tbody', null, rows)),
    h('p', { class: 'muted small', style: { margin: '6px 0 0' } }, `${d.count} ${d.count === 1 ? 'player' : 'players'} today${d.you ? ` · you're #${d.you.rank}` : ''}`));
}
