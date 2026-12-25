// A multiplayer room: lobby → countdown → play → results → again.
// The server is the referee (scores, timer, who-got-it-first); the browser
// builds the same seeded board locally, so circling feels instant and only the
// verdict waits on the network.

import { h, clear } from '../dom.js';
import { url, api } from '../base.js';
import { generatePuzzle, lineKey, OP_SYMBOL, LEVELS } from '../game/puzzle.js';
import { missGuard, idleHinter, COMBO_WINDOW_MS, formatMs } from '../game/scoring.js';
import { createBoard, guardSwipes } from '../ui/board.js';
import { createTray, topbar, settingsForm, modal, shareOrCopy, howToPlay, opBadge, askName } from '../ui/parts.js';
import { sfx, haptic, confetti, floatText, toast, autoHintsOn, autoHintButton } from '../ui/fx.js';
import { themeButton } from '../theme.js';
import { connect } from '../net.js';
import { get, set, playerName, recordFind, recordGame } from '../store.js';

const EMOTES = ['👏', '🔥', '😱', '🤯', '😂', '🐢'];
// race: one shared board, first circle owns it. side: everyone gets their own
// copy. Old rooms may still say 'claim', which plays as race (see src/logic.js).
const MODE_INFO = {
  race: { name: 'Race', blurb: 'One shared board. Circle it first and it’s yours, and gone for everyone else!' },
  side: { name: 'Side by side', blurb: 'Everyone gets their own copy. Rivals’ circles stay secret until the end.' },
};
MODE_INFO.claim = MODE_INFO.race;
const isShared = (mode) => mode !== 'side';

