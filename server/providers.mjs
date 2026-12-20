// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import { uid } from './util.mjs';
import { isDeepSeekProvider, providerSupportsImageInput } from './deepseek.mjs';
import { userContentForApi, imageAttachmentDataUrl } from './attachments.mjs';
import { normalizeUsage, addUsage } from './usage.mjs';

export class ProviderError extends Error {
  constructor(message, code = 'provider_error', status = null) {
    super(message); this.name = 'ProviderError'; this.code = code; this.status = status;
  }
}

export function chatEndpoint(baseUrl) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!base) throw new ProviderError('供应商缺少接口地址（Base URL）', 'config');
  let url;
  try { url = new URL(base); } catch { throw new ProviderError('接口地址不是合法 URL: ' + base, 'config'); }
  if (!/^https?:$/.test(url.protocol)) throw new ProviderError('接口地址必须是 http 或 https URL', 'config');
  if (/\/chat\/completions$/i.test(base)) return base;
  return base + '/chat/completions';
}

export function isAnthropicProvider(provider) {
  return !!provider && provider.kind !== 'mock' && provider.protocol === 'anthropic';
}

// Anthropic Messages API endpoint. Accept http(s) base roots, /v1 roots, or a full /v1/messages URL.
export function anthropicEndpoint(baseUrl) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!base) throw new ProviderError('供应商缺少接口地址（Base URL）', 'config');
  let url;
  try { url = new URL(base); } catch { throw new ProviderError('接口地址不是合法 URL: ' + base, 'config'); }
  if (!/^https?:$/.test(url.protocol)) throw new ProviderError('接口地址必须是 http 或 https URL', 'config');
  if (/\/v1\/messages$/i.test(base)) return base;
  if (/\/v1$/i.test(base)) return base + '/messages';
  return base + '/v1/messages';
}

export function isLocalEndpoint(baseUrl) {
  try { const h = new URL(baseUrl).hostname.toLowerCase(); return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]'; } catch { return false; }
}

export function needsApiKey(provider) {
  if (!provider || provider.kind === 'mock') return false;
  return !isLocalEndpoint(provider.baseUrl);
}

function apiContent(v) {
  if (Array.isArray(v)) return v.map(x => typeof x === 'string' ? x : (x?.text || '')).join('');
  return v == null ? '' : String(v);
}

export function toApiMessages(systemPrompt, history, options = {}) {
  const replayReasoning = options.replayReasoning === true;
  const includeImages = options.includeImages === true;
  const out = [];
  if (systemPrompt) out.push({ role: 'system', content: systemPrompt });
  for (const m of history || []) {
    if (m.role === 'user') {
      const content = userContentForApi(m);
      const imageBlocks = [];
      if (includeImages && Array.isArray(m.attachments)) {
        for (const a of m.attachments) { const url = imageAttachmentDataUrl(a); if (url) imageBlocks.push({ type: 'image_url', image_url: { url } }); }
      }
      out.push(imageBlocks.length ? { role: 'user', content: [{ type: 'text', text: content }, ...imageBlocks] } : { role: 'user', content });
    }
    else if (m.role === 'assistant') {
      const a = { role: 'assistant', content: m.content || '' };
      // DeepSeek thinking mode requires all earlier reasoning_content when tools are in play.
      // Other OpenAI-compatible providers do not receive this non-standard field by default.
      if (replayReasoning) a.reasoning_content = m.reasoning == null ? '' : String(m.reasoning);
      if (Array.isArray(m.toolCalls) && m.toolCalls.length) {
        a.tool_calls = m.toolCalls.map(tc => ({
          id: tc.id, type: 'function',
          function: { name: tc.name, arguments: typeof tc.arguments === 'string' ? tc.arguments : JSON.stringify(tc.args ?? tc.arguments ?? {}) }
        }));
      }
      out.push(a);
    } else if (m.role === 'tool' && m.toolCallId) {
      out.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content == null ? '' : String(m.content) });
    }
    // A context snapshot must be emitted at the same boundary in every later request;
    // otherwise the previous request stops being a prefix of the next one.
    if (typeof m.requestContext === 'string' && m.requestContext.trim()) out.push({ role: 'system', content: m.requestContext.trim() });
  }
  // Optional ad-hoc tail for callers without persisted messages. Normal agent requests
  // use the saved per-message snapshots above. Keep systemPrompt/history byte-stable.
  const ephemeralContext = typeof options.ephemeralContext === 'string' ? options.ephemeralContext.trim() : '';
  if (ephemeralContext) out.push({ role: 'system', content: ephemeralContext });
  return out;
}

