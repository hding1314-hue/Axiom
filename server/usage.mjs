// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Token 用量归一化：兼容 OpenAI 风格与 DeepSeek 的缓存命中字段。
function toCount(v) { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; }
export function normalizeUsage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const prompt = toCount(raw.prompt_tokens ?? raw.promptTokens ?? raw.input_tokens ?? raw.inputTokens);
  const completion = toCount(raw.completion_tokens ?? raw.completionTokens ?? raw.output_tokens ?? raw.outputTokens);
  const total = toCount(raw.total_tokens ?? raw.totalTokens ?? (prompt + completion));
  let cached = toCount(raw.prompt_cache_hit_tokens ?? raw.prompt_tokens_details?.cached_tokens ?? raw.input_tokens_details?.cached_tokens ?? raw.cachedTokens ?? raw.cached_tokens ?? raw.cache_read_input_tokens);
  let miss = raw.prompt_cache_miss_tokens != null ? toCount(raw.prompt_cache_miss_tokens) : (raw.cacheMissTokens != null ? toCount(raw.cacheMissTokens) : Math.max(0, prompt - cached));
  if (cached > prompt && prompt > 0) cached = prompt;
  const reasoning = toCount(raw.completion_tokens_details?.reasoning_tokens ?? raw.output_tokens_details?.reasoning_tokens ?? raw.reasoningTokens ?? raw.reasoning_tokens);
  const u = { promptTokens: prompt, completionTokens: completion, totalTokens: total, cachedTokens: cached, cacheMissTokens: miss, reasoningTokens: reasoning, cacheHitRate: prompt > 0 ? Math.min(1, Math.max(0, cached / prompt)) : null };
  if (raw.estimated === true) u.estimated = true;
  if (raw.calls != null) u.calls = Math.max(1, toCount(raw.calls));
  return u;
}
export function addUsage(a, b) {
  const x = a || {}, y = b || {};
  for (const k of ['promptTokens', 'completionTokens', 'totalTokens', 'cachedTokens', 'cacheMissTokens', 'reasoningTokens']) x[k] = toCount(x[k]) + toCount(y[k]);
  // A proxy-managed assistant turn may bundle several upstream model calls in one usage object.
  x.calls = toCount(x.calls) + (b ? Math.max(1, toCount(b.calls)) : 0);
  if (b?.estimated) x.estimated = true;
  x.cacheHitRate = x.promptTokens > 0 ? x.cachedTokens / x.promptTokens : null;
  return x;
}
export function sumUsage(messages = []) {
  const total = { promptTokens: 0, completionTokens: 0, totalTokens: 0, cachedTokens: 0, cacheMissTokens: 0, reasoningTokens: 0, calls: 0, cacheHitRate: null, estimated: false };
  for (const m of messages || []) if (m?.role === 'assistant' && m.usage) addUsage(total, normalizeUsage(m.usage));
  total.cacheHitRate = total.promptTokens > 0 ? total.cachedTokens / total.promptTokens : null;
  return total;
}
export function formatUsageShort(u) {
  if (!u || !u.totalTokens) return '用量未知';
  const parts = ['输入 ' + u.promptTokens, '输出 ' + u.completionTokens];
  if (u.cachedTokens) parts.push('缓存命中 ' + u.cachedTokens + '（' + Math.round((u.cacheHitRate || 0) * 100) + '%）');
  return parts.join(' · ');
}
