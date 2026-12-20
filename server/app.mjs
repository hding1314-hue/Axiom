// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { ensurePortablePythonConfigs } from './portable-python.mjs';
import { spawn } from 'node:child_process';
import { SettingsStore, SessionStore, WorkspaceStore, PluginStateStore } from './store.mjs';
import { PluginManager } from './plugins.mjs';
import { Vault } from './vault.mjs';
import { EventBus } from './events.mjs';
import { createBuiltinTools } from './tools.mjs';
import { createReaRustTools } from './rea-rust.mjs';
import { AgentEngine } from './agent.mjs';
import { validateSchema } from './validate.mjs';
import { uid, nowISO } from './util.mjs';
import { AuditLog } from './audit.mjs';
import { defaultPermissions, compileBlockedRules, TOOL_POLICIES } from './permissions.mjs';
import { normalizeLocalBaseUrl, listOllamaModels, createLocalModelTools } from './localai.mjs';
import { requestGitHub, getGithubStatus, createGitHubTools } from './github.mjs';
import { installDshBundle, removeDshBundle } from './dsh-compat.mjs';
import { CollabManager } from './collab.mjs';
import { queryDeepSeekBalance, supportsBalanceQuery, BalanceError } from './balance.mjs';
import { ContextCompressionManager } from './context-compression.mjs';
import { storeUploadedImage } from './attachments.mjs';
import { SnapshotStore } from './snapshots.mjs';
import { SupervisorHost } from './supervisor-host.mjs';
import { buildEvidenceReport, REVIEW_PROMPT } from './report.mjs';
import { searchAxiom } from './search.mjs';
import { runSelfCheck, createBackup, listBackups, verifyBackup, restoreBackup, runAutoBackup } from './selfcheck.mjs';

export const APP_VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8').replace(/^\uFEFF/, '')).version || '0.1.0';
const APPROVAL_MODES = new Set(['ask', 'auto', 'readonly']);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8' };

function fail(message, status = 400, code = 'bad_request') { const e = new Error(message); e.status = status; e.code = code; throw e; }

/* ───────── 用本机 VS Code / OpenMD / 资源管理器打开文件（本地 API） ───────── */
function appCandidates(app) {
  const out = [];
  const add = (p) => { if (p) out.push(p); };
  if (app === 'vscode') {
    if (process.env.LOCALAPPDATA) add(path.join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe'));
    if (process.env.ProgramFiles) add(path.join(process.env.ProgramFiles, 'Microsoft VS Code', 'Code.exe'));
    if (process.env['ProgramFiles(x86)']) add(path.join(process.env['ProgramFiles(x86)'], 'Microsoft VS Code', 'Code.exe'));
  } else if (app === 'openmd') {
    if (process.env.ProgramFiles) add(path.join(process.env.ProgramFiles, 'OpenMD', 'openmd.exe'));
    if (process.env.LOCALAPPDATA) add(path.join(process.env.LOCALAPPDATA, 'Programs', 'OpenMD', 'openmd.exe'));
  }
  return out;
}

function openWithApp(app, target) {
  return new Promise((resolve, reject) => {
    let exe = null, cmd = '', args = [];
    if (app === 'vscode') {
      exe = appCandidates('vscode').find((p) => fs.existsSync(p)) || null;
      cmd = exe || 'code'; args = [target];
    } else if (app === 'openmd') {
      exe = appCandidates('openmd').find((p) => fs.existsSync(p)) || null;
      if (!exe) return reject(new Error('未找到 OpenMD（C:\\Program Files\\OpenMD\\openmd.exe）'));
      cmd = exe; args = [target];
    } else if (app === 'explorer') {
      const isDir = fs.statSync(target).isDirectory();
      cmd = 'explorer.exe'; args = isDir ? [target] : ['/select,' + target];
    } else if (app === 'photo') {
      if (fs.statSync(target).isDirectory()) return reject(new Error('照片查看器只能打开图片文件'));
      // 用系统默认关联的图片查看器（Windows 照片）打开；目标路径经环境变量传入，避免命令行引号问题
      cmd = 'powershell.exe';
      args = ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -LiteralPath $env:AEROPILOT_OPEN_TARGET'];
    } else {
      return reject(new Error('不支持的打开方式: ' + app));
    }
    try {
      const env = app === 'photo' ? { ...process.env, AEROPILOT_OPEN_TARGET: target } : process.env;
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: app === 'photo', shell: app === 'vscode' && !exe, env });
      child.on('error', (e) => reject(new Error('启动 ' + app + ' 失败：' + e.message)));
      child.unref();
      resolve({ exe: exe || cmd });
    } catch (e) { reject(new Error('启动 ' + app + ' 失败：' + e.message)); }
  });
}

export function publicProvider(p) { const { keyRef, ...rest } = p; return { ...rest, hasKey: Boolean(keyRef) }; }
export function publicSettings(runtime) {
  const s = runtime.settingsStore.get();
  const github = s.github ? { ...s.github, hasKey: Boolean(s.github.keyRef) } : s.github;
  if (github) delete github.keyRef;
  return { ...s, providers: s.providers.map(publicProvider), github };
}

export function applyProxyFromSettings(settings) {
  const proxy = String(settings?.network?.proxy || '').trim();
  if (!proxy) return false;
  process.env.NODE_USE_ENV_PROXY = '1';
  for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'ALL_PROXY', 'all_proxy']) process.env[k] = proxy;
  process.env.NO_PROXY = '127.0.0.1,localhost,::1';
  process.env.no_proxy = process.env.NO_PROXY;
  return true;
}

export async function createRuntime({ appRoot, dataDir }) {
  try { ensurePortablePythonConfigs(appRoot); } catch (err) { console.warn('[Axiom] 便携 Python 配置修复失败: ' + (err?.message || err)); }
  fs.mkdirSync(dataDir, { recursive: true });
  const settingsStore = new SettingsStore(dataDir);
  const sessionStore = new SessionStore(dataDir);
  const snapshots = new SnapshotStore(dataDir);
  const workspaceStore = new WorkspaceStore(dataDir, appRoot);
  const pluginStateStore = new PluginStateStore(dataDir);
  const pluginManager = new PluginManager({ appRoot, dataDir, stateStore: pluginStateStore });
  await pluginManager.loadAll();
  const vault = new Vault(dataDir);
  for (const e of vault.list()) { try { vault.getSecret(e.id); } catch (err) { console.warn('[Axiom] 密钥预热失败 ' + e.id + ': ' + (err?.message || err)); } }
  const knownIds = new Set(vault.list().map(e => e.id));
  let cleaned = false;
  for (const p of settingsStore.get().providers) { if (p.keyRef && !knownIds.has(p.keyRef)) { p.keyRef = null; cleaned = true; } }
  if (cleaned) settingsStore.save();
  const bus = new EventBus();
  const builtins = [...createBuiltinTools(), ...createReaRustTools()];
  const audit = new AuditLog(dataDir);
  const localTools = createLocalModelTools({ settingsStore });
  const githubTools = createGitHubTools({ settingsStore, vault });
  const collab = new CollabManager({ dataDir, sessionStore, settingsStore });
  const contextCompression = new ContextCompressionManager({ appRoot, dataDir, enabled: settingsStore.get().contextCompression?.enabled === true });
  const agent = new AgentEngine({ appRoot, sessionStore, settingsStore, workspaceStore, pluginManager, vault, builtins, bus, audit, localTools, githubTools, collab, contextCompression, snapshots });
  const supervisorHost = new SupervisorHost({ appRoot, dataDir, sessionStore, workspaceStore, settingsStore, pluginManager, vault, agent, bus, audit });
  await supervisorHost.reload();
  await contextCompression.startIfEnabled();
  return { appRoot, dataDir, version: APP_VERSION, startedAt: nowISO(), settingsStore, sessionStore, workspaceStore, pluginStateStore, pluginManager, vault, bus, builtins, agent, audit, localTools, githubTools, collab, contextCompression, snapshots, supervisorHost };
}

