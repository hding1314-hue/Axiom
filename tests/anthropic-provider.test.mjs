// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { isAnthropicProvider, anthropicEndpoint, toApiMessages, toAnthropicMessages, toAnthropicTools, streamChat, ProviderError } from '../server/providers.mjs';
import { SettingsStore, seedProviders } from '../server/store.mjs';
import { startTestServer, makeTempDir, waitFor } from './helpers.mjs';

function sseBody(events) {
  return events.map(e => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join('');
}
async function listen(server) { await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); }); return server.address().port; }
async function closeServer(server) { server.closeAllConnections?.(); await new Promise(resolve => server.close(resolve)); }

test('Anthropic Messages：端点、system 提升、tool_use/tool_result 合并、图片块与 input_schema', () => {
  assert.equal(isAnthropicProvider({ kind: 'openai-compatible', protocol: 'anthropic' }), true);
  assert.equal(isAnthropicProvider({ kind: 'openai-compatible', protocol: 'openai' }), false);
  assert.equal(isAnthropicProvider({ kind: 'mock', protocol: 'anthropic' }), false);
  assert.equal(anthropicEndpoint('https://api.anthropic.com'), 'https://api.anthropic.com/v1/messages');
  assert.equal(anthropicEndpoint('https://api.anthropic.com/v1/'), 'https://api.anthropic.com/v1/messages');
  assert.equal(anthropicEndpoint('https://api.anthropic.com/v1/messages'), 'https://api.anthropic.com/v1/messages');
  assert.throws(() => anthropicEndpoint('ftp://bad.example'), ProviderError);
  const dir = makeTempDir('axiom-anth-img-');
  try {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('demo')]);
    const imgPath = path.join(dir, 'pixel.png'); fs.writeFileSync(imgPath, png);
    const api = toApiMessages('SYS-ANTH', [
      { role: 'user', content: '请分析', attachments: [{ kind: 'image', name: 'pixel.png', mime: 'image/png', size: png.length, path: imgPath, text: '' }] },
      { role: 'assistant', content: '', toolCalls: [{ id: 'toolu_1', name: 'aero_orbit_circular', arguments: '{"altitudeKm": 200}' }] },
      { role: 'tool', toolCallId: 'toolu_1', name: 'aero_orbit_circular', content: '{"ok":true}' },
      { role: 'user', content: '继续', requestContext: 'CTX-ONLY' },
      { role: 'assistant', content: '' }
    ], { includeImages: true });
    const conv = toAnthropicMessages(api);
    assert.equal(conv.system, 'SYS-ANTH\n\nCTX-ONLY');
    assert.equal(conv.messages.length, 4);
    assert.equal(conv.messages[0].role, 'user');
    assert.equal(conv.messages[0].content[0].type, 'text'); assert.match(conv.messages[0].content[0].text, /请分析/);
    assert.deepEqual(conv.messages[0].content[1], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') } });
    assert.deepEqual(conv.messages[1], { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'aero_orbit_circular', input: { altitudeKm: 200 } }] });
    assert.deepEqual(conv.messages[2], { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '{"ok":true}' }, { type: 'text', text: '继续' }] });
    assert.deepEqual(conv.messages[3], { role: 'assistant', content: [{ type: 'text', text: ' ' }] });
    const tools = toAnthropicTools([{ name: 'aero_orbit_circular', description: '圆轨道', parameters: { type: 'object', properties: { altitudeKm: { type: 'number' } }, required: ['altitudeKm'] } }]);
    assert.equal(tools[0].name, 'aero_orbit_circular'); assert.equal(tools[0].input_schema.required[0], 'altitudeKm'); assert.equal('function' in tools[0], false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Anthropic Messages 原生 SSE：x-api-key/版本、text+thinking+tool_use 分片、usage 缓存汇总、代理 x-session-id', async () => {
  const events = [
    { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'fake-claude', content: [], stop_reason: null, usage: { input_tokens: 10, cache_creation_input_tokens: 2, cache_read_input_tokens: 5, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '轨道' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '速度 7.78 km/s' } },
    { type: 'content_block_start', index: 1, content_block: { type: 'thinking', thinking: '' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'thinking_delta', thinking: '先算半径' } },
    { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_1', name: 'aero_orbit_circular', input: {} } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"altitude' } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: 'Km":200}' } },
    { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 7 } },
    { type: 'message_stop' }
  ];
  let captured = null;
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    captured = { url: req.url, headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const text = sseBody(events);
    for (let i = 0; i < text.length; i += 23) res.write(text.slice(i, i + 23));
    res.end();
  });
  const port = await listen(server);
  try {
    const provider = { kind: 'openai-compatible', protocol: 'anthropic', baseUrl: 'http://127.0.0.1:' + port + '/sse', model: 'fake-claude', maxOutputTokens: 20000 };
    const args = { provider, apiKey: 'test-anthropic-key', systemPrompt: 'SYS-ANTHROPIC', messages: [{ role: 'user', content: '200 km 圆轨道速度？' }], tools: [{ name: 'aero_orbit_circular', description: '圆轨道', parameters: { type: 'object', properties: { altitudeKm: { type: 'number' } }, required: ['altitudeKm'] } }], temperature: 0.3, ephemeralContext: 'EPH-CONTEXT' };
    const got = []; for await (const ev of streamChat(args)) got.push(ev);
    assert.equal(captured.url, '/sse/v1/messages');
    assert.equal(captured.headers['x-api-key'], 'test-anthropic-key');
    assert.equal(captured.headers['anthropic-version'], '2023-06-01');
    assert.equal(captured.headers.authorization, undefined);
    assert.equal(captured.body.model, 'fake-claude'); assert.equal(captured.body.max_tokens, 8192); assert.equal(captured.body.stream, true); assert.equal(captured.body.temperature, 0.3);
    assert.match(captured.body.system, /SYS-ANTHROPIC/); assert.match(captured.body.system, /EPH-CONTEXT/);
    assert.equal(captured.body.tools[0].name, 'aero_orbit_circular'); assert.equal(captured.body.tools[0].input_schema.required[0], 'altitudeKm'); assert.deepEqual(captured.body.tool_choice, { type: 'auto' });
    assert.equal(got.filter(e => e.type === 'text-delta').map(e => e.text).join(''), '轨道速度 7.78 km/s');
    assert.equal(got.filter(e => e.type === 'reasoning-delta').map(e => e.text).join(''), '先算半径');
    const fin = got.find(e => e.type === 'final');
    assert.equal(fin.content, '轨道速度 7.78 km/s'); assert.equal(fin.reasoning, '先算半径'); assert.equal(fin.finishReason, 'tool_calls');
    assert.deepEqual(fin.toolCalls, [{ id: 'toolu_1', name: 'aero_orbit_circular', arguments: '{"altitudeKm":200}' }]);
    assert.equal(fin.usage.promptTokens, 17); assert.equal(fin.usage.completionTokens, 7); assert.equal(fin.usage.totalTokens, 24); assert.equal(fin.usage.cachedTokens, 5); assert.equal(fin.usage.cacheMissTokens, 12);
    assert.equal(fin.usage.prompt_tokens, 17); assert.equal(fin.usage.completion_tokens, 7); assert.equal(fin.usage.total_tokens, 24); assert.equal(fin.usage.prompt_cache_hit_tokens, 5);
    captured = null; const got2 = [];
    for await (const ev of streamChat({ ...args, sessionId: 'ses_proxy', contextCompression: { enabled: true, running: true, proxyUrl: (u) => 'http://127.0.0.1:' + port + '/proxy/' + encodeURIComponent(u) } })) got2.push(ev);
    assert.ok(captured.url.startsWith('/proxy/'));
    assert.equal(captured.headers['x-session-id'], 'ses_proxy');
    assert.equal(decodeURIComponent(captured.url.slice('/proxy/'.length)), 'http://127.0.0.1:' + port + '/sse/v1/messages');
    assert.equal(captured.headers['x-api-key'], 'test-anthropic-key');
  } finally { await closeServer(server); }
});

