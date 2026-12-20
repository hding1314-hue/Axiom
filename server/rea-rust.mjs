// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveToolPath } from './tools.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REA_RUST_EXE = path.join(ROOT, 'tools', 'rea-rust', 'rea-rust.exe');
const MAX_OUT = 4 * 1024 * 1024;
const TIMEOUT_MS = 45000;

function stopTree(child) {
  try { if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); else child.kill('SIGKILL'); } catch {}
  try { child.kill(); } catch {}
}

// No shell is used, so model-controlled paths cannot become command syntax. Path permission is
// enforced before spawning by resolveToolPath(ctx.workspacePath, ..., ctx).
function runReaRustCli(args, { signal = null, timeoutMs = TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(REA_RUST_EXE)) return reject(new Error('REA-rust 可执行文件缺失：' + REA_RUST_EXE + '。请运行 tools/rea-rust/build.ps1 重新构建。'));
    let child;
    try { child = spawn(REA_RUST_EXE, args, { cwd: path.dirname(REA_RUST_EXE), windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { return reject(new Error('无法启动 REA-rust：' + (e?.message || e))); }
    let out = '', err = '', done = false, timer = null;
    const finish = (fn, value) => { if (done) return; done = true; if (timer) clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); fn(value); };
    const onAbort = () => { stopTree(child); finish(reject, new Error('REA-rust 分诊已取消。')); };
    if (signal?.aborted) { onAbort(); return; }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => { stopTree(child); finish(reject, new Error('REA-rust 分诊超时（45 秒）。')); }, timeoutMs);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { out += chunk; if (out.length > MAX_OUT) { stopTree(child); finish(reject, new Error('REA-rust 输出过大，已停止。')); } });
    child.stderr.on('data', (chunk) => { err += chunk; if (err.length > 262144) err = err.slice(-262144); });
    child.on('error', (e) => finish(reject, new Error('无法启动 REA-rust：' + (e?.message || e))));
    child.on('close', (code, sig) => finish(resolve, { code, sig, stdout: out, stderr: err }));
  });
}

function intInRange(value, fallback, min, max, label) {
  if (value === undefined || value === null) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(label + ' 必须是整数');
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export function createReaRustTools() {
  return [{
    name: 'rea_rust_analyze',
    title: 'REA-rust 快速逆向分诊',
    category: '逆向分诊',
    risk: 'read',
    pluginId: 'builtin',
    description: '先调用 REA-rust（Rust 原生可执行文件）对本地文件做快速静态分诊：格式/架构、SHA-256、熵、节区/头信息、字符串样本。read-only，不执行目标。返回 handled/fallbackRequired。若 task=deep 或 REA-rust 判定超出快速分诊能力，默认自动转给 REA 本体插件的 rea_inspect_artifact（如果已启用）并把结果放在 fallback；回退失败会返回错误，不能假称已完成。即使成功也只是静态线索，不是完整逆向、反汇编或行为证明。',
    parameters: { type: 'object', additionalProperties: false, required: ['path'], properties: {
      path: { type: 'string', description: '要分诊的本地文件。默认不限于工作区（绝对路径或 .. 可）、但在开启工作区沙箱时只允许工作区内相对路径。' },
      task: { type: 'string', enum: ['triage', 'deep'], description: 'triage=快速静态分诊（默认）；deep=需要导入/导出/调用图/反编译等深度分析，REA-rust 会直接转交 REA 本体。' },
      maxStrings: { type: 'integer', minimum: 1, maximum: 128, description: '最多返回可打印字符串样本数，默认 30。' },
      minStringLength: { type: 'integer', minimum: 4, maximum: 32, description: '字符串最小长度，默认 4。' },
      allowReaFallback: { type: 'boolean', description: 'fallbackRequired=true 时自动调用 REA 本体插件；默认 true。设为 false 时保留原快速结果并标 resolution=native-unresolved。' }
    } },
    async handler(args, ctx = {}) {
      if (!args || typeof args.path !== 'string' || !args.path.trim()) throw new Error('path 必填：要分析的本地文件路径');
      const abs = resolveToolPath(ctx.workspacePath || ROOT, args.path.trim(), ctx);
      let st; try { st = fs.statSync(abs); } catch (e) { throw new Error('无法访问目标文件：' + abs + '（' + (e?.code || 'stat failed') + '）'); }
      if (!st.isFile()) throw new Error('目标必须是普通文件：' + abs);
      const task = args.task === 'deep' ? 'deep' : 'triage';
      const maxStrings = intInRange(args.maxStrings, 30, 1, 128, 'maxStrings');
      const minStringLength = intInRange(args.minStringLength, 4, 4, 32, 'minStringLength');
      const cliArgs = ['analyze', abs, '--json', '--task', task, '--max-strings', String(maxStrings), '--min-string-length', String(minStringLength)];
      const r = await runReaRustCli(cliArgs, { signal: ctx.signal || null });
      let parsed = null;
      try { parsed = JSON.parse(String(r.stdout || '').replace(/^\uFEFF/, '').trim()); } catch {}
      if (r.code !== 0) {
        if (parsed && parsed.ok === false) throw new Error('REA-rust 分析失败：' + (parsed.error || '未知错误'));
        throw new Error('REA-rust 退出码 ' + r.code + (r.stderr ? '：' + r.stderr.trim().slice(0, 800) : (r.stdout ? '：' + String(r.stdout).trim().slice(0, 800) : '')));
      }
      if (!parsed || parsed.ok !== true) throw new Error('REA-rust 输出不是可解析的成功 JSON 结果。' + (r.stderr ? ' ' + r.stderr.slice(-500) : ''));
      const base = { ok: true, engine: 'rea-rust', task, handled: parsed.handled, fallbackRequired: parsed.fallbackRequired, native: parsed, fallback: null, resolution: 'native' };
      if (parsed.fallbackRequired !== true) return base;
      if (args.allowReaFallback === false) return { ...base, resolution: 'native-unresolved', message: 'REA-rust 判定这超出快速分诊能力；allowReaFallback=false，未调用 REA 本体插件。此结果不完整。' };
      let pluginTool = null;
      try { pluginTool = ctx.plugins?.getTool?.('rea_inspect_artifact') || null; } catch {}
      if (!pluginTool) {
        return { ...base, ok: false, resolution: 'unresolved', fallback: { attempted: false, ok: false, tool: 'rea_inspect_artifact', error: 'REA 本体插件未启用或不可用（rea_inspect_artifact）。' }, error: 'REA-rust 判定需要深度分析，但 REA 本体插件未启用，尚未完成拆解。请启用 REA 插件后重试。' };
      }
      try {
        const result = await pluginTool.handler({ path: args.path }, ctx);
        if (result && result.ok === false) throw new Error(result.error || 'REA 本体返回 ok=false');
        return { ...base, resolution: 'rea-fallback', fallback: { attempted: true, ok: true, tool: 'rea_inspect_artifact', result } };
      } catch (e) {
        return { ...base, ok: false, resolution: 'unresolved', fallback: { attempted: true, ok: false, tool: 'rea_inspect_artifact', error: String(e?.message || e) }, error: 'REA 本体回退失败：' + String(e?.message || e) };
      }
    }
  }];
}
