// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { startTestServer, waitFor } from './helpers.mjs';

test('审批通过后等待工具执行仍占用 busy：并发写入/改删被拒绝，取消只跳过未开始调用，随后可继续对话', async () => {
  const seen = []; let reqNo = 0;
  const fake = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')); seen.push(body);
    const n = ++reqNo;
    const emit = (o) => res.write('data: ' + JSON.stringify(o) + '\n\n');
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    if (n === 1) {
      const argsA = JSON.stringify({ path: 'slow.md', content: 'first tool wrote content\n' });
      const argsB = JSON.stringify({ path: 'next.md', content: 'second tool must never run after cancel\n' });
      emit({ choices: [{ delta: { content: '准备写入两个文件。' } }] });
      emit({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_slow', type: 'function', function: { name: 'write_file', arguments: argsA } }] } }] });
      emit({ choices: [{ delta: { tool_calls: [{ index: 1, id: 'call_next', type: 'function', function: { name: 'write_file', arguments: argsB } }] } }] });
      emit({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
    } else {
      emit({ choices: [{ delta: { content: '恢复后的回答' } }] });
      emit({ choices: [{ delta: {}, finish_reason: 'stop' }] });
    }
    res.write('data: [DONE]\n\n'); res.end();
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const s = await startTestServer();
  const writeTool = s.runtime.builtins.find(x => x.name === 'write_file');
  const originalWrite = writeTool.handler;
  let releaseRaw; const gate = new Promise(r => { releaseRaw = r; }); let released = false;
  const release = () => { if (!released) { released = true; releaseRaw(); } };
  let entered = 0; let calls = 0;
  writeTool.handler = async (args, ctx) => { calls++; entered++; await gate; return originalWrite(args, ctx); };
  let approvalPromise = null;
  try {
    const wdir = path.join(s.sandbox.tmp, 'approval-concurrency-workspace'); fs.mkdirSync(wdir);
    let r = await s.call('/api/workspaces', { method: 'POST', body: { name: '审批并发测试区', dir: wdir } });
    assert.equal(r.status, 201); const wsid = r.data.workspace.id;
    r = await s.call('/api/providers', { method: 'POST', body: { name: 'Local Fake Concurrency', baseUrl: 'http://127.0.0.1:' + fake.address().port + '/v1', model: 'fake-concurrency', contextWindow: 32000 } });
    assert.equal(r.status, 201); const pid = r.data.provider.id;
    r = await s.call('/api/sessions', { method: 'POST', body: { workspaceId: wsid, providerId: pid, approvalMode: 'ask' } });
    assert.equal(r.status, 201); const sid = r.data.session.id;
    const get = async () => (await s.call('/api/sessions/' + sid)).data.session;

    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '请写入 slow.md 与 next.md。' } });
    assert.equal(r.status, 202);
    let sess = await waitFor(async () => { const x = await get(); return x.pendingApproval && !x.busy ? x : null; }, '两条写调用的待审批状态');
    assert.equal(sess.pendingApproval.items.length, 2);
    assert.deepEqual(sess.pendingApproval.items.map(i => i.toolCallId), ['call_slow', 'call_next']);
    assert.equal(fs.existsSync(path.join(wdir, 'slow.md')), false, '批准之前不应写入 slow.md');
    assert.equal(fs.existsSync(path.join(wdir, 'next.md')), false, '批准之前不应写入 next.md');
    const approvalId = sess.pendingApproval.id;

    approvalPromise = s.call('/api/sessions/' + sid + '/approval', { method: 'POST', body: { approvalId, decision: 'approve' } });
    await waitFor(() => entered > 0, '第一个工具进入慢执行');
    assert.equal(calls, 1, '此刻只有第一个写工具开始执行');
    assert.equal(fs.existsSync(path.join(wdir, 'next.md')), false);

    // 工具还在 await 中，会话必须保持 busy；所有会话修改入口与再次审批都要被 409 挡住。
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '并发插入的消息' } });
    assert.equal(r.status, 409); assert.equal(r.data.code, 'busy');
    r = await s.call('/api/sessions/' + sid, { method: 'PATCH', body: { title: '并发改名不应成功' } });
    assert.equal(r.status, 409); assert.equal(r.data.code, 'busy');
    r = await s.call('/api/sessions/' + sid + '/approval', { method: 'POST', body: { approvalId, decision: 'approve' } });
    assert.equal(r.status, 409); assert.equal(r.data.code, 'busy');
    r = await s.call('/api/sessions/' + sid, { method: 'DELETE' });
    assert.equal(r.status, 409); assert.equal(r.data.code, 'busy');
    assert.equal(fs.existsSync(path.join(wdir, 'slow.md')), false, '第一个写工具尚未释放 gate');

    r = await s.call('/api/sessions/' + sid + '/cancel', { method: 'POST' });
    assert.equal(r.status, 200); assert.equal(r.data.cancelled, true);
    r = await s.call('/api/sessions/' + sid + '/cancel', { method: 'POST' });
    assert.equal(r.status, 200); assert.equal(r.data.cancelled, false);
    sess = await get();
    assert.equal(sess.busy, true, '取消后慢工具尚未返回时 busy 不应提前解除');
    assert.equal(sess.pendingApproval, null);
    assert.equal(sess.messages.length, 2);

    release();
    const ar = await approvalPromise; approvalPromise = null;
    assert.equal(ar.status, 200);
    sess = await waitFor(async () => { const x = await get(); return !x.busy && x.messages.length === 4 ? x : null; }, '取消后的稳定态');
    assert.equal(sess.lastError, null);
    assert.equal(sess.pendingApproval, null);
    assert.equal(calls, 1, '取消后第二个工具绝不能进入 handler');
    assert.equal(fs.readFileSync(path.join(wdir, 'slow.md'), 'utf8'), 'first tool wrote content\n');
    assert.equal(fs.existsSync(path.join(wdir, 'next.md')), false, '取消后 next.md 不应存在');
    assert.equal(sess.messages.length, 4);
    assert.equal(sess.messages[0].role, 'user');
    assert.equal(sess.messages[1].role, 'assistant');
    assert.deepEqual(sess.messages[1].toolCalls.map(t => t.id), ['call_slow', 'call_next']);
    assert.equal(sess.messages[2].role, 'tool');
    assert.equal(sess.messages[2].toolCallId, 'call_slow');
    assert.equal(sess.messages[2].ok, true);
    assert.ok(!sess.messages[2].canceled);
    assert.equal(sess.messages[3].role, 'tool');
    assert.equal(sess.messages[3].toolCallId, 'call_next');
    assert.equal(sess.messages[3].ok, false);
    assert.equal(sess.messages[3].canceled, true);
    assert.match(sess.messages[3].content, /没有执行/);
    assert.equal(sess.busy, false);
    assert.equal(s.runtime.agent.busy.has(sid), false);
    assert.equal(s.runtime.agent.controllers.size, 0);
    assert.equal(seen.length, 1, '取消后不应继续请求模型');
    await new Promise(r => setTimeout(r, 200));
    assert.equal(seen.length, 1, '静默等待后模型请求数仍为 1');

    // 取消之后会话锁应释放：下一条用户消息可以正常完成新一轮，模型也能看见上一轮被取消的占位结果。
    writeTool.handler = originalWrite;
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '现在继续。' } });
    assert.equal(r.status, 202);
    sess = await waitFor(async () => { const x = await get(); return !x.busy && !x.pendingApproval && x.messages.length >= 6 ? x : null; }, '取消后的下一轮完成');
    assert.equal(seen.length, 2);
    assert.ok(seen[1].messages.some(m => m.role === 'tool' && m.tool_call_id === 'call_slow' && /已写入/.test(m.content)));
    assert.ok(seen[1].messages.some(m => m.role === 'tool' && m.tool_call_id === 'call_next' && /没有执行/.test(m.content)));
    assert.match(sess.messages[sess.messages.length - 1].content, /恢复后的回答/);
    assert.equal(sess.lastError, null);
    assert.equal(fs.existsSync(path.join(wdir, 'next.md')), false);
  } finally {
    release();
    writeTool.handler = originalWrite;
    if (approvalPromise) { try { await approvalPromise; } catch {} }
    await s.close();
    await new Promise(r => fake.close(r));
  }
});
