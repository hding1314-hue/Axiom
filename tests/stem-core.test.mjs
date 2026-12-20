// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startTestServer, waitFor } from './helpers.mjs';
import { buildSystemPrompt } from '../server/prompt.mjs';
import { toolCallSignature, failedToolCallSignaturesInTurn } from '../server/agent.mjs';

const pause = (ms) => new Promise(r => setTimeout(r, ms));

test('数理工核心工作协议：常驻、稳定、覆盖建模/工具/校验/失败防呆，不改变权限和旧偏好语义', async () => {
  const t = await startTestServer();
  try {
    const workspace = t.runtime.workspaceStore.list()[0];
    const settings = t.runtime.settingsStore.get();
    const args = { workspace, plugins: t.runtime.pluginManager, settings, appRoot: t.sandbox.appRoot, sessionStartedAt: '2026-12-20T01:00:00.000Z' };
    const p = buildSystemPrompt(args);
    assert.match(p, /## 数理工核心工作协议（默认）/);
    assert.match(p, /问题建模 → 假设与单位 → 选择工具 → 计算 → 独立校验 → 边界与交付/);
    assert.match(p, /先 load_skill 读取匹配的领域方法/);
    assert.match(p, /不原样重发同一条失败调用/);
    assert.match(p, /独立路径（不同公式、工具或脚本）交叉核验/);
    assert.match(p, /不覆盖安全、权限、用户当前指令与工程审慎要求/);
    assert.equal(p, buildSystemPrompt(args), '相同输入下系统提示逐字符稳定，不能引入实时字段');
    await pause(15);
    assert.equal(p, buildSystemPrompt(args));
    const rattle = buildSystemPrompt({ ...args, settings: { ...settings, preferRattle: true, preferRust: true } });
    assert.match(rattle, /数理工核心工作协议/);
    assert.match(rattle, /优先使用 Rattle 语言/);
    assert.doesNotMatch(rattle, /优先使用 Rust（用户已开启）/);
    // 新提示位于稳定 system prefix 内，不能把动态协作上下文误塞进去。
    assert.equal(buildSystemPrompt({ ...args, collabContext: 'DYNAMIC_COLLAB_SHOULD_NOT_BE_HERE' }), p);
  } finally { await t.close(); }
});

test('工具调用防呆：同回合原样重复失败调用被拦截；新用户消息或中间成功后允许重新尝试', async () => {
  const failArgs = '{"path":"README.md"}';
  const firstMissingArg = '{}';
  const responses = [
    { kind: 'tool', name: 'read_file', args: firstMissingArg },
    { kind: 'tool', name: 'read_file', args: firstMissingArg },
    { kind: 'tool', name: 'list_directory', args: '{}' },
    { kind: 'tool', name: 'read_file', args: firstMissingArg },
    { kind: 'text', text: '第一回合结束。' },
    { kind: 'tool', name: 'read_file', args: firstMissingArg },
    { kind: 'text', text: '第二回合结束。' },
  ];
  const seen = [];
  const fake = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')); seen.push(body);
    const spec = responses[seen.length - 1] || { kind: 'text', text: '兜底结束。' };
    const emit = (o) => res.write('data: ' + JSON.stringify(o) + '\n\n');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (spec.kind === 'tool') {
      emit({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_stem_' + seen.length, type: 'function', function: { name: spec.name, arguments: spec.args } }] } }] });
      emit({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
    } else {
      emit({ choices: [{ delta: { content: spec.text } }] });
      emit({ choices: [{ delta: {}, finish_reason: 'stop' }] });
    }
    res.write('data: [DONE]\n\n'); res.end();
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const s = await startTestServer();
  try {
    let r = await s.call('/api/providers', { method: 'POST', body: { name: 'Stem Protocol Probe', baseUrl: 'http://127.0.0.1:' + fake.address().port + '/v1', model: 'stem-probe', contextWindow: 32000 } });
    assert.equal(r.status, 201); const providerId = r.data.provider.id;
    r = await s.call('/api/sessions', { method: 'POST', body: { providerId, approvalMode: 'auto' } });
    assert.equal(r.status, 201); const sid = r.data.session.id;
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '请试用工具并处理失败。' } });
    assert.equal(r.status, 202);
    let sess = await waitFor(async () => { const x = (await s.call('/api/sessions/' + sid)).data.session; return !x.busy && x.messages.length >= 10 ? x : null; }, 'stem protocol first turn');
    let tools = sess.messages.filter(m => m.role === 'tool');
    assert.equal(tools.length, 4, '两次真实失败 + 一次成功 + 一次在成功后重试失败');
    assert.equal(tools[0].ok, false); assert.match(tools[0].content, /工具调用参数无效/); assert.doesNotMatch(tools[0].content, /原样重复/);
    assert.equal(tools[1].ok, false); assert.equal(tools[1].denied, true); assert.match(tools[1].content, /原样重复没有执行/);
    assert.equal(tools[2].ok, true); assert.match(tools[2].content, /README\.md|AGENTS\.md|目录|文件/);
    assert.equal(tools[3].ok, false); assert.match(tools[3].content, /工具调用参数无效/); assert.doesNotMatch(tools[3].content, /原样重复/);
    assert.equal(seen.length, 5);
    assert.match(seen[0].messages[0].content, /数理工核心工作协议/);
    assert.deepEqual(seen[1].messages.slice(0, seen[0].messages.length), seen[0].messages, '护栏不改变前缀缓存链');
    assert.match(sess.messages.at(-1).content, /第一回合结束/);
    // 新用户消息开启新回合：之前失败不应再触发护栏。
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '请重新试一次。' } });
    assert.equal(r.status, 202);
    sess = await waitFor(async () => { const x = (await s.call('/api/sessions/' + sid)).data.session; return !x.busy && x.messages.length >= 14 ? x : null; }, 'stem protocol second turn');
    tools = sess.messages.filter(m => m.role === 'tool');
    assert.equal(tools.length, 5);
    assert.equal(tools[4].ok, false); assert.match(tools[4].content, /工具调用参数无效/); assert.doesNotMatch(tools[4].content, /原样重复/);
    assert.match(sess.messages.at(-1).content, /第二回合结束/);
    assert.equal(seen.length, 7);
    // 纯函数直接核对：同参数不同 JSON 键序视为同一调用；新 user 消息会重置结果。
    assert.equal(toolCallSignature({ name: 'x', arguments: '{"a":1,"b":2}' }), toolCallSignature({ name: 'x', arguments: '{"b":2,"a":1}' }));
    assert.equal(toolCallSignature({ name: 'x', arguments: failArgs }), toolCallSignature({ name: 'x', arguments: failArgs }));
    const msgs = [{ role: 'user', content: 'a' }, { role: 'assistant', toolCalls: [{ id: 't1', name: 'x', arguments: '{}' }] }, { role: 'tool', toolCallId: 't1', ok: false }];
    assert.equal(failedToolCallSignaturesInTurn(msgs).size, 1);
    assert.equal(failedToolCallSignaturesInTurn([...msgs, { role: 'user', content: 'new turn' }]).size, 0);
  } finally { await s.close(); await new Promise(r => fake.close(r)); }
});
