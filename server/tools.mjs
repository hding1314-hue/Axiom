// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { formatBytes } from './util.mjs';

const COMPUTER_PS1 = fileURLToPath(new URL('./computer.ps1', import.meta.url));

const SKIP_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', '.next', '.pytest_cache']);

function isInside(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

export function resolveInside(root, rel = '.') {
  if (rel === undefined || rel === null || rel === '') rel = '.';
  if (typeof rel !== 'string') throw new Error('path 必须是字符串');
  if (path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) throw new Error('请使用相对工作区的路径，不接受绝对路径: ' + rel);
  const base = fs.realpathSync(root);
  const target = path.resolve(base, rel);
  if (!isInside(base, target)) throw new Error('路径越出工作区，已拒绝: ' + rel);
  let probe = target;
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  if (!isInside(base, fs.realpathSync(probe))) throw new Error('路径经符号链接越出工作区，已拒绝: ' + rel);
  return target;
}

// 文件沙箱由会话设置显式关闭：ctx.sandbox === false 时允许绝对路径和 ..；
// 未传该字段的内部调用（API 预览、旧插件）仍保持工作区内相对路径限制。
export function resolveToolPath(root, rel = '.', ctx) {
  if (rel === undefined || rel === null || rel === '') rel = '.';
  if (typeof rel !== 'string') throw new Error('path 必须是字符串');
  if (rel.includes('\0')) throw new Error('path 含有非法空字符');
  if (ctx && ctx.sandbox === false) return path.resolve(root, rel);
  return resolveInside(root, rel);
}

function toRel(root, p) { return path.relative(root, p).replace(/\\/g, '/') || '.'; }
function displayPath(root, p) {
  const abs = path.resolve(p);
  const rel = toRel(root, abs);
  return rel === '..' || rel.startsWith('../') || path.isAbsolute(rel) ? abs.replace(/\\/g, '/') : rel;
}
function intArg(v, def, min, max) {
  if (v === undefined || v === null) return def;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error('参数需为数字');
  return Math.max(min, Math.min(max, Math.trunc(n)));
}
function clip(s, n) { s = String(s); return s.length > n ? s.slice(0, n) + '\n…（已截断）' : s; }

function listTree(root, startRel, depth, ctx) {
  const start = resolveToolPath(root, startRel, ctx);
  if (!fs.existsSync(start)) throw new Error('路径不存在: ' + startRel);
  const st = fs.statSync(start);
  if (!st.isDirectory()) return '文件 ' + displayPath(root, start) + '（' + formatBytes(st.size) + '）';
  const lines = []; let count = 0; let truncated = false;
  const walk = (dir, level) => {
    if (level > depth || truncated) return;
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    ents = ents.filter(e => !e.name.startsWith('.') && !SKIP_DIRS.has(e.name)).sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    for (const e of ents) {
      if (count >= 400) { truncated = true; return; }
      const p = path.join(dir, e.name);
      const rel = displayPath(root, p);
      if (e.isDirectory()) { lines.push(rel + '/'); count++; walk(p, level + 1); }
      else if (e.isFile()) {
        let size = 0; try { size = fs.statSync(p).size; } catch {}
        lines.push(rel + '  ' + formatBytes(size)); count++;
      }
      if (truncated) return;
    }
  };
  walk(start, 1);
  if (!lines.length) return '（空目录）' + displayPath(root, start);
  return '工作区: ' + displayPath(root, start) + '\n' + lines.join('\n') + (truncated ? '\n…（条目超过 400，已截断）' : '') + '\n共 ' + lines.length + ' 条';
}

function wantFile(root, rel, ctx) {
  const p = resolveToolPath(root, rel, ctx);
  if (!fs.existsSync(p)) throw new Error('文件不存在: ' + rel);
  if (!fs.statSync(p).isFile()) throw new Error('不是文件: ' + rel);
  return p;
}

function readFileText(args, ctx) {
  const rel = String(args.path || '').trim();
  if (!rel) throw new Error('path 必填');
  const p = wantFile(ctx.workspacePath, rel, ctx);
  const size = fs.statSync(p).size;
  if (size > 2 * 1024 * 1024) throw new Error('文件大于 2 MB，请用 search_files 或 run_powershell 提取所需片段: ' + rel + ' (' + formatBytes(size) + ')');
  const buf = fs.readFileSync(p);
  if (buf.includes(0)) throw new Error('看起来是二进制文件，拒绝按文本读取: ' + rel);
  const text = buf.toString('utf8');
  const lines = text.split(/\r?\n/);
  const startLine = intArg(args.startLine, 1, 1, Math.max(1, lines.length));
  const maxLines = intArg(args.maxLines, 160, 1, 500);
  const part = lines.slice(startLine - 1, startLine - 1 + maxLines);
  const numbered = part.map((l, i) => String(startLine + i).padStart(5) + '\t' + (l.length > 2000 ? l.slice(0, 2000) + '…' : l)).join('\n');
  const last = startLine + part.length - 1;
  const more = last < lines.length ? '\n…（还有 ' + (lines.length - last) + ' 行；用 startLine=' + (last + 1) + ' 继续读取）' : '';
  return '[read_file] ' + displayPath(ctx.workspacePath, p) + '  (' + part.length + ' 行 / 共 ' + lines.length + ' 行, ' + formatBytes(size) + ')\n' + numbered + more;
}

function writeFileText(args, ctx) {
  const rel = String(args.path || '').trim();
  if (!rel) throw new Error('path 必填');
  if (typeof args.content !== 'string') throw new Error('content 必须是字符串');
  if (args.content.length > 2 * 1024 * 1024) throw new Error('content 超过 2 MB，拒绝写入');
  const p = resolveToolPath(ctx.workspacePath, rel, ctx);
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) throw new Error('路径是目录，不能写文件: ' + rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  if (args.append) fs.appendFileSync(p, args.content, 'utf8'); else fs.writeFileSync(p, args.content, 'utf8');
  return (args.append ? '已追加 ' : '已写入 ') + displayPath(ctx.workspacePath, p) + '，' + args.content.length + ' 字符 / ' + Buffer.byteLength(args.content, 'utf8') + ' 字节。';
}

function editFileText(args, ctx) {
  const rel = String(args.path || '').trim();
  if (!rel) throw new Error('path 必填');
  if (typeof args.oldText !== 'string' || !args.oldText) throw new Error('oldText 必须是非空字符串');
  if (typeof args.newText !== 'string') throw new Error('newText 必须是字符串');
  const p = wantFile(ctx.workspacePath, rel, ctx);
  const before = fs.readFileSync(p, 'utf8');
  const first = before.indexOf(args.oldText);
  if (first < 0) throw new Error('未找到 oldText。请用 read_file 确认原文（空格、换行、缩进需完全一致）。');
  if (!args.replaceAll && before.indexOf(args.oldText, first + 1) >= 0) throw new Error('oldText 出现多次；请提供更多上下文，或设置 replaceAll=true。');
  const after = args.replaceAll ? before.split(args.oldText).join(args.newText) : before.slice(0, first) + args.newText + before.slice(first + args.oldText.length);
  fs.writeFileSync(p, after, 'utf8');
  const count = args.replaceAll ? before.split(args.oldText).length - 1 : 1;
  return '已编辑 ' + displayPath(ctx.workspacePath, p) + '，替换 ' + count + ' 处。';
}

function searchFiles(args, ctx) {
  const query = String(args.query || '');
  if (!query) throw new Error('query 必填');
  const p = resolveToolPath(ctx.workspacePath, args.path || '.', ctx);
  if (!fs.existsSync(p)) throw new Error('路径不存在: ' + (args.path || '.'));
  let matcher;
  try { matcher = args.regex ? new RegExp(query, args.caseSensitive ? 'g' : 'gi') : null; }
  catch (e) { throw new Error('正则表达式无效: ' + e.message); }
  const maxResults = intArg(args.maxResults, 30, 1, 80);
  const hits = []; let filesSeen = 0; let tooBig = 0; let binary = 0;
  const scanFile = (file) => {
    if (hits.length >= maxResults) return;
    let st; try { st = fs.statSync(file); } catch { return; }
    if (st.size > 1024 * 1024) { tooBig++; return; }
    let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return; }
    if (text.includes('\0')) { binary++; return; }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length && hits.length < maxResults; i++) {
      const line = lines[i]; let matched = false;
      if (matcher) { matcher.lastIndex = 0; matched = matcher.test(line); }
      else matched = args.caseSensitive ? line.includes(query) : line.toLowerCase().includes(query.toLowerCase());
      if (matched) hits.push(displayPath(ctx.workspacePath, file) + ':' + (i + 1) + ': ' + line.trim().slice(0, 240));
    }
  };
  const st = fs.statSync(p);
  if (st.isFile()) scanFile(p);
  else {
    const stack = [p];
    while (stack.length && hits.length < maxResults && filesSeen < 4000) {
      const dir = stack.pop(); let ents;
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        if (hits.length >= maxResults) break;
        if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
        const child = path.join(dir, e.name);
        if (e.isDirectory()) stack.push(child);
        else if (e.isFile()) { filesSeen++; scanFile(child); }
      }
    }
  }
  if (!hits.length) return '未找到匹配。已扫 ' + filesSeen + ' 个文件' + (tooBig ? '，跳过 ' + tooBig + ' 个大文件' : '') + (binary ? '，跳过 ' + binary + ' 个二进制' : '') + '。';
  return '找到 ' + hits.length + ' 处（最多 ' + maxResults + ' 处）:\n' + hits.join('\n') + (tooBig ? '\n（跳过 ' + tooBig + ' 个大文件）' : '');
}

