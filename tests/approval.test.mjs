// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { startTestServer, waitFor } from './helpers.mjs';

test('审批与只读保护闭环：批准落盘、拒绝不落盘、只读拦截写工具', async () => {
  const seen = [];
  let reqNo = 0;
  const approvedText = 'approved content from local fake model\n';
  const deniedText = 'this must never be written\n';
  const blockedText = 'readonly must never be written\n';
  const fake = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    seen.push(body); reqNo++; const n = reqNo;
    const emit = (o) => res.write('data: ' + JSON.stringify(o) + '\n\n');
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    if (n === 1 || n === 3 || n === 5) {
      const args = JSON.stringify(n === 1 ? { path: 'approved.md', content: approvedText } : n === 3 ? { path: 'denied.md', content: deniedText } : { path: 'blocked.md', content: blockedText });
      emit({ choices: [{ delta: { content: '准备写入文件。' } }] });
      emit({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_fake_' + n, type: 'function', function: { name: 'write_file', arguments: args } }] } }] });
      emit({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
    } else {
      emit({ choices: [{ delta: { reasoning_content: '核对工具结果。' } }] });
      emit({ choices: [{ delta: { content: '第 ' + n + ' 次模型响应完成。' } }] });
      emit({ choices: [{ delta: {}, finish_reason: 'stop' }] });
    }
    res.write('data: [DONE]\n\n'); res.end();
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const s = await startTestServer();
  try {
    const wdir = path.join(s.sandbox.tmp, 'approval-workspace'); fs.mkdirSync(wdir);
    let r = await s.call('/api/workspaces', { method: 'POST', body: { name: '审批测试工作区', dir: wdir } });
    assert.equal(r.status, 201); const wsid = r.data.workspace.id;
    r = await s.call('/api/providers', { method: 'POST', body: { name: 'Local Fake Model', baseUrl: 'http://127.0.0.1:' + fake.address().port + '/v1', model: 'fake-test', contextWindow: 32000 } });
    assert.equal(r.status, 201); const pid = r.data.provider.id;
    assert.equal(r.data.provider.hasKey, false);
    r = await s.call('/api/sessions', { method: 'POST', body: { workspaceId: wsid, providerId: pid, approvalMode: 'ask' } });
    assert.equal(r.status, 201); const sid = r.data.session.id;
    const get = async () => (await s.call('/api/sessions/' + sid)).data.session;
    const pending = async () => waitFor(async () => { const x = await get(); return x.pendingApproval && !x.busy ? x : null; }, 'pending approval');
    const done = async (n) => waitFor(async () => { const x = await get(); return !x.busy && !x.pendingApproval && x.messages.length >= n ? x : null; }, 'turn done ' + n);

    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '请写入 approved.md' } });
    assert.equal(r.status, 202);
    let sess = await pending();
    assert.equal(sess.messages.length, 2);
    assert.equal(sess.pendingApproval.items.length, 1);
    assert.equal(sess.pendingApproval.items[0].name, 'write_file');
    assert.equal(sess.pendingApproval.items[0].toolCallId, 'call_fake_1');
    assert.equal(fs.existsSync(path.join(wdir, 'approved.md')), false, '审批前不应写文件');
    const approvalid = sess.pendingApproval.id;
    r = await s.call('/api/sessions/' + sid + '/approval', { method: 'POST', body: { approvalId: approvalid, decision: 'approve' } });
    assert.equal(r.status, 200);
    sess = await done(4);
    assert.equal(fs.readFileSync(path.join(wdir, 'approved.md'), 'utf8'), approvedText);
    assert.equal(sess.messages[2].role, 'tool');
    assert.equal(sess.messages[2].ok, true);
    assert.ok(!sess.messages[2].denied);
    assert.match(sess.messages[2].content, /已写入/);
    assert.match(sess.messages[3].content, /第 2 次模型响应完成/);
    assert.equal(sess.messages[3].reasoning, '核对工具结果。');

    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '请写入 denied.md' } });
    assert.equal(r.status, 202);
    sess = await pending();
    assert.equal(sess.messages.length, 6);
    assert.equal(sess.pendingApproval.items[0].toolCallId, 'call_fake_3');
    assert.equal(fs.existsSync(path.join(wdir, 'denied.md')), false, '拒绝前不应写文件');
    r = await s.call('/api/sessions/' + sid + '/approval', { method: 'POST', body: { approvalId: sess.pendingApproval.id, decision: 'deny' } });
    assert.equal(r.status, 200);
    sess = await done(8);
    assert.equal(fs.existsSync(path.join(wdir, 'denied.md')), false, '拒绝后也不应写文件');
    assert.equal(sess.messages[6].denied, true);
    assert.equal(sess.messages[6].ok, false);
    assert.match(sess.messages[6].content, /拒绝/);
    assert.match(sess.messages[7].content, /第 4 次模型响应完成/);
    assert.equal(sess.lastError, null);
    assert.equal(seen.length, 4);
    assert.equal(seen[0].messages.some(m => m.role === 'system'), true);
    assert.ok(seen[0].tools.some(t => t.function && t.function.name === 'write_file'));
    assert.ok(seen[1].messages.some(m => m.role === 'tool' && m.tool_call_id === 'call_fake_1'));
    assert.ok(seen[3].messages.some(m => m.role === 'tool' && m.tool_call_id === 'call_fake_3'));

    r = await s.call('/api/sessions/' + sid, { method: 'PATCH', body: { approvalMode: 'readonly' } });
    assert.equal(r.status, 200);
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '只读模式下请写入 blocked.md' } });
    assert.equal(r.status, 202);
    sess = await waitFor(async () => { const x = await get(); return !x.busy && x.messages.length >= 12 ? x : null; }, 'readonly blocked turn');
    assert.ok(!sess.pendingApproval);
    assert.equal(sess.messages[10].role, 'tool');
    assert.equal(sess.messages[10].toolCallId, 'call_fake_5');
    assert.equal(sess.messages[10].ok, false);
    assert.equal(sess.messages[10].denied, true);
    assert.match(sess.messages[10].content, /只读模式/);
    assert.equal(fs.existsSync(path.join(wdir, 'blocked.md')), false);
    assert.equal(sess.lastError, null);
    assert.equal(seen.length, 6);
    assert.ok(seen[5].messages.some(m => m.role === 'tool' && m.tool_call_id === 'call_fake_5'));
  } finally { await s.close(); await new Promise(r => fake.close(r)); }
});
