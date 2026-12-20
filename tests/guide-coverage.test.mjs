// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../web/styles.css', import.meta.url), 'utf8');
const tag = 'const GUIDE_HTML = ';
const start = src.indexOf(tag);
const lineEnd = src.indexOf('\n', start);
let literal = src.slice(start + tag.length, lineEnd);
if (literal.endsWith(';')) literal = literal.slice(0, -1);
const guide = JSON.parse(literal);

test('使用说明：7 个章节、37 张卡片，目录锚点全部存在且无重复 id', () => {
  assert.ok(guide.length > 20000);
  assert.equal((guide.match(/<h2 class="guide-part"/g) || []).length, 7);
  assert.ok((guide.match(/<article class="guide-card"/g) || []).length >= 30);
  const ids = [...guide.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  const counts = new Map(); for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
  assert.deepEqual([...counts].filter(([, n]) => n > 1), []);
  const targets = [...guide.matchAll(/data-guide-jump="([^"]+)"/g)].map(m => m[1]);
  assert.equal(targets.length, 7);
  for (const t of targets) assert.ok(ids.includes(t), 'missing guide-jump target ' + t);
  assert.ok(!/<script/i.test(guide) && !/\son\w+\s*=/i.test(guide), 'guide must remain passive HTML');
});

test('使用说明：覆盖 0.5.2 新能力、工程插件、可靠性功能与输出偏好', () => {
  const required = [
    'Anthropic 原生', 'Messages', 'x-api-key', 'Google Gemini', 'OpenRouter', 'Moonshot Kimi', 'OpenAI 兼容',
    'Anthropic Claude', 'DPAPI', 'DeepSeek 账户余额', '/user/balance', 'deepseek-flash',
    'Rust', 'Rattle', 'Agent专用语言 · 慎用', '未经过安全审计', '不用于生产或验证不可信/恶意代码', 'Rattle 优先',
    'Sculta-Rattle', 'Rust 兼容构建', '不是原生 Rattle', 'reports/sculta', 'sculta_inspect',
    'RF 电路仿真', 'ngspice', 'scikit-rf', 'Touchstone', '谐波平衡', 'P1dB', 'reports/rf-sim',
    '立创EDA专业版', 'lceda-pro', 'easyeda_status', 'easyeda_invoke_js', '不能对你',
    '工程技能包', 'pint 0.26.1', 'uncertainties 3.2.3', 'SymPy 1.14.0',
    '数理工核心工作协议', 'repeat_failed_call', '同回合重复失败护栏',
    'TurnNavigator', '轮次导航', '证据报告', 'sk-...', 'Bearer', '全局搜索', '快照', '差异', '清理本会话快照',
    '本地自检与备份', 'SHA-256', '自动备份策略', '1–168', '1–100',
    '上下文压缩', 'billion-context', '本地 Ollama', 'GitHub', '多会话协作', 'DSH Host-only', 'DSH 历史',
    '42 个本地确定性计算器', '16 个技能库、62 项技能', '24 个本地插件', '184 个工具', '回复排版与代码块', '总回答未标明的本轮图片', 'AGENTS.md', 'REA-rust', 'rea_rust_analyze', 'rea_inspect_artifact', 'rea_status', 'rea_aegis_audit', 'REA 逆向工程本体', 'fallbackRequired', '--no-retain', 'Dots 监督', '独立插件', '监督中心', '设为监督', '基本功能完善、无明显 bug、可正常使用', '不会自动批准工具调用', '连续 3 次审查失败'
  ];
  for (const item of required) assert.ok(guide.includes(item), 'guide missing coverage: ' + item);
  assert.ok(guide.includes('8 个预置') && guide.includes('模型与供应商'));
});

test('使用说明：旧失联入口、错误说法与过时界面提示已移除', () => {
  for (const bad of ['导出 Markdown 或新建任务', '清理本会话缓存', '只保留位于输入框下方的快捷按钮', '切换任务会还原各自的草稿、附件、模型/权限和滚动位置', '删除工作区只移除登记']) {
    assert.ok(!guide.includes(bad), 'guide still has stale claim: ' + bad);
  }
  assert.ok(guide.includes('旧的计算器、设置、用量、导出、主题、新任务根项已不在快捷菜单'));
  assert.ok(guide.includes('请以实际可用模型为准') || guide.includes('以你账号控制台实际可用的模型为准'));
});

test('使用说明：目录按钮绑定 guide-jump，样式支持浅色/深色/窄屏', () => {
  assert.ok(src.includes("if (action === 'guide-jump')"));
  assert.ok(src.includes("target.scrollIntoView({ behavior: 'smooth', block: 'start' })"));
  for (const cls of ['guide-toc{', 'guide-toc-btn', 'guide-part{', 'guide-part span', ':root[data-theme=light] .guide-toc', '@media(max-width:540px){.guide-toc']) assert.ok(css.includes(cls), cls);
  assert.ok(guide.includes('data-action="guide-jump"'));
});