function runPowershell(args, ctx) {
  const command = String(args.command || '');
  if (!command.trim()) throw new Error('command 必填');
  const timeoutSec = intArg(args.timeoutSec, 60, 1, 300);
  let cwd = ctx.workspacePath;
  if (args.cwd !== undefined && args.cwd !== null && String(args.cwd).trim()) {
    cwd = resolveToolPath(ctx.workspacePath, String(args.cwd).trim(), ctx);
    if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw new Error('cwd 不是已存在的目录: ' + args.cwd);
  }
  const outputCap = 120000;
  const prelude = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [Console]::OutputEncoding; $ProgressPreference = 'SilentlyContinue'; ";
  return new Promise((resolve) => {
    let child;
    const started = Date.now();
    try {
      child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', prelude + command], {
        cwd, windowsHide: true, env: { ...process.env, AEROPILOT: '1', PYTHONIOENCODING: 'utf-8' }
      });
    } catch (e) { resolve({ ok: false, exitCode: null, timedOut: false, error: String(e.message), stdout: '', stderr: '' }); return; }
    let stdout = '', stderr = '', outTrunc = false, errTrunc = false, timedOut = false, canceled = false;
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => { if (stdout.length < outputCap) stdout += d; else outTrunc = true; });
    child.stderr.on('data', d => { if (stderr.length < outputCap) stderr += d; else errTrunc = true; });
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch {}
      try { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }); } catch {}
    }, timeoutSec * 1000);
    const abortChild = () => { canceled = true; try { clearTimeout(timer); } catch {} try { child.kill(); } catch {} try { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }); } catch {} };
    if (ctx.signal) { if (ctx.signal.aborted) abortChild(); else ctx.signal.addEventListener('abort', abortChild, { once: true }); }
    child.on('error', (e) => { clearTimeout(timer); if (ctx.signal) { try { ctx.signal.removeEventListener('abort', abortChild); } catch {} } resolve({ ok: false, exitCode: null, timedOut, canceled, error: String(e.message), stdout: clip(stdout, outputCap), stderr: clip(stderr, outputCap) }); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (ctx.signal) { try { ctx.signal.removeEventListener('abort', abortChild); } catch {} }
      let s = stdout; if (s.length > outputCap) { s = s.slice(0, outputCap); outTrunc = true; }
      let er = stderr; if (er.length > outputCap) { er = er.slice(0, outputCap); errTrunc = true; }
      resolve({ ok: !timedOut && !canceled && code === 0, exitCode: code, signal: signal || null, timedOut, canceled, durationMs: Date.now() - started,
        stdout: s, stderr: er, stdoutTruncated: outTrunc, stderrTruncated: errTrunc, cwd: displayPath(ctx.workspacePath, cwd) });
    });
  });
}

