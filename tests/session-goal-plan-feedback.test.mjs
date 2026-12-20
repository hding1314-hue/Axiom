// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { startTestServer, waitFor } from './helpers.mjs';
import { buildEphemeralContext } from '../server/prompt.mjs';

const pause = (ms) => new Promise(r => setTimeout(r, ms));

test('buildEphemeralContext：目标与计划模式是逐请求快照，默认/关闭时与旧输出逐字符一致', () => {
  assert.equal(buildEphemeralContext(), '');
  assert.equal(buildEphemeralContext({}), '');
  const collab = '## 多会话协作组（已启用）\n- 共享文件：a.md';
  const old = buildEphemeralContext({ collabContext: collab });
  assert.equal(buildEphemeralContext({ collabContext: collab, goal: '   ', planMode: false }), old);
  assert.ok(old.includes(collab));
  const goal = buildEphemeralContext({ goal: '  完成可复用地面站软件\n包含风险与验证计划。  ', planMode: false });
  assert.match(goal, /^## 本次请求的运行时上下文/);
  assert.match(goal, /## 本会话的长期目标（用户设置）\n完成可复用地面站软件\n包含风险与验证计划。/);
  assert.doesNotMatch(goal, /当前处于计划模式/);
  const both = buildEphemeralContext({ collabContext: collab, goal: '实现方案 A', planMode: true });
  assert.match(both, /多会话协作组/);
  assert.match(both, /实现方案 A/);
  assert.match(both, /## 当前处于计划模式（只读）/);
  assert.match(both, /写入或执行工具会被拒绝/);
  assert.ok(both.indexOf('多会话协作组') < both.indexOf('本会话的长期目标'));
  assert.ok(both.indexOf('本会话的长期目标') < both.indexOf('当前处于计划模式'));
});

test('会话目标/计划模式 API：默认值、校验、持久化、busy 与 pending 保护', async () => {
  const t = await startTestServer();
  try {
    let r = await t.call('/api/sessions', { method: 'POST', body: { title: '目标计划 API' } });
    assert.equal(r.status, 201);
    const id = r.data.session.id;
    assert.equal(r.data.session.goal, null);
    assert.equal(r.data.session.planMode, false);

    r = await t.call('/api/sessions/' + id, { method: 'PATCH', body: { goal: '  完成可复用地面站软件  ', planMode: true } });
    assert.equal(r.status, 200);
    assert.equal(r.data.session.goal, '完成可复用地面站软件');
    assert.equal(r.data.session.planMode, true);
    assert.equal(t.runtime.sessionStore.get(id).goal, '完成可复用地面站软件');
    assert.equal(t.runtime.sessionStore.get(id).planMode, true);

    r = await t.call('/api/sessions/' + id, { method: 'PATCH', body: { goal: 'x'.repeat(2000) } });
    assert.equal(r.status, 200); assert.equal(r.data.session.goal.length, 2000);
    r = await t.call('/api/sessions/' + id, { method: 'PATCH', body: { goal: 'x'.repeat(2001) } });
    assert.equal(r.status, 400); assert.match(r.data.error, /2000/);
    for (const bad of [1, 'true', {}, [], null]) {
      r = await t.call('/api/sessions/' + id, { method: 'PATCH', body: { planMode: bad } });
      assert.equal(r.status, 400, 'planMode 非法值 ' + JSON.stringify(bad));
      assert.match(r.data.error, /计划模式必须是布尔值/);
    }
    for (const bad of [1, true, {}, []]) {
      r = await t.call('/api/sessions/' + id, { method: 'PATCH', body: { goal: bad } });
      assert.equal(r.status, 400);
      assert.match(r.data.error, /长期目标必须是字符串或 null/);
    }
    r = await t.call('/api/sessions/' + id, { method: 'PATCH', body: { goal: '   ' } });
    assert.equal(r.status, 200); assert.equal(r.data.session.goal, null, '空白 goal 存储为 null');
    r = await t.call('/api/sessions/' + id, { method: 'PATCH', body: { goal: null } });
    assert.equal(r.status, 200); assert.equal(r.data.session.goal, null);

    t.runtime.agent.busy.add(id);
    r = await t.call('/api/sessions/' + id, { method: 'PATCH', body: { planMode: false } });
    assert.equal(r.status, 409); assert.equal(r.data.code, 'busy');
    t.runtime.agent.busy.delete(id);

    let pending = t.runtime.sessionStore.get(id); pending.pendingApproval = { id: 'approval-x' }; t.runtime.sessionStore.save(pending);
    r = await t.call('/api/sessions/' + id, { method: 'PATCH', body: { planMode: false } });
    assert.equal(r.status, 409); assert.equal(r.data.code, 'pending');
    pending = t.runtime.sessionStore.get(id); pending.pendingApproval = null; t.runtime.sessionStore.save(pending);

    r = await t.call('/api/sessions/' + id, { method: 'PATCH', body: { planMode: false } });
    assert.equal(r.status, 200); assert.equal(r.data.session.planMode, false);
  } finally { await t.close(); }
});

test('计划模式只读：写入/执行在权限层之前被拒绝，只读工具仍可运行，退出后恢复', async () => {
  const t = await startTestServer();
  try {
    const ws = t.runtime.workspaceStore.list()[0];
    const id = t.runtime.sessionStore.create({ title: '计划模式拦截', workspaceId: ws.id, providerId: 'mock' }).id;
    let s = t.runtime.sessionStore.get(id);
    s.planMode = true; s.approvalMode = 'auto'; t.runtime.sessionStore.save(s);
    const settings = t.runtime.settingsStore.get();
    const w = t.runtime.agent._plan({ id: 'call_w', name: 'write_file', arguments: JSON.stringify({ path: 'plan-block.txt', content: '不应被写入' }) }, s, settings);
    assert.equal(w.status, 'denied');
    assert.equal(w.permissionRule, 'plan_mode');
    assert.match(w.denialReason, /计划模式/);
    assert.match(w.denialReason, /只允许只读工具/);
    const e = t.runtime.agent._plan({ id: 'call_e', name: 'run_powershell', arguments: JSON.stringify({ command: 'echo blocked' }) }, s, settings);
    assert.equal(e.status, 'denied'); assert.equal(e.permissionRule, 'plan_mode');
    const rd = t.runtime.agent._plan({ id: 'call_r', name: 'list_directory', arguments: JSON.stringify({ path: '.' }) }, s, settings);
    assert.equal(rd.status, 'run');
    assert.equal(t.runtime.agent._plan({ id: 'call_bad', name: 'write_file', arguments: '{}' }, s, settings).status, 'invalid');
    s.planMode = false; t.runtime.sessionStore.save(s);
    assert.equal(t.runtime.agent._plan({ id: 'call_after', name: 'write_file', arguments: JSON.stringify({ path: 'plan-block.txt', content: 'ok' }) }, s, settings).status, 'run');
  } finally { await t.close(); }
});

test('真实 Agent 请求：目标与计划作为请求末尾快照送达；修改后旧前缀保持，清空后移除；不进系统提示', async () => {
  const seen = [];
  const fake = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')); seen.push(body);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: '收到，这是计划草案。' } }] }) + '\n\n');
    res.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 120, completion_tokens: 8, total_tokens: 128 } }) + '\n\n');
    res.write('data: [DONE]\n\n'); res.end();
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const t = await startTestServer();
  try {
    let r = await t.call('/api/providers', { method: 'POST', body: { name: 'Goal Context Probe', baseUrl: 'http://127.0.0.1:' + fake.address().port + '/v1', model: 'goal-probe', contextWindow: 32000 } });
    assert.equal(r.status, 201); const providerId = r.data.provider.id;
    r = await t.call('/api/sessions', { method: 'POST', body: { providerId, approvalMode: 'auto', title: '长期目标与计划快照' } });
    assert.equal(r.status, 201); const sid = r.data.session.id;
    r = await t.call('/api/sessions/' + sid, { method: 'PATCH', body: { goal: '完成一个可复用的地面站软件', planMode: true } });
    assert.equal(r.status, 200);
    r = await t.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '先给我调研计划。' } });
    assert.equal(r.status, 202);
    let s = await waitFor(async () => { const x = (await t.call('/api/sessions/' + sid)).data.session; return !x.busy && x.messages.length >= 2 ? x : null; }, 'goal turn 1');
    assert.equal(seen.length, 1);
    const firstSys = seen[0].messages[0];
    assert.equal(firstSys.role, 'system');
    assert.doesNotMatch(firstSys.content, /完成一个可复用的地面站软件/);
    assert.ok(seen[0].messages.some(m => m.role === 'system' && m.content.includes('## 本会话的长期目标（用户设置）\n完成一个可复用的地面站软件')));
    assert.ok(seen[0].messages.some(m => m.role === 'system' && m.content.includes('## 当前处于计划模式（只读）')));
    let stored = t.runtime.sessionStore.get(sid);
    assert.match(stored.messages[0].requestContext || '', /完成一个可复用的地面站软件/);
    assert.match(stored.messages[0].requestContext || '', /当前处于计划模式/);
    assert.equal(JSON.stringify(s).includes('本会话的长期目标'), false, 'publicSession 不把 requestContext 暴露为正文');

    // 修改目标并退出计划模式：新快照落在新消息边界，旧请求仍为严格前缀（缓存友好）。
    r = await t.call('/api/sessions/' + sid, { method: 'PATCH', body: { goal: '新的目标：完成地面站联调', planMode: false } });
    assert.equal(r.status, 200);
    r = await t.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '更新目标后继续。' } });
    assert.equal(r.status, 202);
    s = await waitFor(async () => { const x = (await t.call('/api/sessions/' + sid)).data.session; return !x.busy && x.messages.length >= 4 ? x : null; }, 'goal turn 2');
    assert.equal(seen.length, 2);
    assert.deepEqual(seen[1].messages.slice(0, seen[0].messages.length), seen[0].messages, '改目标/退计划不能破坏前一次请求前缀');
    assert.ok(seen[1].messages.some(m => m.role === 'system' && m.content.includes('新的目标：完成地面站联调')));
    const newestCtx = seen[1].messages.filter(m => m.role === 'system' && m.content.includes('当前处于计划模式')).length;
    assert.equal(newestCtx, 1, '只有旧快照保留计划模式；新的快照不再声称计划模式');

    // 清空目标并退出计划：旧快照被清理，后续请求不再带目标/计划运行时上下文。
    r = await t.call('/api/sessions/' + sid, { method: 'PATCH', body: { planMode: false, goal: null } });
    assert.equal(r.status, 200);
    r = await t.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '普通问题。' } });
    assert.equal(r.status, 202);
    s = await waitFor(async () => { const x = (await t.call('/api/sessions/' + sid)).data.session; return !x.busy && x.messages.length >= 6 ? x : null; }, 'goal turn 3');
    assert.equal(seen.length, 3);
    assert.equal(seen[2].messages.some(m => typeof m.content === 'string' && (m.content.includes('本会话的长期目标') || m.content.includes('当前处于计划模式'))), false);
    stored = t.runtime.sessionStore.get(sid);
    assert.ok(stored.messages.every(m => !m.requestContext));
  } finally {
    try { await t.close(); } finally { await new Promise(r => fake.close(r)); }
  }
});