export function toApiTools(tools) {
  return (tools || []).map(t => ({
    type: 'function',
    function: { name: t.name, description: t.description || '', parameters: t.parameters || { type: 'object', properties: {} } }
  }));
}

export function createSseParser() {
  let buffer = '';
  let dataLines = [];
  return {
    push(text) {
      buffer += text;
      const events = [];
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        let line = buffer.slice(0, idx); buffer = buffer.slice(idx + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        if (line === '') {
          if (dataLines.length) { events.push(dataLines.join('\n')); dataLines = []; }
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      return events;
    },
    finish() {
      buffer += '\n\n';
      const ev = this.push('');
      if (buffer.trim()) {
        for (const ln of buffer.split(/\r?\n/)) if (ln.startsWith('data:')) dataLines.push(ln.slice(5).trimStart());
        buffer = '';
        if (dataLines.length) { ev.push(dataLines.join('\n')); dataLines = []; }
      }
      return ev;
    }
  };
}

function snippet(text, n = 500) { const s = String(text || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; }

function mockToolReply(toolMsg) {
  const raw = String(toolMsg.content || '');
  let d; try { d = JSON.parse(raw); } catch { d = null; }
  if (!d) return '工具返回：\n\n' + raw;
  if (d.error || d.ok === false) return '工具调用没有成功：' + (d.error || raw);
  switch (toolMsg.name) {
    case 'aero_orbit_circular':
      return '按二体圆轨道模型计算：\n\n- 轨道半径：**' + d.radiusKm + ' km**\n- 环绕速度：**' + d.speedKmS + ' km/s**\n- 轨道周期：**' + d.periodMin + ' min**（' + d.periodHours + ' h）\n- 逃逸速度：' + d.escapeSpeedKmS + ' km/s；从该圆轨道逃逸还需 Δv ' + d.escapeDeltaVKmS + ' km/s\n\n以上忽略大气阻力、J2 等摄动，仅适用于初始量级估算。';
    case 'aero_hohmann_transfer':
      return '理想霍曼转移结果（共面圆轨道、两次瞬时切向脉冲）：\n\n| 项目 | 结果 |\n|---|---:|\n| 第一次脉冲 Δv₁ | ' + d.deltaV1MS + ' m/s |\n| 第二次脉冲 Δv₂ | ' + d.deltaV2MS + ' m/s |\n| 总 Δv | **' + d.totalDeltaVMS + ' m/s** |\n| 转移时间 | ' + d.transferTimeHours + ' h（' + d.transferTimeMinutes + ' min） |\n| 出发时目标领先相位角 | ' + d.phaseAngleDegAtFirstBurn + '° |\n\n方向：' + d.direction + '。未计入 J2、第三体、气动阻力与有限推力损失。';
    case 'aero_isa_atmosphere':
      return 'U.S. Standard Atmosphere 1976 在几何高度 ' + d.altitudeGeometricM + ' m 处：\n\n| 物理量 | 数值 |\n|---|---:|\n| 温度 | ' + d.temperatureK + ' K（' + d.temperatureC + ' °C）|\n| 压力 | ' + d.pressurePa + ' Pa |\n| 密度 | ' + d.densityKgM3 + ' kg/m³ |\n| 声速 | ' + d.speedOfSoundMS + ' m/s |\n| 动力黏度 | ' + d.viscositySutherlandPaS + ' Pa·s |\n\n这是标准大气模型，不是实况天气。';
    default:
      return '工具 **' + toolMsg.name + '** 返回：\n\n```json\n' + raw.slice(0, 6000) + '\n```';
  }
}

function mockTryTool(lastUser) {
  const text = String(lastUser || '');
  const lower = text.toLowerCase();
  if (/(霍曼|hohmann)/.test(lower)) {
    const nums = [...text.matchAll(/(\d+(?:\.\d+)?)/g)].map(m => Number(m[1]));
    if (nums.length >= 2) return { name: 'aero_hohmann_transfer', args: { startAltitudeKm: nums[0], targetAltitudeKm: nums[1] } };
  }
  if (/(圆轨道|orbit|轨道速度|轨道周期|环绕速度)/.test(lower)) {
    const m = text.match(/(\d+(?:\.\d+)?)\s*(km|公里|千米|m|米)?/i);
    if (m) return { name: 'aero_orbit_circular', args: { altitudeKm: Number(m[1]) } };
  }
  if (/(大气|isa|标准大气)/.test(lower)) {
    const m = text.match(/(\d+(?:\.\d+)?)\s*(km|公里|千米|m|米)/i);
    if (m) { let v = Number(m[1]); if (/^(km|公里|千米)$/i.test(m[2])) v *= 1000; if (v >= 0 && v <= 86000) return { name: 'aero_isa_atmosphere', args: { altitudeM: v } }; }
  }
  if (/(等熵|马赫|mach)/.test(lower)) {
    const m = text.match(/(?:ma|马赫数?|mach)\s*[=＝:：]?\s*(\d+(?:\.\d+)?)/i) || text.match(/(\d+(?:\.\d+)?)\s*(?:马赫|mach|ma\b)/i);
    if (m) return { name: 'aero_isentropic_flow', args: { mach: Number(m[1]) } };
  }
  return null;
}

function mockUsage(messages, output) {
  const inputChars = (messages || []).reduce((n, m) => n + String(m.content || '').length + 12, 0);
  const prompt = Math.max(1, Math.ceil(inputChars / 3.2)); const completion = Math.max(1, Math.ceil(String(output || '').length / 1.8));
  return { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion, prompt_tokens_details: { cached_tokens: 0 }, estimated: true };
}

async function* streamMock({ messages }) {
  const lastUserIdx = messages.map(m => m.role).lastIndexOf('user');
  const after = lastUserIdx >= 0 ? messages.slice(lastUserIdx + 1) : [];
  const toolMsg = [...after].reverse().find(m => m.role === 'tool');
  if (toolMsg) {
    const text = mockToolReply(toolMsg);
    yield { type: 'text-delta', text };
    yield { type: 'final', content: text, reasoning: '', toolCalls: [], finishReason: 'stop', usage: mockUsage(messages, text) };
    return;
  }
  const lastUser = lastUserIdx >= 0 ? String(messages[lastUserIdx].content || '') : '';
  const call = mockTryTool(lastUser);
  if (call) {
    const intro = '我先用内置的航空航天计算工具核算一下，避免心算出错。';
    yield { type: 'text-delta', text: intro };
    const tc = { id: 'call_mock_' + uid('c').slice(2, 10), name: call.name, arguments: JSON.stringify(call.args) };
    yield { type: 'final', content: intro, reasoning: '', toolCalls: [tc], finishReason: 'tool_calls', usage: mockUsage(messages, intro) };
    return;
  }
  let text;
  if (/(你能做什么|介绍|帮助|hello|你好|hi)/i.test(lastUser)) {
    text = '我是 Axiom 的离线演示模型。你可以直接试这些例子：\n\n- 「200 km 圆轨道速度是多少？」\n- 「200 km 到 35786 km 的霍曼转移需要多少 Δv？」\n- 「10 km 标准大气温度压力是？」\n- 「马赫 2 的等熵流参数是什么？」\n\n这些例子会触发真实的内置计算工具。要处理任意工程任务，请在「设置」中填入 DeepSeek 或其它 OpenAI 兼容接口的 API Key。';
  } else {
    text = '收到：「' + lastUser.slice(0, 200) + '」\n\n当前是**离线演示模型**，只内置了少量示例意图（圆轨道、霍曼转移、标准大气、等熵流）。还没有调用真实大模型。\n\n请在「设置 → 模型供应商」中配置 API Key 并切换供应商，即可处理完整的工程推理与编码任务。';
  }
  yield { type: 'text-delta', text };
  yield { type: 'final', content: text, reasoning: '', toolCalls: [], finishReason: 'stop', usage: mockUsage(messages, text) };
}

function parseAnthropicToolInput(raw) {
  try { const v = JSON.parse(raw || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch {}
  return {};
}

// Convert the OpenAI-shaped intermediate transcript produced by toApiMessages into Anthropic Messages blocks.
// Roles become user/assistant; system entries are lifted into the top-level system string; consecutive same-role
// entries (including tool_result messages around requestContext snapshots) are merged so the alternation stays valid.
export function toAnthropicMessages(apiMessages) {
  const system = []; const messages = [];
  const push = (role, blocks) => {
    const clean = blocks.filter(Boolean); if (!clean.length) return;
    const last = messages[messages.length - 1];
    if (last && last.role === role) last.content.push(...clean); else messages.push({ role, content: clean });
  };
  let pendingTools = [];
  const flushTools = () => { if (pendingTools.length) { push('user', pendingTools); pendingTools = []; } };
  for (const m of apiMessages || []) {
    if (!m) continue;
    if (m.role === 'system') { flushTools(); const text = apiContent(m.content); if (text.trim()) system.push(text); continue; }
    if (m.role === 'tool') { pendingTools.push({ type: 'tool_result', tool_use_id: String(m.tool_call_id || ''), content: m.content == null ? '' : String(m.content) }); continue; }
    flushTools();
    if (m.role === 'user') {
      const blocks = [];
      if (Array.isArray(m.content)) {
        for (const b of m.content) {
          if (b && b.type === 'image_url') {
            const dm = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(String(b.image_url?.url || ''));
            if (dm) blocks.push({ type: 'image', source: { type: 'base64', media_type: dm[1], data: dm[2] } });
          } else if (b && b.type === 'text') blocks.push({ type: 'text', text: String(b.text || '') });
          else if (typeof b === 'string') blocks.push({ type: 'text', text: b });
        }
      } else blocks.push({ type: 'text', text: String(m.content ?? '') });
      push('user', blocks);
    } else if (m.role === 'assistant') {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: String(m.content) });
      for (const tc of m.tool_calls || []) blocks.push({ type: 'tool_use', id: String(tc.id || ''), name: String(tc.function?.name || ''), input: parseAnthropicToolInput(tc.function?.arguments) });
      if (!blocks.length) blocks.push({ type: 'text', text: ' ' });
      push('assistant', blocks);
    }
  }
  flushTools();
  return { system: system.join('\n\n'), messages };
}

export function toAnthropicTools(tools) {
  return (tools || []).map(t => ({ name: t.name, description: t.description || '', input_schema: t.parameters || { type: 'object', properties: {} } }));
}

function normalizedAnthropicUsage(u) {
  if (!u || typeof u !== 'object') return null;
  const direct = Number(u.input_tokens) || 0; const cr = Number(u.cache_read_input_tokens) || 0; const cw = Number(u.cache_creation_input_tokens) || 0;
  const out = Number(u.output_tokens) || 0;
  const n = normalizeUsage({ input_tokens: direct + cr + cw, output_tokens: out, cache_read_input_tokens: cr });
  if (!n) return null;
  return { ...n, prompt_tokens: n.promptTokens, completion_tokens: n.completionTokens, total_tokens: n.totalTokens, prompt_cache_hit_tokens: n.cachedTokens, prompt_cache_miss_tokens: n.cacheMissTokens };
}

function anthropicStopReason(sr) {
  if (!sr) return null;
  return ({ end_turn: 'stop', stop_sequence: 'stop', tool_use: 'tool_calls', max_tokens: 'length', model_context_window_exceeded: 'length', refusal: 'content_filter' })[sr] || sr;
}

function anthropicContentFromJson(j) {
  let content = '', reasoning = ''; const toolCalls = [];
  for (const b of Array.isArray(j?.content) ? j.content : []) {
    if (!b) continue;
    if (b.type === 'text') content += String(b.text || '');
    else if (b.type === 'thinking') reasoning += String(b.thinking || '');
    else if (b.type === 'tool_use') toolCalls.push({ id: b.id || ('call_' + uid('c').slice(2, 10)), name: b.name || '', arguments: JSON.stringify(b.input ?? {}) });
  }
  return { content, reasoning, toolCalls, finishReason: anthropicStopReason(j?.stop_reason) || 'stop', usage: normalizedAnthropicUsage(j?.usage) };
}

export async function* streamChat({ provider, apiKey, systemPrompt, messages, tools = [], temperature = 0.2, signal = null, ephemeralContext = '', sessionId = null, contextCompression = null }) {
  const deepseek = provider.kind !== 'mock' && isDeepSeekProvider(provider);
  const apiMessages = toApiMessages(systemPrompt, messages, { replayReasoning: deepseek, ephemeralContext, includeImages: providerSupportsImageInput(provider) });
  // Mock uses the same user-content mapping as real providers so attachment excerpts are testable.
  if (provider.kind === 'mock') { yield* streamMock({ messages: apiMessages }); return; }
  if (isAnthropicProvider(provider)) { yield* streamAnthropicChat({ provider, apiKey, systemPrompt, messages, tools, temperature, signal, ephemeralContext, sessionId, contextCompression }); return; }
  let url = chatEndpoint(provider.baseUrl);
  const body = { model: provider.model, messages: apiMessages, temperature, stream: true, stream_options: { include_usage: true } };
  if (tools.length) { body.tools = toApiTools(tools); body.tool_choice = 'auto'; }
  const requestBody = JSON.stringify(body);
  if (Buffer.byteLength(requestBody, 'utf8') > 48 * 1024 * 1024) throw new ProviderError('请求体超过 48 MiB 上限，请减少本轮图片或先压缩图片', 'request_too_large');
  const headers = { 'Content-Type': 'application/json', 'Accept': 'text/event-stream' };
  if (apiKey) headers.Authorization = 'Bearer ' + apiKey;
  let viaCompression = false;
  if (contextCompression?.enabled) {
    if (!contextCompression.running || typeof contextCompression.proxyUrl !== 'function') {
      throw new ProviderError('已启用 billion-context，但本地上下文压缩代理没有运行。请到「设置 → 模型与供应商」检查并重新启用上下文压缩。', 'context_compression_unavailable');
    }
    url = contextCompression.proxyUrl(url);
    viaCompression = true;
    if (sessionId != null && String(sessionId)) headers['x-session-id'] = String(sessionId);
  }
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers, body: requestBody, signal });
  } catch (e) {
    if (signal?.aborted) throw new ProviderError('已停止生成', 'aborted');
    throw new ProviderError('无法连接模型接口：' + (e?.message || e) + '（地址 ' + url + '）', 'network');
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let detail = snippet(errText, 400);
    try { const j = JSON.parse(errText); if (j?.error?.message) detail = snippet(j.error.message, 400); } catch {}
    let hint = '';
    if (res.status === 401) hint = '。请检查 API Key 是否正确、是否过期';
    else if (res.status === 402) hint = '。可能是账户余额不足';
    else if (res.status === 404) hint = '。请检查 Base URL 和模型名';
    else if (res.status === 429) hint = '。请求过于频繁或额度已满，请稍后重试';
    throw new ProviderError('模型接口返回 ' + res.status + (detail ? '：' + detail : '') + hint, 'http_' + res.status, res.status);
  }
  const ctype = String(res.headers.get('content-type') || '');
  if (ctype.includes('application/json')) {
    const j = await res.json();
    if (j?.error) throw new ProviderError('模型接口错误：' + snippet(j.error.message || JSON.stringify(j.error), 400), 'provider_error');
    const ch = j?.choices?.[0]; const msg = ch?.message || {};
    const content = apiContent(msg.content);
    const reasoning = apiContent(msg.reasoning_content || msg.reasoning || '');
    const toolCalls = (msg.tool_calls || []).map(t => ({ id: t.id || ('call_' + uid('c').slice(2, 10)), name: t.function?.name || '', arguments: t.function?.arguments || '{}' }));
    yield { type: 'final', content, reasoning, toolCalls, finishReason: ch?.finish_reason || 'stop', usage: j?.usage || null };
    return;
  }
  if (!res.body) throw new ProviderError('模型接口未返回响应体', 'provider_error');
  const parser = createSseParser();
  const decoder = new TextDecoder();
  let content = '', reasoning = '', finishReason = null, usage = null, lastUsageSig = null, sawDone = false;
  const toolAcc = new Map();
  const consume = (data) => {
    if (data === '[DONE]') { sawDone = true; return null; }
    let j; try { j = JSON.parse(data); } catch { return null; }
    if (j?.error) return { error: new ProviderError('模型接口错误：' + snippet(j.error.message || JSON.stringify(j.error), 400), 'provider_error') };
    const ch = j?.choices?.[0];
    if (j?.usage) {
      // billion-context auto-loops can add several upstream calls to one assistant turn.
      // The proxy repeats the last upstream usage on its own final chunk; only that
      // immediately repeated final usage is a copy, while equal counts from two distinct
      // upstream usage-only chunks (choices: []) still count as separate calls.
      const n = normalizeUsage(j.usage);
      if (n) {
        const sig = JSON.stringify([n.promptTokens, n.completionTokens, n.totalTokens, n.cachedTokens, n.cacheMissTokens, n.reasoningTokens]);
        const duplicateFinal = viaCompression && !!ch?.finish_reason && sig === lastUsageSig;
        if (!duplicateFinal) usage = addUsage(usage, n);
        lastUsageSig = sig;
      }
    }
    if (!ch) return null;
    if (ch.finish_reason) finishReason = ch.finish_reason;
    const d = ch.delta || {};
    let outText = '', outReasoning = '';
    if (d.content) { outText = apiContent(d.content); content += outText; }
    const r = d.reasoning_content ?? d.reasoning;
    if (r) { outReasoning = apiContent(r); reasoning += outReasoning; }
    if (Array.isArray(d.tool_calls)) {
      for (const tc of d.tool_calls) {
        const idx = tc.index ?? 0;
        let acc = toolAcc.get(idx);
        if (!acc) { acc = { id: '', name: '', arguments: '' }; toolAcc.set(idx, acc); }
        if (tc.id) acc.id = tc.id;
        if (tc.function?.name) acc.name += String(tc.function.name);
        if (tc.function?.arguments) acc.arguments += String(tc.function.arguments);
      }
    }
    return { text: outText, reasoning: outReasoning };
  };
  let stopped = false;
  for await (const chunk of res.body) {
    for (const data of parser.push(decoder.decode(chunk, { stream: true }))) {
      const r = consume(data);
      if (r?.error) throw r.error;
      if (r?.text) yield { type: 'text-delta', text: r.text };
      if (r?.reasoning) yield { type: 'reasoning-delta', text: r.reasoning };
      if (sawDone) { stopped = true; break; }
    }
    if (stopped) break;
  }
  if (!stopped) {
    for (const data of parser.finish()) {
      const r = consume(data);
      if (r?.error) throw r.error;
      if (r?.text) yield { type: 'text-delta', text: r.text };
      if (r?.reasoning) yield { type: 'reasoning-delta', text: r.reasoning };
      if (sawDone) break;
    }
  }
  if (!sawDone && !finishReason) throw new ProviderError('模型输出流意外结束（没有 finish_reason 或 [DONE]），内容可能不完整', 'incomplete_stream');
  const toolCalls = [...toolAcc.entries()].sort((a, b) => a[0] - b[0]).filter(([, a]) => a.name).map(([i, a]) => ({
    id: a.id || ('call_' + uid('c').slice(2, 10)), name: a.name, arguments: a.arguments || '{}'
  }));
  // Keep the historical snake_case fields consumed by existing callers/tests while
  // also exposing the normalized aggregate (calls = number of upstream model calls).
  const outputUsage = usage ? { ...usage, prompt_tokens: usage.promptTokens, completion_tokens: usage.completionTokens, total_tokens: usage.totalTokens, prompt_cache_hit_tokens: usage.cachedTokens, prompt_cache_miss_tokens: usage.cacheMissTokens } : null;
  yield { type: 'final', content, reasoning, toolCalls, finishReason: finishReason || 'stop', usage: outputUsage };
}


