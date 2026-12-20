// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, makeTempDir, ROOT } from './helpers.mjs';

let mockDir = '';
let mockCli = '';
let stateFile = '';
let prevCliPath;
let prevStatePath;

function initialState() {
  return {
    counter: 0,
    invocations: [],
    sessions: {
      'user-session-1': {
        sessionId: 'user-session-1', renderId: 'render-user-1', status: 'alive', headless: false,
        origin: 'ui', path: 'C:\\secret\\my-board.eprj3', title: '我的板 | 嘉立创EDA(专业版) - V4.1.126',
      },
    },
  };
}
function resetState() { fs.writeFileSync(stateFile, JSON.stringify(initialState()), 'utf8'); }
function readState() { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); }

before(() => {
  mockDir = makeTempDir('axiom-easyeda-mock-');
  mockCli = path.join(ROOT, 'tests', 'easyeda-pro.mock.mjs');
  assert.ok(fs.existsSync(mockCli), 'mock fixture exists');
  stateFile = path.join(mockDir, 'state.json');
  resetState();
  prevCliPath = process.env.AXIOM_EASYEDA_PRO_PATH;
  prevStatePath = process.env.AXIOM_EASYEDA_MOCK_STATE;
  process.env.AXIOM_EASYEDA_PRO_PATH = mockCli;
  process.env.AXIOM_EASYEDA_MOCK_STATE = stateFile;
});
beforeEach(() => resetState());
after(() => {
  if (prevCliPath === undefined) delete process.env.AXIOM_EASYEDA_PRO_PATH; else process.env.AXIOM_EASYEDA_PRO_PATH = prevCliPath;
  if (prevStatePath === undefined) delete process.env.AXIOM_EASYEDA_MOCK_STATE; else process.env.AXIOM_EASYEDA_MOCK_STATE = prevStatePath;
  try { fs.rmSync(mockDir, { recursive: true, force: true }); } catch {}
});

function callCtx(t, ws) {
  const ctx = { appRoot: ROOT, workspacePath: ws, plugins: t.runtime.pluginManager };
  const call = (name, args = {}) => t.runtime.agent.getTool(name).handler(args, ctx);
  return { ctx, call };
}
async function withServer(fn) {
  const t = await startTestServer();
  const ws = makeTempDir('axiom-easyeda-ws-');
  try { return await fn(t, ws); }
  finally {
    await t.close();
    try { fs.rmSync(ws, { recursive: true, force: true }); } catch {}
  }
}

test('easyeda-pro：加载 8 工具与 1 技能，doctor 与文档查询可用', async () => {
  await withServer(async (t, ws) => {
    const { call } = callCtx(t, ws);
    const boot = (await t.call('/api/bootstrap')).data;
    const mine = boot.tools.filter((x) => x.pluginId === 'easyeda-pro');
    assert.equal(mine.length, 8);
    const readNames = ['easyeda_status', 'easyeda_list_sessions', 'easyeda_doc', 'easyeda_snapshot'];
    const writeNames = ['easyeda_invoke_js', 'easyeda_open_new_project', 'easyeda_close_session', 'easyeda_export'];
    assert.deepEqual(mine.filter((x) => x.risk === 'read').map((x) => x.name).sort(), readNames.slice().sort());
    assert.deepEqual(mine.filter((x) => x.risk === 'write').map((x) => x.name).sort(), writeNames.slice().sort());
    for (const n of [...readNames, ...writeNames]) assert.ok(t.runtime.agent.getTool(n), n);
    const sk = boot.skills.find((x) => x.name === 'easyeda-pro');
    assert.ok(sk); assert.equal(sk.pluginId, 'easyeda-pro');
    assert.match(t.runtime.pluginManager.getSkillContent('easyeda-pro'), /尚未用本插件实证写原理图/);
    assert.ok(boot.plugins.find((x) => x.id === 'easyeda-pro').enabled);

    const st = await call('easyeda_status');
    assert.equal(st.ok, true); assert.equal(st.ready, true);
    assert.equal(st.connected, true); assert.equal(st.versionMatch, true);
    assert.equal(st.cliVersion, '4.1.126.mock');

    const quick = await call('easyeda_doc');
    assert.equal(quick.kind, 'quickstart');
    assert.ok(quick.classes.includes('eda.sch_PrimitiveComponent'));
    const search = await call('easyeda_doc', { query: 'getAll' });
    assert.equal(search.ok, true); assert.equal(search.result.matches[0].name, 'SCH_PrimitiveComponent');
    const cls = await call('easyeda_doc', { className: 'SCH_PrimitiveComponent' });
    assert.equal(cls.result.methods[0].name, 'getAll');
    const meth = await call('easyeda_doc', { className: 'SCH_PrimitiveComponent', methodName: 'getAll' });
    assert.equal(meth.kind, 'method'); assert.equal(meth.result.isAsync, true);
    const truncated = await call('easyeda_doc', { query: 'LARGE', maxChars: 500 });
    assert.equal(truncated.truncated, true); assert.equal(truncated.preview.length, 500);
    await assert.rejects(() => call('easyeda_doc', { query: 'x', className: 'Y' }), /二选一/);
    await assert.rejects(() => call('easyeda_doc', { methodName: 'getAll' }), /className/);

    const old = process.env.AXIOM_EASYEDA_PRO_PATH;
    try {
      process.env.AXIOM_EASYEDA_PRO_PATH = path.join(mockDir, 'no-such-lceda-pro.exe');
      const missing = await call('easyeda_status');
      assert.equal(missing.ok, false); assert.equal(missing.installed, false); assert.equal(missing.ready, false);
      assert.match(missing.message, /文件不存在或不可读/);
    } finally { process.env.AXIOM_EASYEDA_PRO_PATH = old; }
  });
});

