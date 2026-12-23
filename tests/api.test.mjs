// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, waitFor } from './helpers.mjs';

// Dots is an optional companion plugin in its own repository; count it only when present.
const EXPECTED_PLUGINS = 24 + (fs.existsSync(path.join(import.meta.dirname, '..', 'plugins', 'axiom-dots', 'plugin.json')) ? 1 : 0);

function walkFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkFiles(p)); else out.push(p);
  }
  return out;
}

test('HTTP API：bootstrap、计算器校验、加密密钥闭环、插件与工作区', async () => {
  const s = await startTestServer();
  try {
    let r = await s.call('/api/bootstrap');
    assert.equal(r.status, 200);
    assert.equal(r.data.app.name, 'Axiom');
    assert.ok(r.data.app.port > 0);
    assert.equal(r.data.settings.defaultProviderId, 'mock');
    const aero = r.data.tools.filter(t => t.pluginId === 'aerospace-core');
    assert.equal(aero.length, 10);
    assert.equal(r.data.tools.filter(t => t.name.startsWith('aero_')).length, 26);
    assert.equal(r.data.tools.length, 194);
    assert.equal(r.data.skills.length, 70);
    assert.equal(r.data.plugins.length, EXPECTED_PLUGINS);
    for (const prefix of ['phys_', 'fluid_', 'thermo_']) assert.equal(r.data.tools.filter(t => t.name.startsWith(prefix)).length, 8);
    assert.ok(r.data.plugins.every(p => p.enabled === true));
    assert.ok(aero.every(t => t.parameters && t.parameters.type === 'object'));
    const ws = r.data.workspaces[0];
    assert.ok(ws && ws.path && ws.path.includes('aerospace-lab'));

    let idx = await s.call('/');
    assert.equal(idx.status, 200);
    assert.match(idx.text, /Axiom/);
    assert.match(idx.headers.get('content-security-policy') || '', /default-src 'self'/);
    assert.equal((await s.call('/favicon.svg')).status, 200);

    r = await s.call('/api/calculators/aero_orbit_circular/run', { method: 'POST', body: { args: { altitudeKm: 500 } } });
    assert.equal(r.status, 200);
    assert.equal(r.data.ok, true);
    assert.equal(r.data.result.speedKmS, 7.612608);
    assert.ok(r.data.ms >= 0);
    r = await s.call('/api/calculators/aero_orbit_circular/run', { method: 'POST', body: { args: {} } });
    assert.equal(r.status, 400);
    assert.equal(r.data.code, 'invalid_arguments');
    r = await s.call('/api/calculators/read_file/run', { method: 'POST', body: { args: {} } });
    assert.equal(r.status, 403);
    assert.equal(r.data.code, 'forbidden');
    r = await s.call('/api/calculators/aero_no_such_tool/run', { method: 'POST', body: { args: {} } });
    assert.equal(r.status, 404);

    const token = 'sk-aeropilot-api-test-' + 'x'.repeat(20);
    r = await s.call('/api/providers/deepseek/key', { method: 'PUT', body: { value: token } });
    assert.equal(r.status, 200);
    assert.equal(r.data.provider.hasKey, true);
    assert.equal(r.data.provider.keyRef, undefined);
    assert.equal(r.text.includes(token), false);
    const p = s.runtime.settingsStore.getProvider('deepseek');
    assert.ok(p.keyRef);
    assert.equal(s.runtime.vault.getSecret(p.keyRef), token);
    const b = await s.call('/api/bootstrap');
    assert.equal(b.text.includes(token), false);
    assert.equal(b.data.settings.providers.find(x => x.id === 'deepseek').hasKey, true);
    assert.equal(b.data.settings.providers.find(x => x.id === 'deepseek').keyRef, undefined);
    const v = await s.call('/api/vault');
    assert.equal(v.status, 200);
    assert.equal(v.data.stats.count, 1);
    assert.equal(v.text.includes(token), false);
    assert.ok(walkFiles(s.sandbox.dataDir).some(f => f.endsWith('.bin')));
    for (const f of walkFiles(s.sandbox.dataDir)) {
      assert.equal(fs.readFileSync(f).includes(Buffer.from(token, 'utf8')), false, '明文泄漏在 ' + f);
    }
    r = await s.call('/api/providers/deepseek/key', { method: 'DELETE' });
    assert.equal(r.status, 200);
    assert.equal(s.runtime.settingsStore.getProvider('deepseek').keyRef, null);
    assert.equal((await s.call('/api/vault')).data.stats.count, 0);

    r = await s.call('/api/plugins/mission-skills', { method: 'PATCH', body: { enabled: false } });
    assert.equal(r.status, 200);
    assert.equal(r.data.skills.length, 63);
    assert.equal(r.data.tools.length, 194);
    r = await s.call('/api/plugins/mission-skills', { method: 'PATCH', body: { enabled: true } });
    assert.equal(r.status, 200);
    assert.equal(r.data.skills.length, 70);
    r = await s.call('/api/skills/orbital-mechanics');
    assert.equal(r.status, 200);
    assert.match(r.data.content, /轨道|轨道力学/);

    r = await s.call('/api/workspaces/' + encodeURIComponent(ws.id) + '/tree');
    assert.equal(r.status, 200);
    assert.match(r.data.text, /README\.md/);
    assert.match(r.data.text, /AGENTS\.md/);
    r = await s.call('/api/workspaces/' + encodeURIComponent(ws.id) + '/file?path=README.md&maxLines=5');
    assert.equal(r.status, 200);
    assert.match(r.data.text, /\[read_file\] README\.md/);
    r = await s.call('/api/settings', { method: 'PATCH', body: { maxSteps: -1 } });
    assert.equal(r.status, 400);
    r = await s.call('/api/settings', { method: 'PATCH', body: { maxSteps: 0 } });
    assert.equal(r.status, 200);
    assert.equal(r.data.settings.maxSteps, 0);
    r = await s.call('/api/settings', { method: 'PATCH', body: { maxSteps: 16, temperature: 0.1 } });
    assert.equal(r.status, 200);
    assert.equal(r.data.settings.maxSteps, 16);
  } finally { await s.close(); }
});

