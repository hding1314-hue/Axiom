// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import http from 'node:http';
import { startTestServer, waitFor } from './helpers.mjs';

test('ask_user：Agent 发起提问 → 暂停会话 → 回答/跳过 → 继续本轮；界面字体缩放设置校验', async () => {
  const seen = [];
  let reqNo = 0;
  const fake = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    seen.push(body); reqNo++; const n = reqNo;
    const emit = (o) => res.write('data: ' + JSON.stringify(o) + '\n\n');
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    if (n === 1 || n === 3) {
      const args = JSON.stringify({
        question: n === 1 ? '喷管扩张比选 10 还是 20？' : '要不要继续做热试？',
        options: n === 1 ? ['扩张比 10（海平面）', '扩张比 20（真空）'] : ['继续', '先不做'],
        context: '海平面试验台，室压在 7 MPa 左右。',
        allowMultiple: false
      });
      emit({ choices: [{ delta: { content: '先确认设计选项。' } }] });
      emit({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_ask_' + n, type: 'function', function: { name: 'ask_user', arguments: args } }] } }] });
      emit({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
    } else {
      emit({ choices: [{ delta: { content: '收到回答，继续分析（第 ' + n + ' 次响应）。' } }] });
      emit({ choices: [{ delta: {}, finish_reason: 'stop' }] });
    }
    res.write('data: [DONE]\n\n'); res.end();
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const s = await startTestServer();
  try {
    const wdir = path.join(s.sandbox.tmp, 'ask-ws'); await import('node:fs').then(fs => fs.mkdirSync(wdir));
    let r = await s.call('/api/workspaces', { method: 'POST', body: { name: '提问测试工作区', dir: wdir } });
    assert.equal(r.status, 201); const wsid = r.data.workspace.id;
    r = await s.call('/api/providers', { method: 'POST', body: { name: 'Local Fake Model', baseUrl: 'http://127.0.0.1:' + fake.address().port + '/v1', model: 'fake-test', contextWindow: 32000 } });
    assert.equal(r.status, 201); const pid = r.data.provider.id;
    r = await s.call('/api/sessions', { method: 'POST', body: { workspaceId: wsid, providerId: pid, approvalMode: 'auto' } });
    assert.equal(r.status, 201); const sid = r.data.session.id;
    const get = async () => (await s.call('/api/sessions/' + sid)).data.session;
    const pendingQ = async () => waitFor(async () => { const x = await get(); return x.pendingQuestion && !x.busy ? x : null; }, 'pending question');
    const done = async (n) => waitFor(async () => { const x = await get(); return !x.busy && !x.pendingQuestion && x.messages.length >= n ? x : null; }, 'turn done ' + n);

    // 第一轮：模型调用 ask_user，本轮暂停并挂起 pendingQuestion
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '帮我定喷管扩张比' } });
    assert.equal(r.status, 202);
    let sess = await pendingQ();
    const q = sess.pendingQuestion;
    assert.equal(q.question, '喷管扩张比选 10 还是 20？');
    assert.deepEqual(q.options, ['扩张比 10（海平面）', '扩张比 20（真空）']);
    assert.equal(q.allowMultiple, false);
    assert.equal(q.toolCallId, 'call_ask_1');
    assert.equal(sess.messages.filter(m => m.role === 'tool').length, 0, '提问未回答前不应写入工具结果');
    assert.equal(seen.length, 1, '暂停期间不应继续请求模型');

    // 挂起期间不允许直接发新消息或切换工作区
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '插队消息' } });
    assert.equal(r.status, 409); assert.equal(r.data.code, 'question_pending');
    r = await s.call('/api/sessions/' + sid, { method: 'PATCH', body: { workspaceId: wsid } });
    assert.equal(r.status, 409);

    // 错误 questionId 应被拒绝
    r = await s.call('/api/sessions/' + sid + '/question', { method: 'POST', body: { questionId: 'q_wrong', selected: ['扩张比 10（海平面）'], custom: '', skipped: false } });
    assert.equal(r.status, 409);

    // 正式回答（选项 + 其他文本）
    r = await s.call('/api/sessions/' + sid + '/question', { method: 'POST', body: { questionId: q.id, selected: ['扩张比 10（海平面）'], custom: '海平面优先，真空版二期再评估', skipped: false } });
    assert.equal(r.status, 200);
    sess = await done(4);
    const toolMsg = sess.messages.find(m => m.role === 'tool' && m.name === 'ask_user');
    assert.ok(toolMsg, '回答后应写入 ask_user 的工具结果');
    assert.equal(toolMsg.ok, true); assert.equal(toolMsg.skipped, false); assert.equal(toolMsg.toolCallId, 'call_ask_1');
    assert.match(toolMsg.content, /扩张比 10（海平面）/);
    assert.match(toolMsg.content, /海平面优先，真空版二期再评估/);
    assert.equal(sess.pendingQuestion, null);
    assert.match(sess.messages[sess.messages.length - 1].content, /第 2 次响应/);
    const secondReq = seen[1];
    const sentToolMsg = secondReq.messages.find(m => m.role === 'tool');
    assert.ok(sentToolMsg && /扩张比 10（海平面）/.test(sentToolMsg.content), '下一次模型请求应包含用户回答');

    // 第二轮：跳过提问
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '那热试呢' } });
    assert.equal(r.status, 202);
    sess = await pendingQ();
    const q2 = sess.pendingQuestion;
    assert.equal(q2.question, '要不要继续做热试？');
    r = await s.call('/api/sessions/' + sid + '/question', { method: 'POST', body: { questionId: q2.id, skipped: true } });
    assert.equal(r.status, 200);
    sess = await done(8);
    const skippedMsg = sess.messages.filter(m => m.role === 'tool' && m.name === 'ask_user').pop();
    assert.equal(skippedMsg.skipped, true); assert.equal(skippedMsg.ok, false);
    assert.match(skippedMsg.content, /跳过/);
    assert.equal(sess.pendingQuestion, null);

    // 界面字体缩放：合法值可保存，越界值被拒绝且不落盘
    r = await s.call('/api/settings', { method: 'PATCH', body: { uiFontScale: 1.25 } });
    assert.equal(r.status, 200); assert.equal(r.data.settings.uiFontScale, 1.25);
    r = await s.call('/api/settings', { method: 'PATCH', body: { uiFontScale: 3 } });
    assert.equal(r.status, 400);
    r = await s.call('/api/bootstrap');
    assert.equal(r.data.settings.uiFontScale, 1.25);
  } finally {
    await s.close();
    await new Promise(r => fake.close(r));
  }
});