test('Anthropic 非流式 JSON 与 401 / incomplete_stream 错误', async () => {
  const server = http.createServer((req, res) => {
    if (req.url.includes('/err401')) { res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { type: 'authentication_error', message: 'invalid x-api-key' } })); return; }
    if (req.url.includes('/incomplete')) { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(sseBody([{ type: 'message_start', message: { usage: { input_tokens: 1 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'partial' } }])); return; }
    if (req.url.includes('/json')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ type: 'message', content: [{ type: 'text', text: '非流式' }, { type: 'thinking', thinking: '思考' }, { type: 'tool_use', id: 'toolu_ns', name: 'calc', input: { a: 1 } }], stop_reason: 'tool_use', usage: { input_tokens: 3, cache_read_input_tokens: 1, cache_creation_input_tokens: 2, output_tokens: 4 } })); return; }
    res.writeHead(404); res.end();
  });
  const port = await listen(server);
  try {
    const mk = (suffix) => ({ kind: 'openai-compatible', protocol: 'anthropic', baseUrl: 'http://127.0.0.1:' + port + suffix, model: 'fake-claude' });
    const got = []; for await (const ev of streamChat({ provider: mk('/json'), apiKey: 'k', systemPrompt: '', messages: [{ role: 'user', content: 'hi' }], tools: [] })) got.push(ev);
    const fin = got.find(e => e.type === 'final');
    assert.equal(fin.content, '非流式'); assert.equal(fin.reasoning, '思考'); assert.equal(fin.finishReason, 'tool_calls');
    assert.deepEqual(fin.toolCalls, [{ id: 'toolu_ns', name: 'calc', arguments: '{"a":1}' }]);
    assert.equal(fin.usage.promptTokens, 6); assert.equal(fin.usage.completionTokens, 4); assert.equal(fin.usage.cachedTokens, 1);
    let err = null; try { for await (const ev of streamChat({ provider: mk('/err401'), apiKey: 'bad', systemPrompt: '', messages: [{ role: 'user', content: 'hi' }], tools: [] })) {} } catch (e) { err = e; }
    assert.ok(err instanceof ProviderError); assert.equal(err.code, 'http_401'); assert.match(err.message, /invalid x-api-key/); assert.match(err.message, /API Key/);
    err = null; try { for await (const ev of streamChat({ provider: mk('/incomplete'), apiKey: 'k', systemPrompt: '', messages: [{ role: 'user', content: 'hi' }], tools: [] })) {} } catch (e) { err = e; }
    assert.ok(err instanceof ProviderError); assert.equal(err.code, 'incomplete_stream'); assert.match(err.message, /意外结束/);
  } finally { await closeServer(server); }
});

