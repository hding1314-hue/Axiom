// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import { normalizeUsage } from './usage.mjs';

export function normalizeLocalBaseUrl(v) {
  const s = String(v || '').trim().replace(/\/+$/, '');
  let u; try { u = new URL(s); } catch { throw new Error('本地模型地址不是合法 URL'); }
  if (u.protocol !== 'http:') throw new Error('本地模型只允许 http://127.0.0.1 或 http://localhost 地址');
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(u.hostname)) throw new Error('为保护数据，本地模型地址仅允许本机回环地址；不会把提示词发送到外部主机');
  return s.replace(/\/+$/, '');
}

export async function listOllamaModels(baseUrl, timeoutMs = 2500) {
  let base; try { base = normalizeLocalBaseUrl(baseUrl); } catch (e) { return { reachable: false, models: [], error: e.message }; }
  try {
    const res = await fetch(base + '/api/tags', { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return { reachable: false, models: [], error: 'Ollama 返回 HTTP ' + res.status };
    const j = await res.json();
    const models = (Array.isArray(j.models) ? j.models : []).map(m => ({ name: String(m.name || m.model || ''), size: Number(m.size) || 0, modifiedAt: m.modified_at || null, family: m.details?.family || '', parameters: m.details?.parameter_size || '', quantization: m.details?.quantization_level || '' })).filter(m => m.name);
    return { reachable: true, models, error: null };
  } catch (e) { return { reachable: false, models: [], error: e?.name === 'TimeoutError' ? '连接超时' : String(e?.message || e) }; }
}

export async function consultLocalModel({ baseUrl, model, prompt, context = '', temperature = 0.2, timeoutSec = 180, numPredict = 1024, signal = null }) {
  const base = normalizeLocalBaseUrl(baseUrl);
  const m = String(model || '').trim(); if (!m) throw new Error('还没有选择本地模型，请到「设置 → 本地模型」中选择');
  const p = String(prompt || '').trim(); if (!p) throw new Error('prompt 不能为空'); if (p.length > 24000) throw new Error('prompt 太长（最多 24000 字符）');
  const messages = [
    { role: 'system', content: '你是 Axiom 的本地协助模型。请用简体中文给出清晰、可核查的回答，标出假设、公式和不确定性；不要编造数据或来源。' },
    ...(context ? [{ role: 'user', content: '补充背景（仅供参考）：\n' + String(context).slice(0, 12000) }] : []),
    { role: 'user', content: p }
  ];
  const t0 = Date.now();
  let res;
  try {
    res = await fetch(base + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: m, messages, stream: false, options: { temperature: Number(temperature) || 0, num_predict: Math.max(64, Math.min(8192, Number(numPredict) || 1024)) } }), signal: signal || AbortSignal.timeout(Math.max(5, Math.min(900, Number(timeoutSec) || 180)) * 1000) });
  } catch (e) { throw new Error('无法连接本地模型：' + (e?.name === 'TimeoutError' ? '请求超时（' + timeoutSec + ' 秒）' : String(e?.message || e))); }
  if (!res.ok) { const tx = await res.text().catch(() => ''); throw new Error('本地模型返回 HTTP ' + res.status + (tx ? '：' + tx.slice(0, 300) : '')); }
  let j; try { j = await res.json(); } catch { throw new Error('本地模型返回了无法解析的响应'); }
  const content = String(j?.message?.content || j?.response || '').trim();
  if (!content) throw new Error('本地模型没有返回文本');
  const dur = Math.round((Number(j.total_duration) || 0) / 1e6);
  return { model: m, content: content.length > 12000 ? content.slice(0, 12000) + '\n…（已截断）' : content, durationMs: dur || (Date.now() - t0), usage: normalizeUsage({ prompt_tokens: j.prompt_eval_count || 0, completion_tokens: j.eval_count || 0, total_tokens: (j.prompt_eval_count || 0) + (j.eval_count || 0) }) || undefined };
}

export function createLocalModelTools({ settingsStore }) {
  return [{
    name: 'local_llm_consult', title: '本地大模型协作', category: '本地模型', risk: 'read', pluginId: 'local-model',
    description: '请本机 Ollama 中配置的本地大模型做一次独立分析、第二意见或子任务草稿。把明确的问题放在 prompt，可把上下文放 context。返回本地模型的文本，主 Agent 需核对后使用。不上传数据到外部。',
    parameters: { type: 'object', properties: { prompt: { type: 'string', description: '交给本地模型的明确问题或任务，最多 24000 字符' }, context: { type: 'string', description: '可选的背景、数据摘要或约束（最多 12000 字符）' } }, required: ['prompt'], additionalProperties: false },
    handler: async (args) => {
      const s = settingsStore.get(); const cfg = s.localModels || {};
      if (!cfg.enabled) throw new Error('本地大模型协作已关闭，请在「设置 → 本地模型」中启用');
      return await consultLocalModel({ baseUrl: cfg.baseUrl, model: cfg.model, prompt: args.prompt, context: args.context || '', temperature: cfg.temperature, timeoutSec: cfg.timeoutSec, numPredict: cfg.numPredict });
    }
  }];
}
