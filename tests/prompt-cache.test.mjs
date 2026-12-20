// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startTestServer, waitFor } from './helpers.mjs';
import { buildSystemPrompt, buildEphemeralContext } from '../server/prompt.mjs';
import { toApiMessages } from '../server/providers.mjs';

const pause = (ms) => new Promise(r => setTimeout(r, ms));

test('提示词前缀稳定：不再注入实时时间，协作动态上下文不进系统前缀', async () => {
  const t = await startTestServer();
  try {
    const workspace = t.runtime.workspaceStore.list()[0];
    const settings = t.runtime.settingsStore.get();
    const startedAt = '2026-12-18T07:00:00.000Z';
    const args = { workspace, plugins: t.runtime.pluginManager, settings, appRoot: t.sandbox.appRoot, sessionStartedAt: startedAt };
    const a = buildSystemPrompt(args);
    await pause(25);
    const b = buildSystemPrompt(args);
    assert.equal(a, b, '同一会话、相同设置下系统提示必须逐字符相同');
    assert.match(a, /会话起始时间（UTC）：2026-12-18T07:00:00\.000Z/);
    assert.doesNotMatch(a, /本地时间参考/);
    const noStart = buildSystemPrompt({ ...args, sessionStartedAt: null });
    assert.doesNotMatch(noStart, /会话起始时间（UTC）/);
    const withCollabArg = buildSystemPrompt({ ...args, collabContext: 'DYNAMIC_COLLAB_SHOULD_NOT_BE_HERE' });
    assert.doesNotMatch(withCollabArg, /DYNAMIC_COLLAB_SHOULD_NOT_BE_HERE/);
    const dyn = '## 多会话协作组（已启用）\n- 共享文件：prop.md';
    const ep = buildEphemeralContext({ collabContext: dyn });
    assert.match(ep, /多会话协作组/);
    assert.match(ep, /该请求时点的快照/);
    assert.equal(buildEphemeralContext({ collabContext: '   ' }), '');
    const h = [{ role: 'user', content: '第一问' }, { role: 'assistant', content: '答' }, { role: 'user', content: '第二问' }];
    const m0 = toApiMessages(a, h);
    assert.equal(m0.length, 4);
    assert.equal(m0.filter(x => x.role === 'system').length, 1);
    const m1 = toApiMessages(a, h, { ephemeralContext: ep });
    assert.equal(m1.length, 5);
    assert.equal(m1[0].content, a);
    assert.deepEqual(m1.slice(1, -1), m0.slice(1));
    assert.equal(m1.at(-1).role, 'system');
    assert.equal(m1.at(-1).content, ep);
  } finally { await t.close(); }
});

