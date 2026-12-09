// Room socket with auto-reconnect. The server recognizes us by our token, so a
// reconnect (phone locked, train tunnel) picks up the same seat and score.
import { BASE } from './base.js';

export function connect(code, { name, token, onMsg, onOpen, onReconnecting, onDead }) {
  let ws = null, attempts = 0, closedByUs = false, opened = false;

  function open() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const q = new URLSearchParams({ name: name() });
    const t = token();
    if (t) q.set('token', t);
    ws = new WebSocket(`${proto}://${location.host}${BASE}/api/ws/${code}?${q}`);
    ws.onopen = () => { attempts = 0; opened = true; onOpen?.(); };
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
    ws.onclose = (e) => {
      if (closedByUs || e.code === 4000) return;
      if ((!opened && attempts >= 2) || attempts >= 8) { onDead?.(opened ? 'Lost connection.' : 'Could not join that room.'); return; }
      attempts++;
      onReconnecting?.(attempts);
      setTimeout(open, Math.min(4000, 500 * attempts));
    };
  }
  open();

  const onVis = () => { if (document.visibilityState === 'visible' && ws && ws.readyState > 1 && !closedByUs) { attempts = 0; open(); } };
  document.addEventListener('visibilitychange', onVis);

  return {
    send(obj) { if (ws && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(obj)); return true; } return false; },
    close() { closedByUs = true; document.removeEventListener('visibilitychange', onVis); ws?.close(); },
  };
}