test('协议预置与旧 settings 迁移：四个新预设、旧 provider 补 protocol、保留用户修改且二次加载不在写', () => {
  const seeds = seedProviders();
  assert.equal(seeds.length, 8);
  const ag = seeds.find(p => p.id === 'anthropic'); assert.equal(ag.protocol, 'anthropic'); assert.equal(ag.baseUrl, 'https://api.anthropic.com');
  for (const id of ['gemini', 'openrouter', 'kimi']) assert.equal(seeds.find(p => p.id === id).protocol, 'openai');
  const dir = makeTempDir('axiom-anth-migrate-');
  try {
    const old = seeds.filter(p => ['mock', 'deepseek', 'openai', 'ollama'].includes(p.id)).map(p => { const q = { ...p }; delete q.protocol; return q; });
    const oa = old.find(p => p.id === 'openai'); oa.name = 'My OpenAI'; oa.model = 'my-gpt';
    old.find(p => p.id === 'ollama').protocol = 'bogus-protocol';
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ providers: old, defaultProviderId: 'deepseek', theme: 'light' }));
    const st = new SettingsStore(dir); const list = st.get().providers;
    assert.equal(list.length, 8); assert.equal(list.find(p => p.id === 'anthropic').protocol, 'anthropic'); assert.equal(list.find(p => p.id === 'kimi').baseUrl, 'https://api.moonshot.cn/v1');
    for (const p of list) if (p.kind !== 'mock') assert.ok(p.protocol === 'openai' || p.protocol === 'anthropic');
    assert.equal(list.find(p => p.id === 'openai').name, 'My OpenAI'); assert.equal(list.find(p => p.id === 'openai').model, 'my-gpt');
    assert.equal(list.find(p => p.id === 'ollama').protocol, 'openai'); assert.equal(st.get().defaultProviderId, 'deepseek'); assert.equal(st.get().theme, 'light');
    const saved = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'); new SettingsStore(dir); assert.equal(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'), saved);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('供应商 API 协议校验：POST 缺省 openai / anthropic 可用 / 非法400，PATCH 可切换且不泄漏 keyRef', async () => {
  const t = await startTestServer();
  try {
    const boot = await t.call('/api/bootstrap'); assert.equal(boot.status, 200);
    const ps = boot.data.settings.providers; assert.equal(ps.length, 8); assert.equal(ps.find(p => p.id === 'anthropic').protocol, 'anthropic'); assert.equal(ps.find(p => p.id === 'deepseek').protocol, 'openai');
    assert.ok(ps.every(p => !('keyRef' in p))); assert.equal(ps.find(p => p.id === 'anthropic').hasKey, false);
    const bad = await t.call('/api/providers', { method: 'POST', body: { name: 'Bad Proto', baseUrl: 'https://example.com', model: 'x', protocol: 'gemini' } });
    assert.equal(bad.status, 400); assert.match(bad.text, /协议必须是 openai 或 anthropic/);
    const made = await t.call('/api/providers', { method: 'POST', body: { name: 'Anthropic Gateway', baseUrl: 'https://example.com', model: 'claude-test', protocol: 'anthropic', contextWindow: 200000 } });
    assert.equal(made.status, 201); assert.equal(made.data.provider.protocol, 'anthropic'); assert.equal(made.data.provider.id.startsWith('prov_'), true); assert.ok(!('keyRef' in made.data.provider));
    const pid = made.data.provider.id;
    const bad2 = await t.call('/api/providers/' + pid, { method: 'PATCH', body: { protocol: 'bedrock' } }); assert.equal(bad2.status, 400); assert.match(bad2.text, /协议必须是 openai 或 anthropic/);
    assert.equal(t.runtime.settingsStore.get().providers.find(p => p.id === pid).protocol, 'anthropic');
    const switched = await t.call('/api/providers/' + pid, { method: 'PATCH', body: { protocol: 'OpenAI' } }); assert.equal(switched.status, 200); assert.equal(switched.data.provider.protocol, 'openai');
    const back = await t.call('/api/providers/' + pid, { method: 'PATCH', body: { protocol: 'anthropic' } }); assert.equal(back.status, 200); assert.equal(back.data.provider.protocol, 'anthropic');
    const dflt = await t.call('/api/providers', { method: 'POST', body: { name: 'Default Proto', baseUrl: 'https://example.org', model: 'm' } }); assert.equal(dflt.status, 201); assert.equal(dflt.data.provider.protocol, 'openai');
    const boot2 = await t.call('/api/bootstrap'); assert.equal(boot2.data.settings.providers.find(p => p.id === pid).protocol, 'anthropic'); assert.ok(boot2.data.settings.providers.every(p => !('keyRef' in p)));
  } finally { await t.close(); }
});

