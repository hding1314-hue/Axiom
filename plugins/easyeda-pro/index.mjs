// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom <-> EasyEDA Pro (JLCEDA Pro) native desktop CLI bridge plugin.
// Uses the official local CLI only; no network calls and no third-party editor extensions.
import fs from 'node:fs';
import path from 'node:path';
import {
  locateEasyedaCli, runEasyedaRaw, runEasyeda, cliErrorMessage, easyedaInvokeJs,
} from './helper/easyeda-cli.mjs';
import {
  createProjectFolder, deleteCreatedProject, resolveWorkspaceSubdir,
  readLedger, writeLedger,
} from './helper/easyeda-store.mjs';

const DOCS_URL = 'https://prodocs.lceda.cn/cn/api/reference/pro-api.html';
const CLI_GUIDE_URL = 'https://prodocs.easyeda.com/storage/texts/api/guide/cli-for-ai.md';
const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,80}$/;
const NETLIST_TYPES = ['Allegro', 'PADS', 'Protel2', 'JLCEDA', 'EasyEDA', 'DISA', 'DSNET'];
const EXPORT_KINDS = ['gerber', 'bom', 'pick_and_place', 'netlist'];
const CATEGORY = '电路设计';

const S = (description) => ({ type: 'string', description });
const N = (description, extra = {}) => ({ type: 'number', description, ...extra });
const O = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const errText = (e) => (e && e.message) ? String(e.message) : String(e);

function assertSessionId(value) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!SESSION_ID_RE.test(s)) throw new Error('sessionId 非法：需为 2–81 位字母、数字、下划线或连字符（先调用 easyeda_list_sessions 查看候选）');
  return s;
}

function intArg(value, label, { def, min, max }) {
  if (value === undefined || value === null || value === '') return def;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) {
    throw new Error(label + ' 必须是 ' + min + '–' + max + ' 的整数');
  }
  return n;
}

function optStringArg(value, label, max, def = '') {
  if (value === undefined || value === null) return def;
  if (typeof value !== 'string') throw new Error(label + ' 必须是字符串');
  const s = value.trim();
  if (s.length > max) throw new Error(label + ' 过长（最多 ' + max + ' 字符）');
  if (/[\u0000-\u001f\u007f]/.test(s)) throw new Error(label + ' 含控制字符');
  return s;
}

function parseCliVersion(helpText) {
  const text = String(helpText || '').replace(/^\uFEFF/, '');
  const m = text.match(/(\d+\.\d+\.\d+(?:[.\-+][0-9A-Za-z]+)*)/);
  return m ? m[0] : null;
}

function rawSessionList() {
  return runEasyeda(['session', 'list'], { timeoutMs: 15000 }).then((env) => {
    if (!env || env.ok !== true || !Array.isArray(env.value)) {
      throw new Error('读取立创EDA会话列表失败：' + (env ? cliErrorMessage(env) : '无返回'));
    }
    return env.value.filter((x) => x && typeof x === 'object');
  });
}

function sanitizeTitle(raw) {
  let s = String(raw == null ? '' : raw).trim();
  s = s.replace(/\s*[|｜]\s*(?:嘉立创EDA|立创EDA|JLCEDA(?:\s*Pro)?|EasyEDA(?:\s*Pro)?)[^|｜]*$/i, '').trim();
  if (s.includes('\\') || s.includes('/')) {
    s = s.split(/[\\/]+/).filter(Boolean).pop() || '';
  }
  s = s.replace(/\.eprj3?$/i, '');
  return s.slice(0, 160);
}

function pathBase(raw) {
  return String(raw || '').split(/[\\/]+/).filter(Boolean).pop() || '';
}

