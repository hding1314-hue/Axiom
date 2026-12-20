// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import { uid, nowISO, makeTitle } from './util.mjs';
import { streamChat, needsApiKey } from './providers.mjs';
import { buildSystemPrompt, buildEphemeralContext } from './prompt.mjs';
import { validateSchema } from './validate.mjs';
import { evaluatePermission } from './permissions.mjs';
import { normalizeUsage, sumUsage } from './usage.mjs';
import { summarizeAuditArgs } from './audit.mjs';
import { filterSkillsForSettings } from './skill-libraries.mjs';
import { normalizeAttachments } from './attachments.mjs';

const TOOL_OUTPUT_LIMIT = 24000;
const VALID_MODES = new Set(['ask', 'auto', 'readonly']);

function httpError(message, status = 400, code = 'bad_request') {
  const e = new Error(message); e.status = status; e.code = code; return e;
}

export function parseToolArguments(raw) {
  if (raw == null || (typeof raw === 'string' && !raw.trim())) return { ok: true, value: {} };
  let value = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch (e) { return { ok: false, error: '工具参数不是合法 JSON：' + String(e.message || e).slice(0, 160) }; }
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: '工具参数必须是 JSON 对象' };
  return { ok: true, value };
}

function stableJson(value) {
  if (Array.isArray(value)) return value.map(stableJson);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, stableJson(value[k])]));
  return value;
}
export function toolCallSignature(tc) {
  let value; const raw = tc?.arguments;
  if (raw == null || (typeof raw === 'string' && !raw.trim())) value = {};
  else if (typeof raw === 'string') { try { value = JSON.parse(raw); } catch { value = { __raw: raw.trim() }; } }
  else value = raw;
  try { return String(tc?.name || '') + '\u0000' + JSON.stringify(stableJson(value)); } catch { return String(tc?.name || '') + '\u0000' + String(raw); }
}
// Only the current user turn counts: a new user message or a later success clears the brake.
export function failedToolCallSignaturesInTurn(messages) {
  let start = 0; for (let i = (messages?.length || 1) - 1; i >= 0; i--) if (messages[i]?.role === 'user') { start = i + 1; break; }
  const ids = new Map(); const outcome = new Map();
  for (let i = start; i < (messages?.length || 0); i++) {
    const m = messages[i];
    if (m?.role === 'assistant' && Array.isArray(m.toolCalls)) { for (const tc of m.toolCalls) if (tc?.id) ids.set(tc.id, toolCallSignature(tc)); }
    else if (m?.role === 'tool') { const sig = ids.get(m.toolCallId); if (sig) { if (m.ok === true) outcome.clear(); outcome.set(sig, m.ok === true); } }
  }
  return new Set([...outcome].filter(([, ok]) => !ok).map(([sig]) => sig));
}
export function clipText(text, limit = TOOL_OUTPUT_LIMIT) {
  const s = String(text ?? '');
  if (s.length <= limit) return s;
  const head = Math.max(1000, limit - 3000);
  const tail = 1800;
  return s.slice(0, head) + '\n…［中间省略 ' + (s.length - head - tail) + ' 字符；完整输出请查看原始文件或重新运行并缩小输出］…\n' + s.slice(-tail);
}

export class AgentEngine {
  constructor({ appRoot, sessionStore, settingsStore, workspaceStore, pluginManager, vault, builtins, bus, audit = null, localTools = [], githubTools = [], collab = null, contextCompression = null, snapshots = null }) {
    this.appRoot = appRoot;
    this.sessionStore = sessionStore;
    this.settingsStore = settingsStore;
    this.workspaceStore = workspaceStore;
    this.pluginManager = pluginManager;
    this.vault = vault;
    this.builtins = builtins || [];
    this.bus = bus;
    this.audit = audit;
    this.localTools = localTools || [];
    this.githubTools = githubTools || [];
    this.collab = collab;
    this.contextCompression = contextCompression;
    this.snapshots = snapshots;
    this.busy = new Set();
    this.controllers = new Map();
  }