test('mock 会话：流式工具调用闭环、只读模式放行读工具与删除', async () => {
  const s = await startTestServer();
  try {
    const boot = (await s.call('/api/bootstrap')).data;
    const wsid = boot.workspaces[0].id;
    let r = await s.call('/api/sessions', { method: 'POST', body: { workspaceId: wsid, providerId: 'mock', approvalMode: 'auto' } });
    assert.equal(r.status, 201);
    const sid = r.data.session.id;
    assert.equal(r.data.session.approvalMode, 'auto');
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '200 km 圆轨道速度是多少？' } });
    assert.equal(r.status, 202);
    const get = async () => (await s.call('/api/sessions/' + sid)).data.session;
    let sess = await waitFor(async () => { const x = await get(); return !x.busy && x.messages.length >= 4 ? x : null; }, 'mock orbit turn');
    assert.deepEqual(sess.messages.map(m => m.role), ['user', 'assistant', 'tool', 'assistant']);
    assert.equal(sess.messages[1].toolCalls[0].name, 'aero_orbit_circular');
    assert.equal(sess.messages[2].ok, true);
    const parsed = JSON.parse(sess.messages[2].content);
    assert.equal(parsed.speedKmS, 7.784262);
    assert.match(sess.messages[3].content, /7\.784262/);
    assert.equal(sess.title, '200 km 圆轨道速度是多少？');
    assert.equal(sess.lastError, null);

    r = await s.call('/api/sessions/' + sid, { method: 'PATCH', body: { approvalMode: 'readonly' } });
    assert.equal(r.status, 200);
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '500 km 圆轨道速度是多少？' } });
    assert.equal(r.status, 202);
    sess = await waitFor(async () => { const x = await get(); return !x.busy && x.messages.length >= 8 ? x : null; }, 'readonly turn');
    assert.equal(sess.messages.length, 8);
    assert.equal(sess.messages[6].role, 'tool');
    assert.equal(sess.messages[6].ok, true);
    assert.equal(sess.messages[6].denied, undefined);
    assert.equal(JSON.parse(sess.messages[6].content).speedKmS, 7.612608);
    assert.equal(sess.messages[7].role, 'assistant');
    assert.equal(sess.lastError, null);

    r = await s.call('/api/sessions');
    assert.equal(r.status, 200);
    assert.equal(r.data.sessions.find(x => x.id === sid).messageCount, 8);
    r = await s.call('/api/sessions/' + sid, { method: 'DELETE' });
    assert.equal(r.status, 200);
    assert.equal((await s.call('/api/sessions/' + sid)).status, 404);
  } finally { await s.close(); }
});