// ---------- status ----------
const statusTool = {
  name: 'easyeda_status',
  title: '立创EDA专业版可用性',
  description: '只读检查本机立创EDA专业版 CLI、版本和已运行实例桥接状态。先看这里；connected/versionMatch 都为 true 才表示可调用。不会启动或关闭编辑器。',
  category: CATEGORY,
  risk: 'read',
  parameters: O({}),
  handler: async () => {
    const env = process.env;
    const loc = locateEasyedaCli(env);
    if (!loc.found) {
      return { ok: false, installed: false, ready: false, message: loc.message, docs: CLI_GUIDE_URL };
    }
    let cliVersion = null;
    try {
      const help = await runEasyedaRaw(['--help'], { timeoutMs: 8000, env });
      cliVersion = parseCliVersion(help.stdout);
    } catch (e) {
      return { ok: false, installed: true, executable: loc.executable, ready: false, message: '找到 CLI，但读取 --help 失败：' + errText(e) };
    }
    let diag = null;
    let doctorError = null;
    try {
      const d = await runEasyeda(['doctor'], { timeoutMs: 10000, env });
      if (d && d.ok === true && d.value && typeof d.value === 'object') diag = d.value;
      else doctorError = d ? cliErrorMessage(d) : '无返回';
    } catch (e) { doctorError = errText(e); }
    const connected = !!diag && diag.connected === true;
    const versionMatch = !!diag && diag.versionMatch === true;
    const ready = connected && versionMatch;
    let warning = null;
    if (!diag) warning = '立创EDA resident doctor 不可用：' + doctorError;
    else if (!connected) warning = 'CLI 找到了，但当前没有连接到已运行的立创EDA专业版桌面实例。请先手动启动编辑器，再检查 doctor。';
    else if (!versionMatch) warning = 'CLI 与运行中的编辑器版本不匹配；请只保留一个正在运行的编辑器版本后再试。';
    return {
      ok: ready, installed: true, executable: loc.executable, cliVersion,
      connected, versionMatch: diag ? diag.versionMatch : null,
      bridgeVersion: diag ? (diag.bridgeVersion ?? null) : null,
      resultChannel: diag ? (diag.resultChannel ?? null) : null,
      ready, warning, docs: CLI_GUIDE_URL,
    };
  },
};

// ---------- list_sessions ----------
const listSessionsTool = {
  name: 'easyeda_list_sessions',
  title: '列出立创EDA会话（脱敏）',
  description: '只读列出当前 CLI 能看到的编辑器会话，含 sessionId、标题、状态、是否本插件创建。隐藏本机 path 和 renderId；不要关闭没有 ownedByPlugin=true 的会话。',
  category: CATEGORY,
  risk: 'read',
  parameters: O({}),
  handler: async (args, ctx) => {
    const sessions = await rawSessionList();
    const owned = readLedger(ctx).sessions || {};
    const result = sessions.map((s) => ({
      sessionId: String(s.sessionId || ''),
      title: sanitizeTitle(s.title),
      projectName: pathBase(s.path),
      status: s.status ?? null,
      headless: s.headless === true,
      origin: s.origin ?? null,
      ownedByPlugin: !!(s.sessionId && Object.prototype.hasOwnProperty.call(owned, s.sessionId)),
    }));
    return {
      ok: true, count: result.length, sessions: result,
      note: '只读；不返回本机绝对路径或 renderId。ownedByPlugin 来自本插件账本；只有这些会话可由 easyeda_close_session 关闭。',
    };
  },
};