  localEnabledTools() { return this.settingsStore.get().localModels?.enabled ? this.localTools : []; }
  githubEnabledTools() { return this.settingsStore.get().github?.enabled ? this.githubTools : []; }
  enabledTools() { return [...this.builtins, ...this.localEnabledTools(), ...this.githubEnabledTools(), ...this.pluginManager.enabledTools()]; }
  getTool(name) { return this.builtins.find(t => t.name === name) || this.localEnabledTools().find(t => t.name === name) || this.githubEnabledTools().find(t => t.name === name) || this.pluginManager.getTool(name) || null; }
  toolList() {
    return this.enabledTools().map(t => ({ name: t.name, title: t.title || t.name, category: t.category || 'general', risk: t.risk || 'read', pluginId: t.pluginId || 'builtin', description: t.description || '', parameters: t.parameters || null }));
  }
  getWorkspace(session) { return this.workspaceStore.get(session.workspaceId) || this.workspaceStore.list()[0] || null; }
  listSessions() { return this.sessionStore.list().map(s => ({ ...s, busy: this.busy.has(s.id) })); }

  publicSession(sessionOrId) {
    const s = typeof sessionOrId === 'string' ? this.sessionStore.get(sessionOrId) : sessionOrId;
    if (!s) return null;
    let ws = null;
    try { const w = this.getWorkspace(s); if (w) ws = { id: w.id, name: w.name, path: w.path }; } catch {}
    // requestContext snapshots are internal cache-boundary metadata, not part of the
    // visible conversation (and can be large), so don't ship them in session responses.
    const messages = Array.isArray(s.messages) ? s.messages.map(m => {
      if (!m || typeof m !== 'object' || !Object.prototype.hasOwnProperty.call(m, 'requestContext')) return m;
      const { requestContext, ...visible } = m; return visible;
    }) : s.messages;
    const pub = {
      ...s,
      messages,
      busy: this.busy.has(s.id),
      effectiveApprovalMode: s.approvalMode || this.settingsStore.get().approvalMode || 'ask',
      usageTotals: sumUsage(s.messages || []),
      workspace: ws
    };
    try { return JSON.parse(this.vault.redact(JSON.stringify(pub))); } catch { return pub; }
  }
  _emitSession(sessionId) {
    const s = this.sessionStore.get(sessionId);
    if (s) this.bus.emit(sessionId, 'session', { session: this.publicSession(s) });
  }

  startTurn(sessionId, content, attachments = [], meta = null) {
    if (typeof content !== 'string' && content != null) throw httpError('消息内容不能为空');
    const text = typeof content === 'string' ? content.trim() : '';
    const files = normalizeAttachments(attachments);
    if (!text && !files.length) throw httpError('消息内容不能为空');
    if (text.length > 200000) throw httpError('消息太长（上限 200000 字符），请精简或拆分为文件后让助手读取');
    let session = this.sessionStore.get(sessionId);
    if (!session) throw httpError('会话不存在', 404, 'not_found');
    if (this.busy.has(sessionId)) throw httpError('该会话正在执行中，请等待完成或先停止生成', 409, 'busy');
    if (session.pendingApproval) throw httpError('该会话有工具调用等待审批，请先批准或拒绝', 409, 'approval_pending');
    if (session.pendingQuestion) throw httpError('该会话正在等待你回答一个提问，请先回答或跳过', 409, 'question_pending');
    // 恢复意外中断遗留的未配对工具调用，再追加用户消息。
    this._repairDanglingTools(session);
    session = this.sessionStore.get(sessionId);
    const user = { id: uid('msg'), role: 'user', content: text, createdAt: nowISO() };
    if (files.length) user.attachments = files;
    if (meta && typeof meta === 'object' && !Array.isArray(meta)) { try { const clean = JSON.stringify(meta); if (clean.length <= 1000) user.source = JSON.parse(clean); } catch {} }
    session.messages.push(user);
    if (!session.title || session.title === '新任务') session.title = makeTitle(text || ('附件：' + files[0].name));
    session.lastError = null;
    this.sessionStore.save(session);
    this._emitSession(sessionId);
    this._start(sessionId);
    return { userMessage: user, session: this.publicSession(session) };
  }

  _start(sessionId) {
    if (this.busy.has(sessionId)) return false;
    const ctrl = new AbortController();
    this.busy.add(sessionId);
    this.controllers.set(sessionId, ctrl);
    this.bus.emit(sessionId, 'run', { sessionId, busy: true });
    this._drive(sessionId, ctrl).catch(e => console.error('[aeropilot agent]', e));
    return true;
  }