async function readJsonBody(req, limit = 2 * 1024 * 1024) {
  if (Number(req.headers['content-length'] || 0) > limit) fail('请求体过大', 413, 'payload_too_large');
  const chunks = []; let total = 0;
  for await (const chunk of req) { total += chunk.length; if (total > limit) fail('请求体过大', 413, 'payload_too_large'); chunks.push(chunk); }
  if (!total) return {};
  let j;
  try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail('请求体不是合法 JSON'); }
  if (!j || typeof j !== 'object' || Array.isArray(j)) fail('请求体必须是 JSON 对象');
  return j;
}

function sendJson(res, status, data) {
  if (res.headersSent) return;
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

function normalizeBaseUrl(v) {
  if (typeof v !== 'string' || !v.trim()) fail('接口地址（Base URL）不能为空');
  const s = v.trim().replace(/\/+$/, '');
  let u; try { u = new URL(s); } catch { fail('接口地址不是合法 URL'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') fail('接口地址必须是 http:// 或 https:// URL');
  return s;
}

const ACCENTS = new Set(['cyan', 'violet', 'emerald', 'amber', 'rose']);

function validateLocalModelsPatch(cur, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('localModels 必须是对象');
  const out = { ...cur };
  if ('enabled' in body) { if (typeof body.enabled !== 'boolean') fail('enabled 必须是布尔值'); out.enabled = body.enabled; }
  if ('baseUrl' in body) { try { out.baseUrl = normalizeLocalBaseUrl(body.baseUrl); } catch (e) { fail(e.message); } }
  if ('model' in body) { const v = String(body.model || '').trim(); if (!v || v.length > 200) fail('本地模型名不能为空，最多 200 字符'); out.model = v; }
  if ('temperature' in body) { const v = Number(body.temperature); if (!Number.isFinite(v) || v < 0 || v > 2) fail('本地模型 temperature 必须在 0–2 之间'); out.temperature = v; }
  if ('timeoutSec' in body) { const v = Number(body.timeoutSec); if (!Number.isFinite(v) || v < 5 || v > 900) fail('timeoutSec 必须在 5–900 秒之间'); out.timeoutSec = v; }
  if ('numPredict' in body) { const v = Number(body.numPredict); if (!Number.isInteger(v) || v < 64 || v > 8192) fail('numPredict 必须是 64–8192 的整数'); out.numPredict = v; }
  return out;
}

function validateCollabPatch(cur, p, sessionStore) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) fail('collab 必须是对象');
  const next = { enabled: cur?.enabled === true, sessionIds: [...new Set(Array.isArray(cur?.sessionIds) ? cur.sessionIds : [])] };
  if ('enabled' in p) { if (typeof p.enabled !== 'boolean') fail('collab.enabled 必须是布尔值'); next.enabled = p.enabled; }
  if ('sessionIds' in p) {
    if (!Array.isArray(p.sessionIds)) fail('collab.sessionIds 必须是会话 ID 数组');
    if (p.sessionIds.length > 200) fail('协作组最多选择 200 个会话');
    const ids = [];
    for (const x of p.sessionIds) {
      if (typeof x !== 'string' || !x) fail('collab.sessionIds 的每一项必须是会话 ID');
      if (ids.includes(x)) continue;
      if (!sessionStore.get(x)) fail('协作组包含不存在的会话：' + x);
      ids.push(x);
    }
    next.sessionIds = ids;
  }
  return next;
}
function validateSkillLibrariesPatch(cur, p, libs) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) fail('skillLibraries 必须是对象');
  const next = { selected: Array.isArray(cur?.selected) ? [...cur.selected] : null };
  if ('selected' in p) {
    const v = p.selected;
    if (v === null) next.selected = null;
    else if (!Array.isArray(v)) fail('skillLibraries.selected 必须是技能库 id 数组或 null');
    else {
      const known = new Set(libs.map(l => l.id)); const out = [];
      for (const id of v) { if (typeof id !== 'string' || !known.has(id)) fail('未知技能库：' + String(id)); if (!out.includes(id)) out.push(id); }
      next.selected = out;
    }
  }
  return next;
}
function validatePermissionsPatch(cur, p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) fail('permissions 必须是对象');
  const base = cur && typeof cur === 'object' ? cur : defaultPermissions();
  const next = { tools: { ...(base.tools || {}) }, protectSensitiveFiles: base.protectSensitiveFiles !== false, blockedCommands: [...(base.blockedCommands || [])] };
  if ('tools' in p) {
    if (!p.tools || typeof p.tools !== 'object' || Array.isArray(p.tools)) fail('permissions.tools 必须是对象');
    for (const [name, policy] of Object.entries(p.tools)) {
      if (!/^[a-z0-9_]{1,80}$/i.test(name)) fail('工具名无效：' + name);
      if (!TOOL_POLICIES.includes(policy)) fail('工具权限策略只能是 inherit、allow、ask 或 deny');
      if (policy === 'inherit') delete next.tools[name]; else next.tools[name] = policy;
    }
  }
  if ('protectSensitiveFiles' in p) { if (typeof p.protectSensitiveFiles !== 'boolean') fail('protectSensitiveFiles 必须是布尔值'); next.protectSensitiveFiles = p.protectSensitiveFiles; }
  if ('blockedCommands' in p) {
    if (!Array.isArray(p.blockedCommands)) fail('blockedCommands 必须是正则表达式字符串数组');
    if (p.blockedCommands.length > 80) fail('高风险命令规则最多 80 条');
    const cleaned = []; for (const s of p.blockedCommands) { if (typeof s !== 'string' || !s.trim()) fail('每条命令规则必须是非空字符串'); if (s.length > 300) fail('命令规则过长，最多 300 字符'); cleaned.push(s.trim()); }
    const cc = compileBlockedRules(cleaned); if (cc.errors.length) fail('命令规则无效：' + cc.errors.slice(0, 3).join('；'));
    next.blockedCommands = cleaned;
  }
  return next;
}

function normalizeGithubBase(v) {
  if (v === '' || v == null) return 'https://api.github.com';
  let uu; try { uu = new URL(String(v).trim()); } catch { fail('GitHub API 地址不是合法 URL'); }
  const local = uu.hostname === '127.0.0.1' || uu.hostname === 'localhost';
  if (!(uu.protocol === 'https:' || (local && uu.protocol === 'http:'))) fail('GitHub API 地址必须是 https://api.github.com 或本机测试地址');
  const s = String(v).trim().replace(/\/+$/, ''); if (s.length > 300) fail('GitHub API 地址过长'); return s;
}