// ---------- doc ----------
const docTool = {
  name: 'easyeda_doc',
  title: '立创EDA API 离线文档',
  description: '用本机 lceda-pro doc api 离线查询 EasyEDA Pro 扩展 API（类名、方法签名、示例）。无参数返回入门类清单；query 全文搜索；className + 可选 methodName 查详情。不联网。',
  category: CATEGORY,
  risk: 'read',
  parameters: O({
    query: S('可选：全文搜索关键字（与 className 二选一）'),
    className: S('可选：接口类名，如 SCH_PrimitiveComponent 或 pcb_ManufactureData'),
    methodName: S('可选：方法名，必须同时给出 className'),
    maxChars: N('返回文本上限，默认 14000，范围 500–80000', { minimum: 500, maximum: 80000 }),
  }),
  handler: async (args = {}) => {
    const query = optStringArg(args.query, 'query', 200);
    const className = optStringArg(args.className, 'className', 120);
    const methodName = optStringArg(args.methodName, 'methodName', 120);
    const maxChars = intArg(args.maxChars, 'maxChars', { def: 14000, min: 500, max: 80000 });
    if (query && className) throw new Error('query 与 className 只能二选一');
    if (methodName && !className) throw new Error('methodName 需要同时提供 className');
    if (!query && !className) {
      return {
        ok: true, kind: 'quickstart', docs: DOCS_URL, cliGuide: CLI_GUIDE_URL,
        summary: 'EasyEDA Pro 扩展 API 在桌面客户端本地运行（JS 函数体，async）。官方 CLI 提供离线 doc api。以下是本插件快照/导出实际用到的类；先 easyeda_snapshot 再决定是否写。',
        classes: [
          'eda.dmt_Project', 'eda.dmt_Board', 'eda.dmt_Schematic', 'eda.dmt_Pcb', 'eda.dmt_EditorControl',
          'eda.sch_PrimitiveComponent', 'eda.sch_PrimitiveWire', 'eda.sch_Netlist',
          'eda.pcb_PrimitiveComponent', 'eda.pcb_Net', 'eda.sch_ManufactureData', 'eda.pcb_ManufactureData', 'eda.sys_FileSystem',
        ],
        tips: '查类：{className:"SCH_PrimitiveComponent"}；查方法：{className:"SCH_PrimitiveComponent",methodName:"getAll"}；查格式也可用本机命令行 doc format。快照的 netHints 不是权威网表。',
      };
    }
    if (query.startsWith('-') || className.startsWith('-') || methodName.startsWith('-')) throw new Error('搜索词/类名不能以连字符开头');
    const argv = ['doc', 'api'];
    let kind;
    if (query) { argv.push('--search', query); kind = 'search'; }
    else {
      argv.push('--class-name', className);
      kind = 'class';
      if (methodName) { argv.push('--method-name', methodName); kind = 'method'; }
    }
    const env = await runEasyeda(argv, { timeoutMs: 15000 });
    if (!env || env.ok !== true) throw new Error('查询离线 API 文档失败：' + cliErrorMessage(env));
    const full = JSON.stringify(env.value === undefined ? null : env.value);
    if (full.length > maxChars) {
      return { ok: true, kind, truncated: true, totalChars: full.length, maxChars, preview: full.slice(0, maxChars), docs: DOCS_URL };
    }
    return { ok: true, kind, result: env.value, docs: DOCS_URL };
  },
};

// ---------- invoke_js ----------
const invokeTool = {
  name: 'easyeda_invoke_js',
  title: '在立创EDA会话执行 JS（async）',
  description: '向指定已存在 session 直接执行 EasyEDA Pro 扩展 API 的 async 函数体。可读写原理图/PCB，属于高风险写操作，会审批。入参在 __CLI__.args；返回 {ok,value,logs,durationMs}。ok:true 只表示 JS 正常返回，业务是否成功要自己判断。不要对用户正打开的会话盲写；优先自建空工程。',
  category: CATEGORY,
  risk: 'write',
  parameters: O({
    sessionId: S('目标会话 ID。写操作建议使用 easyeda_open_new_project 返回的会话。'),
    code: S('async 函数体源码（不要写成 function 包裹）。例如 return await eda.dmt_Project.getCurrentProjectInfo();'),
    args: { type: 'object', description: '可选：传入 __CLI__.args 的对象；JSON 序列化后不超过 12000 字符', additionalProperties: true },
    timeoutMs: N('CLI 等待时间（毫秒），默认 60000；到期不会中断已经在跑的 JS', { minimum: 1000, maximum: 600000 }),
  }, ['sessionId', 'code']),
  handler: async (args = {}) => {
    const sessionId = assertSessionId(args.sessionId);
    const code = typeof args.code === 'string' ? args.code : '';
    if (!code.trim()) throw new Error('code 必须是非空字符串');
    if (code.length > 500000) throw new Error('code 过长（上限 500000 字符）；请拆分调用');
    if (args.args !== undefined && (args.args === null || typeof args.args !== 'object' || Array.isArray(args.args))) {
      throw new Error('args 必须是 JSON 对象（不能是数组或 null）');
    }
    const timeoutMs = intArg(args.timeoutMs, 'timeoutMs', { def: 60000, min: 1000, max: 600000 });
    const env = await easyedaInvokeJs({ sessionId, code, args: args.args, timeoutMs, env: process.env });
    if (!env || env.ok !== true) {
      const codeName = env && env.error && env.error.code ? env.error.code : 'EASYEDA_INVOKE_FAILED';
      const e = new Error('立创EDA JS 执行失败 [' + codeName + ']：' + cliErrorMessage(env));
      e.code = codeName;
      throw e;
    }
    return {
      ok: true, sessionId, value: env.value === undefined ? null : env.value,
      logs: Array.isArray(env.logs) ? env.logs : [], durationMs: env.durationMs ?? null,
      warning: 'ok:true 只表示 JS 正常返回；不等于原理图/PCB 修改已通过 DRC 或已保存。超时的调用可能仍在编辑器里执行。',
    };
  },
};