test('Anthropic 原生假上游 + Agent 全链路：DPAPI 保存 Key 后 PATCH 预设地址，真实工具调用与 tool_result 回传', async () => {
  const seen = [];
  const fake = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')); seen.push({ url: req.url, headers: req.headers, body });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (obj) => res.write('event: ' + obj.type + '\ndata: ' + JSON.stringify(obj) + '\n\n');
    send({ type: 'message_start', message: { usage: { input_tokens: 100, cache_read_input_tokens: 20, output_tokens: 0 } } });
    if (seen.length === 1) {
      send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
      send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '我来调用轨道计算工具。' } });
      send({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_an_1', name: 'aero_orbit_circular', input: {} } });
      send({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"altitudeKm":200}' } });
      send({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 12 } });
    } else {
      send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
      send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '圆轨道速度约 7.784 km/s（已核对工具结果）。' } });
      send({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 9 } });
    }
    send({ type: 'message_stop' }); res.end();
  });
  await listen(fake);
  const s = await startTestServer();
  try {
    const port = fake.address().port;
    let r = await s.call('/api/providers/anthropic', { method: 'PATCH', body: { baseUrl: 'http://127.0.0.1:' + port + '/v1', model: 'fake-claude' } });
    assert.equal(r.status, 200); assert.equal(r.data.provider.protocol, 'anthropic');
    r = await s.call('/api/providers/anthropic/key', { method: 'PUT', body: { value: 'sk-ant-e2e-not-real-0001' } });
    assert.equal(r.status, 200); assert.equal(r.data.provider.hasKey, true);
    r = await s.call('/api/sessions', { method: 'POST', body: { providerId: 'anthropic', approvalMode: 'auto' } });
    assert.equal(r.status, 201); const sid = r.data.session.id;
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '200 km 圆轨道速度？' } });
    assert.equal(r.status, 202);
    const sess = await waitFor(async () => { const x = (await s.call('/api/sessions/' + sid)).data.session; return !x.busy && !x.pendingApproval && x.messages.length >= 4 ? x : null; }, 'anthropic fake agent turn');
    assert.equal(seen.length, 2);
    assert.equal(seen[0].url, '/v1/messages'); assert.equal(seen[0].headers['x-api-key'], 'sk-ant-e2e-not-real-0001'); assert.equal(seen[0].headers.authorization, undefined);
    assert.ok(seen[0].body.tools.some(t => t.name === 'aero_orbit_circular' && t.input_schema));
    const m2 = seen[1].body.messages; assert.equal(m2[1].role, 'assistant'); assert.ok(m2[1].content.some(b => b.type === 'tool_use' && b.id === 'toolu_an_1'));
    const last = m2[m2.length - 1]; assert.equal(last.role, 'user'); assert.ok(last.content.some(b => b.type === 'tool_result' && b.tool_use_id === 'toolu_an_1'));
    assert.match(sess.messages[1].content, /轨道计算工具/); assert.equal(sess.messages[1].toolCalls[0].name, 'aero_orbit_circular');
    assert.equal(sess.messages[3].role, 'assistant'); assert.match(sess.messages[3].content, /7\.784/); assert.equal(sess.lastError, null);
  } finally { await s.close(); await closeServer(fake); }
});
