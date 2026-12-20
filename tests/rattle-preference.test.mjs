// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, makeTempDir } from './helpers.mjs';
import { buildSystemPrompt } from '../server/prompt.mjs';
import { SettingsStore, defaultSettings } from '../server/store.mjs';

test('Rattle 输出偏好默认关闭；开启后带 Agent专用语言·慎用警示，并与 Rust 同时开启时优先 Rattle', async () => {
  const t = await startTestServer();
  try {
    const settings = t.runtime.settingsStore.get();
    const workspace = t.runtime.workspaceStore.list()[0];
    assert.equal(defaultSettings().preferRattle, false);
    assert.equal(settings.preferRattle, false);
    const base = { workspace, plugins: t.runtime.pluginManager, appRoot: t.sandbox.appRoot, sessionStartedAt: '2026-12-20T01:00:00.000Z' };
    const off = buildSystemPrompt({ ...base, settings });
    const legacy = buildSystemPrompt({ ...base, settings: { ...settings, preferRattle: undefined } });
    assert.equal(off, legacy, 'preferRattle=false / 旧设置无此字段时，系统提示应逐字符一致');
    assert.doesNotMatch(off, /程序输出偏好：优先使用 Rattle/);
    const on1 = buildSystemPrompt({ ...base, settings: { ...settings, preferRattle: true } });
    const on2 = buildSystemPrompt({ ...base, settings: { ...settings, preferRattle: true } });
    assert.equal(on1, on2, '开启后的系统提示在同一设置下稳定');
    assert.match(on1, /## 程序输出偏好：优先使用 Rattle 语言（Agent专用语言，慎用；用户已开启）/);
    assert.match(on1, /类 Rust 依赖类型编程语言/);
    assert.match(on1, /研究预览/);
    assert.match(on1, /未经安全审计/);
    assert.match(on1, /不用于生产或验证不可信\/恶意代码，请慎用/);
    assert.match(on1, /优先用 Rattle 语言思考、设计与输出/);
    assert.match(on1, /不要求改写 Axiom 自身/);
    assert.match(on1, /Rattle \/ AnTT 工具链/);
    assert.match(on1, /没有实际编译或验证就不要声称已编译/);
    assert.doesNotMatch(on1, /## 程序输出偏好：优先使用 Rust/, '只开 Rattle 时不应追加 Rust 偏好段');
    assert.ok(on1.length > off.length);
    const both = buildSystemPrompt({ ...base, settings: { ...settings, preferRattle: true, preferRust: true } });
    assert.equal(both, on1, '两者同开时 Rattle 优先且提示稳定');
    assert.doesNotMatch(both, /## 程序输出偏好：优先使用 Rust/);
    const onlyRust = buildSystemPrompt({ ...base, settings: { ...settings, preferRattle: false, preferRust: true } });
    assert.match(onlyRust, /## 程序输出偏好：优先使用 Rust（用户已开启）/);
    assert.doesNotMatch(onlyRust, /程序输出偏好：优先使用 Rattle/);
    const offAgain = buildSystemPrompt({ ...base, settings: { ...settings, preferRattle: false, preferRust: false } });
    assert.equal(offAgain, off, '从开启切回关闭后，提示词恢复原样');
    const boot = await t.call('/api/bootstrap');
    assert.equal(boot.data.settings.preferRattle, false);
  } finally { await t.close(); }
});

test('设置 PATCH：preferRattle 只接受布尔值，合法值落盘、重载与提示优先级正确', async () => {
  const t = await startTestServer();
  try {
    for (const bad of ['true', 1, 0, null, {}, []]) {
      const r = await t.call('/api/settings', { method: 'PATCH', body: { preferRattle: bad } });
      assert.equal(r.status, 400, '非法值必须被拒绝: ' + JSON.stringify(bad));
      assert.match(r.text, /使用Rattle语言必须是布尔值/);
      assert.equal(t.runtime.settingsStore.get().preferRattle, false);
    }
    let r = await t.call('/api/settings', { method: 'PATCH', body: { preferRattle: true } });
    assert.equal(r.status, 200);
    assert.equal(r.data.settings.preferRattle, true);
    assert.equal(t.runtime.settingsStore.get().preferRattle, true);
    let saved = JSON.parse(fs.readFileSync(path.join(t.sandbox.dataDir, 'settings.json'), 'utf8'));
    assert.equal(saved.preferRattle, true);
    assert.equal(new SettingsStore(t.sandbox.dataDir).get().preferRattle, true, '重新打开设置存储仍保留开启');
    const base = { workspace: t.runtime.workspaceStore.list()[0], plugins: t.runtime.pluginManager, appRoot: t.sandbox.appRoot };
    assert.match(buildSystemPrompt({ ...base, settings: t.runtime.settingsStore.get() }), /优先使用 Rattle 语言/);
    r = await t.call('/api/settings', { method: 'PATCH', body: { preferRust: true } });
    assert.equal(r.status, 200);
    assert.equal(r.data.settings.preferRattle, true);
    assert.equal(r.data.settings.preferRust, true);
    const bothPrompt = buildSystemPrompt({ ...base, settings: t.runtime.settingsStore.get() });
    assert.match(bothPrompt, /优先使用 Rattle 语言/);
    assert.doesNotMatch(bothPrompt, /## 程序输出偏好：优先使用 Rust/);
    r = await t.call('/api/settings', { method: 'PATCH', body: { preferRattle: false } });
    assert.equal(r.status, 200);
    assert.equal(r.data.settings.preferRattle, false);
    assert.equal(r.data.settings.preferRust, true);
    const rustPrompt = buildSystemPrompt({ ...base, settings: t.runtime.settingsStore.get() });
    assert.match(rustPrompt, /优先使用 Rust（用户已开启）/);
    assert.doesNotMatch(rustPrompt, /程序输出偏好：优先使用 Rattle/);
    r = await t.call('/api/settings', { method: 'PATCH', body: { preferRattle: true } });
    saved = JSON.parse(fs.readFileSync(path.join(t.sandbox.dataDir, 'settings.json'), 'utf8'));
    assert.equal(saved.preferRattle, true);
    assert.equal(new SettingsStore(t.sandbox.dataDir).get().preferRattle, true);
  } finally { await t.close(); }
});

test('旧 settings.json 缺少或带非法 preferRattle 时按关闭迁移，只有明确的 true 才开启', () => {
  const dir = makeTempDir('axiom-rattle-pref-');
  try {
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ preferRattle: 'yes' }));
    assert.equal(new SettingsStore(dir).get().preferRattle, false);
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ preferRattle: true }));
    assert.equal(new SettingsStore(dir).get().preferRattle, true);
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ defaultProviderId: 'mock' }));
    assert.equal(new SettingsStore(dir).get().preferRattle, false);
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ preferRattle: 1 }));
    assert.equal(new SettingsStore(dir).get().preferRattle, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