function loadSkill(args, ctx) {
  const name = String(args.name || '').trim();
  const allowed = Array.isArray(ctx.allowedSkills) ? new Set(ctx.allowedSkills) : null;
  const visible = (ctx.plugins?.listSkills() || []).filter(x => !allowed || allowed.has(x.name));
  const s = ctx.plugins?.getSkill(name);
  if (!s) {
    const names = visible.map(x => x.name + '（' + x.title + '）').join('、');
    return '找不到技能: ' + name + '。可用技能: ' + names;
  }
  if (allowed && !allowed.has(name)) {
    const names = visible.map(x => x.name + '（' + x.title + '）').join('、');
    return '技能「' + name + '」不属于当前设置启用的技能库。请到「设置 → 领域技能」启用它所属的技能库「' + (s.libraryTitle || s.library || '') + '」。当前可用技能: ' + names;
  }
  return '# 技能：' + s.title + '（' + s.name + '）\n\n' + s.content;
}

/* ───────── 电脑操作：截图 / 鼠标 / 键盘 / 发送图片 ───────── */
function shotStamp() {
  const d = new Date(); const p = (n) => String(n).padStart(2, '0');
  return '' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

function runComputerPs(psArgs, extraEnv, timeoutSec) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', COMPUTER_PS1, ...psArgs], { windowsHide: true, env: { ...process.env, ...(extraEnv || {}) } });
    } catch (e) { resolve({ ok: false, stdout: '', stderr: String(e.message) }); return; }
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    const timer = setTimeout(() => { try { child.kill(); } catch {} }, (timeoutSec || 30) * 1000);
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, stdout: clip(stdout, 2000), stderr: clip(String(e.message), 2000) }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, stdout: clip(stdout, 2000), stderr: clip(stderr, 2000) }); });
  });
}