test('easyeda-pro：会话列表脱敏，未记账会话不能被关闭', async () => {
  await withServer(async (t, ws) => {
    const { call } = callCtx(t, ws);
    const before = await call('easyeda_list_sessions');
    assert.equal(before.count, 1);
    const s = before.sessions[0];
    assert.equal(s.sessionId, 'user-session-1');
    assert.equal(s.title, '我的板');
    assert.equal(s.ownedByPlugin, false);
    assert.equal(s.headless, false);
    const text = JSON.stringify(before);
    assert.ok(!text.includes('secret') && !text.includes('render-user-1') && !text.includes('path'));
    assert.equal('path' in s, false); assert.equal('renderId' in s, false);
    await assert.rejects(() => call('easyeda_close_session', { sessionId: 'user-session-1' }), /只能关闭/);
    assert.ok(readState().sessions['user-session-1']);
  });
});

test('easyeda-pro：新建工程 -> 账本 -> 快照 -> invoke_js -> 关闭；路径不可逃逸', async () => {
  await withServer(async (t, ws) => {
    const { call } = callCtx(t, ws);
    const escapeTarget = path.resolve(ws, '..', 'easyeda-escape-target');
    await assert.rejects(() => call('easyeda_open_new_project', { directory: '../easyeda-escape-target', waitMs: 3000 }), /\.\./);
    assert.equal(fs.existsSync(escapeTarget), false);

    const opened = await call('easyeda_open_new_project', { name: 'Axiom 测试板', waitMs: 5000 });
    assert.equal(opened.ok, true); assert.equal(opened.ready, true);
    assert.equal(opened.sessionId, 'mock-session-1');
    assert.equal(opened.projectName, 'Axiom 测试板');
    assert.match(opened.projectFile, /\.eprj3$/);
    const absProj = path.join(ws, ...opened.projectFile.split('/'));
    assert.ok(fs.existsSync(absProj));
    const j = JSON.parse(fs.readFileSync(absProj, 'utf8'));
    assert.equal(j.name, 'Axiom 测试板'); assert.equal(j.format, 'folder');
    const ledgerFile = path.join(t.runtime.pluginManager.dataDir, 'easyeda-pro-owned-sessions.json');
    const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    assert.ok(ledger.sessions['mock-session-1']);
    assert.equal(ledger.sessions['mock-session-1'].origin, 'cli');

    const listed = await call('easyeda_list_sessions');
    const fresh = listed.sessions.find((x) => x.sessionId === 'mock-session-1');
    assert.equal(fresh.ownedByPlugin, true); assert.equal(fresh.headless, true);

    const snap = await call('easyeda_snapshot', { sessionId: opened.sessionId, limit: 1 });
    assert.equal(snap.ok, true); assert.equal(snap.project.friendlyName, 'Mock 测试板');
    assert.equal(snap.schematic.partCount, 2); assert.equal(snap.schematic.parts[0].designator, 'R1');
    assert.equal(snap.schematic.netHints.authoritative, false);
    assert.equal(snap.pcb.componentCount, 2);
    assert.ok(snap.warnings.some((x) => /pcb_Net/.test(x)));
    const inv = readState().invocations.at(-1);
    assert.match(inv.code, /AXIOM_EASYEDA_SNAPSHOT/); assert.match(inv.code, /const __limit = 1;/);

    const ran = await call('easyeda_invoke_js', { sessionId: opened.sessionId, code: 'return { got: __CLI__.args };', args: { hello: '世界' }, timeoutMs: 5000 });
    assert.equal(ran.ok, true); assert.deepEqual(ran.value.echoArgs, { hello: '世界' }); assert.equal(ran.value.codeLength, 'return { got: __CLI__.args };'.length);
    assert.equal(readState().invocations.at(-1).timeoutMs, 5000);
    await assert.rejects(() => call('easyeda_invoke_js', { sessionId: opened.sessionId, code: 'return 1;', args: { big: 'x'.repeat(13000) } }), /12000/);
    await assert.rejects(() => call('easyeda_invoke_js', { sessionId: 'mock-missing', code: 'return 1;' }), /SESSION_NOT_FOUND/);
    await assert.rejects(() => call('easyeda_invoke_js', { sessionId: '../bad', code: 'return 1;' }), /sessionId/);
    await assert.rejects(() => call('easyeda_invoke_js', { sessionId: opened.sessionId, code: '' }), /code/);

    const closed = await call('easyeda_close_session', { sessionId: opened.sessionId });
    assert.equal(closed.ok, true); assert.equal(closed.closed, true);
    assert.equal(readState().sessions[opened.sessionId], undefined);
    assert.equal((await call('easyeda_list_sessions')).sessions.some((x) => x.sessionId === opened.sessionId), false);
    const ledgerAfter = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    assert.equal(ledgerAfter.sessions[opened.sessionId], undefined);
    assert.ok(fs.existsSync(absProj), '关闭会话不删除工程文件');
    await assert.rejects(() => call('easyeda_close_session', { sessionId: opened.sessionId }), /只能关闭/);
  });
});