// ---------- snapshot ----------
function buildSnapshotCode(limit) {
  return [
    '// AXIOM_EASYEDA_SNAPSHOT',
    'const __limit = ' + JSON.stringify(limit) + ';',
    'const __warnings = [];',
    'const __err = (e) => (e && e.message) ? String(e.message) : String(e);',
    'const __safe = async (label, fn, fallback) => { try { return await fn(); } catch (e) { __warnings.push(label + ": " + __err(e)); return fallback; } };',
    'const __arr = (v) => Array.isArray(v) ? v : [];',
    'const __out = {};',
    'let __p = {};',
    '__p = (await __safe("dmt_Project.getCurrentProjectInfo", () => eda.dmt_Project.getCurrentProjectInfo(), {})) || {};',
    '__out.project = { friendlyName: __p.friendlyName ?? null, uuid: __p.uuid ?? null };',
    'const __boards = await __safe("dmt_Board.getAllBoardsInfo", () => eda.dmt_Board.getAllBoardsInfo(), null);',
    'if (__boards !== null) __out.boards = __arr(__boards).map(b => ({ name: b.name ?? null, uuid: b.uuid ?? null, schematicUuid: b.schematic?.uuid ?? null, pcbUuid: b.pcb?.uuid ?? null }));',
    'const __schs = await __safe("dmt_Schematic.getAllSchematicsInfo", () => eda.dmt_Schematic.getAllSchematicsInfo(), null);',
    'if (__schs !== null) __out.schematics = __arr(__schs).map(s => ({ name: s.name ?? null, uuid: s.uuid ?? null, pageCount: Array.isArray(s.page) ? s.page.length : null }));',
    'const __pages = await __safe("dmt_Schematic.getAllSchematicPagesInfo", () => eda.dmt_Schematic.getAllSchematicPagesInfo(), null);',
    'if (__pages !== null) __out.pages = __arr(__pages).map(p => ({ name: p.name ?? null, uuid: p.uuid ?? null, parentSchematicUuid: p.parentSchematicUuid ?? null }));',
    'const __pcbs = await __safe("dmt_Pcb.getAllPcbsInfo", () => eda.dmt_Pcb.getAllPcbsInfo(), null);',
    'if (__pcbs !== null) __out.pcbs = __arr(__pcbs).map(p => ({ name: p.name ?? null, uuid: p.uuid ?? null }));',
    'const __comps = await __safe("sch_PrimitiveComponent.getAll", () => eda.sch_PrimitiveComponent.getAll(undefined, true), null);',
    'if (__comps !== null) {',
    '  const arr = __arr(__comps);',
    '  const byType = {};',
    '  const counts = {};',
    '  for (const c of arr) { const t = c && c.componentType ? String(c.componentType) : "unknown"; byType[t] = (byType[t] || 0) + 1; if (c && c.net) counts[String(c.net)] = (counts[String(c.net)] || 0) + 1; }',
    '  const parts = arr.filter(c => c && c.componentType === "part");',
    '  __out.schematic = { primitiveCount: arr.length, byType, partCount: parts.length, listedPartCount: Math.min(parts.length, __limit), parts: parts.slice(0, __limit).map(c => ({ designator: c.designator ?? null, name: c.component?.name ?? null, value: c.name ?? null, footprint: c.footprint?.name ?? null, net: c.net ?? null, x: c.x ?? null, y: c.y ?? null, rotation: c.rotation ?? null })), netHints: { source: "sch_PrimitiveComponent.net", authoritative: false, counts: Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, __limit).map(e => ({ net: e[0], count: e[1] })) } };',
    '}',
    'const __wires = await __safe("sch_PrimitiveWire.getAll", () => eda.sch_PrimitiveWire.getAll(), null);',
    'if (__wires !== null) { if (!__out.schematic) __out.schematic = {}; __out.schematic.wireCount = __arr(__wires).length; }',
    'const __pc = await __safe("pcb_PrimitiveComponent.getAll", () => eda.pcb_PrimitiveComponent.getAll(), null);',
    'const __nets = await __safe("pcb_Net.getAllNets", () => eda.pcb_Net.getAllNets(), null);',
    'const __pcb = {};',
    'if (__pc !== null) __pcb.componentCount = __arr(__pc).length;',
    'if (__nets === null) { __pcb.netCount = null; __warnings.push("pcb_Net.getAllNets 返回 null（空板或 PCB 尚未就绪），不能当作 0 个网络"); } else { const ns = __arr(__nets); __pcb.netCount = ns.length; __pcb.nets = ns.slice().sort((a, b) => Number(b.length || 0) - Number(a.length || 0)).slice(0, __limit).map(n => ({ net: n.net ?? null, length: n.length ?? null })); }',
    '__out.pcb = __pcb;',
    '__out.warnings = __warnings;',
    '__out.note = "原理图统计仅覆盖当前已加载的图页；netHints 来自器件 net 字段的计数，不是权威网表。空工程可能让 PCB SDK 抛 TypeError，错误保留在 warnings 中，不代表数量为零。";',
    'return __out;',
  ].join('\n');
}

