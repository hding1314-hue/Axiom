// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveToolPath } from '../../server/tools.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(HERE, '..', '..');
const REA_SCRIPT = path.join(APP_ROOT, 'tools', 'rea', 'node_modules', 'rea-agents', 'scripts', 'rea.mjs');
const REA_PKG = path.join(APP_ROOT, 'tools', 'rea', 'node_modules', 'rea-agents', 'package.json');
const AEGIS_EXE = path.join(APP_ROOT, 'tools', 'rea-aegis', '.venv', 'Scripts', 'rea-aegis.exe');
const STATE_BASE = path.join(APP_ROOT, '.runtime', 'rea-state');
const MAX_OUT = 16 * 1024 * 1024;

function reaVersion() { try { return JSON.parse(fs.readFileSync(REA_PKG, 'utf8')).version || 'unknown'; } catch { return 'unknown'; } }
function nodeExecutable() {
  const candidates = [process.env.AXIOM_REA_NODE, process.env.AXIOM_NODE_PATH, 'C:\\Program Files\\nodejs\\node.exe'];
  for (const p of candidates) if (p && fs.existsSync(p)) return p;
  if (!process.versions.electron) return process.execPath;
  throw new Error('找不到系统 Node.js 可执行文件；可用 AXIOM_REA_NODE 指定。');
}
function stateEnv() {
  const sub = { XDG_CONFIG_HOME: 'config', XDG_CACHE_HOME: 'cache', XDG_STATE_HOME: 'state', XDG_DATA_HOME: 'data' };
  const env = { ...process.env };
  for (const [k, name] of Object.entries(sub)) { const dir = path.join(STATE_BASE, name); fs.mkdirSync(dir, { recursive: true }); env[k] = dir; }
  return env;
}
function stopTree(child) {
  try { if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); else child.kill('SIGKILL'); } catch {}
  try { child.kill(); } catch {}
}
function runCapture(exe, args, { cwd = APP_ROOT, env = process.env, timeoutMs = 90000, signal = null } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try { child = spawn(exe, args, { cwd, env, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return reject(new Error('无法启动 REA 工具链：' + (e?.message || e))); }
    let out = '', err = '', done = false, timer = null;
    const finish = (fn, value) => { if (done) return; done = true; if (timer) clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); fn(value); };
    const onAbort = () => { stopTree(child); finish(reject, new Error('REA 调用已取消。')); };
    if (signal?.aborted) { onAbort(); return; }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => { stopTree(child); finish(reject, new Error('REA 调用超时（' + Math.round(timeoutMs / 1000) + ' 秒）。')); }, timeoutMs);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => { out += d; if (out.length > MAX_OUT) { stopTree(child); finish(reject, new Error('REA 输出过大，已停止。')); } });
    child.stderr.on('data', d => { err += d; if (err.length > 262144) err = err.slice(-262144); });
    child.on('error', e => finish(reject, new Error('无法启动 REA 工具：' + (e?.message || e))));
    child.on('close', (code) => finish(resolve, { code, stdout: out, stderr: err }));
  });
}
function parseJson(s) { try { return JSON.parse(String(s || '').replace(/^\uFEFF/, '').trim()); } catch { return null; } }
function resolveTarget(args, ctx) {
  const p = args && typeof args.path === 'string' ? args.path.trim() : '';
  if (!p) throw new Error('path 必填：要分析的本地文件或目录路径');
  const abs = resolveToolPath(ctx?.workspacePath || APP_ROOT, p, ctx);
  if (!fs.existsSync(abs)) throw new Error('无法访问目标：' + abs);
  return abs;
}
function reaErrorText(r, parsed) {
  if (parsed) {
    const bits = [parsed.message, parsed.error, parsed.code ? '(' + parsed.code + ')' : ''].filter(Boolean).join(' ');
    let rem = parsed.remediation; if (rem && typeof rem === 'object') rem = rem.action || JSON.stringify(rem);
    return ('REA 分析失败：' + (bits || '未知错误') + (rem ? ' 建议：' + String(rem).slice(0, 900) : '')).trim();
  }
  return 'REA 分析失败（exit ' + r.code + '）：' + String(r.stderr || r.stdout || '').trim().slice(0, 1000);
}
function summarizeCapabilities(j) {
  const arr = Array.isArray(j?.capabilities) ? j.capabilities : [];
  const providers = arr.map(p => {
    const ops = [], unavailable = [];
    for (const g of (p.groups || [])) {
      for (const op of (g.operations || [])) { (g.available === true ? ops : unavailable).push(op); }
      if (g.available !== true && g.reason && unavailable.length) unavailable.push('原因: ' + String(g.reason).slice(0, 180));
    }
    return { id: p.provider?.id, name: p.provider?.name, version: p.provider?.version ?? null, availableOperations: [...new Set(ops)], unavailableOperations: [...new Set(unavailable)].slice(0, 36) };
  });
  const candidates = (j?.analysis_provider_candidates || []).map(c => ({ id: c.provider?.id, name: c.provider?.name, status: c.availability?.status, code: c.availability?.code || null, reason: c.availability?.reason ? String(c.availability.reason).slice(0, 320) : null }));
  return { providers, candidates };
}