test('会话反馈 API：仅本机 JSONL 追加、关联会话元数据、拒绝空值与超长', async () => {
  const t = await startTestServer();
  try {
    let r = await t.call('/api/sessions', { method: 'POST', body: { title: '反馈测试会话' } });
    const sid = r.data.session.id;
    r = await t.call('/api/sessions/' + sid, { method: 'PATCH', body: { goal: null } });
    const file = path.join(t.runtime.dataDir, 'feedback.jsonl');
    r = await t.call('/api/feedback', { method: 'POST', body: { text: '  使用说明很清晰，希望多写示例。  ', sessionId: sid } });
    assert.equal(r.status, 201); assert.equal(r.data.ok, true); assert.match(r.data.feedback.id, /^fb_/);
    assert.equal(typeof r.data.feedback.createdAt, 'string');
    let lines = fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].text, '使用说明很清晰，希望多写示例。');
    assert.equal(lines[0].sessionId, sid);
    assert.equal(lines[0].sessionTitle, '反馈测试会话');
    assert.equal(typeof lines[0].messageCount, 'number');
    assert.equal(typeof lines[0].appVersion, 'string');
    assert.ok(!JSON.stringify(r.data).includes('使用说明很清晰'), '响应不回显反馈正文');

    r = await t.call('/api/feedback', { method: 'POST', body: { text: '匿名意见', sessionId: 'ses_missing_xyz' } });
    assert.equal(r.status, 201);
    lines = fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(lines.length, 2); assert.equal(lines[1].sessionId, null); assert.equal(lines[1].sessionTitle, '');
    assert.equal(lines[1].messageCount, 0);
    for (const body of [{}, { text: '   ' }, { text: 123 }, { text: 'x'.repeat(4001) }]) {
      r = await t.call('/api/feedback', { method: 'POST', body });
      assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
    }
    assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 2, '非法反馈不能写盘');
    assert.equal(logFilesExist(t.runtime.dataDir), true);
  } finally { await t.close(); }
});