const SENDKEYS_NAMED = { enter: '{ENTER}', tab: '{TAB}', esc: '{ESC}', escape: '{ESC}', space: ' ', backspace: '{BACKSPACE}', delete: '{DELETE}', del: '{DELETE}', insert: '{INSERT}', home: '{HOME}', end: '{END}', pageup: '{PGUP}', pagedown: '{PGDN}', up: '{UP}', down: '{DOWN}', left: '{LEFT}', right: '{RIGHT}' };

function toSendKeys(combo) {
  const parts = String(combo || '').split('+').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!parts.length) return '';
  let prefix = '';
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (p === 'ctrl' || p === 'control') { prefix += '^'; continue; }
    if (p === 'alt') { prefix += '%'; continue; }
    if (p === 'shift') { prefix += '+'; continue; }
    return ''; // 不支持的修饰键（如 win）
  }
  const k = parts[parts.length - 1];
  if (SENDKEYS_NAMED[k]) return prefix + SENDKEYS_NAMED[k];
  if (/^f([1-9]|1[0-2])$/.test(k)) return prefix + '{' + k.toUpperCase() + '}';
  if (/^[a-z0-9]$/.test(k)) return prefix + k;
  return '';
}

async function computerScreenshot(args, ctx) {
  const rel = String(args.path || '').trim() || ('reports/screenshots/shot-' + shotStamp() + '.png');
  const p = resolveToolPath(ctx.workspacePath, rel, ctx);
  if (!/\.png$/i.test(p)) throw new Error('截图只能保存为 .png 文件');
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const ps = ['-Action', 'screenshot', '-Path', p];
  if (args.region && typeof args.region === 'object') {
    const r = args.region;
    for (const k of ['x', 'y', 'width', 'height']) if (r[k] !== undefined && !Number.isInteger(r[k])) throw new Error('region.' + k + ' 必须是整数像素');
    if (r.width > 0 && r.height > 0) ps.push('-X', String(r.x || 0), '-Y', String(r.y || 0), '-W', String(r.width), '-H', String(r.height));
  }
  const res = await runComputerPs(ps, null, 30);
  if (!res.ok) throw new Error('截图失败：' + (res.stderr || res.stdout).trim().slice(0, 500));
  const buf = fs.readFileSync(p);
  if (buf.length < 24) throw new Error('截图文件为空或损坏');
  const wpx = buf.readUInt32BE(16), hpx = buf.readUInt32BE(20);
  const shown = displayPath(ctx.workspacePath, p);
  return { ok: true, title: '屏幕截图', path: shown, widthPx: wpx, heightPx: hpx, bytes: buf.length, message: '已截屏并保存 ' + shown + '；对话界面已把这张图显示给用户。' };
}

