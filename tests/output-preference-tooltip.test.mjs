// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(root, 'web', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'web', 'styles.css'), 'utf8');
const customStart = app.indexOf('function settingsCustomHtml()');
const customFn = app.slice(customStart, app.indexOf('async function saveCustomSettings', customStart));

test('程序输出偏好：静态提示已移除，说明移入两个关联到选项的 tooltip 卡片', () => {
  assert.ok(customStart > 0);
  assert.equal((customFn.match(/class="pref-tip"/g) || []).length, 2);
  assert.ok(!/程序输出偏好<\/div><p class="panel-desc">/.test(customFn), 'panel 下不应再有静态说明');
  assert.ok(!/<span class="hint">开启后，新建软件/.test(customFn), '选项下不应再有内联 hint');
  assert.ok(customFn.includes('aria-describedby="custom-rust-tip"'));
  assert.ok(customFn.includes('aria-describedby="custom-rattle-tip"'));
  assert.ok(customFn.includes('id="custom-rust-tip" role="tooltip"'));
  assert.ok(customFn.includes('id="custom-rattle-tip" role="tooltip"'));
  assert.ok(customFn.includes('id="custom-rust"'));
  assert.ok(customFn.includes('id="custom-rattle"'));
  assert.ok(customFn.includes('const rustTip = \'开启后，新建软件、插件、脚本与工程程序时优先用 Rust'));
  assert.ok(customFn.includes('const rattleTip = \'开启后，新建软件、插件、脚本与工程程序时优先用 Rattle'));
});
test('程序输出偏好：鼠标跟随卡片、无旧圆 i，页签始终单行可滚动且当前页可见', () => {
  assert.ok(customStart > 0);
  assert.ok(!customFn.includes('pref-info-mark'), '选项里不再渲染圆 i；提示卡本身就足够');
  assert.ok(!css.includes('.pref-info-mark'), '旧的圆 i 样式应一并移除');
  assert.match(css, /\.pref-tip\{[^}]*position:fixed/);
  assert.doesNotMatch(css, /\.pref-tip\{[^}]*position:absolute/);
  assert.match(css, /\.pref-option:hover \.pref-tip[^{]*\{[^}]*visibility:visible/);
  assert.match(css, /\.pref-option:has\(input:focus-visible\) \.pref-tip/);
  assert.doesNotMatch(css, /@media\(max-width:1250px\)\{\.pref-tip/);
  assert.match(css, /:root\[data-theme=light\] \.pref-tip/);
  assert.match(app, /function positionPrefTip\(option, x, y\)/);
  assert.match(app, /positionPrefTip\(pref, ev\.clientX, ev\.clientY\)/);
  assert.match(app, /closest\('\.pref-option'\)/);
  assert.match(app, /function ensureActiveSettingsTabVisible\(tabs\)/);
  assert.match(app, /nextTabs\.scrollLeft = tabsLeft; ensureActiveSettingsTabVisible\(nextTabs\)/);
  assert.match(css, /\.settings-tabs\{[^}]*flex-wrap:nowrap/);
  assert.match(css, /\.settings-tabs\{[^}]*overflow-x:auto/);
  assert.match(css, /\.settings-tab\{[^}]*flex:0 0 auto/);
  assert.ok(!/@media\(max-width:860px\)\{[^}]*\.settings-tabs\{/.test(css), '基础规则已统一为单行横向滚动，窄屏无需补丁');
});