export function createHttpServer(runtime) {
  const { agent, settingsStore, sessionStore, workspaceStore, pluginManager, vault, bus, builtins, audit } = runtime;
  const webDir = path.join(runtime.appRoot, 'web');

  async function handleApi(req, res, u, pathname) {
    const method = (req.method || 'GET').toUpperCase();
    const sync = () => ({ at: nowISO() });

    if (pathname === '/api/health' && method === 'GET') return sendJson(res, 200, { ok: true, name: 'Axiom', version: APP_VERSION, now: nowISO() });

    if (pathname === '/api/bootstrap' && method === 'GET') {
      return sendJson(res, 200, {
        app: { name: 'Axiom', version: APP_VERSION, startedAt: runtime.startedAt, dataDir: runtime.dataDir, node: process.version, port: runtime.port || null },
        settings: publicSettings(runtime), sessions: agent.listSessions(), workspaces: workspaceStore.list(),
        plugins: pluginManager.list(), pluginSummary: pluginManager.summary(), skills: pluginManager.listSkills(),
        supervisors: pluginManager.listSupervisors(), supervisor: await runtime.supervisorHost.snapshot(),
        skillLibraryCatalog: pluginManager.listSkillLibraries(), collab: runtime.collab.snapshot(settingsStore.get()),
        contextCompression: runtime.contextCompression.status(),
        tools: agent.toolList(), vault: { stats: vault.stats(), entries: vault.list() },
        approvalModes: ['ask', 'auto', 'readonly'], ...sync()
      });
    }

    if (pathname === '/api/settings' && method === 'GET') return sendJson(res, 200, { settings: publicSettings(runtime) });
    if (pathname === '/api/settings' && method === 'PATCH') {
      // 串行化设置写入：contextCompression.setEnabled 会 await 子进程启动，不能让旧快照覆盖并发 PATCH。
      const prevPatch = runtime._settingsPatchQueue || Promise.resolve();
      let releasePatch;
      runtime._settingsPatchQueue = new Promise((resolve) => { releasePatch = resolve; });
      await prevPatch;
      try {
      const body = await readJsonBody(req); const s = structuredClone(settingsStore.get()); let proxyChanged = false; let compressionChanged = false;
      if ('defaultProviderId' in body) { if (typeof body.defaultProviderId !== 'string' || !settingsStore.getProvider(body.defaultProviderId)) fail('选择的默认供应商不存在'); s.defaultProviderId = body.defaultProviderId; }
      if ('approvalMode' in body) { if (!APPROVAL_MODES.has(body.approvalMode)) fail('审批模式只能是 ask、auto 或 readonly'); s.approvalMode = body.approvalMode; }
      if ('sandbox' in body) { if (typeof body.sandbox !== 'boolean') fail('sandbox 必须是布尔值'); s.sandbox = body.sandbox; }
      if ('theme' in body) { if (body.theme !== 'dark' && body.theme !== 'light') fail('主题只能是 dark 或 light'); s.theme = body.theme; }
      if ('uiFontScale' in body) { const v = Number(body.uiFontScale); if (!Number.isFinite(v) || v < 0.7 || v > 1.8) fail('界面字体缩放必须在 0.7–1.8 之间'); s.uiFontScale = Math.round(v * 100) / 100; }
      if ('preferRust' in body) { if (typeof body.preferRust !== 'boolean') fail('使用Rust程序必须是布尔值'); s.preferRust = body.preferRust; }
      if ('preferRattle' in body) { if (typeof body.preferRattle !== 'boolean') fail('使用Rattle语言必须是布尔值'); s.preferRattle = body.preferRattle; }
      if ('collab' in body) s.collab = validateCollabPatch(s.collab, body.collab, sessionStore);
      if ('skillLibraries' in body) s.skillLibraries = validateSkillLibrariesPatch(s.skillLibraries, body.skillLibraries, pluginManager.listSkillLibraries());
      if ('maxSteps' in body) { if (!Number.isInteger(body.maxSteps) || body.maxSteps < 0 || body.maxSteps > 1000) fail('maxSteps 必须是 0–1000 的整数（0 表示不限制）'); s.maxSteps = body.maxSteps; }
      if ('temperature' in body) { if (typeof body.temperature !== 'number' || !Number.isFinite(body.temperature) || body.temperature < 0 || body.temperature > 2) fail('temperature 必须在 0–2 之间'); s.temperature = body.temperature; }
      if (body.network && 'proxy' in body.network) {
        const p = String(body.network.proxy || '').trim();
        if (p) { let uu; try { uu = new URL(p); } catch { fail('代理地址不是合法 URL'); } if (uu.protocol !== 'http:' && uu.protocol !== 'https:') fail('代理只支持 http:// 或 https:// 地址'); if (p.length > 500) fail('代理地址过长'); }
        proxyChanged = p !== (s.network?.proxy || ''); s.network = { ...(s.network || {}), proxy: p };
      }
      if ('permissions' in body) s.permissions = validatePermissionsPatch(s.permissions, body.permissions);
      if ('localModels' in body) s.localModels = validateLocalModelsPatch(s.localModels || {}, body.localModels);
      if ('custom' in body) {
        const c = body.custom; if (!c || typeof c !== 'object' || Array.isArray(c)) fail('custom 必须是对象');
        if ('assistantName' in c) { const v = String(c.assistantName || '').trim(); if (!v || v.length > 40) fail('助手名称不能为空，最多 40 字符'); s.custom.assistantName = v; }
        if ('accent' in c) { if (!ACCENTS.has(c.accent)) fail('强调色只能是 cyan、violet、emerald、amber 或 rose'); s.custom.accent = c.accent; }
        if ('systemInstructions' in c) { const v = String(c.systemInstructions || ''); if (v.length > 6000) fail('附加系统指令最多 6000 字符'); s.custom.systemInstructions = v; }
        if ('quickPrompts' in c) {
          if (!Array.isArray(c.quickPrompts)) fail('quickPrompts 必须是字符串数组'); if (c.quickPrompts.length > 8) fail('快捷提示最多 8 条');
          const qs = c.quickPrompts.map(x => String(x ?? '').trim()); if (qs.some(x => !x || x.length > 200)) fail('每条快捷提示不能为空，最多 200 字'); if (new Set(qs).size !== qs.length) fail('快捷提示不能重复');
          s.custom.quickPrompts = qs;
        }
      }
      if ('github' in body) {
        const g = body.github; if (!g || typeof g !== 'object' || Array.isArray(g)) fail('github 必须是对象');
        if ('enabled' in g) { if (typeof g.enabled !== 'boolean') fail('github.enabled 必须是布尔值'); s.github.enabled = g.enabled; }
        if ('apiBaseUrl' in g) s.github.apiBaseUrl = normalizeGithubBase(g.apiBaseUrl);
      }
      if ('contextCompression' in body) {
        const cc = body.contextCompression;
        if (!cc || typeof cc !== 'object' || Array.isArray(cc)) fail('contextCompression 必须是对象');
        if ('enabled' in cc && typeof cc.enabled !== 'boolean') fail('contextCompression.enabled 必须是布尔值');
        if ('enabled' in cc) {
          const oldEnabled = settingsStore.get().contextCompression?.enabled === true;
          compressionChanged = cc.enabled !== oldEnabled || (cc.enabled === true && !runtime.contextCompression.running);
          s.contextCompression = { ...(s.contextCompression || {}), enabled: cc.enabled };
        }
      }
      if ('backups' in body) {
        const bk = body.backups;
        if (!bk || typeof bk !== 'object' || Array.isArray(bk)) fail('backups 必须是对象');
        const next = { autoEnabled: true, intervalHours: 24, keep: 10, ...(s.backups || {}) };
        if ('autoEnabled' in bk) { if (typeof bk.autoEnabled !== 'boolean') fail('自动备份开关必须是布尔值'); next.autoEnabled = bk.autoEnabled; }
        if ('intervalHours' in bk) { const v = Number(bk.intervalHours); if (!Number.isInteger(v) || v < 1 || v > 168) fail('自动备份间隔必须是 1–168 的整数小时'); next.intervalHours = v; }
        if ('keep' in bk) { const v = Number(bk.keep); if (!Number.isInteger(v) || v < 1 || v > 100) fail('备份保留份数必须是 1–100 的整数'); next.keep = v; }
        s.backups = next;
      }
      // 所有字段都校验通过后才提交，避免部分失败留下半更新的运行时设置。
      if (compressionChanged) {
        try { await runtime.contextCompression.setEnabled(s.contextCompression.enabled === true); }
        catch (e) {
          try { await runtime.contextCompression.setEnabled(settingsStore.get().contextCompression?.enabled === true); } catch {}
          fail('无法启动 billion-context 上下文压缩：' + (e?.message || e), 502, 'context_compression_start_failed');
        }
      }
      settingsStore.settings = s;
      settingsStore.save();
      if ('collab' in body) runtime.collab.prune(s);
      if (proxyChanged) applyProxyFromSettings(s);
      return sendJson(res, 200, { settings: publicSettings(runtime), restartRequired: proxyChanged, contextCompression: runtime.contextCompression.status() });
      } finally { releasePatch(); }
    }

    if (pathname === '/api/collab' && method === 'GET') {
      const s = settingsStore.get();
      return sendJson(res, 200, { collab: runtime.collab.snapshot(s), sessions: agent.listSessions() });
    }
    if (pathname === '/api/collab' && method === 'PATCH') {
      const body = await readJsonBody(req);
      const patch = body.collab && typeof body.collab === 'object' && !Array.isArray(body.collab) ? body.collab : body;
      const s = structuredClone(settingsStore.get());
      s.collab = validateCollabPatch(s.collab, patch, sessionStore);
      settingsStore.settings = s; settingsStore.save();
      runtime.collab.prune(s);
      return sendJson(res, 200, { ok: true, collab: runtime.collab.snapshot(s), settings: publicSettings(runtime), sessions: agent.listSessions() });
    }
    if (pathname === '/api/collab/clear-shared' && method === 'POST') {
      runtime.collab.clearShared();
      return sendJson(res, 200, { ok: true, collab: runtime.collab.snapshot(settingsStore.get()) });
    }

    if (pathname === '/api/local-models' && method === 'GET') {
      const cfg = settingsStore.get().localModels || {}; const info = await listOllamaModels(cfg.baseUrl);
      return sendJson(res, 200, { ...cfg, ...info });
    }
    if (pathname === '/api/local-models' && method === 'PATCH') {
      const body = await readJsonBody(req); const s = settingsStore.get();
      s.localModels = validateLocalModelsPatch(s.localModels || {}, body); settingsStore.save();
      const info = await listOllamaModels(s.localModels.baseUrl);
      return sendJson(res, 200, { ...s.localModels, ...info });
    }
    if (pathname === '/api/local-models/consult' && method === 'POST') {
      const body = await readJsonBody(req); const t = runtime.localTools.find(x => x.name === 'local_llm_consult');
      try { const result = await t.handler({ prompt: body.prompt, context: body.context || '' }); return sendJson(res, 200, { ok: true, result }); }
      catch (e) { fail(e?.message || '本地模型咨询失败', 400, 'local_llm_failed'); }
    }

    if (pathname === '/api/audit' && method === 'GET') return sendJson(res, 200, audit.list(Number(u.searchParams.get('limit')) || 100));
    if (pathname === '/api/audit' && method === 'DELETE') return sendJson(res, 200, audit.clear());
    if (pathname === '/api/permissions/defaults' && method === 'GET') return sendJson(res, 200, { permissions: defaultPermissions(), policies: TOOL_POLICIES });

    if (pathname === '/api/github/status' && method === 'GET') return sendJson(res, 200, { status: await getGithubStatus(settingsStore, vault) });
    if (pathname === '/api/github/key' && (method === 'PUT' || method === 'POST')) {
      const body = await readJsonBody(req); const value = typeof body.value === 'string' ? body.value.trim() : '';
      if (!value) fail('GitHub Token 不能为空'); if (value.length > 4096) fail('GitHub Token 过长'); if (/[\r\n]/.test(value)) fail('GitHub Token 不能包含换行符');
      const s = settingsStore.get(); let info;
      try { info = vault.setSecret(value, { id: s.github.keyRef || undefined, providerId: 'github', label: 'GitHub Token' }); }
      catch (e) { fail('密钥加密保存失败：' + (e?.message || e), 500, 'vault_error'); }
      s.github.keyRef = info.id; s.github.login = ''; settingsStore.save();
      return sendJson(res, 200, { ok: true, status: await getGithubStatus(settingsStore, vault) });
    }
    if (pathname === '/api/github/key' && method === 'DELETE') {
      const s = settingsStore.get(); if (s.github.keyRef) { vault.deleteSecret(s.github.keyRef); s.github.keyRef = null; s.github.login = ''; settingsStore.save(); }
      return sendJson(res, 200, { ok: true, status: await getGithubStatus(settingsStore, vault) });
    }
    if (pathname === '/api/github/repos' && method === 'GET') {
      const s = settingsStore.get(); const g = s.github || {};
      if (g.enabled === false) fail('GitHub 集成已停用', 400, 'github_disabled');
      if (!g.keyRef) fail('请先在设置中加密保存 GitHub Token', 400, 'missing_github_key');
      let token; try { token = vault.getSecret(g.keyRef); } catch (e) { fail('GitHub Token 无法解密，请重新保存', 400, 'github_key_unreadable'); }
      try {
        const limit = Math.max(1, Math.min(30, Math.trunc(Number(u.searchParams.get('limit')) || 12)));
        const r = await requestGitHub(s, token, '/user/repos', { query: { sort: 'updated', per_page: limit } });
        const items = (r.data || []).map(d => ({ fullName: d.full_name, htmlUrl: d.html_url, description: d.description, private: d.private, language: d.language, stars: d.stargazers_count, updatedAt: d.updated_at, defaultBranch: d.default_branch }));
        return sendJson(res, 200, { items, rateLimit: r.rateLimit });
      } catch (e) { fail(e?.message || 'GitHub 请求失败', (e?.status >= 400 && e?.status < 500) ? e.status : 502, e?.code || 'github_error'); }
    }

    if (pathname === '/api/providers' && method === 'POST') {
      const body = await readJsonBody(req); const s = settingsStore.get();
      const name = String(body.name || '').trim(); if (!name || name.length > 60) fail('供应商名称不能为空，最多 60 字符');
      const baseUrl = normalizeBaseUrl(body.baseUrl); const model = String(body.model || '').trim(); if (!model || model.length > 200) fail('模型名不能为空');
      const cw = body.contextWindow == null || body.contextWindow === '' ? 128000 : Number(body.contextWindow); if (!Number.isInteger(cw) || cw < 1024 || cw > 10000000) fail('上下文窗口必须是 1024–10000000 的整数');
      const protocol = body.protocol == null || body.protocol === '' ? 'openai' : String(body.protocol).trim().toLowerCase(); if (protocol !== 'openai' && protocol !== 'anthropic') fail('协议必须是 openai 或 anthropic');
      let slug = 'prov_' + String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24); if (slug === 'prov_') slug = 'prov_custom';
      let id = slug; for (let n = 2; s.providers.some(p => p.id === id); n++) id = slug + '_' + n;
      const p = { id, name, kind: 'openai-compatible', protocol, baseUrl, model, contextWindow: cw, keyRef: null, isPreset: false, note: String(body.note || '').slice(0, 300), createdAt: nowISO() };
      s.providers.push(p); settingsStore.save();
      return sendJson(res, 201, { provider: publicProvider(p), settings: publicSettings(runtime) });
    }

    let pm = pathname.match(/^\/api\/providers\/([^/]+)$/);
    if (pm && (method === 'PATCH' || method === 'DELETE')) {
      const p = settingsStore.getProvider(decodeURIComponent(pm[1])); if (!p) fail('供应商不存在', 404, 'not_found');
      if (method === 'DELETE') {
        if (p.isPreset) fail('内置供应商不可删除，可以改名或修改地址');
        if (settingsStore.get().defaultProviderId === p.id) fail('不能删除当前默认供应商，请先切换默认供应商');
        const inUse = sessionStore.list().some(s => s.providerId === p.id); if (inUse) fail('仍有会话在使用该供应商，不能删除');
        if (p.keyRef) vault.deleteSecret(p.keyRef);
        const s = settingsStore.get(); s.providers = s.providers.filter(x => x.id !== p.id); settingsStore.save();
        return sendJson(res, 200, { ok: true });
      }
      const body = await readJsonBody(req);
      const draft = structuredClone(p);
      if ('name' in body) { const v = String(body.name || '').trim(); if (!v || v.length > 60) fail('供应商名称不能为空'); draft.name = v; }
      if (draft.kind !== 'mock') {
        if ('baseUrl' in body) draft.baseUrl = normalizeBaseUrl(body.baseUrl);
        if ('model' in body) { const v = String(body.model || '').trim(); if (!v) fail('模型名不能为空'); draft.model = v; }
        if ('contextWindow' in body) { const v = Number(body.contextWindow); if (!Number.isInteger(v) || v < 1024 || v > 10000000) fail('上下文窗口必须是 1024–10000000 的整数'); draft.contextWindow = v; }
        if ('protocol' in body) { const v = String(body.protocol || '').trim().toLowerCase(); if (v !== 'openai' && v !== 'anthropic') fail('协议必须是 openai 或 anthropic'); draft.protocol = v; }
      } else if ('baseUrl' in body || 'model' in body) fail('演示模型不支持修改接口地址或模型名');
      if ('note' in body) draft.note = String(body.note || '').slice(0, 300);
      Object.assign(p, draft);
      settingsStore.save(); return sendJson(res, 200, { provider: publicProvider(p), settings: publicSettings(runtime) });
    }

    pm = pathname.match(/^\/api\/providers\/([^/]+)\/key$/);
    if (pm) {
      const p = settingsStore.getProvider(decodeURIComponent(pm[1])); if (!p) fail('供应商不存在', 404, 'not_found');
      if (method === 'PUT' || method === 'POST') {
        const body = await readJsonBody(req); const value = typeof body.value === 'string' ? body.value.trim() : '';
        if (!value) fail('API Key 不能为空'); if (value.length > 4096) fail('API Key 过长'); if (/[\r\n]/.test(value)) fail('API Key 不能包含换行符');
        try { const info = vault.setSecret(value, { id: p.keyRef || undefined, providerId: p.id, label: p.name }); p.keyRef = info.id; settingsStore.save(); }
        catch (e) { fail('密钥加密保存失败：' + (e?.message || e), 500, 'vault_error'); }
        return sendJson(res, 200, { ok: true, provider: publicProvider(p) });
      }
      if (method === 'DELETE') { if (p.keyRef) { vault.deleteSecret(p.keyRef); p.keyRef = null; settingsStore.save(); } return sendJson(res, 200, { ok: true, provider: publicProvider(p) }); }
    }

    pm = pathname.match(/^\/api\/providers\/([^/]+)\/balance$/);
    if (pm && method === 'GET') {
      const p = settingsStore.getProvider(decodeURIComponent(pm[1])); if (!p) fail('供应商不存在', 404, 'not_found');
      if (!supportsBalanceQuery(p)) fail('余额查询目前仅支持 DeepSeek 接口。', 400, 'balance_unsupported');
      if (!p.keyRef) fail('请先保存 DeepSeek API Key，再查询余额。', 400, 'missing_key');
      let apiKey; try { apiKey = vault.getSecret(p.keyRef); } catch (e) { fail('API Key 无法解密，请重新保存后再查询余额。', 400, 'key_unreadable'); }
      try { return sendJson(res, 200, await queryDeepSeekBalance({ provider: p, apiKey })); }
      catch (e) { if (e instanceof BalanceError) fail(e.message, e.httpStatus || 502, e.code || 'balance_error'); throw e; }
    }

    if (pathname === '/api/vault' && method === 'GET') return sendJson(res, 200, { stats: vault.stats(), entries: vault.list() });
    let mv = pathname.match(/^\/api\/vault\/([^/]+)$/);
    if (mv && method === 'DELETE') {
      const kid = decodeURIComponent(mv[1]); const e = vault.list().find(x => x.id === kid); if (!e) fail('密钥记录不存在', 404, 'not_found');
      if (settingsStore.get().providers.some(p => p.keyRef === kid) || settingsStore.get().github?.keyRef === kid) fail('该密钥正被供应商或 GitHub 引用，请先在对应设置中更换或删除 Key', 409, 'in_use');
      vault.deleteSecret(kid); return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/dsh/install' && method === 'POST') {
      const body = await readJsonBody(req); let result;
      try { result = await installDshBundle({ appRoot: runtime.appRoot, sourcePath: body.sourcePath, config: body.config || {} }); }
      catch (e) { fail(e?.message || 'DSH 插件导入失败', e?.status || 400, e?.code || 'dsh_compat_error'); }
      await pluginManager.loadAll();
      const loadErr = pluginManager.errors.find(x => x.pluginDir === path.basename(result.dir));
      if (loadErr) { await removeDshBundle({ appRoot: runtime.appRoot, pluginId: result.pluginId }).catch(() => {}); await pluginManager.loadAll(); await runtime.supervisorHost?.reload?.(); fail('DSH 插件加载失败：' + String(loadErr.error).split('\n')[0].slice(0, 500), 400, 'dsh_compat_load_failed'); }
      await runtime.supervisorHost?.reload?.();
      return sendJson(res, 201, { ok: true, ...result, plugins: pluginManager.list(), skills: pluginManager.listSkills(), tools: agent.toolList() });
    }
    if (pathname === '/api/dsh/remove' && method === 'POST') {
      const body = await readJsonBody(req);
      try { await removeDshBundle({ appRoot: runtime.appRoot, pluginId: body.pluginId }); }
      catch (e) { fail(e?.message || '移除 DSH 插件失败', e?.status || 400, e?.code || 'dsh_compat_error'); }
      await pluginManager.loadAll();
      await runtime.supervisorHost?.reload?.();
      return sendJson(res, 200, { ok: true, plugins: pluginManager.list(), skills: pluginManager.listSkills(), tools: agent.toolList() });
    }

    if (pathname === '/api/plugins' && method === 'GET') return sendJson(res, 200, { plugins: pluginManager.list(), summary: pluginManager.summary(), skills: pluginManager.listSkills(), tools: agent.toolList() });
    if (pathname === '/api/plugins/reload' && method === 'POST') { await pluginManager.loadAll(); await runtime.supervisorHost?.reload?.(); return sendJson(res, 200, { ok: true, plugins: pluginManager.list(), skills: pluginManager.listSkills(), tools: agent.toolList() }); }
    let mp = pathname.match(/^\/api\/plugins\/([^/]+)$/);
    if (mp && method === 'PATCH') {
      const id = decodeURIComponent(mp[1]); if (!pluginManager.list().some(p => p.id === id)) fail('插件不存在', 404, 'not_found');
      const body = await readJsonBody(req); if (typeof body.enabled !== 'boolean') fail('enabled 必须是布尔值');
      pluginManager.setEnabled(id, body.enabled);
      await runtime.supervisorHost?.reload?.();
      return sendJson(res, 200, { ok: true, enabled: body.enabled, plugins: pluginManager.list(), skills: pluginManager.listSkills(), tools: agent.toolList() });
    }
    let msk = pathname.match(/^\/api\/skills\/([^/]+)$/);
    if (msk && method === 'GET') { const name = decodeURIComponent(msk[1]); const skill = pluginManager.listSkills().find(s => s.name === name); const content = pluginManager.getSkillContent(name); if (!skill || !content) fail('技能不存在或已禁用', 404, 'not_found'); return sendJson(res, 200, { ...skill, content }); }

    if (pathname === '/api/tools' && method === 'GET') return sendJson(res, 200, { tools: agent.toolList() });
    let mcalc = pathname.match(/^\/api\/calculators\/([^/]+)\/run$/);
    if (mcalc && method === 'POST') {
      const name = decodeURIComponent(mcalc[1]); if (!/^(?:aero|phys|fluid|thermo)_/.test(name)) fail('只有 aero_*、phys_*、fluid_*、thermo_* 只读计算器可以从这里运行', 403, 'forbidden');
      const t = agent.getTool(name); if (!t) fail('计算器不存在或所在插件已禁用', 404, 'not_found');
      const body = await readJsonBody(req); const args = body.args;
      if (!args || typeof args !== 'object' || Array.isArray(args)) fail('args 必须是 JSON 对象');
      const errs = validateSchema(t.parameters, args); if (errs.length) fail('参数校验失败：' + errs.slice(0, 8).join('；'), 400, 'invalid_arguments');
      const t0 = Date.now(); let raw;
      try { raw = await t.handler(args, { appRoot: runtime.appRoot, workspacePath: workspaceStore.list()[0]?.path || '', plugins: pluginManager, sessionId: null, toolCallId: null }); }
      catch (e) { fail('计算失败：' + (e?.message || e), 400, 'calc_failed'); }
      return sendJson(res, 200, { ok: true, name, ms: Date.now() - t0, result: raw });
    }

    if (pathname === '/api/attachments/images' && method === 'POST') {
      const body = await readJsonBody(req, 16 * 1024 * 1024);
      let saved;
      try { saved = storeUploadedImage(runtime.dataDir, body.dataUrl); } catch (e) { fail(e?.message || '图片保存失败', 400, e?.code || 'invalid_image'); }
      return sendJson(res, 201, { ok: true, ...saved });
    }
    if (pathname === '/api/workspaces' && method === 'GET') return sendJson(res, 200, { workspaces: workspaceStore.list() });
    if (pathname === '/api/workspaces' && method === 'POST') {
      const body = await readJsonBody(req); const name = String(body.name || '').trim(); if (name.length > 60) fail('工作区名称过长');
      if (body.category != null && typeof body.category !== 'string') fail('工作区分类必须是文本');
      let w; try { w = workspaceStore.create({ name: name || '新工作区', dir: body.dir ? String(body.dir).trim() : null, category: body.category || '' }); } catch (e) { fail(e.message || '创建工作区失败'); }
      return sendJson(res, 201, { workspace: w, workspaces: workspaceStore.list() });
    }
    let mwp = pathname.match(/^\/api\/workspaces\/([^/]+)$/);
    if (mwp && method === 'PATCH') {
      const w0 = workspaceStore.get(decodeURIComponent(mwp[1])); if (!w0) fail('工作区不存在', 404, 'not_found');
      const body = await readJsonBody(req);
      if (!Object.prototype.hasOwnProperty.call(body, 'category')) fail('缺少要修改的工作区字段');
      if (body.category != null && typeof body.category !== 'string') fail('工作区分类必须是文本');
      const w = workspaceStore.update(w0.id, { category: body.category || '' });
      return sendJson(res, 200, { workspace: w, workspaces: workspaceStore.list() });
    }
    let mw = pathname.match(/^\/api\/workspaces\/([^/]+)\/(tree|file|raw)$/);
    if (mw && method === 'GET') {
      const w = workspaceStore.get(decodeURIComponent(mw[1])); if (!w) fail('工作区不存在', 404, 'not_found');
      const unrestricted = settingsStore.get().sandbox === false;
      const ctx = { workspacePath: w.path, appRoot: runtime.appRoot, plugins: pluginManager, sandbox: !unrestricted };
      if (mw[2] === 'raw') {
        const rel = u.searchParams.get('path') || '';
        if (!rel || rel.includes('\0')) fail('图片路径不能为空');
        if (!unrestricted && (path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel))) fail('图片路径必须是工作区相对路径');
        const want = path.resolve(w.path, rel);
        if (!unrestricted && !want.startsWith(path.resolve(w.path) + path.sep)) fail('路径越出工作区', 403, 'forbidden');
        let real; try { real = fs.realpathSync(want); } catch { fail('图片不存在', 404, 'not_found'); }
        if (!unrestricted) { const rootReal = fs.realpathSync(w.path); if (!real.startsWith(rootReal + path.sep)) fail('路径越出工作区', 403, 'forbidden'); }
        const ext = path.extname(real).toLowerCase(); const im = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }[ext];
        if (!im) fail('只支持预览 PNG 或 JPEG 图片', 400);
        const st = fs.statSync(real); if (!st.isFile()) fail('图片不存在', 404, 'not_found'); if (st.size > 25 * 1024 * 1024) fail('图片超过 25 MB，无法在页面预览', 413);
        const buf = fs.readFileSync(real);
        res.writeHead(200, { 'Content-Type': im, 'Content-Length': buf.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
        res.end(buf); return;
      }
      if (mw[2] === 'tree') {
        const t = builtins.find(x => x.name === 'list_directory');
        let text;
        try { text = await t.handler({ path: u.searchParams.get('path') || '.', depth: Math.max(1, Math.min(4, Number(u.searchParams.get('depth')) || 2)) }, ctx); }
        catch (e) { fail(e?.status ? e.message : ('读取目录失败：' + (e?.message || e)), Number.isInteger(e?.status) ? e.status : 400, e?.code || 'workspace_error'); }
        return sendJson(res, 200, { workspaceId: w.id, text });
      }
      const t = builtins.find(x => x.name === 'read_file');
      let text;
      try { text = await t.handler({ path: u.searchParams.get('path') || '', startLine: Math.max(1, Number(u.searchParams.get('startLine')) || 1), maxLines: Math.max(1, Math.min(500, Number(u.searchParams.get('maxLines')) || 160)) }, ctx); }
      catch (e) { fail(e?.status ? e.message : ('读取文件失败：' + (e?.message || e)), Number.isInteger(e?.status) ? e.status : 400, e?.code || 'workspace_error'); }
      return sendJson(res, 200, { workspaceId: w.id, path: u.searchParams.get('path') || '', text });
    }

    if (pathname === '/api/open' && method === 'POST') {
      const body = await readJsonBody(req);
      const appName = String(body.app || 'vscode').toLowerCase();
      const w = workspaceStore.get(String(body.workspaceId || '')) || workspaceStore.list()[0];
      if (!w) fail('工作区不存在', 404, 'not_found');
      const rel = String(body.path || '').trim();
      if (!rel || rel.includes('\0')) fail('path 不能为空');
      const target = path.resolve(w.path, rel);
      if (settingsStore.get().sandbox !== false) {
        let real; try { real = fs.realpathSync(target); } catch { fail('路径不存在: ' + rel, 404, 'not_found'); }
        const rootReal = fs.realpathSync(w.path);
        if (!(real === rootReal || real.startsWith(rootReal + path.sep))) fail('路径越出工作区', 403, 'forbidden');
      }
      let stat = null; try { stat = fs.statSync(target); } catch {}
      if (!stat) fail('路径不存在: ' + rel, 404, 'not_found');
      if (appName === 'openmd' && !stat.isFile()) fail('OpenMD 只能打开文件');
      if (appName === 'photo' && !stat.isFile()) fail('照片查看器只能打开图片文件');
      const r = await openWithApp(appName, target);
      return sendJson(res, 200, { ok: true, app: appName, path: rel, exe: r.exe });
    }

    if (pathname === '/api/sessions' && method === 'GET') return sendJson(res, 200, { sessions: agent.listSessions() });
    if (pathname === '/api/sessions' && method === 'POST') {
      const body = await readJsonBody(req); const s = settingsStore.get();
      const wid = body.workspaceId || workspaceStore.list()[0]?.id; if (!workspaceStore.get(wid)) fail('工作区不存在');
      const pid = body.providerId || s.defaultProviderId; if (!settingsStore.getProvider(pid)) fail('模型供应商不存在');
      const mode = body.approvalMode == null ? null : body.approvalMode; if (mode !== null && !APPROVAL_MODES.has(mode)) fail('审批模式无效');
      const title = String(body.title || '').trim().slice(0, 120) || '新任务';
      const session = sessionStore.create({ title, workspaceId: wid, providerId: pid }); session.approvalMode = mode; sessionStore.save(session);
      return sendJson(res, 201, { session: agent.publicSession(session) });
    }
    let mses = pathname.match(/^\/api\/sessions\/([^/]+)$/);
    if (mses && ['GET', 'PATCH', 'DELETE'].includes(method)) {
      const id = decodeURIComponent(mses[1]); const session = sessionStore.get(id); if (!session) fail('会话不存在', 404, 'not_found');
      if (method === 'GET') return sendJson(res, 200, { session: agent.publicSession(session) });
      if (method === 'DELETE') {
        if (agent.busy.has(id)) fail('会话正在运行，请先停止再删除', 409, 'busy');
        const cs = settingsStore.get();
        if (Array.isArray(cs.collab?.sessionIds) && cs.collab.sessionIds.includes(id)) {
          const ns = structuredClone(cs); ns.collab.sessionIds = ns.collab.sessionIds.filter(x => x !== id);
          settingsStore.settings = ns; settingsStore.save(); runtime.collab.removeSession(id); runtime.collab.prune(ns);
        } else runtime.collab.removeSession(id);
        sessionStore.delete(id); try { runtime.snapshots?.deleteBySession?.(id); } catch {} bus.close(id); return sendJson(res, 200, { ok: true });
      }
      if (agent.busy.has(id)) fail('会话正在运行，暂不能修改', 409, 'busy');
      const body = await readJsonBody(req);
      if ('title' in body) { const v = String(body.title || '').trim(); if (!v || v.length > 120) fail('标题不能为空且最多 120 字符'); session.title = v; }
      if ('workspaceId' in body) { if (session.pendingApproval) fail('有待审批的工具调用时不能切换工作区', 409, 'approval_pending'); if (session.pendingQuestion) fail('有等待用户回答的提问时不能切换工作区', 409, 'question_pending'); if (!workspaceStore.get(body.workspaceId)) fail('工作区不存在'); session.workspaceId = body.workspaceId; }
      if ('providerId' in body) { if (session.pendingApproval) fail('有待审批的工具调用时不能切换供应商', 409, 'approval_pending'); if (session.pendingQuestion) fail('有等待用户回答的提问时不能切换供应商', 409, 'question_pending'); if (!settingsStore.getProvider(body.providerId)) fail('模型供应商不存在'); session.providerId = body.providerId; }
      if ('approvalMode' in body) { const v = body.approvalMode; if (v !== null && !APPROVAL_MODES.has(v)) fail('审批模式无效'); session.approvalMode = v; }
      if ('goal' in body) {
        if (body.goal === null) session.goal = null;
        else if (typeof body.goal === 'string') { const g = body.goal.trim(); if (g.length > 2000) fail('长期目标最多 2000 个字符'); session.goal = g || null; }
        else fail('长期目标必须是字符串或 null');
      }
      if ('planMode' in body) {
        if (typeof body.planMode !== 'boolean') fail('计划模式必须是布尔值');
        if (session.pendingApproval || session.pendingQuestion) fail('等待审批或回答时不能切换计划模式', 409, 'pending');
        session.planMode = body.planMode;
      }
      sessionStore.save(session); agent._emitSession(id); return sendJson(res, 200, { session: agent.publicSession(session) });
    }

    let mm = pathname.match(/^\/api\/sessions\/([^/]+)\/messages$/);
    if (mm && method === 'POST') {
      const id = decodeURIComponent(mm[1]); const body = await readJsonBody(req); const result = agent.startTurn(id, typeof body.content === 'string' ? body.content : '', body.attachments);
      return sendJson(res, 202, { ok: true, userMessage: result.userMessage, session: result.session });
    }
    mm = pathname.match(/^\/api\/sessions\/([^/]+)\/approval$/);
    if (mm && method === 'POST') {
      const id = decodeURIComponent(mm[1]); const body = await readJsonBody(req); const result = await agent.respondApproval(id, body.approvalId, body);
      return sendJson(res, 200, { ok: true, session: result.session || agent.publicSession(id) });
    }
    mm = pathname.match(/^\/api\/sessions\/([^/]+)\/question$/);
    if (mm && method === 'POST') {
      const id = decodeURIComponent(mm[1]); const body = await readJsonBody(req); const result = await agent.answerQuestion(id, body.questionId, body);
      return sendJson(res, 200, { ok: true, session: result.session || agent.publicSession(id) });
    }
    mm = pathname.match(/^\/api\/sessions\/([^/]+)\/cancel$/);
    if (mm && method === 'POST') return sendJson(res, 200, { ok: true, cancelled: agent.cancel(decodeURIComponent(mm[1])) });
    mm = pathname.match(/^\/api\/sessions\/([^/]+)\/events$/);
    if (mm && method === 'GET') {
      const id = decodeURIComponent(mm[1]); if (!sessionStore.get(id)) fail('会话不存在', 404, 'not_found');
      bus.subscribe(id, res);
      res.write('event: session\ndata: ' + JSON.stringify({ session: agent.publicSession(id) }) + '\n\n');
      return; // SSE 连接保持打开，直到客户端断开
    }

    if (pathname === '/api/snapshots' && method === 'GET') {
      const sid = u.searchParams.get('sessionId') || null; let limit = 100; if (u.searchParams.has('limit')) { limit = Number(u.searchParams.get('limit')); if (!Number.isInteger(limit) || limit < 1 || limit > 200) fail('limit 必须是 1–200 的整数'); }
      return sendJson(res, 200, { snapshots: runtime.snapshots.list({ sessionId: sid, limit }), total: runtime.snapshots.count() });
    }
    if (pathname === '/api/snapshots' && method === 'DELETE') {
      const sid = u.searchParams.get('sessionId') || ''; if (!sid) fail('缺少 sessionId');
      const removed = runtime.snapshots.deleteBySession(sid); return sendJson(res, 200, { ok: true, removed });
    }
    let msnone = pathname.match(/^\/api\/snapshots\/([^/]+)$/);
    if (msnone && method === 'DELETE') {
      const sid = decodeURIComponent(msnone[1]); if (!runtime.snapshots.remove(sid)) fail('快照不存在或已被清理', 404, 'not_found');
      return sendJson(res, 200, { ok: true });
    }
    let msndiff = pathname.match(/^\/api\/snapshots\/([^/]+)\/diff$/);
    if (msndiff && method === 'GET') {
      const sid = decodeURIComponent(msndiff[1]); if (!runtime.snapshots.get(sid)) fail('快照不存在或已被清理', 404, 'not_found');
      return sendJson(res, 200, runtime.snapshots.diff(sid));
    }
    let msn = pathname.match(/^\/api\/snapshots\/([^/]+)\/restore$/);
    if (msn && method === 'POST') {
      const sid = decodeURIComponent(msn[1]); const snap = runtime.snapshots.get(sid); if (!snap) fail('快照不存在或已被清理', 404, 'not_found');
      const busyInWorkspace = snap.workspaceId ? [...agent.busy].some((bsid) => { const bs = sessionStore.get(bsid); return bs && bs.workspaceId === snap.workspaceId; }) : false;
      if ((snap.sessionId && agent.busy.has(snap.sessionId)) || busyInWorkspace) fail('同一工作区还有会话正在运行，等这些会话结束后再恢复文件。', 409, 'busy');
      const result = runtime.snapshots.restore(sid); if (snap.sessionId) { try { agent._emitSession(snap.sessionId); } catch {} }
      return sendJson(res, 200, { ok: true, ...result });
    }

    // 工程证据报告：只读会话记录生成，不调用模型。
    let mev = pathname.match(/^\/api\/sessions\/([^/]+)\/evidence$/);
    if (mev && method === 'GET') {
      const sid = decodeURIComponent(mev[1]); const session = sessionStore.get(sid); if (!session) fail('会话不存在', 404, 'not_found');
      let turns = 6; if (u.searchParams.has('turns')) { turns = Number(u.searchParams.get('turns')); if (!Number.isInteger(turns) || turns < 1 || turns > 50) fail('turns 必须是 1–50 的整数'); }
      const ws = workspaceStore.get(session.workspaceId) || null; const prov = settingsStore.getProvider(session.providerId) || null;
      const report = buildEvidenceReport({ session, workspace: ws, provider: prov, appVersion: APP_VERSION, generatedAt: nowISO(), lastTurns: turns }); report.markdown = vault.redact(report.markdown);
      return sendJson(res, 200, { report, reviewPrompt: REVIEW_PROMPT });
    }
    if (mev && method === 'POST') {
      const sid = decodeURIComponent(mev[1]); const session = sessionStore.get(sid); if (!session) fail('会话不存在', 404, 'not_found');
      const body = await readJsonBody(req); let turns = body.turns === undefined ? 6 : Number(body.turns); if (!Number.isInteger(turns) || turns < 1 || turns > 50) fail('turns 必须是 1–50 的整数');
      if (body.save !== true) fail('只支持将报告保存到当前工作区（save:true）');
      const ws = workspaceStore.get(session.workspaceId); if (!ws?.path) fail('会话未绑定工作区，无法保存报告', 400, 'no_workspace');
      const ts = nowISO(); const prov = settingsStore.getProvider(session.providerId) || null; const report = buildEvidenceReport({ session, workspace: ws, provider: prov, appVersion: APP_VERSION, generatedAt: ts, lastTurns: turns }); report.markdown = vault.redact(report.markdown);
      const safe = String(session.id).replace(/[^a-zA-Z0-9._-]/g, '_'); const stamp = ts.replace(/[^0-9]/g, '').slice(0, 14); const filename = 'axiom-evidence-' + safe + '-' + stamp + '.md';
      const dir = path.join(ws.path, 'reports', 'evidence'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, filename), report.markdown, 'utf8');
      return sendJson(res, 200, { ok: true, path: 'reports/evidence/' + filename, bytes: Buffer.byteLength(report.markdown, 'utf8'), stats: report.stats });
    }

    if (pathname === '/api/search' && method === 'GET') {
      const q = u.searchParams.get('q') || ''; const scope = u.searchParams.get('scope') || 'all'; let limit = 20; if (u.searchParams.has('limit')) { limit = Number(u.searchParams.get('limit')); if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail('limit 必须是 1–100 的整数'); }
      return sendJson(res, 200, searchAxiom(runtime, { query: q, scope, limit }));
    }
    if (pathname === '/api/selfcheck' && method === 'GET') return sendJson(res, 200, runSelfCheck(runtime));
    if (pathname === '/api/backups' && method === 'GET') return sendJson(res, 200, { backups: listBackups(runtime) });
    if (pathname === '/api/backups' && method === 'POST') return sendJson(res, 200, createBackup(runtime));
    if (pathname === '/api/backups/verify' && method === 'POST') { const body = await readJsonBody(req); try { return sendJson(res, 200, verifyBackup(runtime, body.name)); } catch (e) { fail(e?.message || String(e), Number.isInteger(e?.status) ? e.status : 400, e?.code || 'backup_invalid'); } }
    if (pathname === '/api/backups/restore' && method === 'POST') { const body = await readJsonBody(req); try { return sendJson(res, 200, await restoreBackup(runtime, body.name)); } catch (e) { fail(e?.message || String(e), Number.isInteger(e?.status) ? e.status : 400, e?.code || 'backup_invalid'); } }
    if (pathname === '/api/backups/auto' && method === 'POST') return sendJson(res, 200, runAutoBackup(runtime, { force: true }));

    if (pathname === '/api/supervisor' && method === 'GET') return sendJson(res, 200, await runtime.supervisorHost.snapshot());
    if (pathname === '/api/supervisor/tick' && method === 'POST') return sendJson(res, 200, await runtime.supervisorHost.tickAll(true));
    if (pathname === '/api/supervisor/command' && method === 'POST') {
      const body = await readJsonBody(req); const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!id) fail('缺少监督器 id');
      try { return sendJson(res, 200, await runtime.supervisorHost.command(id, body)); }
      catch (e) { fail(e?.message || String(e), Number.isInteger(e?.status) ? e.status : 400, e?.code || 'supervisor_error'); }
    }

    if (pathname === '/api/feedback' && method === 'POST') {
      const body = await readJsonBody(req);
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text) fail('反馈内容不能为空');
      if (text.length > 4000) fail('反馈内容最多 4000 个字符');
      const sid = typeof body.sessionId === 'string' && body.sessionId.trim() ? body.sessionId.trim() : null;
      const s = sid ? sessionStore.get(sid) : null;
      const entry = { id: uid('fb'), createdAt: nowISO(), text, sessionId: s?.id || null, sessionTitle: s?.title || '', messageCount: Array.isArray(s?.messages) ? s.messages.length : 0, appVersion: APP_VERSION };
      fs.mkdirSync(runtime.dataDir, { recursive: true });
      fs.appendFileSync(path.join(runtime.dataDir, 'feedback.jsonl'), JSON.stringify(entry) + '\n', 'utf8');
      return sendJson(res, 201, { ok: true, feedback: { id: entry.id, createdAt: entry.createdAt } });
    }

    return sendJson(res, 404, { error: '接口不存在', code: 'not_found' });
  }

  function serveStatic(req, res, pathname) {
    const method = (req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: '不支持的请求方法' });
    let rel = pathname; if (rel === '/') rel = '/index.html';
    let decoded; try { decoded = decodeURIComponent(rel); } catch { sendJson(res, 400, { error: '路径编码无效' }); return; }
    if (decoded.includes('\0')) { sendJson(res, 400, { error: '路径无效' }); return; }
    const file = path.resolve(webDir, '.' + decoded);
    if (!(file === webDir || file.startsWith(webDir + path.sep))) { sendJson(res, 403, { error: '禁止访问' }); return; }
    let stat; try { stat = fs.statSync(file); } catch { stat = null; }
    if (!stat || !stat.isFile()) { sendJson(res, 404, { error: '页面不存在' }); return; }
    const ext = path.extname(file).toLowerCase(); const mime = MIME[ext] || 'application/octet-stream';
    const buf = fs.readFileSync(file);
    const headers = { 'Content-Type': mime, 'Content-Length': buf.length, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
    if (ext === '.html') headers['Content-Security-Policy'] = "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
    res.writeHead(200, headers); res.end(method === 'HEAD' ? undefined : buf);
  }

  const server = http.createServer((req, res) => {
    (async () => {
      let u; try { u = new URL(req.url || '/', 'http://127.0.0.1'); } catch { return sendJson(res, 400, { error: 'URL 无效' }); }
      if (u.pathname.startsWith('/api/')) {
        const host = String(req.headers.host || '');
        if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host)) return sendJson(res, 403, { error: '只接受来自本机回环地址的 API 请求', code: 'local_only' });
        const origin = req.headers.origin;
        if (origin) { let oh = ''; try { oh = new URL(origin).host.toLowerCase(); } catch {} if (oh !== host.toLowerCase()) return sendJson(res, 403, { error: '跨源请求被拒绝（Origin 与本地服务不一致）', code: 'cross_origin_denied' }); }
        return await handleApi(req, res, u, u.pathname);
      }
      return serveStatic(req, res, u.pathname);
    })().catch(e => {
      const status = Number.isInteger(e?.status) ? e.status : 500;
      if (status >= 500) console.error('[Axiom API]', e?.stack || e);
      if (res.headersSent) { try { res.end(); } catch {} return; }
      sendJson(res, status, { error: e?.message || '内部错误', code: e?.code || 'error' });
    });
  });
  server.requestTimeout = 0;
  server.headersTimeout = 60000;
  return server;
}