test('主循环回归：连续请求的 system + history 是下一次请求的严格前缀，协作上下文只追加在末尾', async () => {
  const seen = [];
  const fake = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')); seen.push(body); const k = seen.length;
    const emit = (o) => res.write('data: ' + JSON.stringify(o) + '\n\n');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (k === 1) {
      await pause(45); // 若有人回退成每步 new Date()，时钟差会让前缀不一致
      emit({ choices: [{ delta: { reasoning_content: '先算一下。', content: '我来调用计算器。' } }] });
      emit({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_cache_1', type: 'function', function: { name: 'aero_orbit_circular', arguments: '{"altitudeKm":200}' } }] } }] });
      emit({ choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 1000, completion_tokens: 20, total_tokens: 1020, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 1000 } });
    } else {
      emit({ choices: [{ delta: { content: '结果已核对。' } }] });
      emit({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1100, completion_tokens: 8, total_tokens: 1108, prompt_cache_hit_tokens: 1000, prompt_cache_miss_tokens: 100 } });
    }
    res.write('data: [DONE]\n\n'); res.end();
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const s = await startTestServer();
  try {
    let r = await s.call('/api/providers', { method: 'POST', body: { name: 'Local Cache Prefix Probe', baseUrl: 'http://127.0.0.1:' + fake.address().port + '/v1', model: 'cache-probe', contextWindow: 32000 } });
    assert.equal(r.status, 201); const providerId = r.data.provider.id;
    r = await s.call('/api/sessions', { method: 'POST', body: { providerId, approvalMode: 'auto' } });
    assert.equal(r.status, 201); const sid = r.data.session.id; const startedAt = r.data.session.createdAt;
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '200 km 圆轨道速度？' } });
    assert.equal(r.status, 202);
    let sess = await waitFor(async () => { const x = (await s.call('/api/sessions/' + sid)).data.session; return !x.busy && !x.pendingApproval && x.messages.length >= 4 ? x : null; }, 'prefix turn 1');
    assert.equal(seen.length, 2);
    assert.equal(seen[0].messages[0].role, 'system');
    assert.ok(seen[0].messages[0].content.includes('会话起始时间（UTC）：' + new Date(startedAt).toISOString()));
    assert.equal(seen[0].messages[0].content, seen[1].messages[0].content);
    assert.deepEqual(seen[1].messages.slice(0, seen[0].messages.length), seen[0].messages, '第二步请求应把第一步请求作为严格前缀');
    assert.equal(seen[1].messages.filter(m => m.role === 'system').length, 1);
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '继续' } });
    assert.equal(r.status, 202);
    sess = await waitFor(async () => { const x = (await s.call('/api/sessions/' + sid)).data.session; return !x.busy && !x.pendingApproval && x.messages.length >= 6 ? x : null; }, 'prefix turn 2');
    assert.equal(seen.length, 3);
    assert.deepEqual(seen[2].messages.slice(0, seen[1].messages.length), seen[1].messages, '下一轮用户消息之后仍应命中上一轮全部消息前缀');
    r = await s.call('/api/sessions', { method: 'POST', body: { providerId, approvalMode: 'auto' } });
    assert.equal(r.status, 201); const sid2 = r.data.session.id;
    r = await s.call('/api/collab', { method: 'PATCH', body: { enabled: true, sessionIds: [sid, sid2] } });
    assert.equal(r.status, 200);
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '检查协作索引' } });
    assert.equal(r.status, 202);
    sess = await waitFor(async () => { const x = (await s.call('/api/sessions/' + sid)).data.session; return !x.busy && !x.pendingApproval && x.messages.length >= 8 ? x : null; }, 'prefix turn 3');
    assert.equal(seen.length, 4);
    assert.deepEqual(seen[3].messages.slice(0, seen[2].messages.length), seen[2].messages);
    assert.equal(seen[3].messages[0].content, seen[0].messages[0].content, '开启协作也不能改变系统前缀');
    assert.equal(seen[3].messages.filter(m => m.role === 'system').length, 2);
    const tail = seen[3].messages.at(-1);
    assert.equal(tail.role, 'system'); assert.match(tail.content, /多会话协作组/);
    assert.equal(JSON.stringify(sess).includes('多会话协作组'), false, '内部快照不应暴露为对话内容');
    const storedAfter3 = s.runtime.sessionStore.get(sid);
    const lastUser3 = [...storedAfter3.messages].reverse().find(m => m.role === 'user');
    assert.match(lastUser3?.requestContext || '', /多会话协作组/, '快照必须持久化在首次发送的边界消息上');
    assert.equal(lastUser3.content, '检查协作索引', '快照不能污染用户可见正文');

    // Regression: the first collaboration request used to end with a transient system tail.
    // The next request omitted that tail, so request N was not a prefix of N+1. Keeping the
    // exact snapshot on the boundary message fixes the chain.
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '协作状态未变，继续。' } });
    assert.equal(r.status, 202);
    sess = await waitFor(async () => { const x = (await s.call('/api/sessions/' + sid)).data.session; return !x.busy && !x.pendingApproval && x.messages.length >= 10 ? x : null; }, 'prefix turn 4 with collab');
    assert.equal(seen.length, 5);
    assert.deepEqual(seen[4].messages.slice(0, seen[3].messages.length), seen[3].messages, '协作开启后的下一次完整请求必须以前一次请求为严格前缀');
    for (let i = 1; i < seen.length; i++) {
      assert.deepEqual(seen[i].tools, seen[0].tools, '工具定义与顺序必须在各步逐字节一致');
      assert.equal(seen[i].model, seen[0].model); assert.equal(seen[i].temperature, seen[0].temperature);
      assert.equal(seen[i].stream, true); assert.deepEqual(seen[i].stream_options, seen[0].stream_options);
    }
    assert.equal(seen[4].messages.filter(m => m.role === 'system').length, 2, '上下文未变时不应重复堆叠快照');
    const storedAfter4 = s.runtime.sessionStore.get(sid);
    assert.equal(storedAfter4.messages.filter(m => m.requestContext).length, 1, '未变化的快照继续复用');

    r = await s.call('/api/collab', { method: 'PATCH', body: { enabled: false } });
    assert.equal(r.status, 200);
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '关闭协作后继续。' } });
    assert.equal(r.status, 202);
    sess = await waitFor(async () => { const x = (await s.call('/api/sessions/' + sid)).data.session; return !x.busy && !x.pendingApproval && x.messages.length >= 12 ? x : null; }, 'prefix turn 5 after collab off');
    assert.equal(seen.length, 6);
    assert.equal(seen[5].messages.filter(m => m.role === 'system').length, 1, '协作关闭后历史快照应清理，避免模型误以为协作仍开启');
    assert.equal(JSON.stringify(seen[5].messages).includes('多会话协作组'), false);
    assert.equal(s.runtime.sessionStore.get(sid).messages.some(m => m.requestContext), false);
  } finally { await s.close(); await new Promise(r => fake.close(r)); }
});
