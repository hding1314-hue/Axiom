// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
export class EventBus {
  constructor() { this.channels = new Map(); this.heartbeatMs = 20000; }
  subscribe(sessionId, res) {
    if (!this.channels.has(sessionId)) this.channels.set(sessionId, new Set());
    const set = this.channels.get(sessionId);
    set.add(res);
    if (typeof res.writeHead === 'function') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
    }
    res.write(': connected\n\n');
    const ping = setInterval(() => { try { res.write(': stay-alive\n\n'); } catch {} }, this.heartbeatMs);
    const cleanup = () => { clearInterval(ping); set.delete(res); if (!set.size) this.channels.delete(sessionId); };
    res.on('close', cleanup);
    res.on('error', cleanup);
    return cleanup;
  }
  emit(sessionId, type, data) {
    const set = this.channels.get(sessionId);
    if (!set || !set.size) return;
    const payload = 'event: ' + type + '\ndata: ' + JSON.stringify(data ?? null) + '\n\n';
    for (const res of [...set]) { try { res.write(payload); } catch { try { set.delete(res); } catch {} } }
  }
  close(sessionId) {
    const set = this.channels.get(sessionId);
    if (set) { for (const res of set) { try { res.end(); } catch {} } this.channels.delete(sessionId); }
  }
  clientCount(sessionId) { return this.channels.get(sessionId)?.size || 0; }
}