const snapshotTool = {
  name: 'easyeda_snapshot',
  title: '读取立创EDA工程快照',
  description: '只读读取指定可见会话的项目名、板/图页、原理图器件（位号/元件名/封装/net/坐标）、netHints 提示和 PCB 器件/网络统计。仅覆盖已加载图页，非权威网表；空板 SDK 异常会列在 warnings。',
  category: CATEGORY,
  risk: 'read',
  parameters: O({
    sessionId: S('要读取的会话 ID（用 easyeda_list_sessions 获取）'),
    limit: N('最多列出的器件/网络条数，默认 100，范围 0–300', { minimum: 0, maximum: 300 }),
  }, ['sessionId']),
  handler: async (args = {}) => {
    const sessionId = assertSessionId(args.sessionId);
    const limit = intArg(args.limit, 'limit', { def: 100, min: 0, max: 300 });
    const env = await easyedaInvokeJs({ sessionId, code: buildSnapshotCode(limit), timeoutMs: 60000, env: process.env });
    if (!env || env.ok !== true) throw new Error('读取工程快照失败：' + cliErrorMessage(env));
    if (!env.value || typeof env.value !== 'object') throw new Error('快照脚本没有返回对象；会话可能仍在加载，稍后重试。');
    return {
      ok: true, sessionId, ...env.value,
      logs: Array.isArray(env.logs) ? env.logs : [], durationMs: env.durationMs ?? null,
    };
  },
};

// ---------- open_new_project ----------
function buildReadyCode(waitMs) {
  return [
    '// AXIOM_EASYEDA_WAIT_READY',
    'const __deadline = Date.now() + ' + waitMs + ';',
    'let __last = null;',
    'while (Date.now() < __deadline) {',
    '  try { const p = await eda.dmt_Project.getCurrentProjectInfo(); if (p && p.friendlyName) return { ready: true, friendlyName: p.friendlyName, uuid: p.uuid ?? null }; } catch (e) { __last = e; }',
    '  await new Promise(r => setTimeout(r, 400));',
    '}',
    'throw new Error("等待工程加载超时：" + ' + waitMs + ' + " ms" + (__last ? "；" + String(__last.message || __last) : ""));',
  ].join('\n');
}

