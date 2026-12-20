// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// EasyEDA Pro CLI bridge for Axiom. No network, no persistent side effects except CLI calls.
// The CLI is an official desktop feature of JLCEDA/EasyEDA Pro 4.1.70+ (command: lceda-pro).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const CLI_ENV_NAMES = ['AXIOM_EASYEDA_PRO_PATH', 'EASYEDA_PRO_PATH'];

function isFile(p) {
  try { return !!p && fs.statSync(p).isFile(); } catch { return false; }
}

function cleanEnvPath(v) {
  return String(v || '').trim().replace(/^"|"$/g, '');
}

// Returns a frozen description of the CLI we would use. It never starts the app.
export function locateEasyedaCli(env = process.env) {
  const candidates = [];
  const seen = new Set();
  const add = (file, source) => {
    const p = cleanEnvPath(file);
    if (!p) return;
    const key = p.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ file: p, source });
  };

  const configured = CLI_ENV_NAMES.filter(k => cleanEnvPath(env[k]));
  for (const k of configured) add(env[k], k);
  // An explicit path is authoritative (useful for tests and portable installs).
  if (!configured.length) {
    const pathVar = env.PATH || env.Path || '';
    for (const dir of pathVar.split(path.delimiter)) {
      if (!dir) continue;
      add(path.join(dir, 'lceda-pro.exe'), 'PATH');
      if (process.platform !== 'win32') add(path.join(dir, 'lceda-pro'), 'PATH');
    }
    const pf = env.ProgramFiles || (process.platform === 'win32' ? 'C:\\Program Files' : '');
    const pf86 = env['ProgramFiles(x86)'] || (process.platform === 'win32' ? 'C:\\Program Files (x86)' : '');
    if (pf) add(path.join(pf, 'lceda-pro', 'lceda-pro.exe'), 'default install path');
    if (pf86) add(path.join(pf86, 'lceda-pro', 'lceda-pro.exe'), 'default install path (x86)');
    if (env.LOCALAPPDATA) add(path.join(env.LOCALAPPDATA, 'Programs', 'lceda-pro', 'lceda-pro.exe'), 'per-user install path');
    if (env.USERPROFILE) add(path.join(env.USERPROFILE, 'AppData', 'Local', 'Programs', 'lceda-pro', 'lceda-pro.exe'), 'per-user install path');
  }

  const hit = candidates.find(c => isFile(c.file));
  const base = {
    candidates: candidates.map(c => c.file),
    searched: candidates.map(c => ({ file: c.file, source: c.source }))
  };
  if (hit) {
    return { ...base, found: true, executable: hit.file, source: hit.source,
      nodeScript: /\.(?:mjs|cjs|js)$/i.test(hit.file) };
  }
  return { ...base, found: false, executable: null, source: null, nodeScript: false,
    message: configured.length
      ? '已设置 EasyEDA CLI 路径（' + configured.join(', ') + '），但文件不存在或不可读。请指向 lceda-pro.exe（或修正环境变量）。'
      : '未找到立创EDA专业版 CLI。请安装 EasyEDA Pro 4.1.70+ 桌面版，或设置环境变量 AXIOM_EASYEDA_PRO_PATH 指向 lceda-pro.exe。'
  };
}

export class EasyedaCliTimeoutError extends Error {
  constructor(timeoutMs, isInvoke) {
    super('立创EDA CLI 调用超时（' + timeoutMs + ' ms）。' + (isInvoke
      ? ' invocations 中正在运行的代码不会被中断，可能仍在编辑器内执行；请勿盲目重试有副作用的代码。'
      : ' 请先检查 EasyEDA Pro 是否正常响应。'));
    this.name = 'EasyedaCliTimeoutError';
    this.code = 'CLI_PROCESS_TIMEOUT';
  }
}

