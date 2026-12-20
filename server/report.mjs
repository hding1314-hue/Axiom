// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import { nowISO } from './util.mjs';

export function redactSensitiveText(text) {
  let s = String(text ?? '');
  s = s.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[已脱敏：私钥内容已移除]');
  s = s.replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b/g, (m) => {
    if (m.startsWith('sk-')) return 'sk-[已脱敏]';
    if (m.startsWith('github_pat_')) return 'github_pat_[已脱敏]';
    if (m.startsWith('AKIA')) return 'AKIA[已脱敏]';
    return m.slice(0, 3) + '[已脱敏]';
  });
  s = s.replace(/\bBearer\s+[A-Za-z0-9._~+\/=-]{16,}/gi, 'Bearer [已脱敏]');
  s = s.replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|github[_-]?token|client[_-]?secret|secret[_-]?key|password|passwd|secret|\btoken)["']?\s*[:=]\s*["'])([^"'\r\n]{8,})/gi, '$1[已脱敏]');
  return s;
}

function fmtTime(iso) { return String(iso || '').replace('T', ' ').replace(/\.\d+Z$/, 'Z'); }
function clip(s, max) { const t = String(s == null ? '' : s); return t.length > max ? t.slice(0, max) + '\n…（报告截短，原长 ' + t.length + ' 字符；完整原文见会话消息）' : t; }
function fence(text, lang = '') { const t = String(text == null ? '' : text); let run = 0; for (const m of t.matchAll(/`+/g)) run = Math.max(run, m[0].length); const f = '`'.repeat(Math.max(3, run + 1)); return f + lang + '\n' + t + '\n' + f; }
function argView(raw) { try { const a = JSON.parse(raw || '{}'); return JSON.stringify(a, null, 2); } catch { return String(raw || ''); } }
function statusText(m) { if (m.denied) return '未执行（被权限/规则拒绝）'; if (m.collabBlocked) return '未执行（协作占用）'; if (m.canceled) return '已取消'; if (m.ok === true) return '成功'; return '失败'; }
function asList(v) { return Array.isArray(v) ? v : []; }

export function splitMessageTurns(messages = []) {
  const turns = []; let cur = null;
  messages.forEach((m, i) => { if (!m || typeof m !== 'object') return; if (m.role === 'user') { cur = { number: turns.length + 1, startIndex: i, messages: [] }; turns.push(cur); } if (cur) cur.messages.push({ m, i }); });
  return turns;
}

export function buildEvidenceReport({ session, workspace = null, provider = null, appVersion = '', generatedAt = nowISO(), lastTurns = 6 }) {
  const messages = Array.isArray(session?.messages) ? session.messages : [];
  const turns = splitMessageTurns(messages);
  const n = Math.max(1, Math.min(50, Number(lastTurns) || 6));
  const slice = turns.slice(Math.max(0, turns.length - n));
  let toolsTotal = 0, toolsOk = 0, toolsFailed = 0;
  const out = [];
  out.push('# Axiom 工程证据报告');
  out.push('');
  out.push('> 本报告由 Axiom 在本机从会话记录生成；生成报告不调用模型、不消耗 tokens。');
  out.push('');
  out.push('- **生成时间**：' + fmtTime(generatedAt));
  out.push('- **Axiom 版本**：' + (appVersion || session?.appVersion || '未知'));
  out.push('- **会话**：' + (session?.title || '未命名任务') + '（' + (session?.id || '') + '）');
  out.push('- **工作区**：' + (workspace ? (workspace.name || '') + ' · ' + (workspace.path || '') : '（未绑定）'));
  out.push('- **模型**：' + (provider ? (provider.name || provider.id || '') + ' / ' + (provider.model || '') : (session?.providerId || '未知')));
  out.push('- **报告范围**：最后 ' + slice.length + ' / 共 ' + turns.length + ' 个用户轮次；包含 ' + slice.reduce((a, t) => a + t.messages.length, 0) + ' / ' + messages.length + ' 条消息。');
  if (session?.goal) out.push('- **本会话长期目标**：' + String(session.goal).replace(/\n/g, ' '));
  if (session?.planMode) out.push('- **计划模式**：开启（只读规划；写入与执行工具会被拒绝）');
  out.push('');
  out.push('## 阅读边界与复核约定');
  out.push('');
  out.push('- **用户输入 / 附件**：原始请求与材料，不等同于已验证的事实。');
  out.push('- **工具记录**：本机工具实际返回的结果；状态、耗时、参数摘要和截短后的结果如下。工具结果也可能有模型误差，关键数字应独立复算。');
  out.push('- **模型文字**：模型输出的解释、假设和推断，不是实验或认证结论。');
  out.push('- **待验证**：需要独立复算、试验或人工评审的条目；请在交付前逐项确认。');
  out.push('- 本报告不包含模型隐藏推理（reasoning）与系统提示；工具输出为会话中保存的截短版本，完整结果请回到原会话或重新运行工具。');
  out.push('');
  if (!slice.length) out.push('（这个会话还没有用户消息，无法生成工程证据。）');
  for (const t of slice) {
    out.push('---');
    out.push('');
    out.push('## 第 ' + t.number + ' 轮');
    out.push('');
    const userEntry = t.messages.find(x => x.m.role === 'user');
    if (userEntry) {
      out.push('### 用户输入');
      out.push('');
      out.push('_时间：' + fmtTime(userEntry.m.createdAt || '') + ' · 消息索引：' + userEntry.i + ' · ID：' + (userEntry.m.id || '') + '_');
      out.push('');
      const atts = asList(userEntry.m.attachments);
      if (atts.length) out.push('附件：' + atts.map(a => '`' + String(a?.name || '附件') + '`').join('、'));
      out.push('');
      out.push(clip(String(userEntry.m.content || '（空消息）'), 6000));
      out.push('');
    }
    let turnTools = 0; let toolNo = 0; const claimed = new Set();
    for (const { m, i } of t.messages) {
      if (m.role !== 'assistant') continue;
      const text = String(m.content || '').trim();
      if (text) { out.push('### 模型输出'); out.push(''); out.push('_时间：' + fmtTime(m.createdAt || '') + ' · 消息索引：' + i + ' · 模型：' + (m.model || provider?.model || '未知') + '_'); out.push(''); out.push(clip(text, 8000)); out.push(''); }
      for (const tc of asList(m.toolCalls)) {
        const tr = t.messages.find(x => x.m.role === 'tool' && x.m.toolCallId === tc.id);
        if (tr) claimed.add(tr.m.id);
        turnTools++; toolsTotal++; toolNo++;
        if (tr && tr.m.ok === true) toolsOk++; else toolsFailed++;
        out.push('### 工具证据 ' + turnTools + ' · `' + (tc.name || tr?.m?.name || '未知') + '`');
        out.push('');
        if (tr) out.push('- **状态**：' + statusText(tr.m) + ' · **耗时**：' + (tr.m.durationMs != null ? tr.m.durationMs + ' ms' : '未知') + ' · **时间**：' + fmtTime(tr.m.createdAt || '') + ' · **消息索引**：' + tr.i);
        else out.push('- **状态**：没有找到匹配的工具结果消息（可能被中断）');
        out.push('- **调用 ID**：`' + String(tc.id || '') + '`');
        out.push('');
        out.push('调用参数：');
        out.push(''); out.push(fence(clip(argView(tc.arguments), 1400), 'json')); out.push('');
        out.push('工具返回：'); out.push(''); out.push(fence(clip(tr ? String(tr.m.content || '') : '（无结果消息）', 2600), 'text')); out.push('');
        if (tr && tr.m.error) { out.push('错误：`' + String(tr.m.error).replace(/`/g, "'") + '`'); out.push(''); }
      }
    }
    const unmatched = t.messages.filter(x => x.m.role === 'tool' && !claimed.has(x.m.id));
    for (const { m, i } of unmatched) { turnTools++; toolsTotal++; toolNo++; if (m.ok === true) toolsOk++; else toolsFailed++; out.push('### 工具证据 ' + turnTools + ' · `' + (m.name || '未知') + '`'); out.push(''); out.push('- **状态**：' + statusText(m) + ' · 耗时：' + (m.durationMs != null ? m.durationMs + ' ms' : '未知') + ' · 消息索引：' + i); out.push(''); out.push(fence(clip(String(m.content || ''), 2600), 'text')); out.push(''); }
    if (!turnTools) { out.push('### 工具证据'); out.push(''); out.push('本轮没有工具调用记录（模型文字仅为推断，不能当作已计算或已验证）。'); out.push(''); }
    out.push('### 待验证清单（人工复核）'); out.push('');
    out.push('- 本轮工具调用 ' + turnTools + ' 次；成功 ' + (t.messages.filter(x => x.m.role === 'tool' && x.m.ok === true).length) + ' 次。请对照上面的参数与返回，独立复算关键数字、单位和边界条件。');
    if (!turnTools) out.push('- 本轮没有工具证据，请勿把模型推断当作已验证结果。');
    out.push('- 把「模型推断」与「工具结果」分开；需要试验或外部数据的结论应继续标注为待验证。'); out.push('');
  }
  out.push('---'); out.push('');
  out.push('## 统计与来源'); out.push('');
  out.push('- 本报告包含 ' + slice.length + ' 轮、' + toolsTotal + ' 次工具调用（成功 ' + toolsOk + ' / 失败或拒绝 ' + toolsFailed + '）。');
  out.push('- 证据来源：Axiom 会话 `' + (session?.id || '') + '` 的消息记录；生成时间 ' + fmtTime(generatedAt) + '；Axiom ' + (appVersion || '') + '。');
  out.push('- 再次核对：重新运行相关工具（参数与版本一致）或使用其它独立方法复核。报告本身不保证结论正确，也不替代试验、适航/安全评审或工程签审。'); out.push('');
  return { filename: 'axiom-evidence-' + String(session?.id || 'session') + '-' + String(generatedAt).slice(0, 10) + '.md', mime: 'text/markdown; charset=utf-8', markdown: redactSensitiveText(out.join('\n')), stats: { turns: slice.length, totalTurns: turns.length, messages: slice.reduce((a, t) => a + t.messages.length, 0), totalMessages: messages.length, tools: toolsTotal, toolsOk, toolsFailed } };
}

export const REVIEW_PROMPT = '请独立复核你刚才的回答，不要默认自己正确。逐项给出：(1) 输入、关键假设与单位；(2) 用另一种方法或独立工具重新计算/验证关键数字，并对比差异；(3) 检查量纲、数量级、边界条件、引用及工具报错；(4) 分开列出「已核实」「有疑点」「无法核实/待验证」；若发现错误，直接更正并说明影响。不要重复原答案。';