async function closeRawOwnedSession(sessionId) {
  let list = await rawSessionList();
  let entry = list.find((s) => s.sessionId === sessionId) || null;
  if (!entry) {
    const ledger = null; // ledger bookkeeping is the caller's job
    return { closed: true, alreadyClosed: true, method: 'not-found' };
  }
  if (entry.origin !== 'cli' || entry.headless !== true) {
    throw new Error('拒绝关闭不是由 CLI 以 headless 方式创建的会话（origin/headless 不符）：' + sessionId);
  }
  let method = 'close';
  await runEasyeda(['session', 'close', '--session', sessionId, '--destroy', 'true'], { timeoutMs: 15000 });
  let gone = await waitForSessionGone(sessionId, 12, 250);
  if (!gone) {
    await runEasyeda(['session', 'abort', '--session', sessionId], { timeoutMs: 15000 });
    method = 'close+abort';
    gone = await waitForSessionGone(sessionId, 16, 300);
  }
  if (!gone) throw new Error('会话仍在 CLI 列表里，未确认关闭：' + sessionId);
  return { closed: true, alreadyClosed: false, method };
}

async function waitForSessionGone(sessionId, tries, delayMs) {
  for (let i = 0; i < tries; i++) {
    const list = await rawSessionList();
    if (!list.some((s) => s.sessionId === sessionId)) return true;
    await sleep(delayMs);
  }
  return false;
}

function dropLedgerSession(ctx, sessionId) {
  const ledger = readLedger(ctx);
  if (ledger.sessions[sessionId]) {
    delete ledger.sessions[sessionId];
    writeLedger(ctx, ledger);
  }
}

const openTool = {
  name: 'easyeda_open_new_project',
  title: '新建并打开空白立创EDA工程',
  description: '在的工作区内新建一个不存在的 .eprj3 空工程目录（默认 easyeda-projects/<name>-<时间>），用官方 CLI 以 headless 方式打开得到独立会话，并等待默认 Board1/Schematic1/PCB1 就绪。只创建空骨架，不放置任何器件；不会触碰已有用户会话。',
  category: CATEGORY,
  risk: 'write',
  parameters: O({
    name: S('可选：工程显示名，最多 80 字；不填用目录名'),
    directory: S('可选：工作区内不存在的相对目录，不能是绝对路径或含 ..；默认自动生成'),
    waitMs: N('等待编辑器加载并物化工程的毫秒数，默认 20000，范围 3000–60000', { minimum: 3000, maximum: 60000 }),
  }),
  handler: async (args = {}, ctx = {}) => {
    if (!ctx || !ctx.workspacePath) throw new Error('当前会话没有工作区路径，无法新建 EasyEDA 工程');
    const waitMs = intArg(args.waitMs, 'waitMs', { def: 20000, min: 3000, max: 60000 });
    const folder = createProjectFolder({ workspace: ctx.workspacePath, name: args.name, directory: args.directory });
    let sessionId = null;
    try {
      const opened = await runEasyeda(['open', '--path', folder.fileAbs, '--headless', 'true'], { timeoutMs: 30000 });
      if (!opened || opened.ok !== true) throw new Error('CLI 打开新建工程失败：' + cliErrorMessage(opened));
      sessionId = assertSessionId(opened.value && opened.value.sessionId);
      const ledger = readLedger(ctx);
      ledger.sessions[sessionId] = {
        sessionId, openedAt: new Date().toISOString(), workspace: path.resolve(ctx.workspacePath),
        projectDir: folder.dirRel, projectFile: folder.fileRel, projectName: folder.name,
        renderId: opened.value && opened.value.renderId ? opened.value.renderId : null,
        origin: 'cli', headless: true,
      };
      writeLedger(ctx, ledger);
      const readyEnv = await easyedaInvokeJs({ sessionId, code: buildReadyCode(waitMs), timeoutMs: waitMs + 3000, env: process.env });
      if (!readyEnv || readyEnv.ok !== true) {
        throw new Error('新工程已创建，但等待编辑器加载失败：' + cliErrorMessage(readyEnv));
      }
      const readyInfo = (readyEnv.value && typeof readyEnv.value === 'object') ? readyEnv.value : {};
      if (readyInfo.ready !== true) throw new Error('新工程在等待时间内未返回就绪标记');
      return {
        ok: true, sessionId, projectName: readyInfo.friendlyName || folder.name,
        projectUuid: readyInfo.uuid ?? null, projectDir: folder.dirRel, projectFile: folder.fileRel,
        ready: true, note: '新建的是空白骨架：默认 Board1 → Schematic1 空白页 P1 → PCB1，未放置器件。可用 easyeda_snapshot 读取，或用 easyeda_invoke_js 操作；写后务必自行校验/保存。',
      };
    } catch (e) {
      const notes = [];
      if (sessionId) {
        try { await closeRawOwnedSession(sessionId); } catch (ce) { notes.push('关闭新建会话失败：' + errText(ce)); }
        try { dropLedgerSession(ctx, sessionId); } catch (ce) { notes.push('清理会话账本失败：' + errText(ce)); }
      }
      try { if (fs.existsSync(folder.dirAbs)) deleteCreatedProject(ctx.workspacePath, folder.dirAbs); }
      catch (ce) { notes.push('清理新建项目目录失败：' + errText(ce)); }
      throw new Error(errText(e) + (notes.length ? '；清理提示：' + notes.join('；') : ''));
    }
  },
};

