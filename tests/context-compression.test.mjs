// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeUsage, addUsage } from '../server/usage.mjs';
import { streamChat } from '../server/providers.mjs';
import { ContextCompressionManager } from '../server/context-compression.mjs';
import { startTestServer, makeTempDir, ROOT } from './helpers.mjs';

function frame(obj) { return 'data: ' + JSON.stringify(obj) + '\n\n'; }

test('usage：billion-context 多段调用计数不会丢掉第二段，旧记录仍按一次计', () => {
  const one = normalizeUsage({ prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 });
  assert.equal(one.calls, undefined);
  const multi = normalizeUsage({ prompt_tokens: 100, completion_tokens: 5, total_tokens: 105, calls: 2 });
  assert.equal(multi.calls, 2);
  let acc = { promptTokens: 0, completionTokens: 0, totalTokens: 0, cachedTokens: 0, cacheMissTokens: 0, reasoningTokens: 0, calls: 0 };
  addUsage(acc, one); addUsage(acc, multi); addUsage(acc, null);
  assert.equal(acc.calls, 3);
  assert.equal(acc.promptTokens, 110); assert.equal(acc.completionTokens, 7); assert.equal(acc.totalTokens, 117);
  const again = normalizeUsage(acc); assert.equal(again.calls, 3); assert.equal(again.promptTokens, 110);
});

