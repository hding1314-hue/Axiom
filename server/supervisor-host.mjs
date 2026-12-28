// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import path from 'node:path';
import { streamChat, needsApiKey } from './providers.mjs';
import { nowISO } from './util.mjs';

const DEFAULT_INTERVAL_MS = 1500;
function opError(message, status = 400, code = 'supervisor_error') { const e = new Error(message); e.status = status; e.code = code; return e; }
function errText(err) { return String(err?.stack || err?.message || err).slice(0, 1200); }

/** Generic supervisor SPI host. It knows nothing about Dots: plugins register supervisors via PluginManager. */
export class SupervisorHost {
  constructor({ appRoot, dataDir, sessionStore, workspaceStore, settingsStore, pluginManager, vault, agent, bus, audit = null, intervalMs = null }) {
    this.appRoot = appRoot; this.dataDir = dataDir; this.sessionStore = sessionStore; this.workspaceStore = workspaceStore;
    this.settingsStore = settingsStore; this.pluginManager = pluginManager; this.vault = vault; this.agent = agent; this.bus = bus; this.audit = audit;
    const n = Number(intervalMs == null ? process.env.AXIOM_SUPERVISOR_INTERVAL_MS : intervalMs);
    this.intervalMs = Number.isFinite(n) && n >= 50 ? Math.min(Math.floor(n), 60000) : DEFAULT_INTERVAL_MS;
    this.entries = new Map(); this.running = false; this.timer = null; this.loadedAt = null; this.lastTickAt = null;
    this.errors = []; this._tickPromise = null; this._commandBusy = false;
  }
  _recordError(id, err) { this.errors.push({ supervisorId: id || null, at: nowISO(), message: errText(err) }); if (this.errors.length > 60) this.errors.splice(0, this.errors.length - 60); }
  /** Light session summaries for supervisor selection UI / plugins; never includes private system text. */
  listSessions() {
    const out = [];
    for (const sm of this.sessionStore.list()) {
      let m = null; try { m = typeof this.sessionStore.meta === 'function' ? this.sessionStore.meta(sm.id) : null; } catch {}
      out.push({ ...sm, id: sm.id, goal: m ? m.goal : null, planMode: m ? m.planMode : false, pendingQuestion: m ? m.pendingQuestion : false, pendingApproval: m ? m.pendingApproval : false, busy: this.agent.busy.has(sm.id) });
    }
    return out;
  }
  _apiFor(def) {
    const host = this;
    return {
      pluginId: def.pluginId, supervisorId: def.id, appRoot: this.appRoot,
      dataDir: path.join(this.dataDir, 'supervisors', def.pluginId),
      listSessions: () => host.listSessions(),
      getSession: (id) => { const s = host.sessionStore.get(id); return s ? host.agent.publicSession(s) : null; },
      callModel: (opts = {}) => host.callModel(opts),
      startTurn: (sessionId, content, meta = null) => host.agent.startTurn(sessionId, content, [], meta || { type: 'supervisor', supervisor: def.pluginId, supervisorId: def.id }),
      answerQuestion: (sessionId, questionId, payload) => host.agent.answerQuestion(sessionId, questionId, payload),
      respondApproval: (sessionId, approvalId, payload) => host.agent.respondApproval(sessionId, approvalId, payload),
      log: (event) => { try { host.audit?.append?.({ type: 'supervisor_event', supervisor: def.pluginId, supervisorId: def.id, ...event }); } catch {} }
    };
  }
  async _loadEntries(defs, previous) {
    this.entries = new Map(); this.loadedAt = nowISO(); this.errors = [];
    for (const def of defs) {
      try {
        const api = this._apiFor(def);
        let instance = null;
        if (typeof def.create === 'function') instance = await def.create(api); else instance = def;
        if (!instance || (typeof instance.tick !== 'function' && typeof instance.command !== 'function' && typeof instance.getState !== 'function')) throw new Error('监督器缺少 tick / command / getState: ' + def.id);
        const entry = { def, api, instance, state: null, lastTickAt: null, lastError: null };
        this.entries.set(def.id, entry);
        try { if (typeof instance.getState === 'function') entry.state = await instance.getState(api); } catch (e) { entry.lastError = errText(e); this._recordError(def.id, e); }
      } catch (e) { this._recordError(def.id, e); }
    }
  }
  async reload() {
    const wasRunning = this.running; this.stop();
    if (this._tickPromise) { try { await this._tickPromise; } catch {} }
    for (const e of this.entries.values()) { try { await e.instance.dispose?.(e.api); } catch {} }
    const defs = typeof this.pluginManager.enabledSupervisors === 'function' ? this.pluginManager.enabledSupervisors() : [];
    await this._loadEntries(defs);
    if (wasRunning) this.start();
    return await this.snapshot();
  }
  start() {
    if (this.running) return this;
    this.running = true;
    this.timer = setInterval(() => { this.tickAll().catch((e) => this._recordError(null, e)); }, this.intervalMs);
    if (this.timer && typeof this.timer.unref === 'function') this.timer.unref();
    void this.tickAll().catch((e) => this._recordError(null, e));
    return this;
  }
  stop() { this.running = false; if (this.timer) { clearInterval(this.timer); this.timer = null; } }
  async dispose() {
    this.stop();
    if (this._tickPromise) { try { await this._tickPromise; } catch {} }
    for (const e of this.entries.values()) { try { await e.instance.dispose?.(e.api); } catch {} }
    this.entries = new Map();
  }
  async _refreshState(entry) { try { if (typeof entry.instance.getState === 'function') entry.state = await entry.instance.getState(entry.api); } catch (e) { entry.lastError = errText(e); this._recordError(entry.def.id, e); } }
  async snapshot() {
    const supervisors = [];
    for (const e of this.entries.values()) {
      await this._refreshState(e);
      supervisors.push({ id: e.def.id, pluginId: e.def.pluginId, name: e.def.name || e.def.id, description: e.def.description || '', lastTickAt: e.lastTickAt || null, lastError: e.lastError || null, state: e.state || null });
    }
    return { ok: true, running: this.running, intervalMs: this.intervalMs, loadedAt: this.loadedAt, lastTickAt: this.lastTickAt || null, errors: this.errors.slice(-20), supervisors, sessions: this.listSessions() };
  }
  async tickAll(manual = false) {
    if (this._tickPromise) return this._tickPromise;
    if (this._commandBusy) return await this.snapshot();
    const run = (async () => {
      if (this.entries.size === 0 && !manual) {
        this.lastTickAt = nowISO();
        return { ok: true, running: this.running, intervalMs: this.intervalMs, loadedAt: this.loadedAt, lastTickAt: this.lastTickAt, errors: this.errors.slice(-20), supervisors: [], sessions: [] };
      }
      for (const [id, e] of [...this.entries]) {
        if (this.entries.get(id) !== e) continue;
        try { if (typeof e.instance.tick === 'function') await e.instance.tick(e.api, { manual: !!manual }); e.lastError = null; }
        catch (err) { e.lastError = errText(err); this._recordError(id, err); }
        e.lastTickAt = nowISO(); await this._refreshState(e);
      }
      this.lastTickAt = nowISO();
      return await this.snapshot();
    })();
    this._tickPromise = run.finally(() => { this._tickPromise = null; });
    return this._tickPromise;
  }
  async command(id, body = {}) {
    if (this._tickPromise) { try { await this._tickPromise; } catch {} }
    const e = this.entries.get(id);
    if (!e) throw opError('监督器不存在或插件未启用: ' + id, 404, 'not_found');
    if (typeof e.instance.command !== 'function') throw opError('该监督器没有可执行命令。', 400, 'not_supported');
    this._commandBusy = true;
    try { const result = await e.instance.command(e.api, body && typeof body === 'object' ? body : {}); await this._refreshState(e); return { ...(await this.snapshot()), result: result ?? null }; }
    finally { this._commandBusy = false; }
  }
  async callModel({ sessionId = null, systemPrompt = '', prompt = '', messages = null, temperature = 0.2, timeoutMs = 90000 } = {}) {
    let session = null; if (sessionId) { session = this.sessionStore.get(sessionId); if (!session) throw opError('会话不存在: ' + sessionId, 404, 'not_found'); }
    const settings = this.settingsStore.get();
    const provider = this.settingsStore.getProvider((session && session.providerId) || settings.defaultProviderId) || this.settingsStore.getProvider(settings.defaultProviderId);
    if (!provider) throw opError('找不到可用于监督审查的模型供应商。请先在设置中配置模型。', 400, 'provider_missing');
    let apiKey = null; if (provider.keyRef) { try { apiKey = this.vault.getSecret(provider.keyRef); } catch (e) { throw opError('无法读取监督模型凭据：' + (e?.message || e), 400, 'vault_error'); } }
    if (needsApiKey(provider) && !apiKey) throw opError('监督所需模型供应商「' + (provider.name || provider.id) + '」尚未设置 API Key。', 400, 'missing_api_key');
    const history = Array.isArray(messages) ? messages : [{ role: 'user', content: String(prompt || '') }];
    const ac = new AbortController(); const ms = Math.max(1000, Math.min(600000, Number(timeoutMs) || 90000)); const timer = setTimeout(() => ac.abort(), ms); if (timer && timer.unref) timer.unref();
    let text = '', reasoning = '', usage = null, finishReason = null, failure = null;
    try {
      for await (const ev of streamChat({ provider, apiKey, systemPrompt, messages: history, tools: [], temperature, signal: ac.signal, sessionId: null, contextCompression: null })) {
        if (ev.type === 'text-delta') text += ev.text || '';
        else if (ev.type === 'reasoning-delta') reasoning += ev.text || '';
        else if (ev.type === 'final') { if (!text) text = ev.content || ''; if (!reasoning) reasoning = ev.reasoning || ''; usage = ev.usage || null; finishReason = ev.finishReason || null; }
      }
    } catch (e) { failure = e; } finally { clearTimeout(timer); }
    if (failure) { if (ac.signal.aborted) throw opError('监督模型调用超时（' + Math.round(ms / 1000) + ' 秒）。', 504, 'timeout'); throw failure; }
    return { text, reasoning: reasoning || undefined, usage, finishReason, providerId: provider.id, model: provider.model };
  }
}
