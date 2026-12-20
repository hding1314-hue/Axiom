// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, makeTempDir } from './helpers.mjs';
import { buildSystemPrompt } from '../server/prompt.mjs';
import { SettingsStore, defaultSettings } from '../server/store.mjs';

test('Rust 输出偏好默认关闭，关闭时系统提示保持原样，开启时才追加程序语言偏好', async () => {
  const t = await startTestServer();
  try {
    const settings = t.runtime.settingsStore.get();
    const workspace = t.runtime.workspaceStore.list()[0];
    assert.equal(defaultSettings().preferRust, false);
    assert.equal(settings.preferRust, false);
    const base = { workspace, plugins: t.runtime.pluginManager, appRoot: t.sandbox.appRoot, sessionStartedAt: '2026-12-20T00:00:00.000Z' };
    const off = buildSystemPrompt({ ...base, settings });
    const legacy = buildSystemPrompt({ ...base, settings: { ...settings, preferRust: undefined } });
    assert.equal(off, legacy, 'preferRust=false / 旧设置无此字段时，系统提示应逐字符一致');
    assert.doesNotMatch(off, /程序输出偏好：优先使用 Rust/);
    const on1 = buildSystemPrompt({ ...base, settings: { ...settings, preferRust: true } });
    const on2 = buildSystemPrompt({ ...base, settings: { ...settings, preferRust: true } });
    assert.equal(on1, on2, '开启后的系统提示在同一设置下稳定，不引入实时字段');
    assert.match(on1, /## 程序输出偏好：优先使用 Rust（用户已开启）/);
    assert.match(on1, /软件、插件、脚本、命令行工具、库、算法实现、工程程序/);
    assert.match(on1, /优先用 Rust 思考、设计与输出/);
    assert.match(on1, /用户明确要求其它语言/);
    assert.match(on1, /不要求改写 Axiom 自身/);
    assert.ok(on1.length > off.length);
    const offAgain = buildSystemPrompt({ ...base, settings: { ...settings, preferRust: false } });
    assert.equal(offAgain, off, '从开启切回关闭后，提示词恢复原样');
    const boot = await t.call('/api/bootstrap');
    assert.equal(boot.data.settings.preferRust, false);
  } finally { await t.close(); }
});

test('设置 PATCH：preferRust 只接受布尔值，校验失败不部分保存，合法值落盘并可重新读取', async () => {
  const t = await startTestServer();
  try {
    for (const bad of ['true', 1, 0, null, {}, []]) {
      const r = await t.call('/api/settings', { method: 'PATCH', body: { preferRust: bad } });
      assert.equal(r.status, 400, '非法值必须被拒绝: ' + JSON.stringify(bad));
      assert.match(r.text, /使用Rust程序必须是布尔值/);
      assert.equal(t.runtime.settingsStore.get().preferRust, false);
    }
    let r = await t.call('/api/settings', { method: 'PATCH', body: { preferRust: true } });
    assert.equal(r.status, 200);
    assert.equal(r.data.settings.preferRust, true);
    assert.equal(t.runtime.settingsStore.get().preferRust, true);
    const saved = JSON.parse(fs.readFileSync(path.join(t.sandbox.dataDir, 'settings.json'), 'utf8'));
    assert.equal(saved.preferRust, true);
    assert.equal(new SettingsStore(t.sandbox.dataDir).get().preferRust, true, '重新打开设置存储仍保留开启');
    assert.ok(buildSystemPrompt({ workspace: t.runtime.workspaceStore.list()[0], plugins: t.runtime.pluginManager, settings: t.runtime.settingsStore.get(), appRoot: t.sandbox.appRoot }).includes('优先使用 Rust'));
    r = await t.call('/api/settings', { method: 'PATCH', body: { preferRust: false } });
    assert.equal(r.status, 200);
    assert.equal(r.data.settings.preferRust, false);
    assert.equal(new SettingsStore(t.sandbox.dataDir).get().preferRust, false);
  } finally { await t.close(); }
});

test('旧 settings.json 缺少或带非法 preferRust 时按关闭迁移，只有明确的 true 才开启', () => {
  const dir = makeTempDir('axiom-rust-pref-');
  try {
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ preferRust: 'yes' }));
    assert.equal(new SettingsStore(dir).get().preferRust, false);
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ preferRust: true }));
    assert.equal(new SettingsStore(dir).get().preferRust, true);
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ defaultProviderId: 'mock' }));
    assert.equal(new SettingsStore(dir).get().preferRust, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
