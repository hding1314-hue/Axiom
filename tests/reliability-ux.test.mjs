// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, waitFor } from './helpers.mjs';
import { redactSensitiveText } from '../server/report.mjs';
import { listBackups, rotateBackups, runAutoBackup, runSelfCheck, startBackupScheduler, verifyBackup } from '../server/selfcheck.mjs';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

test('0.5.1 快照：行级 diff；删除单条/按会话清理并清掉 blob；删除会话联动清快照', async () => {
  const s = await startTestServer();
  try {
    const ws = s.runtime.workspaceStore.list()[0]; const dir = path.join(ws.path, 'reports'); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'reliability-ux-diff.txt'); fs.writeFileSync(file, 'alpha\nbefore\nomega', 'utf8');
    const sid = s.runtime.sessionStore.create({ title: '快照 diff 测试', workspaceId: ws.id, providerId: 'mock' }).id;
    const sid2 = s.runtime.sessionStore.create({ title: '另一个会话', workspaceId: ws.id, providerId: 'mock' }).id;
    const prepare = (sessionId, name, toolCallId) => s.runtime.snapshots.prepare({ session: s.runtime.sessionStore.get(sessionId), ctx: { workspacePath: ws.path, sandbox: false }, toolName: 'write_file', args: { path: 'reports/' + name }, toolCallId });
    let draft = prepare(sid, 'reliability-ux-diff.txt', 'tc1'); fs.writeFileSync(file, 'alpha\nbefore changed\nnew1\nomega', 'utf8'); let rec = s.runtime.snapshots.commit(draft);
    let r = await s.call('/api/snapshots/' + rec.id + '/diff'); assert.equal(r.status, 200); assert.equal(r.data.available, true); assert.equal(r.data.changed, true); assert.equal(r.data.removed, 1); assert.equal(r.data.added, 2);
    assert.ok(r.data.lines.some(x => x.t === 'del' && x.text === 'before')); assert.ok(r.data.lines.some(x => x.t === 'add' && x.text === 'new1')); assert.ok(!JSON.stringify(r.data.lines).includes('changing'));
    let blob = s.runtime.snapshots._blob(rec.id); assert.ok(fs.existsSync(blob));
    r = await s.call('/api/snapshots/' + rec.id, { method: 'DELETE' }); assert.equal(r.status, 200); assert.equal(s.runtime.snapshots.get(rec.id), null); assert.equal(fs.existsSync(blob), false);
    r = await s.call('/api/snapshots/' + rec.id, { method: 'DELETE' }); assert.equal(r.status, 404);
    r = await s.call('/api/snapshots/nope/diff'); assert.equal(r.status, 404);
    // new-file snapshot diff: before does not exist
    fs.rmSync(file, { force: true }); draft = prepare(sid, 'reliability-ux-diff.txt', 'tc2'); fs.writeFileSync(file, 'fresh line\n', 'utf8'); const created = s.runtime.snapshots.commit(draft);
    r = await s.call('/api/snapshots/' + created.id + '/diff'); assert.equal(r.status, 200); assert.equal(r.data.available, true); assert.equal(r.data.beforeExists, false); assert.equal(r.data.afterExists, true); assert.ok(r.data.lines.some(x => x.t === 'add' && x.text === 'fresh line'));
    draft = prepare(sid, 'reliability-ux-diff.txt', 'tc3'); fs.writeFileSync(file, 'fresh line\nchanged again\n', 'utf8'); const created2 = s.runtime.snapshots.commit(draft);
    draft = prepare(sid2, 'reliability-ux-diff.txt', 'tc4'); fs.writeFileSync(file, 'fresh line\nchanged again\nextra\n', 'utf8'); const other = s.runtime.snapshots.commit(draft);
    r = await s.call('/api/snapshots?sessionId=' + sid + '&limit=10'); assert.equal(r.status, 200); assert.equal(r.data.snapshots.length, 2); assert.equal(r.data.total, 3);
    r = await s.call('/api/snapshots?sessionId=' + sid, { method: 'DELETE' }); assert.equal(r.status, 200); assert.equal(r.data.removed, 2); assert.equal(s.runtime.snapshots.list({ sessionId: sid }).length, 0); assert.equal(s.runtime.snapshots.get(other.id)?.id, other.id);
    r = await s.call('/api/snapshots?sessionId=' + sid + '&limit=0'); assert.equal(r.status, 400, 'bad limit is rejected before scanning');
    draft = prepare(sid2, 'reliability-ux-diff.txt', 'tc5'); fs.writeFileSync(file, 'fresh line\nchanged again\nextra\nmore\n', 'utf8'); const linked = s.runtime.snapshots.commit(draft);
    r = await s.call('/api/sessions/' + sid2, { method: 'DELETE' }); assert.equal(r.status, 200); assert.equal(s.runtime.snapshots.get(linked.id), null); assert.equal(s.runtime.snapshots.get(other.id), null);
  } finally { await s.close(); }
});