async function computerMouse(args) {
  const action = String(args.action || '').trim();
  const ps = ['-Action', 'mouse', '-Button', action];
  if (action === 'scroll') {
    const d = args.delta === undefined ? -120 : args.delta;
    if (!Number.isInteger(d) || d === 0) throw new Error('scroll 需要非零整数 delta（正数向上，负数向下，一档通常 120）');
    ps.push('-Delta', String(d));
  } else {
    if (!Number.isInteger(args.x) || !Number.isInteger(args.y)) throw new Error('该鼠标动作需要整数 x、y 屏幕坐标');
    ps.push('-X', String(args.x), '-Y', String(args.y));
    if (action === 'drag') {
      if (!Number.isInteger(args.toX) || !Number.isInteger(args.toY)) throw new Error('drag 需要整数 toX、toY');
      ps.push('-ToX', String(args.toX), '-ToY', String(args.toY));
    }
  }
  const res = await runComputerPs(ps, null, 30);
  if (!res.ok) throw new Error('鼠标操作失败：' + (res.stderr || res.stdout).trim().slice(0, 500));
  return '已执行鼠标操作：' + action + (action === 'scroll' ? '（delta=' + (args.delta === undefined ? -120 : args.delta) + '）' : ' 坐标 (' + args.x + ', ' + args.y + ')') + '。';
}

async function computerKey(args) {
  const action = String(args.action || '').trim();
  if (action === 'type') {
    const text = args.text == null ? '' : String(args.text);
    if (!text) throw new Error('type 动作需要 text');
    if (text.length > 5000) throw new Error('text 太长（最多 5000 字符）');
    const b64 = Buffer.from(text, 'utf8').toString('base64');
    const res = await runComputerPs(['-Action', 'keys'], { AEROPILOT_TYPE_B64: b64 }, 60);
    if (!res.ok) throw new Error('输入文本失败：' + (res.stderr || res.stdout).trim().slice(0, 500));
    return '已向当前焦点窗口输入 ' + text.length + ' 个字符（剪贴板粘贴方式，原剪贴板文本会尽量恢复）。';
  }
  if (action === 'press') {
    const combo = String(args.key || '').trim();
    if (!combo) throw new Error('press 动作需要 key，例如 enter、tab、ctrl+c、alt+tab');
    const send = toSendKeys(combo);
    if (!send) throw new Error('无法解析按键「' + combo + '」。支持 enter/tab/esc/space/backspace/delete/insert/home/end/pageup/pagedown/up/down/left/right/F1–F12/字母/数字，以及 ctrl/alt/shift 组合。');
    const res = await runComputerPs(['-Action', 'keys', '-Key', send], null, 30);
    if (!res.ok) throw new Error('按键失败：' + (res.stderr || res.stdout).trim().slice(0, 500));
    return '已发送按键：' + combo + '。';
  }
  throw new Error('action 只能是 press 或 type');
}

function sendImage(args, ctx) {
  const rel = String(args.path || '').trim();
  if (!rel) throw new Error('path 必填');
  const p = resolveToolPath(ctx.workspacePath, rel, ctx);
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) throw new Error('图片不存在: ' + rel);
  const ext = path.extname(p).toLowerCase();
  if (!['.png', '.jpg', '.jpeg'].includes(ext)) throw new Error('只支持 PNG/JPEG 图片');
  const st = fs.statSync(p);
  if (st.size > 25 * 1024 * 1024) throw new Error('图片超过 25 MB，无法在页面预览');
  const buf = fs.readFileSync(p);
  let wpx = 0, hpx = 0;
  if (ext === '.png' && buf.length > 24) { wpx = buf.readUInt32BE(16); hpx = buf.readUInt32BE(20); }
  const shown = displayPath(ctx.workspacePath, p);
  return { ok: true, title: (args.caption && String(args.caption).trim().slice(0, 120)) || '图片', path: shown, widthPx: wpx || undefined, heightPx: hpx || undefined, bytes: st.size, message: '已把图片显示在对话中：' + shown };
}