function logFilesExist(dataDir) { return fs.existsSync(path.join(dataDir, 'feedback.jsonl')); }

test('前端五项契约：根菜单保留 文件/选择文件/目标/计划/反馈，文件选择复用附件选择器', async () => {
  const src = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  const start = src.indexOf('function composerCommandItems(view)');
  const end = src.indexOf('function commandMenuVisibleItems()', start);
  const block = src.slice(start, end);
  const rootStart = block.indexOf('const active = state.activeSession;');
  assert.ok(start >= 0 && end > start && rootStart >= 0);
  const root = block.slice(rootStart);
  for (const id of ['root-file', 'root-file-pick', 'root-goal', 'root-plan', 'root-feedback']) assert.ok(root.includes("id: '" + id + "'"), id);
  assert.equal((root.match(/id: 'root-/g) || []).length, 5);
  assert.ok(root.includes("title: '选择文件'") && root.includes("desc: '进入文件资源管理器选择'") && root.includes("action: 'pick-files'"));
  assert.ok(src.includes("if (item.action === 'pick-files') { closeComposerMenu(true); renderApp(); await handleAction('pick-attachments'); return; }"));
  assert.ok(src.includes('id="attachment-input"') && src.includes('multiple hidden'));
  for (const old of ['root-calc', 'root-skills', 'root-model', 'root-permission', 'root-settings', 'root-usage', 'root-export', 'root-theme', 'root-new-chat']) assert.ok(!root.includes(old), old);
  for (const marker of ["group: '添加'", "title: '文件'", "title: '目标'", "title: '计划'", "title: '反馈'", "action: 'goal'", "action: 'plan'", "action: 'feedback'", '计划模式已开启', '发送关于当前会话的反馈']) assert.ok(root.includes(marker), marker);
  for (const marker of ['function sessionIntentHtml', 'function goalDialogHtml', 'function feedbackDialogHtml', 'data-form="goal-editor"', 'data-form="feedback-editor"', 'id="goal-editor-input"', 'id="feedback-editor-input"', 'maxlength="2000"', 'maxlength="4000"', '不会自动上传或发送给模型', 'data-action="toggle-plan-mode"', 'data-action="edit-session-goal"', 'function openGoalEditorDialog', 'function saveGoalEditor', 'function openFeedbackDialog', 'async function saveFeedbackEditor', 'async function toggleSessionPlanMode']) assert.ok(src.includes(marker), marker);
  const css = fs.readFileSync(new URL('../web/styles.css', import.meta.url), 'utf8');
  for (const marker of ['.session-intent', '.intent-dialog-layer', '.intent-dialog-scrim', '.intent-dialog', '@media(max-width:540px)', '.session-intent{position:relative;z-index:21', '.chat-body:has(.session-intent) .calc-window']) assert.ok(css.includes(marker), marker);
  const guideStart = src.indexOf('const GUIDE_HTML =');
  const guide = src.slice(guideStart, guideStart + 80000);
  assert.ok(guide.includes('选择文件（进入文件资源管理器选择）') && guide.includes('目标（长期任务目标）') && guide.includes('计划（只读计划模式）') && guide.includes('反馈（本机保存）'));
  assert.ok(!guide.includes('导出 Markdown 或新建任务'));
});
