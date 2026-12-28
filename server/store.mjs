// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import { uid, nowISO, simpleSlug, makeTitle } from './util.mjs';
import { defaultPermissions } from './permissions.mjs';
import { sumUsage } from './usage.mjs';
import { deepseekModelChoices, DEEPSEEK_PRESET_NOTE, migrateDeepSeekPreset } from './deepseek.mjs';

function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, data, 'utf8');
  fs.renameSync(tmp, file);
}

export function seedProviders() {
  return [
    {
      id: 'mock', name: '演示模型', kind: 'mock', baseUrl: '', model: 'axiom-demo',
      contextWindow: 32000, keyRef: null, isPreset: true,
      note: '无需 Key。可直接体验对话、工具调用和审批流程，不代表真实模型质量。'
    },
    {
      id: 'deepseek', name: 'DeepSeek', kind: 'openai-compatible', protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash', contextWindow: 1000000, keyRef: null, isPreset: true,
      apiDialect: 'deepseek', models: deepseekModelChoices(), note: DEEPSEEK_PRESET_NOTE
    },
    {
      id: 'openai', name: 'OpenAI', kind: 'openai-compatible', protocol: 'openai', baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4.1', contextWindow: 400000, keyRef: null, isPreset: true,
      note: '使用 OpenAI API Key；ChatGPT 订阅登录不适用于此接口。'
    },
    {
      id: 'ollama', name: '本地 Ollama', kind: 'openai-compatible', protocol: 'openai', baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'flint-1.1', contextWindow: 32000, keyRef: null, isPreset: true,
      note: '本机 Ollama 的 OpenAI 兼容端点，无需 API Key。请确认模型名与 ollama list 一致。'
    },
    {
      id: 'anthropic', name: 'Anthropic Claude', kind: 'openai-compatible', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com',
      model: 'claude-sonnet-5-5', contextWindow: 200000, keyRef: null, isPreset: true,
      note: '使用 Anthropic API Key（Claude Code / Anthropic Console，x-api-key）；Claude 订阅 OAuth 登录不适用于此接口。Axiom 使用原生 Anthropic Messages 协议，模型名可改。'
    },
    {
      id: 'gemini', name: 'Google Gemini', kind: 'openai-compatible', protocol: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-4-argon', contextWindow: 1000000, keyRef: null, isPreset: true,
      note: '使用 Google AI Studio / Gemini API 的 API Key，经 Gemini 官方 OpenAI 兼容接口调用；模型名与上下文窗口可按控制台可用型号修改。'
    },
    {
      id: 'openrouter', name: 'OpenRouter', kind: 'openai-compatible', protocol: 'openai', baseUrl: 'https://openrouter.ai/api/v1',
      model: 'openrouter/auto', contextWindow: 128000, keyRef: null, isPreset: true,
      note: '使用 OpenRouter API Key，模型可填任意可用模型 ID；openrouter/auto 由 OpenRouter 自动路由。'
    },
    {
      id: 'kimi', name: 'Moonshot Kimi', kind: 'openai-compatible', protocol: 'openai', baseUrl: 'https://api.moonshot.cn/v1',
      model: 'kimi-k3', contextWindow: 1000000, keyRef: null, isPreset: true,
      note: '使用 Moonshot 开放平台 API Key；Kimi Code 订阅与开放平台 API Key 不互通，请按控制台可用模型名调整。'
    }
  ];
}