test('easyeda-pro：导出写入工作区、拒绝重名/逃逸/非法网表类型', async () => {
  await withServer(async (t, ws) => {
    const { call } = callCtx(t, ws);
    const opened = await call('easyeda_open_new_project', { name: 'Export test', directory: 'my-export-project', waitMs: 5000 });
    assert.equal(opened.ok, true);
    assert.equal(opened.projectDir, 'my-export-project');
    assert.equal(opened.projectFile, 'my-export-project/my-export-project.eprj3');
    const sid = opened.sessionId;

    const bom = await call('easyeda_export', { sessionId: sid, kind: 'bom', fileName: 'board-bom' });
    assert.equal(bom.ok, true); assert.equal(bom.file, 'easyeda-exports/board-bom.csv'); assert.ok(bom.bytes > 0);
    assert.equal(fs.readFileSync(path.join(ws, 'easyeda-exports', 'board-bom.csv'), 'utf8'), 'mock-bom-bytes\n');
    await assert.rejects(() => call('easyeda_export', { sessionId: sid, kind: 'bom', fileName: 'board-bom' }), /已存在/);
    const gerber = await call('easyeda_export', { sessionId: sid, kind: 'gerber', fileName: 'board-gerber.zip' });
    assert.equal(gerber.file, 'easyeda-exports/board-gerber.zip');
    const net = await call('easyeda_export', { sessionId: sid, kind: 'netlist', fileName: 'board.net', netlistType: 'JLCEDA' });
    assert.equal(net.file, 'easyeda-exports/board.net');
    await assert.rejects(() => call('easyeda_export', { sessionId: sid, kind: 'netlist', fileName: 'bad.net', netlistType: 'NOT_A_TYPE' }), /netlistType/);
    await assert.rejects(() => call('easyeda_export', { sessionId: sid, kind: 'bom', outputDir: '../outside' }), /\.\./);
    await assert.rejects(() => call('easyeda_export', { sessionId: sid, kind: 'bom', fileName: '../evil' }), /fileName/);
    await assert.rejects(() => call('easyeda_export', { sessionId: sid, kind: 'bom', fileName: 'sub/evil' }), /fileName/);
    await assert.rejects(() => call('easyeda_export', { sessionId: sid, kind: 'gerber', outputDir: path.join('C:', 'evil') }), /相对目录|必须/);
    assert.equal(fs.existsSync(path.resolve(ws, '..', 'outside')), false);
    const closed = await call('easyeda_close_session', { sessionId: sid });
    assert.equal(closed.closed, true);
  });
});