async function* streamAnthropicChat({ provider, apiKey, systemPrompt, messages, tools = [], temperature = 0.2, signal = null, ephemeralContext = '', sessionId = null, contextCompression = null }) {
  const apiMessages = toApiMessages(systemPrompt, messages, { replayReasoning: false, ephemeralContext, includeImages: true });
  const converted = toAnthropicMessages(apiMessages);
  const body = { model: provider.model, max_tokens: Math.max(256, Math.min(8192, Number(provider.maxOutputTokens) || 8192)), messages: converted.messages, stream: true };
  if (converted.system) body.system = converted.system;
  if (tools.length) { body.tools = toAnthropicTools(tools); body.tool_choice = { type: 'auto' }; }
  const t = Number(temperature); if (Number.isFinite(t)) body.temperature = Math.max(0, Math.min(1, t));
  const requestBody = JSON.stringify(body);
  if (Buffer.byteLength(requestBody, 'utf8') > 48 * 1024 * 1024) throw new ProviderError('请求体超过 48 MiB 上限，请减少本轮图片或先压缩图片', 'request_too_large');
  let url = anthropicEndpoint(provider.baseUrl);
  const headers = { 'Content-Type': 'application/json', 'Accept': 'text/event-stream', 'anthropic-version': '2023-06-01' };
  if (apiKey) headers['x-api-key'] = apiKey;
  if (contextCompression?.enabled) {
    if (!contextCompression.running || typeof contextCompression.proxyUrl !== 'function') throw new ProviderError('已启用 billion-context，但本地上下文压缩代理没有运行。请到「设置 → 模型与供应商」检查并重新启用上下文压缩。', 'context_compression_unavailable');
    url = contextCompression.proxyUrl(url);
    if (sessionId != null && String(sessionId)) headers['x-session-id'] = String(sessionId);
  }
  let res;
  try { res = await fetch(url, { method: 'POST', headers, body: requestBody, signal }); }
  catch (e) { if (signal?.aborted) throw new ProviderError('已停止生成', 'aborted'); throw new ProviderError('无法连接模型接口：' + (e?.message || e) + '（地址 ' + url + '）', 'network'); }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let detail = snippet(errText, 400);
    try { const j = JSON.parse(errText); if (j?.error?.message) detail = snippet(j.error.message, 400); } catch {}
    let hint = '';
    if (res.status === 401) hint = '。请检查 API Key 是否正确、是否过期';
    else if (res.status === 403) hint = '。请检查 API Key 权限或账号状态';
    else if (res.status === 404) hint = '。请检查 Base URL 和模型名';
    else if (res.status === 429) hint = '。请求过于频繁或额度已满，请稍后重试';
    throw new ProviderError('模型接口返回 ' + res.status + (detail ? '：' + detail : '') + hint, 'http_' + res.status, res.status);
  }
  const ctype = String(res.headers.get('content-type') || '');
  if (ctype.includes('application/json')) {
    const j = await res.json();
    if (j?.type === 'error' || j?.error) throw new ProviderError('模型接口错误：' + snippet(j.error?.message || JSON.stringify(j.error || j), 400), 'provider_error');
    yield { type: 'final', ...anthropicContentFromJson(j) }; return;
  }
  if (!res.body) throw new ProviderError('模型接口未返回响应体', 'provider_error');
  const parser = createSseParser(); const decoder = new TextDecoder();
  let content = '', reasoning = '', finishReason = null, sawStop = false, usageRaw = null;
  const blocks = new Map();
  const seeUsage = (u) => { if (u && typeof u === 'object') usageRaw = { ...(usageRaw || {}), ...u }; };
  const consume = (data) => {
    let j; try { j = JSON.parse(data); } catch { return null; }
    if (j?.type === 'error' || (j?.error && !j?.type)) return { error: new ProviderError('模型接口错误：' + snippet(j.error?.message || JSON.stringify(j.error), 400), 'provider_error') };
    if (j.type === 'message_start') { seeUsage(j.message?.usage); return null; }
    if (j.type === 'content_block_start') {
      const cb = j.content_block || {};
      if (cb.type === 'tool_use') { const initial = cb.input && typeof cb.input === 'object' && Object.keys(cb.input).length ? JSON.stringify(cb.input) : ''; blocks.set(j.index, { type: 'tool_use', id: cb.id || '', name: cb.name || '', arguments: initial, gotDelta: false }); return null; }
      blocks.set(j.index, { type: cb.type || 'text' });
      if (cb.type === 'text' && cb.text) { content += String(cb.text); return { text: String(cb.text) }; }
      if (cb.type === 'thinking' && cb.thinking) { reasoning += String(cb.thinking); return { reasoning: String(cb.thinking) }; }
      return null;
    }
    if (j.type === 'content_block_delta') {
      const d = j.delta || {};
      if (d.type === 'text_delta') { content += d.text || ''; return { text: d.text || '' }; }
      if (d.type === 'thinking_delta') { reasoning += d.thinking || ''; return { reasoning: d.thinking || '' }; }
      if (d.type === 'input_json_delta') { const b = blocks.get(j.index); if (b && b.type === 'tool_use') { if (!b.gotDelta) { b.arguments = ''; b.gotDelta = true; } b.arguments += d.partial_json || ''; } }
      return null;
    }
    if (j.type === 'message_delta') { seeUsage(j.usage); if (j.delta?.stop_reason && !finishReason) finishReason = anthropicStopReason(j.delta.stop_reason); return null; }
    if (j.type === 'message_stop') { sawStop = true; return null; }
    return null;
  };
  let stopped = false;
  for await (const chunk of res.body) {
    for (const data of parser.push(decoder.decode(chunk, { stream: true }))) {
      const r = consume(data); if (r?.error) throw r.error; if (r?.text) yield { type: 'text-delta', text: r.text }; if (r?.reasoning) yield { type: 'reasoning-delta', text: r.reasoning }; if (sawStop) { stopped = true; break; }
    }
    if (stopped) break;
  }
  if (!stopped) { for (const data of parser.finish()) { const r = consume(data); if (r?.error) throw r.error; if (r?.text) yield { type: 'text-delta', text: r.text }; if (r?.reasoning) yield { type: 'reasoning-delta', text: r.reasoning }; if (sawStop) break; } }
  if (!sawStop && !finishReason) throw new ProviderError('模型输出流意外结束（没有 message_stop 或 stop_reason），内容可能不完整', 'incomplete_stream');
  const toolCalls = [...blocks.entries()].filter(([, b]) => b.type === 'tool_use' && b.name).sort((a, b) => a[0] - b[0]).map(([i, b]) => ({ id: b.id || ('call_' + uid('c').slice(2, 10)), name: b.name, arguments: b.arguments || '{}' }));
  yield { type: 'final', content, reasoning, toolCalls, finishReason: finishReason || 'stop', usage: normalizedAnthropicUsage(usageRaw) };
}