  async _drive(sessionId, ctrl) {
    let error = null;
    try { await this._loop(sessionId, ctrl.signal); }
    catch (e) { if (!ctrl.signal.aborted) { error = e; console.error('[aeropilot agent]', e?.stack || e); } }
    try {
      const s = this.sessionStore.get(sessionId);
      if (s) {
        if (error) s.lastError = { message: String(error.message || error), code: error.code || 'agent_error', at: nowISO() };
        this.sessionStore.save(s);
      }
    } catch (e) { console.error('[aeropilot agent] save error:', e); }
    this.busy.delete(sessionId);
    this.controllers.delete(sessionId);
    this.bus.emit(sessionId, 'run', { sessionId, busy: false, aborted: ctrl.signal.aborted, error: error ? { message: String(error.message || error), code: error.code || 'agent_error' } : null });
    this._emitSession(sessionId);
  }

  cancel(sessionId) {
    if (!this.busy.has(sessionId)) return false;
    const ctrl = this.controllers.get(sessionId);
    if (ctrl && !ctrl.signal.aborted) { ctrl.abort(); return true; }
    return false;
  }

  _plan(tc, session, settings) {
    const name = tc.name || '';
    const base = { tc, name, title: name, description: '', risk: 'unknown', status: 'invalid', args: null, issues: [] };
    const tool = this.getTool(name);
    if (!tool) { base.issues.push('未找到名为「' + name + '」的已启用工具。可用工具见工具定义。'); return base; }
    base.title = tool.title || name; base.description = tool.description || ''; base.risk = tool.risk || 'read'; base.tool = tool;
    const parsed = parseToolArguments(tc.arguments);
    if (!parsed.ok) { base.issues.push(parsed.error); return base; }
    base.args = parsed.value;
    const errs = validateSchema(tool.parameters || {}, parsed.value);
    if (errs.length) { base.issues.push(...errs); return base; }
    if (session.planMode === true && base.risk !== 'read') {
      base.status = 'denied'; base.permissionRule = 'plan_mode';
      base.denialReason = '当前处于计划模式，只允许只读工具；「' + (base.title || name) + '」被阻止执行。请先完成只读调研并给出计划，等待用户确认并退出计划模式。';
      return base;
    }
    const mode = session.approvalMode || settings.approvalMode || 'ask';
    const pe = evaluatePermission({ name, tool, args: base.args, mode, settings });
    base.permissionRule = pe.rule;
    if (pe.decision === 'deny') { base.status = 'denied'; base.denialReason = pe.reason; return base; }
    if (pe.decision === 'ask') { base.status = 'approval'; if (pe.rule === 'tool:ask') base.permissionReason = '工具「' + name + '」被设置为逐次确认。'; return base; }
    base.status = name === 'ask_user' ? 'question' : 'run';
    return base;
  }

  _questionItem(p, sessionId, messageId) {
    const a = p.args || {};
    const options = (Array.isArray(a.options) ? a.options : []).map(x => String(x ?? '').trim()).filter(Boolean).slice(0, 10);
    return { id: uid('q'), createdAt: nowISO(), sessionId, messageId: messageId || null, toolCallId: p.tc.id, question: String(a.question || '').slice(0, 500), options, allowMultiple: a.allowMultiple === true, context: String(a.context || '').slice(0, 800) };
  }

  async answerQuestion(sessionId, questionId, payload = {}) {
    if (this.busy.has(sessionId)) throw httpError('该会话正在执行中', 409, 'busy');
    const session = this.sessionStore.get(sessionId);
    if (!session) throw httpError('会话不存在', 404, 'not_found');
    const pending = session.pendingQuestion;
    if (!pending) throw httpError('没有等待回答的提问', 409, 'no_pending_question');
    if (questionId && questionId !== pending.id) throw httpError('提问已过期或已更换，请刷新后重试', 409, 'stale_question');
    const skipped = payload.skipped === true;
    const rawSel = Array.isArray(payload.selected) ? payload.selected : (typeof payload.selected === 'string' ? [payload.selected] : []);
    const opts = Array.isArray(pending.options) ? pending.options : [];
    const picked = [...new Set(rawSel.map(x => String(x)).filter(x => opts.includes(x)))].slice(0, 10);
    const custom = typeof payload.custom === 'string' ? payload.custom.trim().slice(0, 2000) : '';
    let content;
    let ok = false;
    if (skipped) content = '⏭ 用户跳过了这个问题，没有给出回答。请基于合理假设继续，或说明你采用的默认做法。';
    else if (!picked.length && !custom) content = '⏭ 用户没有选择任何选项，也没有填写内容。请基于合理假设继续，或说明你采用的默认做法。';
    else {
      const lines = ['用户对提问「' + pending.question + '」的回答：'];
      if (picked.length) lines.push('选择：' + picked.join('；') + (pending.allowMultiple ? '（可多选）' : ''));
      if (custom) lines.push('其他（用户自行填写）：' + custom);
      content = lines.join('\n'); ok = true;
    }
    session.pendingQuestion = null;
    session.messages.push({ id: uid('msg'), role: 'tool', toolCallId: pending.toolCallId, name: 'ask_user', risk: 'read', content, ok, skipped: skipped || !ok, answered: true, selected: picked, custom, createdAt: nowISO(), durationMs: 0 });
    this.sessionStore.save(session);
    try { this.audit?.append({ type: 'question_answer', sessionId, questionId: pending.id, skipped: skipped || !ok, selected: picked, hasCustom: !!custom }); } catch {}
    this._emitSession(sessionId);
    this._start(sessionId);
    return { session: this.publicSession(sessionId) };
  }

