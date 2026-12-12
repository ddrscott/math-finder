// GameRoom: one Durable Object per room code. Uses the WebSocket Hibernation
// API; each socket's attachment holds its pid, and the whole room state lives in
// DO storage, so a lobby (or a round waiting on its alarm) survives hibernation.
// The round timer is a storage alarm, not setInterval: clients run their own
// clocks from the server's startAt/endAt, so the DO can sleep mid-round.

import { DurableObject } from 'cloudflare:workers';
import { randomSeed } from '../public/math-finder/js/game/rng.js';
import {
  newState, addPlayer, removePlayerIfIdle, electHost, phaseOf, sanitizeSettings, cleanName,
  startRound, tryFind, shouldEnd, endRound, backToLobby, viewFor, isShared,
} from './logic.js';

const ROOM_TTL_MS = 6 * 60 * 60 * 1000;   // an idle room's code expires
const REAP_DELAY_MS = 15 * 60 * 1000;     // empty room cleanup delay
const EMOTES = ['👏', '🔥', '😱', '🤯', '😂', '🐢'];

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.state = null;
    this.ctx.blockConcurrencyWhile(async () => {
      this.state = (await this.ctx.storage.get('state')) ?? null;
    });
  }

  connected() {
    const set = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att?.pid != null) set.add(att.pid);
    }
    return set;
  }

  async save() {
    await this.ctx.storage.put('state', this.state);
  }

  // --- RPC from the Worker -----------------------------------------------------
  async create(code) {
    const now = Date.now();
    if (this.state && (this.connected().size > 0 || now - this.state.createdAt < ROOM_TTL_MS)) return false;
    await this.ctx.storage.deleteAll();
    this.state = newState(code, now);
    await this.save();
    await this.ctx.storage.setAlarm(now + REAP_DELAY_MS);
    return true;
  }

  async info() {
    if (!this.state) return { ok: false };
    const n = this.connected().size;
    return { ok: true, players: n, phase: phaseOf(this.state, Date.now()), full: Object.keys(this.state.players).length >= 8 && n >= 8 };
  }

  // --- WebSocket join ------------------------------------------------------------
  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    if (!this.state) return new Response('no such room', { status: 404 });
    const url = new URL(request.url);
    const token = (url.searchParams.get('token') || '').slice(0, 64) || null;
    // a full room makes space by forgetting players who already left
    if (Object.keys(this.state.players).length >= 8) {
      const live = this.connected();
      for (const pid of Object.keys(this.state.players).map(Number)) if (!live.has(pid)) removePlayerIfIdle(this.state, pid);
    }
    const player = addPlayer(this.state, { name: url.searchParams.get('name'), token });
    if (!player) return new Response('room full', { status: 409 });
    if (!player.token) player.token = crypto.randomUUID();

    // one live socket per player: a reconnect replaces the stale one
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.deserializeAttachment()?.pid === player.pid) {
        ws.serializeAttachment(null);
        try { ws.close(4000, 'replaced'); } catch { /* gone */ }
      }
    }
    const [client, server] = Object.values(new WebSocketPair());
    server.serializeAttachment({ pid: player.pid });
    this.ctx.acceptWebSocket(server);
    this.state.emptySince = null;
    electHost(this.state, this.connected());
    await this.save();

    queueMicrotask(() => {
      this.send(server, { t: 'welcome', pid: player.pid, token: player.token, code: this.state.code });
      this.broadcastState();
    });
    return new Response(null, { status: 101, webSocket: client });
  }

  // --- messages -------------------------------------------------------------------
  async webSocketMessage(ws, raw) {
    if (!this.state) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const pid = ws.deserializeAttachment()?.pid;
    if (pid == null || !this.state.players[pid]) return;
    const now = Date.now();
    const st = this.state;
    const isHost = pid === electHost(st, this.connected());
    const phase = phaseOf(st, now);

    switch (msg.t) {
      case 'ping':
        this.send(ws, { t: 'pong', id: msg.id, now });
        return;
      case 'name':
        st.players[pid].name = cleanName(msg.name);
        break;
      case 'settings':
        if (!isHost || (phase !== 'lobby' && phase !== 'results')) return;
        st.settings = sanitizeSettings(msg.settings, st.settings);
        break;
      case 'start':
        if (!isHost || (phase !== 'lobby' && phase !== 'results')) return;
        {
          const live = this.connected();
          for (const p of Object.keys(st.players).map(Number)) if (!live.has(p)) removePlayerIfIdle(st, p);
        }
        startRound(st, now, randomSeed(5));
        await this.ctx.storage.setAlarm(st.round.endAt);
        break;
      case 'lobby':
        if (!isHost || phase !== 'results') return;
        backToLobby(st);
        {
          const live = this.connected();
          for (const p of Object.keys(st.players).map(Number)) if (!live.has(p)) removePlayerIfIdle(st, p);
        }
        break;
      case 'end':
        // host can stop a round early (everyone's had enough)
        if (!isHost || (phase !== 'playing' && phase !== 'countdown')) return;
        endRound(st, now);
        break;
      // Live pointers, so a shared board feels alive. Relayed, never stored, and
      // only in a shared race: side by side, a pointer would give away finds.
      case 'cur': {
        if (phase !== 'playing' || !isShared(st.round.mode)) return;
        const p = msg.p == null ? null : point(msg.p);
        const out = JSON.stringify({ t: 'cur', pid, p, a: p && cell(msg.a), b: p && cell(msg.b) });
        for (const other of this.ctx.getWebSockets()) {
          if (other === ws) continue;
          try { other.send(out); } catch { /* gone */ }
        }
        return;
      }
      case 'emote': {
        if (!EMOTES.includes(msg.e)) return;
        this.broadcast({ t: 'emote', pid, e: msg.e });
        return;
      }
      case 'find': {
        const a = cell(msg.a), b = cell(msg.b);
        if (!a || !b) return;
        const res = tryFind(st, pid, a, b, now);
        if (!res.ok) {
          this.send(ws, { t: 'nope', reason: res.reason, by: res.by, a, b });
          if (res.reason === 'phase') return;
          break; // misses change stats; persist below
        }
        this.broadcast({ ...foundMsg(res.find), ...(isShared(st.round.mode) ? {} : { key: undefined }) }, pid, res.find);
        if (shouldEnd(st, now, this.connected())) endRound(st, now);
        break;
      }
      default:
        return;
    }
    await this.save();
    this.broadcastState();
  }

  async webSocketClose(ws) {
    if (!this.state) return;
    const pid = ws.deserializeAttachment()?.pid;
    ws.serializeAttachment(null);
    const connected = this.connected();
    electHost(this.state, connected);
    const now = Date.now();
    if (phaseOf(this.state, now) === 'playing' && shouldEnd(this.state, now, connected)) endRound(this.state, now);
    if (connected.size === 0) {
      this.state.emptySince = now;
      await this.ctx.storage.setAlarm(now + REAP_DELAY_MS);
    }
    await this.save();
    this.broadcastState();
  }

  async webSocketError(ws) { return this.webSocketClose(ws); }

  async alarm() {
    if (!this.state) return;
    const now = Date.now();
    const connected = this.connected();
    if (connected.size === 0 && this.state.emptySince != null && now - this.state.emptySince >= REAP_DELAY_MS - 1000) {
      await this.ctx.storage.deleteAll(); // frees the room code
      this.state = null;
      return;
    }
    const r = this.state.round;
    if (r && !r.endedAt && now >= r.endAt - 50) {
      endRound(this.state, now);
      await this.save();
      this.broadcastState();
    }
    // next wake-up: the live round's end, else the reap check
    const next = (r && !r.endedAt) ? r.endAt : now + (connected.size ? ROOM_TTL_MS : REAP_DELAY_MS);
    await this.ctx.storage.setAlarm(next);
  }

  // --- helpers ----------------------------------------------------------------------
  broadcastState() {
    if (!this.state) return;
    const now = Date.now();
    const connected = this.connected();
    for (const ws of this.ctx.getWebSockets()) {
      const pid = ws.deserializeAttachment()?.pid;
      if (pid != null) this.send(ws, viewFor(this.state, pid, now, connected));
    }
  }

  // `found` events: the finder always gets the key; side by side, rivals only learn
  // that someone scored, not where.
  broadcast(obj, finderPid, fullFind) {
    const s = JSON.stringify(obj);
    const full = fullFind ? JSON.stringify(foundMsg(fullFind)) : null;
    for (const ws of this.ctx.getWebSockets()) {
      const pid = ws.deserializeAttachment()?.pid;
      if (pid == null) continue;
      try { ws.send(full && pid === finderPid ? full : s); } catch { /* gone */ }
    }
  }

  send(ws, obj) {
    try { ws.send(JSON.stringify(obj)); } catch { /* gone */ }
  }
}

function point(v) {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [x, y] = v.map(Number);
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x <= 20 && y <= 20
    ? [Math.round(x * 100) / 100, Math.round(y * 100) / 100] : null;
}

function cell(v) {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [r, c] = v.map(Number);
  return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && c >= 0 && r < 20 && c < 20 ? [r, c] : null;
}

// A find carries its own `t` (ms into the round), which would clobber the
// message type if spread after it. Send the round time as `at` instead.
function foundMsg(find) {
  return { ...find, at: find.t, t: 'found' };
}