export function mount(root, { match }) {
  const code = match[1].toUpperCase();
  const tokKey = `math-finder-tok-${code}`;
  let st = null;            // latest server state
  let me = null;            // my pid
  let offset = 0;           // server clock - local clock
  let net = null;
  let raf = 0;
  let dead = false;

  // per-round client state
  let game = null;          // { n, puzzle, board, tray, pending:Set, lastCd }
  let myLastFindAt = null;
  let resultsModal = null;
  let resultsShownFor = 0;
  let lastPhase = null;

  const page = h('div', { class: 'page' });
  const codeChip = h('button', { class: 'btn sm', type: 'button', title: 'Copy invite link' }, `Room ${code}`);
  codeChip.addEventListener('click', invite);
  const titleEl = h('span', null, 'Connecting…');
  const body = h('div');
  page.append(topbar(titleEl, codeChip), body);
  root.append(page);

  const now = () => Date.now() + offset;
  const playerById = (pid) => st?.players.find(p => p.pid === pid);
  const myColor = () => playerById(me)?.color || '#E85D00';
  const isHost = () => st && st.hostPid === me;
  // The server only sends state when something changes, so the countdown →
  // playing flip happens on the shared clock, here.
  const phaseNow = () => (st?.phase === 'countdown' && now() >= st.round.startAt ? 'playing' : st?.phase);

  async function invite() {
    const link = `${location.origin}${url(`/r/${code}`)}`;
    const r = await shareOrCopy({ title: 'Math Finder', text: `Come play Math Finder with me! Room code ${code}`, link });
    if (r === 'copied') toast('Invite link copied!');
  }

  // ---- connect ----
  (async () => {
    const res = await fetch(api(`/api/rooms/${code}`)).catch(() => null);
    if (dead) return;
    if (!res || !res.ok) return showDead(`There’s no room called ${code}. It may have expired.`);
    // New here (say, from an invite link)? Ask for a name before taking a seat.
    if (!get('named')) {
      titleEl.textContent = 'Joining…';
      await askName({ initial: get('name') || '' });
      if (dead) return;
    }
    net = connect(code, {
      name: () => playerName(),
      token: () => sessionStorage.getItem(tokKey),
      onMsg,
      onReconnecting: () => { titleEl.textContent = 'Reconnecting…'; },
      onDead: (why) => showDead(why),
    });
  })();

  function showDead(msg) {
    clear(body).append(h('div', { class: 'card stack center', style: { maxWidth: '520px', margin: '40px auto' } },
      h('div', { style: { fontSize: '48px' } }, '🙈'), h('h2', null, 'Hmm.'), h('p', { class: 'muted' }, msg),
      h('a', { class: 'btn primary big', href: url('/') }, 'Back home')));
    titleEl.textContent = 'Room closed';
  }

  function onMsg(m) {
    switch (m.t) {
      case 'welcome':
        me = m.pid;
        sessionStorage.setItem(tokKey, m.token);
        break;
      case 'state':
        offset = m.now - Date.now();
        st = m;
        render();
        break;
      case 'found': onFound(m); break;
      case 'nope': onNope(m); break;
      case 'emote': onEmote(m); break;
      case 'cur': onCur(m); break;
    }
  }

  // ---- rendering ----
  function render() {
    if (!st) return;
    const phase = phaseNow();
    titleEl.textContent = phase === 'lobby' ? 'Lobby' : `Round ${st.round.n} · ${MODE_INFO[st.round.mode].name}`;
    if (phase === 'lobby') {
      teardownGame();
      renderLobby();
    } else {
      if (lastPhase === 'lobby' || lastPhase == null) clear(body);
      ensureGame();
      syncGame();
      if (phase === 'results' && resultsShownFor !== st.round.n) endPause();
      if (phase !== 'results' && resultsModal) { resultsModal.close(); resultsModal = null; }
    }
    lastPhase = phase;
    if (!raf) raf = requestAnimationFrame(tick);
  }

  // ---- lobby ----
  let lobbyEls = null;
  function renderLobby() {
    if (resultsModal) { resultsModal.close(); resultsModal = null; }
    const host = isHost();
    const s = st.settings;
    const hostName = playerById(st.hostPid)?.name || 'the host';
    // rebuild settings only when host status or values change (keeps focus while typing)
    // the host's own form stays put (no lost focus while typing a seed); guests
    // get a fresh read-only copy whenever the host changes something
    const sig = host ? 'host' : JSON.stringify(s);
    if (!lobbyEls) {
      clear(body);
      lobbyEls = { players: h('div', { class: 'players' }), settings: h('div'), start: h('div'), sig: null };
      body.append(h('div', { class: 'lobby' },
        h('section', { class: 'card stack' },
          h('div', { class: 'roomcode' }, h('div', { class: 'code', 'aria-label': `Room code ${code.split('').join(' ')}` }, code),
            h('div', { class: 'stack', style: { gap: '8px' } },
              h('button', { class: 'btn sun', type: 'button', onclick: invite }, '📨 Invite friends'),
              h('span', { class: 'muted small' }, 'Friends join at this page, or type the code on the home screen.'))),
          h('h3', null, 'Players'),
          lobbyEls.players,
          h('div', { class: 'emotes' }, ...EMOTES.map(e => h('button', { type: 'button', onclick: () => net?.send({ t: 'emote', e }), 'aria-label': `Send ${e}` }, e))),
          themeButton()),
        h('section', { class: 'card stack' },
          h('h2', null, 'Game settings'),
          lobbyEls.settings,
          lobbyEls.start,
          h('details', null, h('summary', { style: { cursor: 'pointer', fontWeight: 700 } }, 'How to play'), howToPlay()))));
    }
    // players
    if (!lobbyEls.players.contains(document.activeElement)) {
      clear(lobbyEls.players).append(...st.players.map(p => playerChip(p, { editable: p.pid === me })));
    }
    if (lobbyEls.sig !== sig) {
      lobbyEls.sig = sig;
      const send = (v) => net?.send({ t: 'settings', settings: v });
      lobbyEls.modeBtns = ['race', 'side'].map((k) => {
        const info = MODE_INFO[k];
        const b = h('button', { type: 'button', class: 'modecard', disabled: !host }, h('b', null, info.name), h('span', null, info.blurb));
        b.dataset.mode = k;
        b.addEventListener('click', () => send({ mode: k }));
        return b;
      });
      clear(lobbyEls.settings).append(
        h('div', { class: 'modecards' }, ...lobbyEls.modeBtns),
        // the form only owns these fields; mode comes from the cards above
        settingsForm(s, { disabled: !host, fields: ['time', 'size', 'ops', 'level', 'seed'], onChange: debounce(({ time, size, ops, level, seed }) => send({ time, size, ops, level, seed }), 250) }));
    }
    for (const b of lobbyEls.modeBtns) b.setAttribute('aria-pressed', String(b.dataset.mode === s.mode));
    const connectedCount = st.players.filter(p => p.connected).length;
    clear(lobbyEls.start).append(host
      ? h('div', { class: 'stack' },
        h('button', { class: 'btn primary big wide', type: 'button', onclick: () => { sfx.pop(); net?.send({ t: 'start' }); } }, connectedCount > 1 ? `Start! (${connectedCount} players)` : 'Start (just you)'),
        connectedCount < 2 ? h('p', { class: 'muted small center', style: { margin: 0 } }, 'Waiting for friends? Share the code. Or warm up solo.') : null)
      : h('div', { class: 'card center', style: { background: 'var(--paper)', boxShadow: 'none' } }, `Waiting for ${hostName} to start…`));
  }

  function playerChip(p, { editable = false, compact = false, total = 0 } = {}) {
    const isMe = p.pid === me;
    const chip = h('div', { class: `pchip${isMe ? ' me' : ''}${p.connected ? '' : ' off'}`, 'data-pid': p.pid, style: { '--c': p.color } });
    chip.style.setProperty('--c', p.color);
    const dot = h('span', { class: 'dot', style: { background: p.color } }, p.name.slice(0, 1).toUpperCase());
    let nameEl;
    if (editable && !compact) {
      // keep the input in its own const: the handler must read the input, not
      // the span that wraps it (that mix-up silently dropped every rename)
      const input = h('input', { value: p.name, maxlength: 16, 'aria-label': 'Your name', enterkeyhint: 'done' });
      input.addEventListener('change', () => {
        const n = input.value.trim().slice(0, 16);
        if (!n) return;
        set('name', n);
        set('named', true);
        net?.send({ t: 'name', name: n });
      });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
      nameEl = h('span', { class: 'nm' }, input);
    } else {
      nameEl = h('span', { class: 'nm' }, p.name, isMe ? ' (you)' : '');
    }
    chip.append(dot, nameEl);
    if (p.pid === st.hostPid && !compact) chip.append(h('span', { class: 'crown', title: 'Host' }, '👑'));
    if (p.wins) chip.append(h('span', { class: 'wins', title: 'Rounds won' }, `★${p.wins}`));
    if (!p.connected) chip.append(h('span', { class: 'meta' }, 'away'));
    if (compact) {
      chip.append(h('span', { class: 'sc' }, p.finishedAt != null ? '✓ ' + p.score : p.score));
      chip.append(h('span', { class: 'bar', style: { width: total ? `${(p.count / total) * 100}%` : '0' } }));
    }
    return chip;
  }

  // ---- game ----
  function ensureGame() {
    const r = st.round;
    if (game && game.n === r.n) return;
    teardownGame();
    clear(body);
    lobbyEls = null;
    const puzzle = generatePuzzle(r.cfg);
    const board = createBoard({ puzzle, color: myColor(), onSelect, onGrow: (n) => sfx.grow(n), onPointer: sendCur });
    const tray = createTray(puzzle, { title: isShared(r.mode) ? 'The board' : 'Your collection', onPick: (b) => board.focusRing(b.key) });
    const overlay = h('div', { class: 'board-overlay' });
    const timerBox = h('div', { class: 'hud-box timer' }, h('div', { class: 'k' }, r.time ? 'Time left' : 'Speed run'), h('div', { class: 'v' }, '–:––'));
    const scoreBox = h('div', { class: 'hud-box' }, h('div', { class: 'k' }, 'Score'), h('div', { class: 'v' }, '0'));
    const comboBox = h('div', { class: 'hud-box combo' }, h('div', { class: 'k' }, 'Combo'), h('div', { class: 'v' }, '×1'), h('div', { class: 'bar' }));
    const strip = h('div', { class: 'scorestrip', 'aria-label': 'Scores' });
    const endBtn = h('button', { class: 'btn sm', type: 'button', title: 'Host: stop the round now' }, '■ End round');
    endBtn.addEventListener('click', () => net?.send({ t: 'end' }));
    const showResultsBtn = h('button', { class: 'btn sm sun hidden', type: 'button' }, '🏆 Results');
    showResultsBtn.addEventListener('click', () => showResults());
    const info = h('div', { class: 'muted small center' },
      `${MODE_INFO[r.mode].blurb} · ${r.cfg.rows}×${r.cfg.cols} ${r.cfg.ops.map(o => OP_SYMBOL[o]).join(' ')} · ${LEVELS[r.cfg.level].label} · seed ${r.cfg.seed}`);
    body.append(h('div', { class: 'game' },
      h('div', { class: 'game-main' },
        h('div', { class: 'hud' }, opBadge(r.cfg.ops), timerBox, scoreBox, comboBox),
        guardSwipes(h('div', { class: 'board-wrap' }, board.el, overlay)),
        h('div', { class: 'tool-row' }, h('div', { class: 'emotes' }, ...EMOTES.map(e => h('button', { type: 'button', onclick: () => net?.send({ t: 'emote', e }), 'aria-label': `Send ${e}` }, e))), autoHintButton(), endBtn, showResultsBtn),
        info),
      h('aside', { class: 'game-side' }, strip, tray.el)));
    game = { n: r.n, puzzle, board, tray, overlay, timerBox, scoreBox, comboBox, strip, endBtn, showResultsBtn, pending: new Map(), idle: idleHinter(), lastCd: null, revealed: false, revealReady: false, pausing: false };
    myLastFindAt = null;
  }

  function teardownGame() {
    game = null;
  }

  function syncGame() {
    const r = st.round;
    const g = game;
    const phase = phaseNow();
    g.board.setColor(myColor());
    g.board.setEnabled(phase === 'playing');
    g.board.setMasked(phase === 'countdown');
    g.endBtn.classList.toggle('hidden', !(isHost() && phase === 'playing'));
    g.showResultsBtn.classList.toggle('hidden', phase !== 'results');

    // rings + tray from visible finds
    for (const f of r.finds) {
      const bond = g.puzzle.byKey.get(f.key);
      if (!bond) continue;
      const p = playerById(f.pid);
      const color = p?.color || '#999';
      if (g.pending.has(f.key)) g.pending.delete(f.key);
      g.board.ring(f.key, bond.cells, color, { animate: true });
      g.tray.fill(f.key, color, { theirs: f.pid !== me });
    }
    // drop pending rings the server has not confirmed after a while
    for (const [key, t] of g.pending) if (Date.now() - t > 4000) { g.board.unring(key); g.pending.delete(key); }

    if (phase === 'results' && g.revealReady && !g.revealed) {
      g.revealed = true;
      for (const b of g.puzzle.bonds) {
        if (!g.board.has(b.key)) { g.board.ring(b.key, b.cells, '#A8977F', { ghost: true }); g.tray.reveal(b.key); }
      }
    }

    // scores
    const mine = playerById(me);
    g.scoreBox.querySelector('.v').textContent = mine ? mine.score : 0;
    const sorted = [...st.players].sort((a, b) => b.score - a.score || b.count - a.count);
    clear(g.strip).append(...sorted.map(p => playerChip(p, { compact: true, total: r.total })));
  }

  function tick() {
    raf = 0;
    if (!st || dead) return;
    if (game && st.round) {
      const r = st.round;
      const t = now();
      const g = game;
      const v = g.timerBox.querySelector('.v');
      const phase = phaseNow();
      if (phase === 'countdown') {
        const n = Math.ceil((r.startAt - t) / 1000);
        v.textContent = r.time ? formatMs(r.time * 1000, { tenths: false }) : '0:00.0';
        if (n !== g.lastCd && n > 0 && n <= 3) {
          g.lastCd = n;
          g.overlay.replaceChildren(h('div', { class: 'countdown-num' }, String(n)));
          sfx.tick();
        }
      } else if (phase === 'playing') {
        if (g.lastCd !== 0) {
          g.lastCd = 0;
          g.board.setMasked(false);
          g.board.setEnabled(true);
          g.overlay.replaceChildren(h('div', { class: 'countdown-num' }, 'Go!'));
          sfx.go(); haptic(30);
          setTimeout(() => g.overlay.replaceChildren(), 600);
        }
        if (r.time) {
          const left = Math.max(0, r.endAt - t);
          v.textContent = formatMs(left, { tenths: left < 10000 });
          const urgent = left < 10000;
          g.timerBox.classList.toggle('urgent', urgent);
          const sec = Math.ceil(left / 1000);
          if (urgent && sec !== g.lastSec && sec > 0) { g.lastSec = sec; sfx.tick(); }
        } else {
          const mine = playerById(me);
          v.textContent = formatMs(mine?.finishedAt ?? Math.max(0, t - r.startAt));
        }
        const since = myLastFindAt == null ? Infinity : Date.now() - myLastFindAt;
        const streak = playerById(me)?.streak || 0;
        const alive = streak >= 2 && since < COMBO_WINDOW_MS;
        g.comboBox.classList.toggle('on', alive);
        g.comboBox.querySelector('.v').textContent = alive ? `×${1 + 0.25 * Math.min(streak - 1, 4)}` : '×1';
        g.comboBox.querySelector('.bar').style.width = alive ? `${100 - (since / COMBO_WINDOW_MS) * 100}%` : '0';
        const nudge = autoHintsOn() && g.idle.due(Date.now(), () => {
          const done = new Set(r.finds.filter(f => isShared(r.mode) || f.pid === me).map(f => f.key));
          return g.puzzle.bonds.filter(b => !done.has(b.key) && !g.pending.has(b.key));
        });
        if (nudge) g.board.hint(nudge.cells[0]);
      } else if (phase === 'results') {
        g.timerBox.classList.remove('urgent');
        v.textContent = r.time ? '0:00' : formatMs((r.endedAt ?? r.endAt) - r.startAt);
        g.comboBox.classList.remove('on');
      }
    }
    raf = requestAnimationFrame(tick);
  }

  // ---- circling ----
  const guard = missGuard();
  function onSelect(a, b, { tooShort } = {}) {
    if (!game || phaseNow() !== 'playing') return;
    if (tooShort) { toast('A bond needs at least 3 numbers.'); return; }
    const t = Date.now();
    if (guard.locked(t)) return;
    const key = lineKey(a, b);
    const bond = game.puzzle.byKey.get(key);
    if (!bond) {
      game.board.miss(a, b); sfx.miss(); haptic(10);
      const cool = guard.miss(t);
      if (cool) { game.board.coolDown(cool); toast('Whoa, slow down! Look first, then circle. 🐢'); }
      return;
    }
    const already = st.round.finds.find(f => f.key === key && (isShared(st.round.mode) || f.pid === me));
    if (already) {
      if (already.pid === me) toast('You already got that one!');
      else { toast(`${playerById(already.pid)?.name || 'Someone'} got that one first!`); sfx.taken(); }
      return;
    }
    game.pending.set(key, t);
    game.board.ring(key, bond.cells, myColor(), { pending: true });
    net?.send({ t: 'find', a, b });
  }

  function onFound(m) {
    if (!game) return;
    if (m.pid === me || isShared(st.round.mode)) game.idle.reset(Date.now()); // any find on a shared board counts
    if (m.pid === me) {
      const bond = game.puzzle.byKey.get(m.key);
      if (!bond) return;
      myLastFindAt = Date.now();
      game.pending.delete(m.key);
      game.board.ring(m.key, bond.cells, myColor());
      game.tray.fill(m.key, myColor());
      const fresh = recordFind(bond);
      sfx.find(m.streak); haptic(15);
      const p = game.board.centerOf(bond.cells[0], bond.cells.at(-1));
      floatText(p.x, p.y, `+${m.pts}${m.streak >= 2 ? ` ×${1 + 0.25 * Math.min(m.streak - 1, 4)}` : ''}`, myColor());
      if (m.bonus) setTimeout(() => { toast(`Board cleared! +${m.bonus} bonus`); confetti({ count: 70 }); }, 250);
      if (fresh) setTimeout(() => toast(`New album sticker: ${bond.text}`), 400);
    } else {
      sfx.theirs();
      // Shared board: show the steal right away, with who took it.
      const bond = m.key && game.puzzle.byKey.get(m.key);
      const owner = playerById(m.pid);
      if (bond && owner) {
        game.pending.delete(m.key);
        game.board.ring(m.key, bond.cells, owner.color);
        game.tray.fill(m.key, owner.color, { theirs: true });
        const p = game.board.centerOf(bond.cells[0], bond.cells.at(-1));
        floatText(p.x, p.y, owner.name, owner.color);
      }
      const chip = game.strip.querySelector(`[data-pid="${m.pid}"]`);
      if (chip) { chip.classList.remove('flash'); void chip.offsetWidth; chip.classList.add('flash'); }
    }
  }

  function onNope(m) {
    if (!game) return;
    if (m.reason === 'taken') {
      const key = lineKey(m.a, m.b);
      game.board.unring(key);
      game.pending.delete(key);
      const bond = game.puzzle.byKey.get(key);
      const owner = playerById(m.by);
      if (bond && owner) game.board.ring(key, bond.cells, owner.color);
      game.board.miss(m.a, m.b);
      sfx.taken(); haptic([10, 30, 10]);
      toast(`Too slow! ${owner?.name || 'Someone'} got it first.`);
    } else if (m.reason === 'dupe' || m.reason === 'phase') {
      const key = lineKey(m.a, m.b);
      if (game.pending.has(key)) { game.board.unring(key); game.pending.delete(key); }
    }
  }

  // ---- live pointers (shared race only; the server enforces it too) ----
  let curLast = 0, curTimer = 0, curNext = null;
  function sendCur(info) {
    if (!st?.round || !isShared(st.round.mode) || phaseNow() !== 'playing') return;
    curNext = info;
    const wait = 80 - (Date.now() - curLast);
    if (wait <= 0) flushCur();
    else if (!curTimer) curTimer = setTimeout(flushCur, wait);
  }
  function flushCur() {
    curTimer = 0;
    curLast = Date.now();
    net?.send(curNext ? { t: 'cur', p: curNext.p, a: curNext.a, b: curNext.b } : { t: 'cur', p: null });
  }
  function onCur(m) {
    if (!game || m.pid === me || phaseNow() !== 'playing') return;
    const p = playerById(m.pid);
    if (!p) return;
    game.board.showPeer(m.pid, m.p ? { color: p.color, name: p.name, p: m.p, a: m.a, b: m.b } : {});
  }

  // The round just ended: hold the board for a couple of seconds so everyone
  // sees the last circle land, then reveal what was missed and show results.
  // Arriving straight into results (a reload) skips the wait.
  function endPause() {
    const g = game;
    if (!g || g.pausing) return;
    g.pausing = true;
    g.board.clearPeers();
    g.board.setEnabled(false);
    const done = () => {
      if (dead || game !== g || phaseNow() !== 'results') return;
      g.revealReady = true;
      g.overlay.replaceChildren();
      syncGame();
      showResults();
    };
    if (lastPhase !== 'playing' && lastPhase !== 'countdown') return done();
    const r = st.round;
    const cleared = r.results && r.results.rows.some(x => x.count === r.total) || (isShared(r.mode) && r.finds.length >= r.total);
    const msg = r.endedAt >= r.endAt ? 'Time’s up!' : cleared ? 'Board cleared!' : 'Round over!';
    g.overlay.replaceChildren(h('div', { class: 'endnote' }, msg));
    sfx.tick();
    setTimeout(done, 2500);
  }

  function onEmote(m) {
    const p = playerById(m.pid);
    const chip = document.querySelector(`.pchip[data-pid="${m.pid}"]`);
    let x = innerWidth / 2, y = innerHeight / 2;
    if (chip) { const r = chip.getBoundingClientRect(); x = r.left + r.width / 2; y = r.top; }
    floatText(x, y, m.e, p?.color, { emoji: true });
    if (m.pid !== me) sfx.pop();
  }

  // ---- results ----
  function showResults() {
    const r = st.round;
    if (!r.results) return;
    if (resultsModal) resultsModal.close();
    const firstTime = resultsShownFor !== r.n;
    resultsShownFor = r.n;
    const { rows, winners } = r.results;
    const speed = !isShared(r.mode) && !r.time;
    const iWon = winners.includes(me);
    if (firstTime) {
      const mineRow = rows.find(x => x.pid === me);
      recordGame({ won: iWon, streak: mineRow?.bestStreak || 0 });
      if (iWon) { sfx.win(); haptic([40, 60, 40, 60, 80]); setTimeout(() => confetti({ count: 160 }), 100); }
      else sfx.done();
    }
    const names = winners.map(pid => playerById(pid)?.name || '?');
    const headline = !winners.length ? 'Nobody scored!' : winners.length > 1 ? `It’s a tie!` : iWon ? 'You win!' : `${names[0]} wins!`;
    const sub = winners.length > 1 ? names.join(' & ') : !winners.length ? 'Give it another go.' : '';

    const rankRows = rows.map((x, i) => {
      const p = playerById(x.pid);
      const place = i === 0 || (winners.includes(x.pid)) ? '🥇' : ['🥇', '🥈', '🥉'][i] || String(i + 1);
      return h('div', { class: `rank${winners.includes(x.pid) ? ' first' : ''}` },
        h('div', { class: 'place' }, place),
        h('div', { class: 'who' }, h('span', { class: 'dot', style: { background: p?.color } }), h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, (p?.name || '?') + (x.pid === me ? ' (you)' : ''))),
        h('div', { class: 'num' }, speed ? (x.finishedAt != null ? formatMs(x.finishedAt) : `${x.count}/${r.total}`) : x.score,
          h('small', null, speed ? `${x.score} pts` : `${x.count} found${x.finishedAt != null ? ' · cleared ' + formatMs(x.finishedAt, { tenths: false }) : ''}`)));
    });
    // players who never circled anything still show up
    for (const p of st.players) if (!rows.some(x => x.pid === p.pid) && p.connected) {
      rankRows.push(h('div', { class: 'rank' }, h('div', { class: 'place' }, '·'), h('div', { class: 'who' }, h('span', { class: 'dot', style: { background: p.color } }), p.name), h('div', { class: 'num' }, '0')));
    }

    const awards = computeAwards(r, rows);
    const host = isHost();
    const content = h('div', { class: 'stack' },
      h('div', { class: 'winner' }, h('span', { class: 'trophy' }, winners.length ? '🏆' : '🤷'), h('h2', null, headline), sub ? h('div', { class: 'muted' }, sub) : null),
      h('div', { class: 'ranks' }, rankRows),
      awards.length ? h('div', { class: 'awards' }, awards.map(a => h('div', { class: 'award' }, h('b', null, a.title), h('span', null, a.text)))) : null,
      host
        ? h('div', { class: 'stack', style: { gap: '10px' } },
          h('button', { class: 'btn primary big wide', type: 'button', onclick: () => { net?.send({ t: 'start' }); } }, st.settings.seed ? '↻ Same board again' : '▶ Play again'),
          h('div', { class: 'row' },
            h('button', { class: 'btn grow', type: 'button', onclick: () => net?.send({ t: 'lobby' }) }, '⚙ Change settings'),
            h('button', { class: 'btn grow', type: 'button', onclick: () => { resultsModal?.close(); } }, '👀 See the board')))
        : h('div', { class: 'stack', style: { gap: '10px' } },
          h('div', { class: 'card center', style: { background: 'var(--paper)', boxShadow: 'none', padding: '12px' } }, `Waiting for ${playerById(st.hostPid)?.name || 'the host'} to start the next round…`),
          h('button', { class: 'btn wide', type: 'button', onclick: () => { resultsModal?.close(); } }, '👀 See the board')));
    resultsModal = modal(content, { onClose: () => { resultsModal = null; } });
  }

  function computeAwards(r, rows) {
    const out = [];
    const name = (pid) => playerById(pid)?.name || '?';
    if (r.finds.length) {
      const first = r.finds.reduce((a, b) => (b.t < a.t ? b : a));
      out.push({ title: '⚡ Quick Draw', text: `${name(first.pid)} found the first bond at ${formatMs(first.t)}` });
    }
    const streaker = rows.filter(x => x.bestStreak >= 3).sort((a, b) => b.bestStreak - a.bestStreak)[0];
    if (streaker) out.push({ title: '🔥 On Fire', text: `${name(streaker.pid)} chained ${streaker.bestStreak} in a row` });
    for (const [op, title] of [['x', '✖️ Times Champ'], ['/', '➗ Divide & Conquer'], ['-', '➖ Take-away King']]) {
      const counts = {};
      for (const f of r.finds) if (f.op === op) counts[f.pid] = (counts[f.pid] || 0) + 1;
      const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
      if (best && best[1] >= 2 && out.length < 4) out.push({ title, text: `${name(Number(best[0]))} found ${best[1]} ${OP_SYMBOL[op]} bonds` });
    }
    return out.slice(0, 4);
  }

  return () => {
    dead = true;
    cancelAnimationFrame(raf);
    resultsModal?.close();
    net?.close();
  };
}

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