  _approvalItem(p) {
    return { toolCallId: p.tc.id, name: p.tc.name, title: p.title, description: p.description, risk: p.risk, arguments: p.tc.arguments, args: p.args };
  }

  async _loop(sessionId, signal) {
    let session = this.sessionStore.get(sessionId);
    if (!session) return;
    if (session.lastError) { session.lastError = null; this.sessionStore.save(session); this._emitSession(sessionId); }
    const settings0 = this.settingsStore.get();
    const rawMaxSteps = Number(settings0.maxSteps);
    const maxSteps = Number.isFinite(rawMaxSteps) && rawMaxSteps > 0 ? Math.floor(rawMaxSteps) : Infinity; // 0 / 未设置 = 不限制推理步数
    for (let step = 1; step <= maxSteps; step++) {
      if (signal.aborted) return;
      session = this.sessionStore.get(sessionId); if (!session) return;
      const settings = this.settingsStore.get();
      const provider = this.settingsStore.getProvider(session.providerId || settings.defaultProviderId) || this.settingsStore.getProvider(settings.defaultProviderId);
      if (!provider) throw httpError('找不到会话指定的模型供应商。请到设置里重新选择模型供应商。', 400, 'provider_not_configured');
      const workspace = this.getWorkspace(session);
      if (!workspace || !fs.existsSync(workspace.path)) throw httpError('当前会话的工作区不存在，请重新选择或创建工作区。', 400, 'workspace_missing');
      let apiKey = null;
      if (provider.keyRef) {
        try { apiKey = this.vault.getSecret(provider.keyRef); }
        catch (e) { throw httpError('无法解密「' + provider.name + '」的 API Key，请重新保存密钥。', 400, 'vault_error'); }
      }
      if (needsApiKey(provider) && !apiKey) throw httpError('「' + provider.name + '」还没有配置 API Key。请到「设置 → 模型供应商」中加密保存密钥，或先换用「演示模型」。', 400, 'missing_api_key');
      const tools = this.enabledTools();
      // Keep the prompt prefix stable so provider automatic prefix caching can reuse it.
      // Session start time is fixed for the session (never new Date() per step).
      const systemPrompt = buildSystemPrompt({ workspace, plugins: this.pluginManager, settings, appRoot: this.appRoot, sessionStartedAt: session.createdAt });
      const ephemeralContext = buildEphemeralContext({ collabContext: this.collab?.promptContext(sessionId, settings) || '', goal: session.goal || '', planMode: session.planMode === true });
      // Persist each changed context snapshot exactly where it was first sent. A transient
      // tail is missing from the next request, so N+1 would diverge there and lose cache on
      // everything appended afterwards. Re-sending an unchanged snapshot would only add tokens.
      const previousContext = session.messages.findLast(m => typeof m.requestContext === 'string' && m.requestContext);
      if (ephemeralContext && previousContext?.requestContext !== ephemeralContext) {
        session.messages[session.messages.length - 1].requestContext = ephemeralContext;
        this.sessionStore.save(session);
      } else if (!ephemeralContext && previousContext) {
        for (const m of session.messages) { if (m && typeof m === 'object') delete m.requestContext; }
        this.sessionStore.save(session);
      }
      const messageId = uid('msg');
      let content = '', reasoning = '', finalEvent = null;
      this.bus.emit(sessionId, 'assistant_start', { sessionId, messageId, step });
      try {
        for await (const ev of streamChat({ provider, apiKey, systemPrompt, messages: session.messages, tools, temperature: Number(settings.temperature) ?? 0.2, signal, sessionId, contextCompression: this.contextCompression })) {
          if (ev.type === 'text-delta') { content += ev.text; this.bus.emit(sessionId, 'text', { sessionId, messageId, delta: ev.text }); }
          else if (ev.type === 'reasoning-delta') { reasoning += ev.text; this.bus.emit(sessionId, 'reasoning', { sessionId, messageId, delta: ev.text }); }
          else if (ev.type === 'final') finalEvent = ev;
        }
      } catch (e) {
        if (signal.aborted) { this._commitStopped(sessionId, messageId, content, reasoning, provider); return; }
        throw e;
      }
      if (signal.aborted) { this._commitStopped(sessionId, messageId, content, reasoning, provider); return; }
      if (!finalEvent) throw new Error('模型流没有返回最终结果，无法继续');
      content = typeof finalEvent.content === 'string' ? finalEvent.content : content;
      reasoning = typeof finalEvent.reasoning === 'string' ? finalEvent.reasoning : reasoning;
      const toolCalls = (finalEvent.toolCalls || []).filter(tc => tc && tc.name).map(tc => ({
        id: tc.id || ('call_' + uid('c').slice(2, 10)),
        name: String(tc.name),
        arguments: typeof tc.arguments === 'string' ? tc.arguments : JSON.stringify(tc.arguments ?? {})
      }));
      const assistant = { id: messageId, role: 'assistant', content, reasoning, toolCalls, createdAt: nowISO(), providerId: provider.id, model: provider.model };
      const normalizedUsage = normalizeUsage(finalEvent.usage);
      if (normalizedUsage) assistant.usage = normalizedUsage;
      if (finalEvent.finishReason) assistant.finishReason = finalEvent.finishReason;
      session = this.sessionStore.get(sessionId); if (!session) return;
      session.messages.push(assistant);
      this.sessionStore.save(session);
      this._emitSession(sessionId);
      this.bus.emit(sessionId, 'assistant_done', { sessionId, messageId });
      if (!toolCalls.length) return;
      const plans = toolCalls.map(tc => this._plan(tc, session, this.settingsStore.get()));
      const failedSignatures = failedToolCallSignaturesInTurn(session.messages);
      for (const p of plans) {
        if (!failedSignatures.has(toolCallSignature(p.tc))) continue;
        p.previousStatus = p.status; p.status = 'denied'; p.permissionRule = 'repeat_failed_call'; p.repeatedFailure = true;
        p.denialReason = '⛔ 本回合前面已用完全相同的名称和参数调用过「' + (p.name || p.tc.name) + '」且失败；这次原样重复没有执行。请读取上一条错误，修改参数或换方法；无法继续时向用户说明阻塞。';
      }
      const hasApproval = plans.some(p => p.status === 'approval');
      if (hasApproval) {
        for (const p of plans) if (p.status === 'question') { p.status = 'denied'; p.denialReason = '⛔ 同一轮还有其他工具调用在等待审批，这次提问没有发送给用户。请等审批处理完，如仍需澄清再调用 ask_user。'; }
      }
      const askIdx = plans.findIndex(p => p.status === 'question');
      const barrier = hasApproval || askIdx < 0 ? plans.length : askIdx;
      const done = new Set();
      for (let i = 0; i < plans.length; i++) {
        const p = plans[i];
        if (p.status === 'approval' || p.status === 'question') continue;
        if (i >= barrier) continue;
        if (signal.aborted) { await this._finishUnstarted(sessionId, plans, done, i); return; }
        await this._execute(sessionId, p, signal); done.add(i);
      }
      if (signal.aborted) { await this._finishUnstarted(sessionId, plans, done, 0); return; }
      if (askIdx >= 0 && !hasApproval) {
        const p = plans[askIdx];
        await this._finishUnstarted(sessionId, plans, done, askIdx + 1, '⏸ 本轮在等待用户回答问题，这个工具调用没有执行；请根据用户回答重新判断是否需要调用。');
        session = this.sessionStore.get(sessionId); if (!session) return;
        const question = this._questionItem(p, sessionId, messageId);
        session.pendingQuestion = question;
        this.sessionStore.save(session);
        this._emitSession(sessionId);
        this.bus.emit(sessionId, 'question', { sessionId, question });
        return;
      }
      if (hasApproval) {
        session = this.sessionStore.get(sessionId); if (!session) return;
        const approval = { id: uid('apr'), createdAt: nowISO(), messageId, sessionId, items: plans.filter(p => p.status === 'approval').map(p => this._approvalItem(p)) };
        session.pendingApproval = approval;
        this.sessionStore.save(session);
        this._emitSession(sessionId);
        this.bus.emit(sessionId, 'approval', { sessionId, approval });
        return;
      }
    }
    session = this.sessionStore.get(sessionId);
    if (session) {
      session.lastError = { message: '已达到本轮最大推理步数（' + maxSteps + '）。可以发送「继续」接着做，或在设置中调高上限。', code: 'max_steps', at: nowISO() };
      this.sessionStore.save(session); this._emitSession(sessionId);
    }
  }