export function createBuiltinTools() {
  return [
    {
      name: 'list_directory', title: '列出工作区文件', category: '文件', risk: 'read', pluginId: 'builtin',
      description: '查看目录结构。返回路径、目录（以 / 结尾）与文件大小。默认递归 2 层；不要用它读取内容。路径默认不限于工作区（除非开启工作区沙箱）。',
      parameters: { type: 'object', additionalProperties: false, properties: {
        path: { type: 'string', description: '目录或文件路径，默认 .。可传绝对路径或 ..；开启工作区沙箱时仅限工作区内相对路径。' },
        depth: { type: 'integer', minimum: 1, maximum: 4, description: '递归深度，默认 2' }
      } }, handler: (args, ctx) => listTree(ctx.workspacePath, args.path || '.', intArg(args.depth, 2, 1, 4), ctx)
    },
    {
      name: 'read_file', title: '读取文本文件', category: '文件', risk: 'read', pluginId: 'builtin',
      description: '按行号读取文本文件（UTF-8）。路径默认不限于工作区（除非开启工作区沙箱）。适合查看代码、数据、日志前先确认原文。每次最多 500 行；大文件用 startLine/maxLines 分页。',
      parameters: { type: 'object', additionalProperties: false, required: ['path'], properties: {
        path: { type: 'string', description: '文件路径，可绝对；开启工作区沙箱时仅限工作区内相对路径。' },
        startLine: { type: 'integer', minimum: 1, description: '起始行，默认 1' },
        maxLines: { type: 'integer', minimum: 1, maximum: 500, description: '最多读取行数，默认 160' }
      } }, handler: readFileText
    },
    {
      name: 'write_file', title: '写入文本文件', category: '文件', risk: 'write', pluginId: 'builtin',
      description: '新建或整体覆盖文本文件，自动创建父目录。路径默认不限于工作区（除非开启工作区沙箱）。写代码、报告、配置时使用；append=true 追加。修改已有文件前先 read_file，小改动优先 edit_file。',
      parameters: { type: 'object', additionalProperties: false, required: ['path', 'content'], properties: {
        path: { type: 'string', description: '文件路径，可绝对；开启工作区沙箱时仅限工作区内相对路径。' },
        content: { type: 'string', description: '完整文本内容' },
        append: { type: 'boolean', description: 'true 为追加，默认覆盖' }
      } }, handler: writeFileText
    },
    {
      name: 'edit_file', title: '精确编辑文本文件', category: '文件', risk: 'write', pluginId: 'builtin',
      description: '在文本文件中把完全一致的 oldText 替换成 newText。默认要求只出现一次（否则报错），可用 replaceAll=true。修改前先用 read_file 确认原文。',
      parameters: { type: 'object', additionalProperties: false, required: ['path', 'oldText', 'newText'], properties: {
        path: { type: 'string' }, oldText: { type: 'string' }, newText: { type: 'string' }, replaceAll: { type: 'boolean' }
      } }, handler: editFileText
    },
    {
      name: 'search_files', title: '全文搜索', category: '文件', risk: 'read', pluginId: 'builtin',
      description: '在文本文件中搜索字面字符串或正则，返回 文件:行号: 上下文。路径默认不限于工作区（除非开启工作区沙箱）。默认不区分大小写，最多 30 条。用于定位代码与数据。',
      parameters: { type: 'object', additionalProperties: false, required: ['query'], properties: {
        query: { type: 'string' }, path: { type: 'string', description: '起始文件或目录，默认 .。可绝对；开启工作区沙箱时仅限工作区内相对路径。' },
        regex: { type: 'boolean' }, caseSensitive: { type: 'boolean' }, maxResults: { type: 'integer', minimum: 1, maximum: 80 }
      } }, handler: searchFiles
    },
    {
      name: 'run_powershell', title: '运行 PowerShell', category: '终端', risk: 'exec', pluginId: 'builtin',
      description: '执行 Windows PowerShell 命令并返回 exitCode、stdout、stderr。默认 cwd 为工作区，可用绝对 cwd（除非开启工作区沙箱）。用于运行本地脚本、测试与构建。命令在超时后会被终止；避免交互式命令，禁止启动弹窗或修改系统配置，除非任务明确需要。',
      parameters: { type: 'object', additionalProperties: false, required: ['command'], properties: {
        command: { type: 'string', description: 'PowerShell 命令文本' }, cwd: { type: 'string', description: '可选的工作目录（默认工作区）；可绝对，沙箱开启时仅限工作区内。' }, timeoutSec: { type: 'integer', minimum: 1, maximum: 300, description: '超时秒数，默认 60' }
      } }, handler: runPowershell
    },
    {
      name: 'computer_screenshot', title: '屏幕截图', category: '电脑', risk: 'read', pluginId: 'builtin',
      description: '截取当前 Windows 桌面（默认全部显示器；可用 region 指定屏幕坐标区域），保存为 PNG 到工作区，并在对话中把这张图显示给用户。仅本机保存，不会上传。',
      parameters: { type: 'object', additionalProperties: false, properties: {
        path: { type: 'string', description: '保存路径（默认 reports/screenshots/shot-<时间>.png），必须是 .png' },
        region: { type: 'object', additionalProperties: false, properties: { x: { type: 'integer' }, y: { type: 'integer' }, width: { type: 'integer', minimum: 1 }, height: { type: 'integer', minimum: 1 } }, description: '可选：截取区域的屏幕像素坐标（虚拟桌面）' }
      } }, handler: computerScreenshot
    },
    {
      name: 'computer_mouse', title: '鼠标操作', category: '电脑', risk: 'exec', pluginId: 'builtin',
      description: '控制本机鼠标：move（移动）、click（左键）、double_click、right_click、drag（从 x,y 拖到 toX,toY）、scroll（delta 正数向上、负数向下，一档通常 120）。坐标为虚拟桌面像素坐标。操作前先向用户说明意图；删除、支付、发送消息等破坏性点击必须先征得用户同意。',
      parameters: { type: 'object', additionalProperties: false, required: ['action'], properties: {
        action: { type: 'string', enum: ['move', 'click', 'double_click', 'right_click', 'drag', 'scroll'] },
        x: { type: 'integer' }, y: { type: 'integer' },
        toX: { type: 'integer' }, toY: { type: 'integer' },
        delta: { type: 'integer', description: 'scroll 的滚动量；一档通常 120' }
      } }, handler: computerMouse
    },
    {
      name: 'computer_key', title: '键盘输入', category: '电脑', risk: 'exec', pluginId: 'builtin',
      description: '控制本机键盘：action=press 时发送按键或组合键（key，如 enter、tab、esc、ctrl+c、alt+tab、ctrl+shift+s）；action=type 时把 text 输入到当前焦点窗口（中英文均可，经剪贴板粘贴实现）。发送前确认目标窗口已获得焦点。',
      parameters: { type: 'object', additionalProperties: false, required: ['action'], properties: {
        action: { type: 'string', enum: ['press', 'type'] },
        key: { type: 'string', description: 'press 时必填：单键或 ctrl/alt/shift 组合' },
        text: { type: 'string', description: 'type 时必填：要输入的文本' }
      } }, handler: computerKey
    },
    {
      name: 'send_image', title: '发送图片给用户', category: '电脑', risk: 'read', pluginId: 'builtin',
      description: '把一张本地图片（PNG/JPEG，工作区内相对路径）作为图片消息显示在对话界面里给用户看。可用于发送截图、图表、照片或渲染结果。',
      parameters: { type: 'object', additionalProperties: false, required: ['path'], properties: {
        path: { type: 'string', description: '图片路径（相对工作区，可带子目录）' },
        caption: { type: 'string', description: '可选：图片说明，最多 120 字符' }
      } }, handler: sendImage
    },
    {
      name: 'load_skill', title: '加载领域技能', category: '技能', risk: 'read', pluginId: 'builtin',
      description: '读取一个领域技能（详细工作方法与检查清单）。系统提示只列技能索引；遇到轨道、推进、气动、GNC、系统工程、试验安全等任务时先加载对应技能。',
      parameters: { type: 'object', additionalProperties: false, required: ['name'], properties: { name: { type: 'string', description: '技能 name，如 orbital-mechanics' } } }, handler: loadSkill
    },
    {
      name: 'ask_user', title: '向用户提问', category: '对话', risk: 'read', pluginId: 'builtin',
      description: '需要用户做选择或回答疑问才能继续时，向用户发起提问。界面会弹出提问栏：显示 options 里的每个选项，并自动附带一个「其他」自由文本框。调用后本轮会暂停并等待用户回答，工具结果就是用户的回答文本。不适合用作文本回复的替代；能直接回答的问题不要提问。',
      parameters: { type: 'object', additionalProperties: false, required: ['question', 'options'], properties: {
        question: { type: 'string', description: '要问用户的问题，简洁明确（最多 500 字符）' },
        options: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'string' }, description: '供用户选择的选项（1–10 个，每个不超过 200 字符）；界面会自动追加「其他」文本框' },
        allowMultiple: { type: 'boolean', description: '是否允许用户多选，默认 false（单选）' },
        context: { type: 'string', description: '可选：补充说明，帮助用户理解为什么需要这个选择（最多 800 字符）' }
      } },
      handler: () => { throw new Error('ask_user 由对话引擎处理，不能直接执行'); }
    }
  ];
}
