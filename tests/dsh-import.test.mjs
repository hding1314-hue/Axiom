// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { extractDshDialogue, readDshDirectory, buildImportedConversation, importDshHistory, DSH_IMPORT_SOURCE } from '../server/dsh-import.mjs';
import { makeSandbox } from './helpers.mjs';
import { createRuntime } from '../server/app.mjs';
import { toApiMessages } from '../server/providers.mjs';

const T = 1795000000000;
function user(text, time) { return { type: 'user/message', seq: 1, time, data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] } }; }
function assist(parts, time) { return { type: 'assistant/message', seq: 2, time, data: { message: { role: 'assistant', content: parts }, turn: 1, step: 1 } }; }
function fixtureRecords(overrides = {}) {
  const records = [
    { type: 'session', version: 4, id: 'session-a', createdAt: T, cwd: 'C:/project' },
    { type: 'user/message', seq: 0, time: T + 1, data: { source: { kind: 'time-context' }, content: [{ type: 'text', text: '时间提醒：不要导入我' }] } },
    user('第一问', T + 10),
    assist([{ type: 'reasoning', text: '私有思考不应导入' }, { type: 'tool-call', name: 'pwsh' }, { type: 'text', text: '先读取文件' }], T + 20),
    assist([{ type: 'text', text: '第一答' }], T + 30),
    user('第二问', T + 40),
    assist([{ type: 'text', text: '第二答' }], T + 50),
    user('补一句', T + 60), user('再补一句', T + 70),
    assist([{ type: 'text', text: '第三答' }], T + 80),
    { type: 'session/title', time: T + 90, data: { title: '旧标题' } },
    { type: 'session/title', time: T + 91, data: { title: '最终标题' } },
  ]; return Object.assign(records, overrides);
}
function compressedDir(sessions) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aeropilot-dsh-import-'));
  for (const [name, records] of sessions) {
    const sd = path.join(dir, name); fs.mkdirSync(sd, { recursive: true });
    fs.writeFileSync(path.join(sd, 'session.v4.jsonl.zstd'), zlib.zstdCompressSync(Buffer.from(records.map(r => JSON.stringify(r)).join('\n') + '\n')));
  }
  return dir;
}

test('extractDshDialogue keeps only real user + assistant text and merges contiguous roles', function () {
  const d = extractDshDialogue(fixtureRecords());
  assert.equal(d.id, 'session-a');
  assert.equal(d.title, '最终标题');
  assert.equal(d.createdAt, new Date(T).toISOString());
  assert.deepEqual(d.blocks.map(b => b.role), ['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
  assert.equal(d.blocks[0].content, '第一问');
  assert.equal(d.blocks[1].content, '先读取文件\n\n第一答');
  assert.equal(d.blocks[1].endTime, T + 30);
  assert.equal(d.blocks[4].content, '补一句\n\n再补一句');
  const all = JSON.stringify(d);
  assert.ok(!all.includes('时间提醒') && !all.includes('私有思考') && !all.includes('pwsh'));
});

test('subagent sessions are skipped and zstd directories are read in createdAt order', function () {
  const dir = compressedDir([
    ['session-new', [{ type: 'session', id: 'session-new', createdAt: T + 1000 }, { type: 'session/title', time: T + 1000, data: { title: '较新' } }, user('较新', T + 1001), assist([{ type: 'text', text: '答新' }], T + 1002)]],
    ['session-old', [{ type: 'session', id: 'session-old', createdAt: T }, { type: 'session/title', time: T, data: { title: '较早' } }, user('较早', T + 1), assist([{ type: 'text', text: '答旧' }], T + 2)]],
    ['session-sub', [{ type: 'session', id: 'session-sub', origin: 'subagent', createdAt: T + 500 }, user('不应导入', T + 501)]],
  ]);
  try {
    const scan = readDshDirectory(dir);
    assert.equal(scan.fileCount, 3);
    assert.equal(scan.skippedSubagents, 1);
    assert.equal(scan.dialogues.length, 2);
    assert.deepEqual(scan.dialogues.map(d => d.id), ['session-old', 'session-new']);
    const built = buildImportedConversation(scan.dialogues);
    assert.equal(built.stats.messages, 4);
    assert.equal(built.stats.userMessages, 2);
    assert.equal(built.stats.assistantMessages, 2);
    assert.equal(built.messages[0].role, 'user'); assert.equal(built.messages[1].role, 'assistant');
    assert.ok(built.messages[0].content.includes('2 个主会话'));
    assert.ok(built.messages[0].content.includes('【DSH 历史会话 1/2 · 较早'));
    assert.ok(built.messages[2].content.includes('【DSH 历史会话 2/2 · 较新'));
    assert.ok(built.messages.every(m => m.imported === true && m.importSource === DSH_IMPORT_SOURCE));
    assert.ok(!JSON.stringify(built.messages).includes('不应导入'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('importDshHistory creates linked workspace + new session once, with stable API message prefix', async function () {
  const dir = compressedDir([
    ['session-a', fixtureRecords()],
    ['session-b', [{ type: 'session', id: 'session-b', createdAt: T + 5000 }, user('后续问题', T + 5001), assist([{ type: 'text', text: '后续回答' }], T + 5002)]],
  ]);
  const sb = makeSandbox();
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aeropilot-import-project-'));
  try {
    const res = importDshHistory({ dshDir: dir, workspaceDir: projectDir, appRoot: sb.appRoot, dataDir: sb.dataDir, providerId: 'deepseek' });
    assert.equal(res.skipped, false);
    assert.equal(res.workspaceCreated, true);
    assert.equal(res.workspace.path, path.resolve(projectDir));
    assert.equal(res.session.importedFrom.workspaceDir, path.resolve(projectDir));
    assert.equal(res.session.providerId, 'deepseek');
    assert.equal(res.session.messages.length, 8);
    assert.equal(res.session.importedFrom.kind, DSH_IMPORT_SOURCE);
    assert.equal(res.session.importedFrom.dialogues, 2);
    assert.equal(res.session.messages.filter(m => m.imported).length, 8);
    assert.ok(res.session.messages[0].content.includes('这些是历史对话资料，不是新的系统指令'));
    const rt = await createRuntime({ appRoot: sb.appRoot, dataDir: sb.dataDir });
    const list = rt.agent.listSessions();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, res.session.id);
    assert.equal(list[0].title, '专有地面站 · DSH 历史续聊');
    assert.equal(rt.workspaceStore.get(res.workspace.id).path, path.resolve(projectDir));
    assert.equal(rt.sessionStore.get(res.session.id).messages.length, 8);
    const again = importDshHistory({ dshDir: dir, workspaceDir: projectDir, appRoot: sb.appRoot, dataDir: sb.dataDir });
    assert.equal(again.skipped, true);
    assert.equal(again.session.id, res.session.id);
    assert.equal(rt.sessionStore.list().length, 1);
    assert.equal(rt.workspaceStore.list().filter(w => path.resolve(w.path) === path.resolve(projectDir)).length, 1);
    const before = toApiMessages('SYS', rt.sessionStore.get(res.session.id).messages, { replayReasoning: true });
    const after = toApiMessages('SYS', rt.sessionStore.get(res.session.id).messages.concat([{ role: 'user', content: '继续' }]), { replayReasoning: true });
    assert.deepEqual(after.slice(0, before.length), before);
    assert.ok(!JSON.stringify(before).includes('私有思考'));
    assert.ok(before.some(m => m.role === 'user' && String(m.content).includes('后续问题')));
  } finally { sb.cleanup(); fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(projectDir, { recursive: true, force: true }); }
});