export function defaultSettings() {
  return {
    version: 1,
    defaultProviderId: 'mock',
    providers: seedProviders(),
    approvalMode: 'ask',
    sandbox: false,
    maxSteps: 0, // 0 = 不限制推理步数（默认）；正整数 = 每轮最多推理步数
    temperature: 0.2,
    network: { proxy: '' },
    permissions: defaultPermissions(),
    localModels: { enabled: true, baseUrl: 'http://127.0.0.1:11434', model: 'flint-1.1:40b-a2b-q4_K_M', temperature: 0.2, timeoutSec: 240, numPredict: 1024 },
    github: { enabled: true, keyRef: null, apiBaseUrl: 'https://api.github.com', login: '' },
    custom: { assistantName: 'Axiom', accent: 'cyan', systemInstructions: '', quickPrompts: [] },
    theme: 'dark',
    uiFontScale: 1,
    preferRust: false,
    preferRattle: false,
    collab: { enabled: false, sessionIds: [] },
    skillLibraries: { selected: null },
    contextCompression: { enabled: false },
    backups: { autoEnabled: true, intervalHours: 24, keep: 10 },
    createdAt: nowISO(),
    updatedAt: nowISO()
  };
}

export class SettingsStore {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'settings.json');
    this.settings = this._load();
  }
  _load() {
    let base = defaultSettings();
    let migrated = false;
    if (fs.existsSync(this.file)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        const merge = (a, b) => ({ ...(a || {}), ...((b && typeof b === 'object' && !Array.isArray(b)) ? b : {}) });
        const rp = merge(base.permissions, raw.permissions);
        rp.tools = merge(base.permissions.tools, raw.permissions?.tools);
        if (!Array.isArray(raw.permissions?.blockedCommands)) rp.blockedCommands = base.permissions.blockedCommands;
        const rc = merge(base.custom, raw.custom);
        if (!Array.isArray(raw.custom?.quickPrompts)) rc.quickPrompts = base.custom.quickPrompts;
        base = { ...base, ...raw, network: merge(base.network, raw.network), permissions: rp,
          localModels: merge(base.localModels, raw.localModels), github: merge(base.github, raw.github), custom: rc };
        if (typeof raw.sandbox !== 'boolean') base.sandbox = false;
        const rcol = (raw.collab && typeof raw.collab === 'object' && !Array.isArray(raw.collab)) ? raw.collab : {};
        base.collab = { enabled: rcol.enabled === true, sessionIds: Array.isArray(rcol.sessionIds) ? [...new Set(rcol.sessionIds.filter(x => typeof x === 'string'))] : [] };
        base.theme = (raw.theme === 'light' || raw.theme === 'dark') ? raw.theme : 'dark';
        const fsScale = Number(raw.uiFontScale);
        base.uiFontScale = (Number.isFinite(fsScale) && fsScale >= 0.7 && fsScale <= 1.8) ? Math.round(fsScale * 100) / 100 : 1;
        base.preferRust = raw.preferRust === true;
        base.preferRattle = raw.preferRattle === true;
        base.skillLibraries = { selected: Array.isArray(raw.skillLibraries?.selected) ? [...new Set(raw.skillLibraries.selected.map(String))] : null };
        base.contextCompression = { enabled: raw.contextCompression?.enabled === true };
        const rb = (raw.backups && typeof raw.backups === 'object' && !Array.isArray(raw.backups)) ? raw.backups : {};
        base.backups = { autoEnabled: rb.autoEnabled !== false, intervalHours: (Number.isFinite(Number(rb.intervalHours)) && Number(rb.intervalHours) >= 1 && Number(rb.intervalHours) <= 168) ? Number(rb.intervalHours) : 24, keep: (Number.isFinite(Number(rb.keep)) && Number(rb.keep) >= 1 && Number(rb.keep) <= 100) ? Math.floor(Number(rb.keep)) : 10 };
        if (!Array.isArray(base.providers)) base.providers = seedProviders();
        if (!base.providers.some(p => p.id === base.defaultProviderId)) base.defaultProviderId = base.providers[0]?.id || 'mock';
        for (const sp of seedProviders()) { if (!base.providers.some(p => p && p.id === sp.id)) { base.providers.push(structuredClone(sp)); migrated = true; } }
        for (const p of base.providers) {
          if (!p || typeof p !== 'object') continue;
          if (p.kind !== 'mock' && p.protocol !== 'anthropic' && p.protocol !== 'openai') { p.protocol = 'openai'; migrated = true; }
          if (migrateDeepSeekPreset(p)) migrated = true;
        }
      } catch (e) {
        const backup = this.file + '.broken-' + Date.now();
        try { fs.copyFileSync(this.file, backup); } catch {}
        base = defaultSettings();
        migrated = true;
      }
    }
    this.settings = base;
    if (migrated || !fs.existsSync(this.file)) this._save();
    return base;
  }
  _save() {
    this.settings.updatedAt = nowISO();
    atomicWrite(this.file, JSON.stringify(this.settings, null, 2));
  }
  save() { this._save(); return this.settings; }
  get() { return this.settings; }
  getProvider(id) { return this.settings.providers.find(p => p.id === id) || null; }
}