// ---------- close_session ----------
const closeTool = {
  name: 'easyeda_close_session',
  title: '关闭本插件创建的立创EDA会话',
  description: '只能关闭 easyeda_open_new_project 创建并由本插件账本记录的会话。先 CLI 关闭窗口会话，再必要时 abort 自己创建的无头会话；绝不触碰用户已有会话。保留工程文件，不删除工作区内容。',
  category: CATEGORY,
  risk: 'write',
  parameters: O({ sessionId: S('easyeda_open_new_project 返回并记录在本插件账本里的会话 ID') }, ['sessionId']),
  handler: async (args = {}, ctx = {}) => {
    const sessionId = assertSessionId(args.sessionId);
    const ledger = readLedger(ctx);
    if (!ledger.sessions[sessionId]) throw new Error('只能关闭 easyeda_open_new_project 创建并记录的会话；此 sessionId 不在本插件账本中，拒绝操作。');
    const res = await closeRawOwnedSession(sessionId);
    dropLedgerSession(ctx, sessionId);
    return { ok: true, sessionId, closed: true, ...res };
  },
};

// ---------- export ----------
function exportExt(kind) { return kind === 'gerber' ? '.zip' : (kind === 'netlist' ? '.net' : '.csv'); }

function makeExportName(kind, fileName) {
  const ext = exportExt(kind);
  const raw = fileName === undefined || fileName === null ? '' : String(fileName).trim();
  if (raw && (raw === '.' || raw === '..' || /[\\/:*?"<>|\u0000-\u001f]/.test(raw) || raw.length > 140)) {
    throw new Error('fileName 只能是单个文件名，不能含路径、.. 或 Windows 非法字符');
  }
  let base = raw || ('easyeda_' + kind + '_' + Date.now());
  if (!base.toLowerCase().endsWith(ext)) base += ext;
  if (base.length > 160) throw new Error('导出文件名过长');
  return base;
}

function buildExportCode(kind, outputPath, netlistType) {
  return [
    '// AXIOM_EASYEDA_EXPORT',
    'const a = ' + JSON.stringify({ kind, outputPath, netlistType }) + ';',
    'let f = null;',
    'if (a.kind === "gerber") f = await eda.pcb_ManufactureData.getGerberFile(undefined);',
    'else if (a.kind === "bom") f = await eda.pcb_ManufactureData.getBomFile(undefined, "csv");',
    'else if (a.kind === "pick_and_place") f = await eda.pcb_ManufactureData.getPickAndPlaceFile(undefined, "csv");',
    'else if (a.kind === "netlist") f = await eda.sch_ManufactureData.getNetlistFile(undefined, a.netlistType);',
    'else throw new Error("未知的导出类型：" + a.kind);',
    'if (!f) throw new Error("EDA 没有返回 " + a.kind + " 的 File（空工程、数据未就绪或生成失败）。不会创建假的导出文件。");',
    'const saved = await eda.sys_FileSystem.saveFileToFileSystem(a.outputPath, f);',
    'if (saved !== true) throw new Error("saveFileToFileSystem 返回 false：路径不在白名单、外部交互权限不足或目标已存在。优先使用 CLI open 的会话；本插件不会覆盖已有文件。");',
    'return { saved: true, kind: a.kind };',
  ].join('\n');
}

const exportTool = {
  name: 'easyeda_export',
  title: '导出立创EDA制造文件',
  description: '从指定会话导出 Gerber(.zip)、BOM(.csv)、贴片坐标(.csv) 或网表(.net)，写入当前工作区的相对目录（默认 easyeda-exports），不覆盖既有文件。官方 API 写文件路径受客户端白名单/权限限制；优先对 easyeda_open_new_project 的自建 CLI 会话使用。BOM/PnP 为 UTF-16LE 制表符文本，本工具不解析其内容。',
  category: CATEGORY,
  risk: 'write',
  parameters: O({
    sessionId: S('要导出的立创EDA会话 ID'),
    kind: { type: 'string', enum: EXPORT_KINDS, description: 'gerber=Gerber zip；bom=BOM csv；pick_and_place=贴片坐标 csv；netlist=网表' },
    outputDir: S('可选：工作区内相对输出目录，默认 easyeda-exports；避免使用用户主目录等需审批位置'),
    fileName: S('可选：纯文件名，不能含目录；无扩展名时会自动补 .zip/.csv/.net'),
    netlistType: { type: 'string', enum: NETLIST_TYPES, description: '可选：仅 netlist 有效，默认 Protel2' },
    timeoutMs: N('可选：调用超时（毫秒），默认 60000，范围 5000–300000', { minimum: 5000, maximum: 300000 }),
  }, ['sessionId', 'kind']),
  handler: async (args = {}, ctx = {}) => {
    const sessionId = assertSessionId(args.sessionId);
    const kind = String(args.kind || '');
    if (!EXPORT_KINDS.includes(kind)) throw new Error('kind 必须是 gerber、bom、pick_and_place 或 netlist 之一');
    if (!ctx || !ctx.workspacePath) throw new Error('当前会话没有工作区路径，无法导出文件');
    const netlistType = args.netlistType === undefined ? 'Protel2' : String(args.netlistType);
    if (!NETLIST_TYPES.includes(netlistType)) throw new Error('netlistType 必须是：' + NETLIST_TYPES.join(', '));
    const outputDir = (args.outputDir === undefined || args.outputDir === null || args.outputDir === '') ? 'easyeda-exports' : args.outputDir;
    const info = resolveWorkspaceSubdir(ctx.workspacePath, outputDir);
    const name = makeExportName(kind, args.fileName);
    const abs = path.join(info.absolute, name);
    const rel = path.relative(info.workspace, abs).split(path.sep).join('/');
    if (path.dirname(abs) !== info.absolute || !rel) throw new Error('导出路径非法');
    if (fs.existsSync(abs)) throw new Error('目标文件已存在，拒绝覆盖：' + rel);
    const timeoutMs = intArg(args.timeoutMs, 'timeoutMs', { def: 60000, min: 5000, max: 300000 });
    fs.mkdirSync(info.absolute, { recursive: true });
    const env = await easyedaInvokeJs({ sessionId, code: buildExportCode(kind, abs, netlistType), timeoutMs, env: process.env });
    if (!env || env.ok !== true) throw new Error('导出失败：' + cliErrorMessage(env));
    let st;
    try { st = fs.statSync(abs); } catch (e) { throw new Error('JS 返回成功，但没有在工作区找到导出文件：' + rel + '。可能是 saveFile 被客户端拒绝或写入位置不同。'); }
    if (!st.isFile() || st.size <= 0) throw new Error('导出文件为空或不是普通文件：' + rel);
    return { ok: true, kind, file: rel, bytes: st.size, netlistType: kind === 'netlist' ? netlistType : undefined, note: '文件已写入工作区；请检查内容后再用于制造。BOM/贴片坐标是官方 CSV 输出，未做内容重写。' };
  },
};

export default function register(api) {
  for (const tool of [statusTool, listSessionsTool, docTool, snapshotTool, invokeTool, openTool, closeTool, exportTool]) {
    api.registerTool(tool);
  }
}