test('billion-context 真实代理：自动循环两段 usage 汇总，x-session-id 到达上游，关闭后直连', { timeout: 90000 }, async () => {
  let calls = [];
  const upstream = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    calls.push({ url: req.url, auth: req.headers.authorization, sid: req.headers['x-session-id'], body });
    const base = { id: 'chatcmpl-up-' + calls.length, object: 'chat.completion.chunk', created: calls.length, model: body.model || 'deepseek-flash' };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (calls.length === 1) {
      res.write(frame({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: null, tool_calls: [{ index: 0, id: 'call_status_1', type: 'function', function: { name: 'acp_status', arguments: '{}' } }] }, finish_reason: null }] }));
      res.write(frame({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }));
      res.write(frame({ ...base, choices: [], usage: { prompt_tokens: 1500, completion_tokens: 20, total_tokens: 1520, prompt_tokens_details: { cached_tokens: 0 } } }));
    } else {
      res.write(frame({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: 'OK DONE' }, finish_reason: null }] }));
      res.write(frame({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
      res.write(frame({ ...base, choices: [], usage: { prompt_tokens: 2000, completion_tokens: 16, total_tokens: 2016, prompt_tokens_details: { cached_tokens: 1000 } } }));
    }
    res.end('data: [DONE]\n\n');
  });
  await new Promise(r => upstream.listen(0, '127.0.0.1', r));
  const upPort = upstream.address().port;
  const dataDir = makeTempDir('aeropilot-bili-test-');
  const manager = new ContextCompressionManager({ appRoot: ROOT, dataDir, enabled: false, startupTimeoutMs: 30000 });
  try {
    const st = await manager.start();
    assert.equal(st.running, true); assert.ok(st.port > 0); assert.match(st.endpoint, /^http:\/\/127\.0\.0\.1:\d+\/bili\/$/); assert.ok(st.version);
    await manager.setEnabled(true);
    const provider = { kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:' + upPort + '/v1', model: 'deepseek-flash' };
    const events = [];
    for await (const ev of streamChat({ provider, apiKey: 'sk-test-not-real', systemPrompt: 'SYS', messages: [{ role: 'user', content: 'hello' }], tools: [], temperature: 0.2, sessionId: 'ses_probe_cc', contextCompression: manager })) events.push(ev);
    const fin = events.find(e => e.type === 'final');
    assert.ok(fin.content.includes('OK DONE'));
    assert.equal(calls.length, 2, 'acp_status 自动循环应有两次上游调用');
    assert.equal(calls[0].url, '/v1/chat/completions'); assert.equal(calls[0].auth, 'Bearer sk-test-not-real');
    assert.equal(calls[0].sid, 'ses_probe_cc'); assert.equal(calls[1].sid, 'ses_probe_cc');
    assert.ok(calls[0].body.tools.some(t => t.function.name === 'compress'), '代理应注入上下文压缩工具');
    assert.ok(calls[1].body.messages.length > calls[0].body.messages.length);
    assert.equal(fin.usage.calls, 2); assert.equal(fin.usage.promptTokens, 3500); assert.equal(fin.usage.completionTokens, 36); assert.equal(fin.usage.totalTokens, 3536);
    assert.equal(fin.usage.cachedTokens, 1000); assert.equal(fin.usage.cacheMissTokens, 2500);
    assert.equal(fin.usage.prompt_tokens, 3500); assert.equal(fin.usage.total_tokens, 3536);
    assert.ok(fs.existsSync(path.join(dataDir, 'billion-context', 'sessions')), '状态目录应隔离到 dataDir/billion-context');
    await manager.setEnabled(false);
    assert.equal(manager.running, false); assert.equal(manager.status().enabled, false);
    const direct = [];
    for await (const ev of streamChat({ provider, apiKey: 'sk-test-not-real', systemPrompt: 'SYS', messages: [{ role: 'user', content: 'after disable' }], tools: [], temperature: 0.2, sessionId: 'ses_probe_cc', contextCompression: manager })) direct.push(ev);
    assert.equal(calls.length, 3); assert.equal(calls[2].sid, undefined, '关闭后不再带代理会话头'); assert.equal(calls[2].url, '/v1/chat/completions');
    const df = direct.find(e => e.type === 'final'); assert.equal(df.usage.calls, 1); assert.equal(df.usage.promptTokens, 2000);
  } finally {
    await manager.stop();
    await new Promise(r => upstream.close(r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('设置 API：contextCompression 类型校验，缺少代理入口时 502 并回滚设置', { timeout: 60000 }, async () => {
  const s = await startTestServer();
  try {
    let b = await s.call('/api/bootstrap');
    assert.equal(b.data.settings.contextCompression.enabled, false); assert.equal(b.data.contextCompression.enabled, false); assert.equal(b.data.contextCompression.running, false);
    const bad = await s.call('/api/settings', { method: 'PATCH', body: { contextCompression: { enabled: 'yes' } } });
    assert.equal(bad.status, 400); assert.match(bad.data.error, /布尔值/);
    const badObj = await s.call('/api/settings', { method: 'PATCH', body: { contextCompression: { enabled: true, other: 1 } } });
    assert.equal(badObj.status, 502); assert.equal(badObj.data.code, 'context_compression_start_failed');
    b = await s.call('/api/bootstrap');
    assert.equal(b.data.settings.contextCompression.enabled, false); assert.equal(b.data.contextCompression.running, false);
    assert.ok(b.data.contextCompression.error && b.data.contextCompression.error.length > 0);
  } finally { await s.close(); }
});

test('设置 API：沙盒拷贝 vendor 后真实开启/关闭代理并返回 running 状态', { timeout: 90000 }, async () => {
  const s = await startTestServer();
  try {
    fs.cpSync(path.join(ROOT, 'vendor', 'billion-context'), path.join(s.sandbox.appRoot, 'vendor', 'billion-context'), { recursive: true });
    const on = await s.call('/api/settings', { method: 'PATCH', body: { contextCompression: { enabled: true } } });
    assert.equal(on.status, 200, JSON.stringify(on.data));
    assert.equal(on.data.settings.contextCompression.enabled, true); assert.equal(on.data.contextCompression.enabled, true); assert.equal(on.data.contextCompression.running, true);
    assert.ok(on.data.contextCompression.port > 0); assert.ok(on.data.contextCompression.version);
    const hc = await fetch('http://127.0.0.1:' + on.data.contextCompression.port + '/__bili/health');
    assert.equal(hc.status, 200);
    let b = await s.call('/api/bootstrap');
    assert.equal(b.data.contextCompression.running, true); assert.equal(b.data.settings.contextCompression.enabled, true);
    const off = await s.call('/api/settings', { method: 'PATCH', body: { contextCompression: { enabled: false } } });
    assert.equal(off.status, 200); assert.equal(off.data.settings.contextCompression.enabled, false); assert.equal(off.data.contextCompression.running, false);
    b = await s.call('/api/bootstrap');
    assert.equal(b.data.settings.contextCompression.enabled, false); assert.equal(b.data.contextCompression.running, false);
  } finally { await s.close(); }
});