export class SessionStore {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'sessions');
    fs.mkdirSync(this.dir, { recursive: true });
    // 摘要缓存：按文件 mtime+size 失效，避免每次 list() 都重读重解析几十 MB 的会话文件
    this._summaryCache = new Map();
  }
  _path(id) {
    if (!/^[a-z0-9_-]{3,80}$/i.test(String(id || ''))) throw new Error('非法会话 ID');
    return path.join(this.dir, id + '.json');
  }
  _cachedEntry(name) {
    const file = path.join(this.dir, name);
    let st = null; try { st = fs.statSync(file); } catch { this._summaryCache.delete(name); return null; }
    const sig = st.mtimeMs + ':' + st.size;
    const hit = this._summaryCache.get(name);
    if (hit && hit.sig === sig) return hit;
    try {
      const s = JSON.parse(fs.readFileSync(file, 'utf8'));
      const messages = Array.isArray(s.messages) ? s.messages : [];
      const last = [...messages].reverse().find(m => m.role === 'assistant' && m.content) || messages[messages.length - 1];
      const entry = {
        sig,
        summary: {
          id: s.id, title: s.title || '新任务', createdAt: s.createdAt, updatedAt: s.updatedAt,
          workspaceId: s.workspaceId || null, providerId: s.providerId || null,
          messageCount: messages.length,
          usage: sumUsage(messages),
          preview: String(last?.content || '').replace(/\s+/g, ' ').slice(0, 80)
        },
        meta: {
          goal: typeof s.goal === 'string' && s.goal.trim() ? s.goal.trim() : null,
          planMode: s.planMode === true,
          pendingQuestion: !!s.pendingQuestion,
          pendingApproval: !!s.pendingApproval
        }
      };
      this._summaryCache.set(name, entry);
      return entry;
    } catch { return null; }
  }
  _invalidate(id) { try { this._summaryCache.delete(path.basename(this._path(id))); } catch {} }
  list() {
    const arr = [];
    let names = []; try { names = fs.readdirSync(this.dir); } catch { return arr; }
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const e = this._cachedEntry(name);
      if (e) arr.push({ ...e.summary });
    }
    if (this._summaryCache.size > names.length + 4) { const set = new Set(names); for (const k of [...this._summaryCache.keys()]) if (!set.has(k)) this._summaryCache.delete(k); }
    arr.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    return arr;
  }
  /** 轻量元数据（goal/planMode/pending*），走摘要缓存，不重新解析整个会话文件。 */
  meta(id) {
    try { const e = this._cachedEntry(path.basename(this._path(id))); return e ? { ...e.meta } : null; } catch { return null; }
  }
  get(id) {
    try { return JSON.parse(fs.readFileSync(this._path(id), 'utf8')); } catch { return null; }
  }
  create({ title = '新任务', workspaceId = null, providerId = null } = {}) {
    const t = nowISO();
    const s = { id: uid('ses'), title, createdAt: t, updatedAt: t, workspaceId, providerId, approvalMode: null, goal: null, planMode: false, messages: [], pendingApproval: null };
    this.save(s);
    return s;
  }
  save(session) {
    session.updatedAt = nowISO();
    atomicWrite(this._path(session.id), JSON.stringify(session, null, 2));
    this._invalidate(session.id);
    return session;
  }
  delete(id) {
    try { fs.rmSync(this._path(id), { force: true }); this._invalidate(id); return true; } catch { return false; }
  }
  sanitizeForApi(session) {
    return session;
  }
}