test('0.5.1 备份：verify 给校验与统计；损坏/非法名拒绝；restore 恢复设置/会话并留安全备份，busy 409', async () => {
  const s = await startTestServer();
  try {
    const ws = s.runtime.workspaceStore.list()[0]; const sid = s.runtime.sessionStore.create({ title: '备份恢复基线', workspaceId: ws.id, providerId: 'mock' }).id;
    const sess = s.runtime.sessionStore.get(sid); sess.messages.push({ id: 'm1', role: 'user', content: 'baseline one', createdAt: new Date().toISOString() }); s.runtime.sessionStore.save(sess);
    const originalTheme = s.runtime.settingsStore.get().theme; const nextTheme = originalTheme === 'light' ? 'dark' : 'light';
    let r = await s.call('/api/settings', { method: 'PATCH', body: { theme: originalTheme } }); assert.equal(r.status, 200);
    r = await s.call('/api/backups', { method: 'POST' }); assert.equal(r.status, 200); const name = r.data.name;
    r = await s.call('/api/backups/verify', { method: 'POST', body: { name } }); assert.equal(r.status, 200); assert.equal(r.data.valid, true); assert.equal(r.data.counts.sessions, 1); assert.equal(r.data.counts.workspaces, 1); assert.match(r.data.sha256, /^[a-f0-9]{64}$/); assert.ok(r.data.sessions.some(x => x.id === sid));
    const backupInfo = verifyBackup(s.runtime, name); assert.equal(backupInfo.counts.messages, 1);
    await s.call('/api/sessions', { method: 'POST', body: { title: '备份后新增', workspaceId: ws.id, providerId: 'mock' } });
    await s.call('/api/settings', { method: 'PATCH', body: { theme: nextTheme } }); assert.equal(s.runtime.settingsStore.get().theme, nextTheme);
    s.runtime.agent.busy.add(sid); r = await s.call('/api/backups/restore', { method: 'POST', body: { name } }); assert.equal(r.status, 409); s.runtime.agent.busy.delete(sid);
    assert.equal(s.runtime.settingsStore.get().theme, nextTheme);
    r = await s.call('/api/backups/restore', { method: 'POST', body: { name } }); assert.equal(r.status, 200); assert.equal(r.data.ok, true); assert.equal(r.data.restored.sessions, 1); assert.equal(r.data.restored.messages, 1); assert.match(r.data.safetyBackup, /^axiom-backup-.*\.json\.gz$/);
    assert.equal(s.runtime.settingsStore.get().theme, originalTheme); assert.equal(s.runtime.sessionStore.list().length, 1); assert.equal(s.runtime.sessionStore.get(sid)?.title, '备份恢复基线'); assert.equal(s.runtime.sessionStore.get(sid)?.messages[0].content, 'baseline one');
    assert.ok(listBackups(s.runtime).some(x => x.name === r.data.safetyBackup));
    fs.writeFileSync(path.join(s.runtime.dataDir, 'backups', 'axiom-backup-corrupt.json.gz'), 'not-gzip-data');
    r = await s.call('/api/backups/verify', { method: 'POST', body: { name: 'axiom-backup-corrupt.json.gz' } }); assert.equal(r.status, 400); assert.match(r.data.error, /gzip|损坏/);
    r = await s.call('/api/backups/verify', { method: 'POST', body: { name: '../escape.json.gz' } }); assert.equal(r.status, 400); assert.match(r.data.error, /备份名称无效/);
    r = await s.call('/api/backups/restore', { method: 'POST', body: { name: 'axiom-backup-missing.json.gz' } }); assert.equal(r.status, 404);
  } finally { await s.close(); }
});