export default function register(api) {
  api.registerTool({
    name: 'rea_status', title: 'REA 状态与能力', category: 'REA 逆向', risk: 'read',
    description: '查看官方 REA（rea-agents）版本、内置 provider 可用操作与扩展 provider 候选状态（例如 Ghidra/Hopper/IDA），以及 rea-aegis 是否已安装。不分析文件、不联网、不调用模型。',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    async handler(_args, ctx = {}) {
      if (!fs.existsSync(REA_SCRIPT)) throw new Error('REA 脚本缺失：' + REA_SCRIPT);
      let capabilities = null, capabilitiesError = null;
      try {
        const r = await runCapture(nodeExecutable(), [REA_SCRIPT, 'capabilities', '--json'], { cwd: ctx.workspacePath || APP_ROOT, env: stateEnv(), timeoutMs: 30000, signal: ctx.signal || null });
        const parsed = parseJson(r.stdout);
        if (r.code === 0 && parsed) capabilities = summarizeCapabilities(parsed); else capabilitiesError = reaErrorText(r, parsed);
      } catch (e) { capabilitiesError = String(e?.message || e); }
      return { ok: true, engine: 'REA', version: reaVersion(), node: nodeExecutable(), capabilities, capabilitiesError, aegis: { installed: fs.existsSync(AEGIS_EXE), version: '0.1.1', executable: AEGIS_EXE.replace(/\\/g, '/') }, note: 'REA 默认主要使用内置静态 inspect_* 操作；深层反编译 provider 是否可用以 capabilities/candidates 为准。' };
    }
  });
  api.registerTool({
    name: 'rea_inspect_artifact', title: 'REA 本体 · inspect-artifact', category: 'REA 逆向', risk: 'read',
    description: 'REA 本体的官方 inspect-artifact（read-only，--json --no-retain，不写证据包、不执行目标）。用于 REA-rust 快速分诊不够或 fallbackRequired 时的深度静态检查。返回 REA 原始结构化结果（evidence_id、normalized_result、limitations 等）。只能作为有界静态假设，不是完整逆向或行为证明。',
    parameters: { type: 'object', additionalProperties: false, required: ['path'], properties: { path: { type: 'string', description: '目标文件或目录。默认不限于工作区；工作区沙箱开启时只允许工作区内相对路径。' } } },
    async handler(args, ctx = {}) {
      if (!fs.existsSync(REA_SCRIPT)) throw new Error('REA 脚本缺失：' + REA_SCRIPT);
      const abs = resolveTarget(args, ctx);
      const r = await runCapture(nodeExecutable(), [REA_SCRIPT, 'inspect-artifact', abs, '--json', '--no-retain'], { cwd: ctx.workspacePath || APP_ROOT, env: stateEnv(), timeoutMs: 120000, signal: ctx.signal || null });
      const parsed = parseJson(r.stdout);
      if (r.code !== 0 || !parsed || parsed.error) throw new Error(reaErrorText(r, parsed));
      return { ok: true, engine: 'REA', version: reaVersion(), operation: 'inspect-artifact', path: abs, evidenceId: parsed.evidence_id || parsed.evidenceId || null, result: parsed };
    }
  });
  api.registerTool({
    name: 'rea_aegis_audit', title: 'REA-aegis · 暴露面审计', category: 'REA 逆向', risk: 'read',
    description: '用已安装的 rea-aegis 0.1.1 对本地文件、目录、ZIP/ASAR 做只读暴露面审计（audit --format json）。返回 findings/coverage 等，辅助判断发布件可能暴露什么；不会执行加固/加密，也不等于安全认证。',
    parameters: { type: 'object', additionalProperties: false, required: ['path'], properties: { path: { type: 'string', description: '要审计的文件或目录。默认不限于工作区；工作区沙箱开启时只允许工作区内相对路径。' } } },
    async handler(args, ctx = {}) {
      if (!fs.existsSync(AEGIS_EXE)) throw new Error('rea-aegis 未安装：' + AEGIS_EXE);
      const abs = resolveTarget(args, ctx);
      const r = await runCapture(AEGIS_EXE, ['audit', abs, '--format', 'json'], { cwd: ctx.workspacePath || APP_ROOT, env: process.env, timeoutMs: 120000, signal: ctx.signal || null });
      const parsed = parseJson(r.stdout);
      if (r.code !== 0 || !parsed) throw new Error('rea-aegis audit 失败（exit ' + r.code + '）：' + String(r.stderr || r.stdout || '').trim().slice(0, 1000));
      return { ok: true, engine: 'rea-aegis', version: parsed.tool?.version || '0.1.1', operation: 'audit', path: abs, result: parsed };
    }
  });
}