export function parseEasyedaJson(text) {
  const raw = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!raw) return null;
  try { const j = JSON.parse(raw); return j && typeof j === 'object' ? j : null; } catch {}
  const a = raw.indexOf('{');
  const b = raw.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try { const j = JSON.parse(raw.slice(a, b + 1)); return j && typeof j === 'object' ? j : null; } catch {}
  }
  return null;
}

// Run the real CLI and return its textual output. Used for --help and by tests.
export function runEasyedaRaw(commandArgs, { timeoutMs = 30000, env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    const loc = locateEasyedaCli(env);
    if (!loc.found) return reject(new Error(loc.message));
    const isInvoke = commandArgs[0] === 'invoke';
    const argv = loc.nodeScript ? [loc.executable, ...commandArgs] : commandArgs;
    let child;
    try {
      child = spawn(loc.nodeScript ? process.execPath : loc.executable, argv, {
        env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (e) { return reject(new Error('无法启动立创EDA CLI：' + (e?.message || e))); }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (fn, arg) => { if (settled) return; settled = true; clearTimeout(timer); fn(arg); };
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      finish(reject, new EasyedaCliTimeoutError(timeoutMs, isInvoke));
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => { stdout += d; if (stdout.length > 24 * 1024 * 1024) { try { child.kill(); } catch {} finish(reject, new Error('立创EDA CLI 输出超过 24MB，已中止。')); } });
    child.stderr.on('data', d => { stderr += d; if (stderr.length > 1024 * 1024) stderr = stderr.slice(-1024 * 1024); });
    child.on('error', e => finish(reject, new Error('无法启动立创EDA CLI：' + (e?.message || e))));
    child.on('close', code => finish(resolve, { exitCode: code, stdout, stderr }));
  });
}

// Run a JSON-envelope CLI command. A non-zero exit becomes {ok:false,error}; it does not throw.
export async function runEasyeda(commandArgs, opts = {}) {
  const raw = await runEasyedaRaw(commandArgs, opts);
  const j = parseEasyedaJson(raw.stdout);
  if (j) {
    if (raw.exitCode !== 0) j.exitCode = raw.exitCode;
    return j;
  }
  const tail = (raw.stderr || raw.stdout || '').trim().slice(-1200);
  return {
    ok: false, exitCode: raw.exitCode, logs: [], durationMs: 0,
    error: { code: 'CLI_OUTPUT_NOT_JSON', message: '立创EDA CLI 未返回 JSON（退出码 ' + raw.exitCode + '）：' + (tail || '无输出') }
  };
}

export function cliErrorMessage(envelope) {
  if (!envelope) return '未知错误';
  const e = envelope.error;
  if (e && typeof e === 'object') return [e.code, e.message || JSON.stringify(e)].filter(Boolean).join(': ');
  if (typeof e === 'string') return e;
  if (e) return JSON.stringify(e);
  return JSON.stringify(envelope).slice(0, 1200);
}

// Invoke an async-function body in the built-in eda command space.
// The source is sent through a temporary file to avoid Windows command-line size limits.
export async function easyedaInvokeJs({ sessionId, code, args, timeoutMs = 60000, env = process.env }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'axiom-easyeda-'));
  try {
    const file = path.join(tmp, 'invoke.js');
    fs.writeFileSync(file, code, 'utf8');
    const argv = ['invoke', '--session', sessionId, '--code-file', file, '--ext-uuid', 'eda', '--timeout', String(timeoutMs)];
    if (args !== undefined) {
      const argsJson = JSON.stringify(args);
      if (!argsJson || argsJson[0] !== '{') throw new Error('invoke 的 args 必须是 JSON 对象');
      if (argsJson.length > 12000) throw new Error('invoke 的 args 序列化后超过 12000 字符（Windows 命令行长度限制）；请改为在 code 中内联常量');
      argv.push('--args', argsJson);
    }
    // Extra headroom for the CLI process to collect the timeout envelope.
    return await runEasyeda(argv, { timeoutMs: timeoutMs + 7000, env });
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
}
