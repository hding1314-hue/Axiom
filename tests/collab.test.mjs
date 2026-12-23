// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer } from './helpers.mjs';
import { filterSkillsForSettings, selectedSkillLibraryIds } from '../server/skill-libraries.mjs';
import { buildSystemPrompt } from '../server/prompt.mjs';

function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
function withTimeout(promise, ms, label) { let timer; return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('超时: ' + label)), ms); })]).finally(() => clearTimeout(timer)); }
function planFor(tool, id, args) { return { tc: { id, name: tool.name, arguments: JSON.stringify(args) }, name: tool.name, title: tool.title, risk: tool.risk, status: 'run', args, tool }; }

test('主题与技能库设置：持久化、原子校验、只启用所选库并拦截未启用技能的 load_skill', async () => {
  const t = await startTestServer();
  try {
    const boot = (await t.call('/api/bootstrap')).data;
    assert.equal(boot.settings.theme, 'dark');
    assert.equal(boot.settings.skillLibraries.selected, null);
    assert.equal(boot.skills.length, 70);
    assert.equal(boot.skillLibraryCatalog.length, 17);
    const prop = boot.skillLibraryCatalog.find(x => x.id === 'aero-propulsion');
    assert.ok(prop); assert.equal(prop.skillCount, 5); assert.equal(prop.skills.length, 5);
    assert.equal(boot.skillLibraryCatalog.find(x => x.id === 'mission-skills').skillCount, 7);
    const playbooks = boot.skillLibraryCatalog.find(x => x.id === 'aero-engineering-playbooks');
    assert.ok(playbooks); assert.equal(playbooks.skillCount, 7); assert.equal(playbooks.skills.length, 7);

    let r = await t.call('/api/settings', { method: 'PATCH', body: { theme: 'light' } });
    assert.equal(r.status, 200); assert.equal(r.data.settings.theme, 'light');
    assert.equal(JSON.parse(fs.readFileSync(t.runtime.settingsStore.file, 'utf8')).theme, 'light');
    r = await t.call('/api/settings', { method: 'PATCH', body: { theme: 'solar' } });
    assert.equal(r.status, 400);
    r = await t.call('/api/settings', { method: 'PATCH', body: { theme: 'dark', skillLibraries: { selected: ['aero-propulsion', 'does-not-exist'] } } });
    assert.equal(r.status, 400);
    let st = (await t.call('/api/settings')).data.settings;
    assert.equal(st.theme, 'light'); assert.equal(st.skillLibraries.selected, null);

    r = await t.call('/api/settings', { method: 'PATCH', body: { skillLibraries: { selected: ['aero-propulsion', 'aero-propulsion'] } } });
    assert.equal(r.status, 200); assert.deepEqual(r.data.settings.skillLibraries.selected, ['aero-propulsion']);
    st = (await t.call('/api/settings')).data.settings;
    assert.deepEqual([...selectedSkillLibraryIds(st)], ['aero-propulsion']);
    const filtered = filterSkillsForSettings(t.runtime.pluginManager.listSkills(), st);
    assert.equal(filtered.length, 5); assert.ok(filtered.every(x => x.library === 'aero-propulsion'));
    const workspace = t.runtime.workspaceStore.list()[0];
    const prompt = buildSystemPrompt({ workspace, plugins: t.runtime.pluginManager, settings: st, appRoot: t.sandbox.appRoot });
    assert.match(prompt, /liquid-engine-cycles/); assert.doesNotMatch(prompt, /orbital-mechanics/);

    const sr = await t.call('/api/sessions', { method: 'POST', body: { title: '技能库测试' } });
    assert.equal(sr.status, 201); const sid = sr.data.session.id;
    const lt = t.runtime.builtins.find(x => x.name === 'load_skill'); assert.ok(lt);
    let out = await t.runtime.agent._execute(sid, planFor(lt, 'call_skill_blocked', { name: 'orbital-mechanics' }));
    assert.equal(out.ok, true); assert.match(out.content, /不属于当前设置启用的技能库/);
    out = await t.runtime.agent._execute(sid, planFor(lt, 'call_skill_allowed', { name: 'liquid-engine-cycles' }));
    assert.equal(out.ok, true); assert.match(out.content, /# 技能：/); assert.match(out.content, /liquid-engine-cycles/);

    r = await t.call('/api/settings', { method: 'PATCH', body: { skillLibraries: { selected: [] } } });
    assert.equal(r.status, 200); st = (await t.call('/api/settings')).data.settings;
    assert.equal(filterSkillsForSettings(t.runtime.pluginManager.listSkills(), st).length, 0);
    const p2 = buildSystemPrompt({ workspace, plugins: t.runtime.pluginManager, settings: st, appRoot: t.sandbox.appRoot });
    assert.match(p2, /未启用任何领域技能库/); assert.doesNotMatch(p2, /liquid-engine-cycles/);
    out = await t.runtime.agent._execute(sid, planFor(lt, 'call_skill_none', { name: 'liquid-engine-cycles' }));
    assert.equal(out.ok, true); assert.match(out.content, /不属于当前设置启用的技能库/);

    r = await t.call('/api/settings', { method: 'PATCH', body: { skillLibraries: { selected: null } } });
    assert.equal(r.status, 200); assert.equal(r.data.settings.skillLibraries.selected, null);
    assert.equal(filterSkillsForSettings(t.runtime.pluginManager.listSkills(), t.runtime.settingsStore.get()).length, 70);
    r = await t.call('/api/settings', { method: 'PATCH', body: { skillLibraries: { selected: 'aero-propulsion' } } });
    assert.equal(r.status, 400);
  } finally { await t.close(); }
});

test('多会话协作：同文件跨会话互斥与拒绝、同会话重入不丢外层锁、非成员放行、共享索引登记/裁剪/清空', async () => {
  const t = await startTestServer();
  const gate = deferred();
  let original = null; let writeTool = null;
  try {
    const idOf = async (title) => { const r = await t.call('/api/sessions', { method: 'POST', body: { title } }); assert.equal(r.status, 201); return r.data.session.id; };
    const s1 = await idOf('推进组'); const s2 = await idOf('结构组'); const s3 = await idOf('旁观者');

    let r = await t.call('/api/collab', { method: 'PATCH', body: { enabled: 'yes' } });
    assert.equal(r.status, 400);
    r = await t.call('/api/collab', { method: 'PATCH', body: { enabled: true, sessionIds: [s1, 'no-such-session'] } });
    assert.equal(r.status, 400); assert.match(r.data.error, /不存在的会话/);
    assert.equal(t.runtime.settingsStore.get().collab.enabled, false, '校验失败不能留下 enabled 半更新');
    r = await t.call('/api/collab', { method: 'PATCH', body: { enabled: true, sessionIds: [s1, s2] } });
    assert.equal(r.status, 200); assert.equal(r.data.collab.enabled, true); assert.deepEqual(r.data.collab.sessionIds, [s1, s2]);
    assert.deepEqual(t.runtime.settingsStore.get().collab.sessionIds, [s1, s2]);

    // 未启用协作时不会获取租约。
    const preSettings = structuredClone(t.runtime.settingsStore.get()); preSettings.collab.enabled = false;
    assert.equal(t.runtime.collab.acquire(preSettings, { sessionId: s1, sessionTitle: '推进组', toolName: 'write_file', toolCallId: 'pre', paths: [path.join(t.sandbox.tmp, 'x.md')] }).lease, null);

    const ws = t.runtime.workspaceStore.list()[0].path;
    const shared = path.join(ws, 'collab-shared.md'); const other = path.join(ws, 'collab-other.md');
    fs.writeFileSync(shared, '初始内容\n', 'utf8'); fs.writeFileSync(other, '另一个文件\n', 'utf8');
    writeTool = t.runtime.builtins.find(x => x.name === 'write_file'); const readTool = t.runtime.builtins.find(x => x.name === 'read_file');
    assert.ok(writeTool && readTool); original = writeTool.handler;
    let entered = deferred();
    writeTool.handler = async (args, ctx) => { entered.resolve(); await gate.promise; return original(args, ctx); };

    const p1 = t.runtime.agent._execute(s1, planFor(writeTool, 'call_lock_write', { path: shared, content: '由推进组写入\n' }));
    await withTimeout(entered.promise, 5000, 'write_file 进入阻塞 handler');
    let snap = (await t.call('/api/collab')).data.collab;
    assert.equal(snap.activeLeases.length, 1); assert.equal(snap.activeLeases[0].sessionId, s1);
    const outerLeaseId = snap.activeLeases[0].leaseId; assert.ok(outerLeaseId);

    // 同一会话再次读同一文件应允许，且不能覆盖/提前释放外层写锁。
    const same = await t.runtime.agent._execute(s1, planFor(readTool, 'call_lock_same', { path: shared }));
    assert.equal(same.ok, true); assert.match(same.content, /初始内容/);
    snap = (await t.call('/api/collab')).data.collab;
    assert.equal(snap.activeLeases.length, 1, '同会话只读重入后外层写租约仍在');
    assert.equal(snap.activeLeases[0].leaseId, outerLeaseId);

    const blocked = await t.runtime.agent._execute(s2, planFor(readTool, 'call_lock_blocked', { path: shared }));
    assert.equal(blocked.ok, false); assert.equal(blocked.collabBlocked, true); assert.match(blocked.content, /文件占用冲突/); assert.match(blocked.content, /推进组/);
    const otherRes = await t.runtime.agent._execute(s2, planFor(readTool, 'call_lock_other', { path: other }));
    assert.equal(otherRes.ok, true); assert.match(otherRes.content, /另一个文件/);
    const outsider = await t.runtime.agent._execute(s3, planFor(readTool, 'call_lock_outsider', { path: shared }));
    assert.equal(outsider.ok, true); assert.match(outsider.content, /初始内容/); assert.equal(outsider.collabBlocked, undefined);

    gate.resolve(); writeTool.handler = original;
    const res1 = await p1; assert.equal(res1.ok, true); assert.match(res1.content, /collab-shared\.md/);
    snap = (await t.call('/api/collab')).data.collab; assert.equal(snap.activeLeases.length, 0, '工具成功后释放租约');
    const nowRead = await t.runtime.agent._execute(s2, planFor(readTool, 'call_lock_after', { path: shared }));
    assert.equal(nowRead.ok, true); assert.match(nowRead.content, /由推进组写入/);

    snap = (await t.call('/api/collab')).data.collab;
    const sf = snap.sharedFiles.find(f => f.name === 'collab-shared.md'); assert.ok(sf);
    assert.equal(sf.path, path.resolve(shared));
    assert.deepEqual(sf.usedBy.map(x => x.sessionId).sort(), [s1, s2].sort());
    assert.ok(snap.sharedFiles.some(f => f.name === 'collab-other.md'));
    assert.ok(fs.existsSync(path.join(t.runtime.dataDir, 'collab-state.json')));
    const ctx1 = t.runtime.collab.promptContext(s1, t.runtime.settingsStore.get());
    assert.match(ctx1, /多会话协作组/); assert.match(ctx1, /推进组/); assert.match(ctx1, /collab-shared\.md/);
    assert.equal(t.runtime.collab.promptContext(s3, t.runtime.settingsStore.get()), '');

    // 从组里移除 s2 后，共享索引只保留仍在组内的 s1 使用记录。
    r = await t.call('/api/collab', { method: 'PATCH', body: { sessionIds: [s1] } });
    assert.equal(r.status, 200); assert.deepEqual(r.data.collab.sessionIds, [s1]);
    assert.ok(r.data.collab.sharedFiles.every(f => f.usedBy.every(u => u.sessionId === s1)));
    assert.equal(t.runtime.collab.promptContext(s2, t.runtime.settingsStore.get()), '');

    r = await t.call('/api/collab', { method: 'PATCH', body: { enabled: false } });
    assert.equal(r.status, 200); assert.equal(r.data.collab.enabled, false); assert.deepEqual(r.data.collab.sessionIds, [s1]);
    assert.equal(t.runtime.collab.promptContext(s1, t.runtime.settingsStore.get()), '');

    r = await t.call('/api/collab', { method: 'PATCH', body: { enabled: true } });
    assert.equal(r.status, 200); assert.equal(r.data.collab.enabled, true);
    const del = await t.call('/api/sessions/' + s1, { method: 'DELETE' }); assert.equal(del.status, 200);
    const stAfterDel = (await t.call('/api/settings')).data.settings;
    assert.deepEqual(stAfterDel.collab.sessionIds, []);
    const afterDel = (await t.call('/api/collab')).data.collab;
    assert.equal(afterDel.sharedCount, 0); assert.equal(afterDel.sharedFiles.length, 0);

    // 清空共享索引 API。
    r = await t.call('/api/collab', { method: 'PATCH', body: { enabled: true, sessionIds: [s2, s3] } }); assert.equal(r.status, 200);
    await t.runtime.agent._execute(s2, planFor(readTool, 'call_clear_prepare', { path: other }));
    let snap2 = (await t.call('/api/collab')).data.collab; assert.ok(snap2.sharedCount >= 1);
    r = await t.call('/api/collab/clear-shared', { method: 'POST' });
    assert.equal(r.status, 200); assert.equal(r.data.collab.sharedCount, 0); assert.equal(r.data.collab.sharedFiles.length, 0);
  } finally {
    gate.resolve(); if (writeTool && original) writeTool.handler = original;
    await t.close();
  }
});
