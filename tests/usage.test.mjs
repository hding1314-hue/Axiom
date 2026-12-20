// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUsage, addUsage, sumUsage, formatUsageShort } from '../server/usage.mjs';

test('normalizeUsage：兼容 OpenAI、DeepSeek 与已归一化的 camelCase 字段', () => {
  const openai = normalizeUsage({ prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, prompt_tokens_details: { cached_tokens: 40 }, completion_tokens_details: { reasoning_tokens: 5 } });
  assert.deepEqual(openai, { promptTokens: 100, completionTokens: 20, totalTokens: 120, cachedTokens: 40, cacheMissTokens: 60, reasoningTokens: 5, cacheHitRate: 0.4 });
  const deepseek = normalizeUsage({ prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, prompt_cache_hit_tokens: 70, prompt_cache_miss_tokens: 30 });
  assert.equal(deepseek.cachedTokens, 70); assert.equal(deepseek.cacheMissTokens, 30); assert.equal(deepseek.cacheHitRate, 0.7);
  // 回归：Agent 已存的是 normalizeUsage 的输出；再次归一化不能丢失 prompt/completion/cached。
  const again = normalizeUsage(openai); assert.deepEqual(again, openai);
  assert.equal(normalizeUsage({ promptTokens: 0, completionTokens: 5, totalTokens: 5 }).cacheHitRate, null);
  assert.equal(normalizeUsage(null), null);
});

test('addUsage / sumUsage：累计输入输出、缓存命中与调用次数', () => {
  const a = normalizeUsage({ prompt_tokens: 11, completion_tokens: 15, total_tokens: 26 });
  const b = normalizeUsage({ promptTokens: 77, completionTokens: 95, totalTokens: 172, cachedTokens: 44, estimated: true });
  const sum = sumUsage([{ role: 'assistant', usage: a }, { role: 'user', content: 'x' }, { role: 'tool', content: 'y' }, { role: 'assistant', usage: b }]);
  assert.equal(sum.promptTokens, 88); assert.equal(sum.completionTokens, 110); assert.equal(sum.totalTokens, 198);
  assert.equal(sum.cachedTokens, 44); assert.equal(sum.cacheMissTokens, 44); assert.equal(sum.calls, 2); assert.equal(sum.estimated, true);
  assert.ok(Math.abs(sum.cacheHitRate - 0.5) < 1e-12);
  assert.match(formatUsageShort(sum), /输入 88 · 输出 110 · 缓存命中 44（50%）/);
  const acc = { promptTokens: 1, completionTokens: 2 }; addUsage(acc, a); addUsage(acc, null);
  assert.equal(acc.promptTokens, 12); assert.equal(acc.completionTokens, 17); assert.equal(acc.calls, 1); assert.equal(acc.estimated, undefined);
});
