// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { SettingsStore } from '../server/store.mjs';
import { deepseekModelChoices, isDeepSeekProvider, migrateDeepSeekPreset } from '../server/deepseek.mjs';
import { toApiMessages, streamChat } from '../server/providers.mjs';
import { makeTempDir, startTestServer, waitFor } from './helpers.mjs';

test('DeepSeek 1214 官方预设：deepseek-flash 默认、1M 上下文、模型目录与旧设置自动迁移', () => {
  const dir = makeTempDir('aeropilot-ds-settings-');
  try {
    const s = new SettingsStore(dir);
    const ds = s.getProvider('deepseek');
    assert.equal(ds.model, 'deepseek-flash');
    assert.equal(ds.contextWindow, 1000000);
    assert.equal(ds.apiDialect, 'deepseek');
    assert.equal(ds.models.length, 2);
    assert.equal(ds.models[0].name, 'DeepSeek-V4.1-Flash-1214');
    assert.equal(ds.models[0].maxOutputTokens, 393216);
    assert.equal(ds.models[1].id, 'deepseek-v4-pro');
    assert.match(ds.note, /1214/);
    assert.equal(isDeepSeekProvider({ baseUrl: 'https://api.deepseek.com/v1' }), true);
    assert.equal(isDeepSeekProvider({ apiDialect: 'deepseek', baseUrl: 'http://127.0.0.1:9/v1' }), true);
    assert.equal(isDeepSeekProvider({ id: 'custom', baseUrl: 'https://example.com/v1' }), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }

  const legacyDir = makeTempDir('aeropilot-ds-legacy-');
  try {
    const oldProvider = { id: 'deepseek', name: 'DeepSeek', kind: 'openai-compatible', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', contextWindow: 128000, keyRef: null, isPreset: true, note: '旧说明：请按控制台可用模型名修改。' };
    fs.writeFileSync(path.join(legacyDir, 'settings.json'), JSON.stringify({ providers: [oldProvider], defaultProviderId: 'deepseek' }));
    const s = new SettingsStore(legacyDir);
    const ds = s.getProvider('deepseek');
    assert.equal(ds.model, 'deepseek-flash');
    assert.equal(ds.contextWindow, 1000000);
    assert.equal(ds.models.length, 2);
    assert.equal(ds.apiDialect, 'deepseek');
    const disk = JSON.parse(fs.readFileSync(path.join(legacyDir, 'settings.json'), 'utf8')).providers.find(p => p.id === 'deepseek');
    assert.equal(disk.model, 'deepseek-flash');
    assert.equal(disk.contextWindow, 1000000);
    assert.notEqual(disk.note, oldProvider.note);
  } finally { fs.rmSync(legacyDir, { recursive: true, force: true }); }

  const chosenDir = makeTempDir('aeropilot-ds-chosen-');
  try {
    const chosen = { id: 'deepseek', name: 'DeepSeek', kind: 'openai-compatible', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-v4-pro', contextWindow: 65536, keyRef: null, isPreset: true, note: '我的自定义备注' };
    fs.writeFileSync(path.join(chosenDir, 'settings.json'), JSON.stringify({ providers: [chosen], defaultProviderId: 'deepseek' }));
    const s = new SettingsStore(chosenDir);
    const ds = s.getProvider('deepseek');
    assert.equal(ds.model, 'deepseek-v4-pro');
    assert.equal(ds.contextWindow, 65536);
    assert.equal(ds.note, '我的自定义备注');
    assert.equal(ds.models.length, 2);
    assert.equal(migrateDeepSeekPreset({ id: 'not-deepseek', isPreset: false, model: 'deepseek-chat' }), false);
  } finally { fs.rmSync(chosenDir, { recursive: true, force: true }); }
});

test('toApiMessages：默认不注入 reasoning_content；DeepSeek 回放每个历史 assistant 的 reasoning_content', () => {
  const history = [
    { role: 'user', content: 'q1' },
    { role: 'assistant', content: '', reasoning: '先调用计算器', toolCalls: [{ id: 'c1', name: 'aero_orbit_circular', arguments: '{"altitudeKm":200}' }] },
    { role: 'tool', toolCallId: 'c1', name: 'aero_orbit_circular', content: '{"speedKmS":7.784262}' },
    { role: 'assistant', content: '答1' },
    { role: 'user', content: 'q2' }
  ];
  const plain = toApiMessages('SYS', history);
  assert.equal('reasoning_content' in plain[2], false);
  assert.equal('reasoning_content' in plain[4], false);
  const replayed = toApiMessages('SYS', history, { replayReasoning: true });
  assert.equal(replayed[2].reasoning_content, '先调用计算器');
  assert.equal(replayed[4].reasoning_content, '');
  assert.deepEqual(replayed[2].tool_calls, plain[2].tool_calls);
  assert.equal(replayed[2].role, 'assistant');
  assert.equal(replayed[3].role, 'tool');
  assert.equal(replayed[3].tool_call_id, 'c1');
});

test('streamChat：DeepSeek 工具往返回传 reasoning_content，且同一分片的 content 与 reasoning 都不丢', async () => {
  const seen = [];
  const fake = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')); seen.push(body); const n = seen.length;
    const emit = (o) => res.write('data: ' + JSON.stringify(o) + '\n\n');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (n === 1) {
      emit({ choices: [{ delta: { reasoning_content: '先算轨道参数。', content: '我来调用工具。' } }] });
      emit({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_ds_1', type: 'function', function: { name: 'aero_orbit_circular', arguments: '{"altitudeKm":200}' } }] } }] });
      emit({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
    } else {
      emit({ choices: [{ delta: { reasoning_content: '已核对工具结果。', content: '圆轨道速度约 7.784 km/s。' } }] });
      emit({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 50, completion_tokens: 9, total_tokens: 59 } });
    }
    res.write('data: [DONE]\n\n'); res.end();
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const s = await startTestServer();
  try {
    const boot = (await s.call('/api/bootstrap')).data;
    const seed = boot.settings.providers.find(p => p.id === 'deepseek');
    assert.equal(seed.model, 'deepseek-flash');
    assert.equal(seed.contextWindow, 1000000);
    assert.equal(seed.models.length, 2);
    let r = await s.call('/api/providers/deepseek', { method: 'PATCH', body: { baseUrl: 'http://127.0.0.1:' + fake.address().port + '/v1' } });
    assert.equal(r.status, 200);
    assert.equal(r.data.provider.apiDialect, 'deepseek');
    r = await s.call('/api/providers/deepseek/key', { method: 'PUT', body: { value: 'sk-test-deepseek-not-real' } });
    assert.equal(r.status, 200);
    r = await s.call('/api/sessions', { method: 'POST', body: { providerId: 'deepseek', approvalMode: 'auto' } });
    assert.equal(r.status, 201); const sid = r.data.session.id;
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '200 km 圆轨道速度？' } });
    assert.equal(r.status, 202);
    const sess = await waitFor(async () => { const x = (await s.call('/api/sessions/' + sid)).data.session; return !x.busy && !x.pendingApproval && x.messages.length >= 4 ? x : null; }, 'deepseek fake turn');
    assert.equal(seen.length, 2);
    assert.equal(seen[0].model, 'deepseek-flash');
    const assistants = seen[1].messages.filter(m => m.role === 'assistant');
    assert.equal(assistants.length, 1);
    assert.equal(assistants[0].content, '我来调用工具。');
    assert.equal(assistants[0].reasoning_content, '先算轨道参数。');
    assert.equal(assistants[0].tool_calls[0].id, 'call_ds_1');
    assert.ok(seen[1].tools.some(t => t.function && t.function.name === 'aero_orbit_circular'));
    assert.ok(seen[1].messages.some(m => m.role === 'tool' && m.tool_call_id === 'call_ds_1'));
    assert.equal(sess.messages[1].reasoning, '先算轨道参数。');
    assert.equal(sess.messages[1].content, '我来调用工具。');
    assert.equal(sess.messages[3].reasoning, '已核对工具结果。');
    assert.match(sess.messages[3].content, /7\.784/);
    assert.equal(sess.lastError, null);
  } finally { await s.close(); await new Promise(r => fake.close(r)); }
});

test('streamChat：普通 OpenAI 兼容供应商收不到 reasoning_content，DeepSeek 模型目录完整', async () => {
  const seen = [];
  const fake = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    seen.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }) + '\n\n');
    res.write('data: [DONE]\n\n'); res.end();
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  try {
    const provider = { kind: 'openai-compatible', id: 'custom', baseUrl: 'http://127.0.0.1:' + fake.address().port + '/v1', model: 'generic-model' };
    const messages = [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'yo', reasoning: 'hidden thought' }, { role: 'user', content: 'again' }];
    for await (const ev of streamChat({ provider, apiKey: 'x', systemPrompt: 'SYS', messages, tools: [] })) { if (ev.type === 'final') assert.equal(ev.content, 'ok'); }
    assert.equal(seen.length, 1);
    assert.equal(seen[0].messages.some(m => 'reasoning_content' in m), false);
    const choices = deepseekModelChoices();
    assert.deepEqual(choices.map(c => c.id), ['deepseek-flash', 'deepseek-v4-pro']);
    assert.ok(choices.every(c => c.contextWindow === 1000000 && c.maxOutputTokens === 393216 && c.thinking === true));
  } finally { await new Promise(r => fake.close(r)); }
});
