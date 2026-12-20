// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import { scanText } from '../plugins/de-ai-flavor/rules.mjs';
import { verifyRewrite } from '../plugins/de-ai-flavor/verify.mjs';
import { startTestServer } from './helpers.mjs';

const AI = `半实物仿真在型号研制中具有重要意义。通过仿真，可以有效缩短研制周期，降低试验成本。需要注意的是，仿真模型的精度在很大程度上决定了结果的可信度。本文首先介绍了仿真平台的基本组成，其次分析了建模方法，最后给出了验证结果。综上所述，该平台为后续型号提供了有力支撑。`;
const HUMAN = `热试车在 9 月 12 日 14:20 点火，主阀打开后 0.3 s 室压到 4.2 MPa。30 s 后出现 6.1 MPa 的尖峰，关闭推进剂阀后 80 ms 内回落到 3.9 MPa。喷口右侧有轻微烧蚀，长度约 15 mm。下次试验前换掉该喷注单元。`;

test('scanText：AI 样本高分，人写样本低分', () => {
  const a = scanText(AI);
  assert.ok(a.score >= 60, `AI score ${a.score}`);
  assert.equal(a.level, '重度 AI 味');
  assert.ok(a.issueCount >= 4);
  const h = scanText(HUMAN);
  assert.ok(h.score < 15, `human score ${h.score}`);
  assert.equal(h.level, '自然');
  assert.equal(h.issues.length, 0);
});

test('scanText：屏蔽代码块与行内代码，不误报', () => {
  const t = '改法很简单：\n```\n综上所述，在当今时代具有重要意义。\n```\n调用的是 `综上所述()` 这个函数。';
  const r = scanText(t);
  assert.equal(r.issues.length, 0, JSON.stringify(r.issues.map((i) => i.code)));
});

test('scanText：英文规则与语言识别', () => {
  const en = `In today's fast-paced world, it is important to note that engineers must delve into the complexities of propulsion. Furthermore, this is not only a technical challenge but also a testament to teamwork. Let's explore how we can unlock the full potential of this cutting-edge approach. In conclusion, we can pave the way for transformative results.`;
  const r = scanText(en);
  assert.equal(r.language, 'en');
  assert.ok(r.score >= 35, `en score ${r.score}`);
  assert.ok(r.issues.some((i) => i.code === 'en.cliche.connective'));
});

test('verifyRewrite：保真改写通过，丢信息被逐项报出', () => {
  const orig = '着陆腿锁定时间从 90 s 降到 60 s，见 `board_fw.bin` 与 reports/2026-12-18-地火.md（https://example.com/a?b=1），原文说“按复位键再连”。';
  const good = '着陆腿锁定时间由 90 s 缩短为 60 s，详见 `board_fw.bin`、reports/2026-12-18-地火.md（https://example.com/a?b=1），原文说“按复位键再连”。';
  const bad = '着陆腿锁定时间从 90 秒降到 60 秒，见 board_fw.bin 与报告。';
  const v1 = verifyRewrite(orig, good);
  assert.equal(v1.ok, true);
  assert.equal(v1.missingTotal, 0);
  assert.deepEqual(v1.missing.unitPairs, []);
  const v2 = verifyRewrite(orig, bad);
  assert.equal(v2.ok, false);
  assert.ok(v2.missing.codes.length === 1 && v2.missing.codes[0].raw === 'board_fw.bin');
  assert.ok(v2.missing.urls.length === 1);
  assert.ok(v2.missing.paths.length === 1);
  assert.ok(v2.missing.quoted.length === 1);
  assert.equal(v2.missing.unitPairs.length, 2);
  assert.ok(v2.missing.unitPairs.every((u) => u.numberStillPresent === true));
  assert.ok(!v2.missing.numbers.some((n) => ['2026', '12', '18'].includes(n.value)), '路径内日期不应算独立数字');
  assert.ok(v2.warnings.length >= 2);
});

test('verifyRewrite：strict 模式禁止凭空新增数字', () => {
  const v = verifyRewrite('温度 300 K。', '温度约 300 K，压力 1.2 MPa。', { strict: true });
  assert.equal(v.ok, false);
  assert.ok(v.addedNumbers.some((n) => n.value === '1.2'));
  const v2 = verifyRewrite('温度 300 K。', '温度约 300 K，压力 1.2 MPa。');
  assert.equal(v2.ok, true);
});

test('API：插件、工具与技能库已加载', async () => {
  const srv = await startTestServer();
  try {
    const r = await srv.call('/api/bootstrap');
    assert.equal(r.status, 200);
    const names = r.data.tools.map((t) => t.name);
    assert.ok(names.includes('deai_scan'), 'deai_scan missing');
    assert.ok(names.includes('deai_verify'), 'deai_verify missing');
    const plugin = r.data.plugins.find((p) => p.id === 'de-ai-flavor');
    assert.ok(plugin && plugin.enabled === true, 'plugin missing or disabled');
    const skills = r.data.skills.filter((s) => s.library === 'de-ai-flavor').map((s) => s.name).sort();
    assert.deepEqual(skills, ['de-ai-report', 'de-ai-writing']);
    const tools = r.data.tools.filter((t) => t.pluginId === 'de-ai-flavor');
    assert.ok(tools.every((t) => t.risk === 'read'));
  } finally { await srv.close(); }
});