  _commitStopped(sessionId, messageId, content, reasoning, provider) {
    const s = this.sessionStore.get(sessionId); if (!s) return;
    if (content.trim() || reasoning.trim()) {
      s.messages.push({ id: messageId, role: 'assistant', content: content || '（已停止生成）', reasoning, stopped: true, createdAt: nowISO(), providerId: provider?.id || null, model: provider?.model || null, toolCalls: [] });
      this.sessionStore.save(s); this._emitSession(sessionId);
    }
    this.bus.emit(sessionId, 'assistant_done', { sessionId, messageId, stopped: true });
  }

  async _finishUnstarted(sessionId, plans, done, from, note = '⏹ 用户已停止生成，这个工具调用没有执行。') {
    for (let i = from; i < plans.length; i++) {
      if (done.has(i)) continue;
      const s = this.sessionStore.get(sessionId); if (!s) return;
      s.messages.push({ id: uid('msg'), role: 'tool', toolCallId: plans[i].tc.id, name: plans[i].tc.name, risk: plans[i].risk || 'unknown', content: note, ok: false, canceled: true, createdAt: nowISO() });
      this.sessionStore.save(s); this._emitSession(sessionId);
    }
  }

  async _execute(sessionId, plan, signal = null) {
    const session = this.sessionStore.get(sessionId); if (!session) return null;
    const tc = plan.tc;
    const base = { id: uid('msg'), role: 'tool', toolCallId: tc.id, name: tc.name, risk: plan.risk || 'unknown', createdAt: nowISO() };
    this.bus.emit(sessionId, 'tool_start', { sessionId, toolCallId: tc.id, name: tc.name, title: plan.title || tc.name });
    const started = Date.now();
    let content = '', ok = false, error = null, denied = false, collabBlocked = false, canceled = false;
    if (plan.status === 'invalid') {
      content = '⛔ 工具调用参数无效，未执行：\n' + (plan.issues || []).map(x => '- ' + x).join('\n') + '\n请修正参数后重试。';
    } else if (plan.status === 'denied') {
      denied = true; content = plan.denialReason || '⛔ 当前设置不允许执行此工具，未执行。';
    } else {
      try {
        const settingsNow = this.settingsStore.get();
        const allowedSkills = filterSkillsForSettings(this.pluginManager.listSkills(), settingsNow).map(s => s.name);
        const ctx = { workspacePath: this.getWorkspace(session)?.path || '', appRoot: this.appRoot, plugins: this.pluginManager, sessionId, toolCallId: tc.id, sandbox: settingsNow.sandbox === true, allowedSkills, signal };
        const lockTargets = this.collab ? this.collab.fileTargets(tc.name, plan.args || {}, ctx) : [];
        let got = { ok: true, lease: null };
        if (this.collab && lockTargets.length) {
          try { got = this.collab.acquire(settingsNow, { sessionId, sessionTitle: session.title, toolName: tc.name, toolCallId: tc.id, paths: lockTargets }); }
          catch (e) { got = { ok: true, lease: null }; }
        }
        if (!got.ok) {
          const c = got.conflict || {}; collabBlocked = true;
          error = '文件占用冲突：该文件正被另一会话《' + (c.sessionTitle || c.sessionId || '未知') + '》使用。';
          content = '⛔ 文件占用冲突：「' + tc.name + '」申请使用 ' + (c.path || lockTargets.join('、')) + ' 被拒绝。该文件正被另一会话《' + (c.sessionTitle || c.sessionId || '未知') + '》通过 ' + (c.toolName || '文件工具') + ' 使用（开始于 ' + (c.since || '') + '）。同一时间仅允许一个会话调用同一文件；本次未执行。请不要立即重复调用或绕过，等待对方完成后再试。';
        } else {
          let lease = got.lease;
          let snapshotDraft = null;
          try {
            if (this.snapshots) { try { snapshotDraft = this.snapshots.prepare({ session, ctx, toolName: tc.name, args: plan.args || {}, toolCallId: tc.id }); } catch {} }
            const raw = await plan.tool.handler(plan.args || {}, ctx);
            let text = typeof raw === 'string' ? raw : raw == null ? '' : JSON.stringify(raw, null, 2);
            if (!text) text = '（工具执行成功，没有返回文本）';
            content = clipText(text, TOOL_OUTPUT_LIMIT); ok = true;
            if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.ok === false) { ok = false; error = String(raw.error || ('工具返回失败状态' + (raw.exitCode != null ? '（exitCode=' + raw.exitCode + '）' : ''))); }
            if (raw && typeof raw === 'object' && raw.canceled === true) { canceled = true; ok = false; if (!error) error = '用户已停止生成，工具调用被取消。'; }
            if (snapshotDraft && ok) { try { this.snapshots.commit(snapshotDraft); } catch (snapErr) { console.warn('[Axiom] 写入前快照保存失败：' + (snapErr?.message || snapErr)); } }
            if (this.collab) {
              try {
                if (lockTargets.length) this.collab.recordAccess(session, ctx.workspacePath, lockTargets, tc.name);
                else if (tc.name.startsWith('plot_') && raw && typeof raw === 'object' && !Array.isArray(raw) && typeof raw.path === 'string') this.collab.recordPlotOutput(session, ctx.workspacePath, raw.path, tc.name);
              } catch {}
            }
          } catch (e) {
            error = String(e?.message || e); content = '❌ 工具「' + tc.name + '」执行失败：' + error + '\n请根据错误信息修正后重试。';
          } finally {
            if (lease && this.collab) { try { this.collab.release(lease); } catch {} lease = null; }
          }
        }
      } catch (e) {
        error = String(e?.message || e); content = '❌ 工具「' + tc.name + '」执行失败：' + error + '\n请根据错误信息修正后重试。';
      }
    }
    content = this.vault.redact(content);
    if (error) error = this.vault.redact(error);
    const toolMsg = { ...base, content, ok, durationMs: Date.now() - started };
    if (denied) toolMsg.denied = true;
    if (collabBlocked) toolMsg.collabBlocked = true;
    if (canceled) toolMsg.canceled = true;
    if (error) toolMsg.error = error;
    const cur = this.sessionStore.get(sessionId);
    if (cur) { cur.messages.push(toolMsg); this.sessionStore.save(cur); this._emitSession(sessionId); }
    try {
      this.audit?.append({ type: 'tool', sessionId, toolCallId: tc.id, tool: tc.name, risk: plan.risk || 'unknown', status: plan.status,
        ok, denied, durationMs: toolMsg.durationMs, rule: plan.permissionRule || '', argsSummary: this.vault.redact(summarizeAuditArgs(plan.args)),
        reason: denied ? String(plan.denialReason || '').slice(0, 300) : (error ? String(error).slice(0, 240) : '') });
    } catch {}
    this.bus.emit(sessionId, 'tool_end', { sessionId, toolCallId: tc.id, name: tc.name, ok });
    return toolMsg;
  }

  _repairDanglingTools(session) {
    const msgs = session.messages || [];
    let idx = -1;
    for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'assistant') { idx = i; break; }
    if (idx < 0) return false;
    const a = msgs[idx];
    if (!Array.isArray(a.toolCalls) || !a.toolCalls.length) return false;
    const have = new Set(); let insertAt = idx + 1;
    while (insertAt < msgs.length && msgs[insertAt].role === 'tool') { have.add(msgs[insertAt].toolCallId); insertAt++; }
    const waitingQ = session.pendingQuestion?.toolCallId || null;
    let changed = false;
    for (const tc of a.toolCalls) {
      if (have.has(tc.id) || tc.id === waitingQ) continue;
      msgs.splice(insertAt++, 0, { id: uid('msg'), role: 'tool', toolCallId: tc.id, name: tc.name, risk: 'unknown', ok: false, canceled: true, content: '⚠️ 上一次工具调用没有返回结果（可能被中断）。它没有确认执行成功；如仍需该操作，请重新调用。', createdAt: nowISO() });
      changed = true;
    }
    if (changed) { this.sessionStore.save(session); this._emitSession(session.id); }
    return changed;
  }

  async respondApproval(sessionId, approvalId, payload = {}) {
    if (this.busy.has(sessionId)) throw httpError('该会话正在执行中', 409, 'busy');
    const session = this.sessionStore.get(sessionId);
    if (!session) throw httpError('会话不存在', 404, 'not_found');
    const pending = session.pendingApproval;
    if (!pending) throw httpError('没有等待审批的工具调用', 409, 'no_pending_approval');
    if (approvalId && approvalId !== pending.id) throw httpError('审批请求已过期或已更换，请刷新后重试', 409, 'stale_approval');
    const items = pending.items || [];
    const decisions = new Map();
    if (payload.decision === 'approve' || payload.decision === 'deny') {
      for (const it of items) decisions.set(it.toolCallId, payload.decision === 'approve');
    } else if (payload.decisions && typeof payload.decisions === 'object') {
      const missing = [];
      for (const it of items) {
        const v = payload.decisions[it.toolCallId];
        if (v === true || v === 'approve') decisions.set(it.toolCallId, true);
        else if (v === false || v === 'deny') decisions.set(it.toolCallId, false);
        else missing.push(it.toolCallId);
      }
      if (missing.length) throw httpError('每个待审批的工具调用都必须明确批准或拒绝');
    } else throw httpError('缺少审批决定：请传 decision（approve / deny）或 decisions 对象');
    session.pendingApproval = null;
    // 审批决定写入后，工具执行与后续模型调用都属于同一轮运行；必须先占用 busy，
    // 否则在等待工具期间可能被新消息、切换供应商或删除会话并发穿透。
    this.busy.add(sessionId);
    const ctrl = new AbortController();
    this.controllers.set(sessionId, ctrl);
    this.bus.emit(sessionId, 'run', { sessionId, busy: true });
    let aborted = false;
    let questionRaised = false;
    try {
      this.sessionStore.save(session); this._emitSession(sessionId);
      for (let i = 0; i < items.length; i++) {
        if (ctrl.signal.aborted) {
          aborted = true;
          const left = items.slice(i).map(it => ({ tc: { id: it.toolCallId, name: it.name }, risk: 'unknown' }));
          await this._finishUnstarted(sessionId, left, new Set(), 0);
          break;
        }
        const it = items[i];
        const tc = { id: it.toolCallId, name: it.name, arguments: it.arguments };
        const latest = this.sessionStore.get(sessionId); if (!latest) break;
        let plan = this._plan(tc, latest, this.settingsStore.get());
        if (decisions.get(it.toolCallId) === true && plan.status === 'question') {
          const q = this._questionItem(plan, sessionId, pending.messageId);
          latest.pendingQuestion = q; this.sessionStore.save(latest); this._emitSession(sessionId);
          this.bus.emit(sessionId, 'question', { sessionId, question: q });
          questionRaised = true;
          const left = items.slice(i + 1).map(x => ({ tc: { id: x.toolCallId, name: x.name }, risk: 'unknown' }));
          if (left.length) await this._finishUnstarted(sessionId, left, new Set(), 0, '⏸ 本轮在等待用户回答问题，这个工具调用没有执行。');
          break;
        }
        if (decisions.get(it.toolCallId) === true) {
          await this._execute(sessionId, plan, ctrl.signal);
        } else {
          plan = { ...plan, status: 'denied', denialReason: '⛔ 用户拒绝了这次工具调用，没有执行。不要假设它已执行或已修改文件；如仍需要，请说明目的并征得用户同意。' };
          await this._execute(sessionId, plan, ctrl.signal);
        }
      }
      if (ctrl.signal.aborted) aborted = true;
      if (!questionRaised) this._repairDanglingTools(this.sessionStore.get(sessionId));
      try { this.audit?.append({ type: 'approval_decision', sessionId, approvalId: pending.id, decisions: items.map(it => ({ toolCallId: it.toolCallId, tool: it.name, approved: decisions.get(it.toolCallId) === true })) }); } catch {}
    } finally {
      this.busy.delete(sessionId);
      this.controllers.delete(sessionId);
      this.bus.emit(sessionId, 'run', { sessionId, busy: false, aborted: ctrl.signal.aborted, error: null });
      this._emitSession(sessionId);
    }
    if (!aborted && !questionRaised) this._start(sessionId);
    return { session: this.publicSession(sessionId) };
  }
}
