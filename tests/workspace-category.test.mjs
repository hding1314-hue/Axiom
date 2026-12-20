// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WorkspaceStore } from '../server/store.mjs';
import { startTestServer } from './helpers.mjs';

test('workspace categories: sanitize, persist, update and duplicate external paths', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aeropilot-ws-cat-'));
  try {
    const dataDir = path.join(tmp, 'data'); fs.mkdirSync(dataDir, { recursive: true });
    const appRoot = path.join(tmp, 'app'); fs.mkdirSync(path.join(appRoot, 'workspaces'), { recursive: true });
    const store = new WorkspaceStore(dataDir, appRoot);
    assert.equal(store.get('aero-lab').category, '');
    const ws = store.create({ name: '飞控组', category: '  飞控   组  ' });
    assert.equal(ws.category, '飞控 组');
    const long = store.create({ name: '长分类', category: '超'.repeat(50) }); assert.equal(long.category.length, 30);
    const dir = path.join(tmp, 'external project'); fs.mkdirSync(dir, { recursive: true });
    const ext = store.create({ name: '外链项目', dir, category: '推进' });
    assert.equal(ext.category, '推进'); assert.equal(ext.path, path.resolve(dir)); assert.equal(ext.attached, true);
    const again = store.create({ name: '重名不复制', dir, category: '总体' });
    assert.equal(again.id, ext.id); assert.equal(again.category, '总体');
    assert.equal(store.list().filter(w => w.path === path.resolve(dir)).length, 1);
    assert.equal(store.update('does-not-exist', { category: 'x' }), null);
    assert.equal(store.update(ext.id, { category: '  气动 \u0000 热  ' }).category, '气动 热');
    assert.equal(store.update(ext.id, { category: '' }).category, '');
    store.update(ext.id, { category: '热防护' });
    const reloaded = new WorkspaceStore(dataDir, appRoot);
    assert.equal(reloaded.get(ext.id).category, '热防护');
    assert.equal(reloaded.get('aero-lab').category, '');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('workspace categories API: create, patch, list and validation', async () => {
  const s = await startTestServer();
  try {
    const base = '/api/workspaces';
    let r = await s.call(base, { method: 'POST', body: { name: '推进组', category: '  推进  ' } });
    assert.equal(r.status, 201); assert.equal(r.data.workspace.category, '推进');
    const id = r.data.workspace.id; assert.ok(id);
    r = await s.call(base + '/' + id, { method: 'PATCH', body: { category: '总体设计' } });
    assert.equal(r.status, 200); assert.equal(r.data.workspace.category, '总体设计');
    r = await s.call(base);
    assert.equal(r.status, 200);
    assert.ok(r.data.workspaces.some(w => w.id === id && w.category === '总体设计'));
    assert.ok(r.data.workspaces.every(w => typeof w.category === 'string'));
    r = await s.call(base + '/' + id, { method: 'PATCH', body: { category: 42 } }); assert.equal(r.status, 400);
    r = await s.call(base + '/nope', { method: 'PATCH', body: { category: 'x' } }); assert.equal(r.status, 404);
    r = await s.call(base, { method: 'POST', body: { name: '非法', category: 7 } }); assert.equal(r.status, 400);
  } finally { await s.close(); }
});