test('0.5.1 备份策略：严格校验、keep 轮换、runAutoBackup 的去重/强制、自检新检查项与 scheduler 会创建首份备份', async () => {
  const s = await startTestServer();
  try {
    let r = await s.call('/api/selfcheck'); assert.equal(r.status, 200); assert.equal(r.data.ok, true); assert.ok(r.data.checks.some(c => c.id === 'disk_space')); assert.ok(r.data.warnings >= 0); assert.equal(r.data.backupPolicy.intervalHours, 24); assert.equal(r.data.backupPolicy.autoEnabled, true);
    for (const bad of [{ autoEnabled: 'yes' }, { intervalHours: 0 }, { intervalHours: 169 }, { keep: 0 }, { keep: 101 }, null, []]) { r = await s.call('/api/settings', { method: 'PATCH', body: { backups: bad } }); assert.equal(r.status, 400, JSON.stringify(bad)); }
    assert.equal(s.runtime.settingsStore.get().backups.intervalHours, 24);
    r = await s.call('/api/settings', { method: 'PATCH', body: { backups: { autoEnabled: true, intervalHours: 12, keep: 2 } } }); assert.equal(r.status, 200); assert.equal(s.runtime.settingsStore.get().backups.keep, 2);
    for (let i = 0; i < 4; i++) { r = await s.call('/api/backups', { method: 'POST' }); assert.equal(r.status, 200); await sleep(15); }
    let removed = rotateBackups(s.runtime, 2); assert.equal(removed.length, 2); assert.equal(listBackups(s.runtime).length, 2);
    let a = runAutoBackup(s.runtime, { now: Date.now() + 13 * 3600 * 1000 }); assert.equal(a.created, true); assert.equal(listBackups(s.runtime).length, 2); assert.equal(a.removed.length, 1);
    let b = runAutoBackup(s.runtime, {}); assert.equal(b.created, false); assert.equal(b.reason, 'recent');
    await s.call('/api/settings', { method: 'PATCH', body: { backups: { autoEnabled: false } } }); let c = runAutoBackup(s.runtime, {}); assert.equal(c.skipped, true); assert.equal(c.reason, 'disabled');
    let d = runAutoBackup(s.runtime, { force: true }); assert.equal(d.created, true);
    r = await s.call('/api/backups/auto', { method: 'POST' }); assert.equal(r.status, 200); assert.equal(r.data.created, true);
    r = await s.call('/api/selfcheck'); assert.equal(r.status, 200); assert.ok(r.data.backupPolicy.autoEnabled === false); const bk = r.data.checks.find(c => c.id === 'backup'); assert.equal(bk.status, 'ok'); assert.match(bk.detail, /SHA-256/);
    // fresh runtime-level scheduler creates the first backup after initialDelayMs even though startTestServer does not run main().
    await s.call('/api/settings', { method: 'PATCH', body: { backups: { autoEnabled: true, intervalHours: 1, keep: 3 } } }); for (const x of listBackups(s.runtime)) fs.rmSync(path.join(s.runtime.dataDir, 'backups', x.name), { force: true }); const base = listBackups(s.runtime).length;
    const stop = startBackupScheduler(s.runtime, { initialDelayMs: 80, tickMs: 60000 }); try { await waitFor(() => listBackups(s.runtime).length === base + 1, 'scheduler backup'); } finally { stop(); }
  } finally { await s.close(); }
});

