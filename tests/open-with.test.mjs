// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer } from './helpers.mjs';

test('/api/open：文件夹走资源管理器，图片走照片查看器参数校验', async () => {
  const s = await startTestServer();
  try {
    const wsDir = path.join(s.sandbox.appRoot, '..', 'ws-open-test');
    fs.mkdirSync(path.join(wsDir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(wsDir, 'a.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const created = await s.call('/api/workspaces', { method: 'POST', body: { name: 'open-test', dir: wsDir } });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const wid = created.data.workspace.id;

    // 照片查看器只能打开文件：目录应被 400 拒绝（不会真的启动任何程序）
    let r = await s.call('/api/open', { method: 'POST', body: { workspaceId: wid, path: 'sub', app: 'photo' } });
    assert.equal(r.status, 400);
    assert.match(String(r.data.error || ''), /照片查看器/);

    // 不支持的打开方式被拒绝
    r = await s.call('/api/open', { method: 'POST', body: { workspaceId: wid, path: 'a.png', app: 'bogus' } });
    assert.ok(r.status >= 400, 'bogus app should fail');

    // 路径越界/不存在仍按原规则拒绝
    r = await s.call('/api/open', { method: 'POST', body: { workspaceId: wid, path: '../x.png', app: 'photo' } });
    assert.equal(r.status, 404);
  } finally { await s.close(); }
});

test('前端源码：文件夹卡片用 explorer，图片卡片用 photo', async () => {
  const fsx = await import('node:fs');
  const src = fsx.readFileSync(path.join(import.meta.dirname, '..', 'web', 'app.js'), 'utf8');
  assert.match(src, /kind-dir[\s\S]{0,260}data-app="explorer"/);
  assert.match(src, /kind === 'image'[\s\S]{0,260}data-app="photo"/);
  assert.match(src, /artifactKind\(p\) === 'image' \? 'photo' : 'vscode'/);
});