function cleanWorkspaceCategory(value) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);
}

export class WorkspaceStore {
  constructor(dataDir, appRoot) {
    this.dataDir = dataDir;
    this.appRoot = appRoot;
    this.file = path.join(dataDir, 'workspaces.json');
    this.workspacesDir = path.join(appRoot, 'workspaces');
    fs.mkdirSync(this.workspacesDir, { recursive: true });
    this.items = this._load();
    this.ensureDefault();
  }
  _load() {
    try {
      const a = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(a)) return a.filter(w => w && typeof w === 'object' && !Array.isArray(w)).map(w => ({ ...w, category: cleanWorkspaceCategory(w.category) }));
    } catch {}
    return [];
  }
  _save() { atomicWrite(this.file, JSON.stringify(this.items, null, 2)); }
  ensureDefault() {
    if (this.items.length) return;
    const dir = path.join(this.workspacesDir, 'aerospace-lab');
    const template = path.join(this.appRoot, 'templates', 'aero-lab');
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(template) && fs.readdirSync(dir).length === 0) {
      fs.cpSync(template, dir, { recursive: true });
    }
    this.items.push({ id: 'aero-lab', name: '空天设计所', path: dir, createdAt: nowISO(), isDefault: true, category: '' });
    this._save();
  }
  list() { return this.items; }
  get(id) { return this.items.find(w => w.id === id) || null; }
  update(id, patch = {}) {
    const w = this.get(id); if (!w) return null;
    if (Object.prototype.hasOwnProperty.call(patch, 'category')) w.category = cleanWorkspaceCategory(patch.category);
    this._save(); return w;
  }
  create({ name, dir = null, category = '' } = {}) {
    const nm = String(name || '').trim() || '新工作区';
    const cat = cleanWorkspaceCategory(category);
    if (dir) {
      const abs = path.resolve(dir);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error('目录不存在或不是文件夹: ' + abs);
      const existing = this.items.find(w => path.resolve(w.path).toLowerCase() === abs.toLowerCase());
      if (existing) {
        if (cat && existing.category !== cat) { existing.category = cat; this._save(); }
        return existing;
      }
      const item = { id: uid('ws'), name: nm, path: abs, createdAt: nowISO(), attached: true, category: cat };
      this.items.push(item); this._save(); return item;
    }
    let slug = simpleSlug(nm);
    let n = 1, candidate = slug;
    while (this.items.some(w => path.resolve(w.path).toLowerCase() === path.resolve(path.join(this.workspacesDir, candidate)).toLowerCase()) || fs.existsSync(path.join(this.workspacesDir, candidate))) { candidate = slug + '-' + (++n); }
    const abs = path.join(this.workspacesDir, candidate);
    fs.mkdirSync(abs, { recursive: true });
    if (!fs.existsSync(path.join(abs, 'README.md'))) {
      fs.writeFileSync(path.join(abs, 'README.md'), '# ' + nm + '\n\n这是 Axiom 的本地工作区。在这里放任务书、数据、脚本和产物。\n', 'utf8');
    }
    const item = { id: uid('ws'), name: nm, path: abs, createdAt: nowISO(), category: cat };
    this.items.push(item); this._save(); return item;
  }
}

export class PluginStateStore {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'plugins.json');
    try { this.state = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.state = { enabled: {} }; }
    if (!this.state || typeof this.state !== 'object' || !this.state.enabled) this.state = { enabled: {} };
  }
  isEnabled(id) { return this.state.enabled[id] !== false; }
  setEnabled(id, on) { this.state.enabled[id] = !!on; atomicWrite(this.file, JSON.stringify(this.state, null, 2)); return !!on; }
  _save() { atomicWrite(this.file, JSON.stringify(this.state, null, 2)); }
}
