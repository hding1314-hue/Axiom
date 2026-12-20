// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import http from 'node:http';
import { startTestServer, waitFor, makeTempDir } from './helpers.mjs';
import { SnapshotStore } from '../server/snapshots.mjs';
import { searchAxiom } from '../server/search.mjs';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

test('可靠性：满容量快照恢复最老版本不 ENOENT、不丢快照，且留下撤销快照', () => {
  const dir = makeTempDir('axiom-snapshot-cap-');
  try {
    const store = new SnapshotStore(dir, { maxItems: 20 }); const target = path.join(dir, 'value.txt');
    fs.writeFileSync(target, 'v0'); const ids = [];
    for (let i = 1; i <= 20; i++) {
      const before = fs.readFileSync(target);
      const rec = store.commit({ toolName: 'write_file', toolCallId: 't' + i, action: 'write', sessionId: 's1', sessionTitle: 't', workspaceId: 'w1', workspacePath: dir, targetPath: target, displayPath: 'value.txt', existed: true, beforeBuffer: before, restorable: true, skipReason: null });
      ids.push(rec.id); fs.writeFileSync(target, 'v' + i);
    }
    assert.equal(store.count(), 20); assert.ok(store.get(ids[0]));
    const out = store.restore(ids[0]);
    assert.equal(fs.readFileSync(target, 'utf8'), 'v0');
    assert.equal(store.count(), 20); assert.ok(store.get(ids[0]), '被恢复的旧快照不能因撤销提交而被淘汰');
    assert.equal(out.undoSnapshot.kind, 'restore'); assert.equal(out.undoSnapshot.action, 'restore');
    assert.ok(store.get(out.undoSnapshot.id));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('可靠性：run_powershell raw.ok=false 在会话中记为失败，证据报告不误报成功并可保存', async () => {
  const fake = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c); const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const emit = (o) => res.write('data: ' + JSON.stringify(o) + '\n\n'); res.writeHead(200, { 'content-type': 'text/event-stream' });
    const toolDone = (body.messages || []).some(m => m.role === 'tool');
    if (!toolDone) { emit({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_fail', type: 'function', function: { name: 'run_powershell', arguments: JSON.stringify({ command: 'Write-Output probe-ok; exit 1', timeoutSec: 15 }) } }] } }] }); emit({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }); }
    else { emit({ choices: [{ delta: { content: '已读取失败结果。' } }] }); emit({ choices: [{ delta: {}, finish_reason: 'stop' }] }); }
    res.write('data: [DONE]\n\n'); res.end();
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r)); const s = await startTestServer();
  try {
    let r = await s.call('/api/providers', { method: 'POST', body: { name: 'Reliability Probe', baseUrl: 'http://127.0.0.1:' + fake.address().port + '/v1', model: 'reliability-probe', contextWindow: 32000 } }); assert.equal(r.status, 201);
    r = await s.call('/api/sessions', { method: 'POST', body: { providerId: r.data.provider.id, approvalMode: 'auto' } }); assert.equal(r.status, 201); const sid = r.data.session.id;
    r = await s.call('/api/sessions/' + sid + '/messages', { method: 'POST', body: { content: '运行一个会退出码 1 的命令并报告。' } }); assert.equal(r.status, 202);
    const sess = await waitFor(async () => { const x = (await s.call('/api/sessions/' + sid)).data.session; return !x.busy && x.messages.length >= 4 ? x : null; }, 'failure evidence turn');
    const tm = sess.messages.find(m => m.role === 'tool'); assert.equal(tm.name, 'run_powershell'); assert.equal(tm.ok, false); assert.match(tm.error, /exitCode=1/);
    r = await s.call('/api/sessions/' + sid + '/evidence?turns=3'); assert.equal(r.status, 200); assert.equal(r.data.report.stats.toolsFailed, 1); assert.equal(r.data.report.stats.toolsOk, 0); assert.match(r.data.report.markdown, /状态\*\*：失败/); assert.match(r.data.report.markdown, /成功 0 \/ 失败或拒绝 1/); assert.match(r.data.reviewPrompt, /独立复核/);
    r = await s.call('/api/sessions/' + sid + '/evidence', { method: 'POST', body: { save: true, turns: 3 } }); assert.equal(r.status, 200); assert.match(r.data.path, /^reports\/evidence\/axiom-evidence-.*\.md$/); assert.ok(fs.existsSync(path.join(s.runtime.workspaceStore.get(sess.workspaceId).path, r.data.path)));
  } finally { await s.close(); await new Promise(r => fake.close(r)); }
});

test('可靠性：全局搜索同时覆盖会话正文与工作区文件，支持范围/limit/大小写和错误校验', async () => {
  const s = await startTestServer();
  try {
    const ws = s.runtime.workspaceStore.list()[0]; const token = 'AXSEARCH_7F3B_TOKEN'; const dir = path.join(ws.path, 'reports'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'reliability-search-probe.txt'), 'alpha\nNeedle ' + token + ' on line two\nomega\n', 'utf8');
    const sid = s.runtime.sessionStore.create({ title: '搜索测试', workspaceId: ws.id, providerId: 'mock' }).id; const sess = s.runtime.sessionStore.get(sid); sess.messages.push({ id: 'm_search', role: 'user', content: '请查找 ' + token + ' 的资料。', createdAt: new Date().toISOString() }); s.runtime.sessionStore.save(sess);
    let r = await s.call('/api/search?q=' + encodeURIComponent(token.toLowerCase()) + '&scope=all&limit=10'); assert.equal(r.status, 200); assert.equal(r.data.sessions.length, 1); assert.equal(r.data.files.length, 1); assert.equal(r.data.files[0].line, 2); assert.equal(r.data.files[0].path, 'reports/reliability-search-probe.txt'); assert.equal(r.data.files[0].workspaceId, ws.id); assert.equal(r.data.sessions[0].sessionId, sid); assert.match(r.data.files[0].snippet, /Needle/); assert.equal(r.data.counts.files, 1);
    r = await s.call('/api/search?q=' + encodeURIComponent(token) + '&scope=sessions&limit=1'); assert.equal(r.status, 200); assert.equal(r.data.files.length, 0); assert.equal(r.data.sessions.length, 1);
    r = await s.call('/api/search?q=' + encodeURIComponent(token) + '&scope=files&limit=1'); assert.equal(r.status, 200); assert.equal(r.data.files.length, 1); assert.equal(r.data.sessions.length, 0);
    r = await s.call('/api/search?q=' + encodeURIComponent(token) + '&scope=nope'); assert.equal(r.status, 400);
    r = await s.call('/api/search?q='); assert.equal(r.status, 400);
    r = await s.call('/api/search?q=x&limit=999'); assert.equal(r.status, 400);
    const direct = searchAxiom(s.runtime, { query: token, scope: 'files', limit: 1 }); assert.equal(direct.files.length, 1); assert.equal(direct.query, token);
  } finally { await s.close(); }
});

test('可靠性：系统自检返回结构化检查，手动备份为可解析 gzip 核心 JSON 并可列出', async () => {
  const s = await startTestServer();
  try {
    let r = await s.call('/api/selfcheck'); assert.equal(r.status, 200); assert.equal(r.data.ok, true); assert.ok(r.data.checks.length >= 8); for (const c of r.data.checks) { assert.ok(['ok','warn','fail'].includes(c.status)); assert.equal(typeof c.detail, 'string'); } assert.ok(r.data.checks.some(c => c.id === 'vault')); assert.ok(r.data.checks.some(c => c.id === 'plugins'));
    r = await s.call('/api/backups', { method: 'POST' }); assert.equal(r.status, 200); assert.equal(r.data.ok, true); assert.match(r.data.name, /^axiom-backup-.*\.json\.gz$/); assert.ok(r.data.bytes > 0); const bpath = path.join(s.runtime.dataDir, 'backups', r.data.name); assert.ok(fs.existsSync(bpath));
    const payload = JSON.parse(zlib.gunzipSync(fs.readFileSync(bpath)).toString('utf8')); assert.equal(payload.format, 'axiom-backup'); assert.equal(payload.formatVersion, 1); assert.ok(Array.isArray(payload.sessions)); assert.ok(Array.isArray(payload.workspaces)); assert.ok(payload.settings && payload.settings.providers); assert.ok(payload.settings.providers.every(p => !('apiKey' in p) && !('key' in p)));
    r = await s.call('/api/backups'); assert.equal(r.status, 200); assert.equal(r.data.backups.length, 1); assert.equal(r.data.backups[0].name, payload ? r.data.backups[0].name : '');
    r = await s.call('/api/selfcheck'); assert.equal(r.data.checks.find(c => c.id === 'backup').status, 'ok');
  } finally { await s.close(); }
});

test('可靠性：设置 PATCH 串行化防止 contextCompression await 后覆盖并发 theme 更新', async () => {
  const s = await startTestServer();
  try {
    const orig = s.runtime.contextCompression.setEnabled.bind(s.runtime.contextCompression); let called = 0;
    s.runtime.contextCompression.setEnabled = async () => { called++; await sleep(220); };
    const before = s.runtime.settingsStore.get().theme === 'dark' ? 'light' : 'dark';
    const pa = s.call('/api/settings', { method: 'PATCH', body: { contextCompression: { enabled: true } } });
    await sleep(30);
    const pb = s.call('/api/settings', { method: 'PATCH', body: { theme: before } });
    const [ra, rb] = await Promise.all([pa, pb]); assert.equal(ra.status, 200); assert.equal(rb.status, 200); assert.equal(called, 1);
    const now = s.runtime.settingsStore.get(); assert.equal(now.contextCompression.enabled, true); assert.equal(now.theme, before, '后到的 theme 更新不能被旧上下文快照覆盖');
    s.runtime.contextCompression.setEnabled = orig;
  } finally { await s.close(); }
});

test('可靠性：同工作区其他会话忙时拒绝快照恢复；无忙碌会话时可恢复并留撤销记录', async () => {
  const s = await startTestServer();
  try {
    const ws = s.runtime.workspaceStore.list()[0]; const file = path.join(ws.path, 'reliability-snap.txt'); fs.writeFileSync(file, 'old-value');
    const sid1 = s.runtime.sessionStore.create({ title: '快照A', workspaceId: ws.id, providerId: 'mock' }).id; const sid2 = s.runtime.sessionStore.create({ title: '写入B', workspaceId: ws.id, providerId: 'mock' }).id;
    const sess1 = s.runtime.sessionStore.get(sid1); const draft = s.runtime.snapshots.prepare({ session: sess1, ctx: { workspacePath: ws.path, sandbox: false }, toolName: 'write_file', args: { path: 'reliability-snap.txt' }, toolCallId: 'tc1' }); fs.writeFileSync(file, 'new-value'); const rec = s.runtime.snapshots.commit(draft);
    s.runtime.agent.busy.add(sid2);
    let r = await s.call('/api/snapshots/' + rec.id + '/restore', { method: 'POST' }); assert.equal(r.status, 409); assert.match(r.data.error, /同一工作区/); assert.equal(fs.readFileSync(file, 'utf8'), 'new-value');
    s.runtime.agent.busy.delete(sid2);
    r = await s.call('/api/snapshots/' + rec.id + '/restore', { method: 'POST' }); assert.equal(r.status, 200); assert.equal(fs.readFileSync(file, 'utf8'), 'old-value'); assert.equal(r.data.undoSnapshot.kind, 'restore');
    r = await s.call('/api/snapshots?sessionId=' + sid1 + '&limit=10'); assert.equal(r.status, 200); assert.ok(r.data.snapshots.length >= 2);
  } finally { await s.close(); }
});

test('可靠性：run_powershell 收到 AbortSignal 后终止子进程树并返回 canceled/ok=false，不再执行副作用', async () => {
  const s = await startTestServer();
  try {
    const ws = s.runtime.workspaceStore.list()[0]; const marker = 'reliability-cancel-marker.txt'; try { fs.rmSync(path.join(ws.path, marker), { force: true }); } catch {}
    const tool = s.runtime.agent.getTool('run_powershell'); assert.ok(tool); const ctrl = new AbortController();
    const p = tool.handler({ command: "Start-Sleep -Seconds 5; Set-Content -LiteralPath '" + marker + "' -Value late", timeoutSec: 20 }, { workspacePath: ws.path, signal: ctrl.signal, sandbox: false });
    await sleep(250); ctrl.abort(); const res = await p; assert.equal(res.canceled, true); assert.equal(res.ok, false); assert.ok(res.durationMs < 4000, '取消应快速返回而不是等 5 秒结束');
    await sleep(500); assert.equal(fs.existsSync(path.join(ws.path, marker)), false, '取消后子进程不能再产生副作用文件');
  } finally { await s.close(); }
});