test('0.5.1 证据脱敏：常见 token / Bearer / 私钥 / secret 键值不进入报告，普通文本保留', async () => {
  const s = await startTestServer();
  try {
    const ws = s.runtime.workspaceStore.list()[0]; const sid = s.runtime.sessionStore.create({ title: '脱敏测试', workspaceId: ws.id, providerId: 'mock' }).id; const sess = s.runtime.sessionStore.get(sid);
    const secretA = 'sk-1234567890abcdefghijklmnop'; const secretB = 'ghp_' + 'A'.repeat(36); const secretC = 'abcdefghijklmnopqrstuvwx12345678'; const secretD = 'differentsecretvalue';
    sess.messages.push({ id: 'mu', role: 'user', content: '请检查 ' + secretA + ' 和 Bearer ' + secretC + ' 以及 api_key="' + secretD + '" 和 ' + secretB + '。普通词 risk-analysis-001 保留。', createdAt: new Date().toISOString() }); s.runtime.sessionStore.save(sess);
    let r = await s.call('/api/sessions/' + sid + '/evidence?turns=2'); assert.equal(r.status, 200); const md = r.data.report.markdown;
    assert.ok(!md.includes(secretA)); assert.ok(!md.includes(secretB)); assert.ok(!md.includes(secretC)); assert.ok(!md.includes(secretD)); assert.match(md, /sk-\[已脱敏\]/); assert.match(md, /Bearer \[已脱敏\]/); assert.match(md, /api_key="\[已脱敏\]"/); assert.match(md, /ghp_|ghp\[已脱敏\]/); assert.ok(md.includes('risk-analysis-001'));
    const raw = redactSensitiveText('-----BEGIN RSA PRIVATE KEY-----\nABCDEF\n-----END RSA PRIVATE KEY-----\nAKIAABCDEFGHIJKLMNOP'); assert.ok(!raw.includes('ABCDEF')); assert.ok(raw.includes('[已脱敏：私钥内容已移除]')); assert.match(raw, /AKIA\[已脱敏\]/);
  } finally { await s.close(); }
});

test('0.5.1 搜索：附件文本可被搜索并标记 inAttachment；>400KB 到 1MB 的文本文件也能搜到', async () => {
  const s = await startTestServer();
  try {
    const ws = s.runtime.workspaceStore.list()[0]; const sid = s.runtime.sessionStore.create({ title: '附件搜索', workspaceId: ws.id, providerId: 'mock' }).id; const sess = s.runtime.sessionStore.get(sid);
    sess.messages.push({ id: 'ma', role: 'user', content: '仅有普通正文', attachments: [{ id: 'a1', name: 'notes.txt', kind: 'text', size: 30, text: 'the ATTACHMENTNEEDLE is here' }], createdAt: new Date().toISOString() }); s.runtime.sessionStore.save(sess);
    let r = await s.call('/api/search?q=' + encodeURIComponent('attachmentneedle') + '&scope=sessions'); assert.equal(r.status, 200); assert.equal(r.data.sessions.length, 1); assert.equal(r.data.sessions[0].inAttachment, true); assert.match(r.data.sessions[0].snippet, /ATTACHMENTNEEDLE/i); assert.equal(r.data.sessions[0].messageIndex, 0);
    const dir = path.join(ws.path, 'reports'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'large-ux-search.txt'), 'x'.repeat(600000) + '\nLARGE_UX_NEEDLE_987', 'utf8');
    r = await s.call('/api/search?q=' + encodeURIComponent('LARGE_UX_NEEDLE_987') + '&scope=files'); assert.equal(r.status, 200); assert.equal(r.data.files.length, 1); assert.equal(r.data.files[0].name, 'large-ux-search.txt');
  } finally { await s.close(); }
});


test('0.5.1 Electron 桌面入口也启动并在退出时清理自动备份调度器', () => {
  const mainSrc = fs.readFileSync(new URL('../main.mjs', import.meta.url), 'utf8');
  assert.ok(mainSrc.includes('import { startBackupScheduler } from \'./server/selfcheck.mjs\';'));
  assert.ok(mainSrc.includes('stopBackupScheduler = startBackupScheduler(runtime)'));
  assert.ok(mainSrc.includes('stopBackupScheduler?.(); stopBackupScheduler = null'));
});
