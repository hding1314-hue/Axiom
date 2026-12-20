// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createSseParser, toApiMessages, toApiTools, chatEndpoint, needsApiKey, streamChat, ProviderError } from '../server/providers.mjs';

test('SSE 解析器支持分片、多行 data、CRLF 与 [DONE]', () => {
  const p = createSseParser();
  assert.deepEqual(p.push(': keepalive\r\n\r\ndata: line1\r\ndata: line2\r\n\r\nnone'), ['line1\nline2']);
  assert.deepEqual(p.push(': guess'), []);
  assert.deepEqual(p.push('\n\r\ndata: [DO'), []);
  assert.deepEqual(p.push('NE]'), []);
  assert.deepEqual(p.finish(), ['[DONE]']);
});

test('OpenAI 兼容消息映射与工具 schema 结构', () => {
  const out = toApiMessages('SYS', [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'x', arguments: '{"a":1}' }] },
    { role: 'tool', toolCallId: 'c1', name: 'x', content: 'done' },
    { role: 'assistant', content: 'end' }
  ]);
  assert.deepEqual(out, [
    { role: 'system', content: 'SYS' },
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'x', arguments: '{"a":1}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'done' },
    { role: 'assistant', content: 'end' }
  ]);
  const tools = toApiTools([{ name: 't1', description: 'd', parameters: { type: 'object', properties: {} } }]);
  assert.equal(tools[0].type, 'function');
  assert.equal(tools[0].function.name, 't1');
  assert.equal(chatEndpoint('http://127.0.0.1:1234/v1/'), 'http://127.0.0.1:1234/v1/chat/completions');
  assert.equal(chatEndpoint('https://x.test/v1/chat/completions'), 'https://x.test/v1/chat/completions');
  assert.throws(() => chatEndpoint('ftp://nope'));
  assert.equal(needsApiKey({ baseUrl: 'http://127.0.0.1:11434/v1' }), false);
  assert.equal(needsApiKey({ baseUrl: 'https://api.example.com/v1' }), true);
});

test('streamChat 聚合分片文本、reasoning 与 tool_calls（本地假 SSE 服务器）', async () => {
  let captured = null;
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    captured = { url: req.url, auth: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
    const mk = (o) => 'data: ' + JSON.stringify(o) + '\n\n';
    const full = JSON.stringify({ altitudeKm: 500 });
    const cut = full.indexOf(':'); const argA = full.slice(0, cut + 1); const argB = full.slice(cut + 1);
    const sse = [
      mk({ choices: [{ delta: { content: '你' } }] }),
      mk({ choices: [{ delta: { content: '好' } }] }),
      mk({ choices: [{ delta: { reasoning_content: '想' } }] }),
      mk({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'aero_orbit_circular', arguments: argA } }] } }] }),
      mk({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: argB } }] } }] }),
      mk({ choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }),
      'data: [DONE]\n\n'
    ].join('');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (let i = 0; i < sse.length; i += 13) res.write(sse.slice(i, i + 13));
    res.end();
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const port = server.address().port;
    const events = [];
    for await (const ev of streamChat({
      provider: { kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:' + port + '/v1', model: 'fake-model' },
      apiKey: 'test-secret', systemPrompt: 'SYS', messages: [{ role: 'user', content: '500 km 圆轨道速度？' }],
      tools: [{ name: 'aero_orbit_circular', description: '轨道参数', parameters: { type: 'object', properties: { altitudeKm: { type: 'number' } } } }],
      temperature: 0.3
    })) events.push(ev);
    assert.equal(events.filter(e => e.type === 'text-delta').map(e => e.text).join(''), '你好');
    assert.equal(events.filter(e => e.type === 'reasoning-delta').map(e => e.text).join(''), '想');
    const fin = events.find(e => e.type === 'final');
    assert.equal(fin.content, '你好');
    assert.equal(fin.reasoning, '想');
    assert.equal(fin.finishReason, 'tool_calls');
    assert.deepEqual(fin.toolCalls, [{ id: 'call_1', name: 'aero_orbit_circular', arguments: '{"altitudeKm":500}' }]);
    assert.equal(fin.usage.total_tokens, 15);
    assert.equal(captured.url, '/v1/chat/completions');
    assert.equal(captured.auth, 'Bearer test-secret');
    assert.equal(captured.body.model, 'fake-model');
    assert.equal(captured.body.stream, true);
    assert.equal(captured.body.tools[0].function.name, 'aero_orbit_circular');
  } finally { await new Promise(r => server.close(r)); }
});

test('streamChat：401 映射为清楚可读的 ProviderError', async () => {
  const server = http.createServer((req, res) => { res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'bad key' } })); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const port = server.address().port;
    let err = null;
    try { for await (const ev of streamChat({ provider: { kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:' + port + '/v1', model: 'm' }, apiKey: 'bad', systemPrompt: '', messages: [], tools: [] })) {} } catch (e) { err = e; }
    assert.ok(err instanceof ProviderError);
    assert.equal(err.code, 'http_401');
    assert.match(err.message, /401/);
    assert.match(err.message, /API Key/);
  } finally { await new Promise(r => server.close(r)); }
});
