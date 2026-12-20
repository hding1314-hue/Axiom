// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// 改写保真核对：去 AI 味改写不得丢失或篡改事实性标记（数字、单位、代码、路径、URL、引用、标识符）。
// 纯字符串/正则比对，不做语义判断；报告里 missing 为空即 ok=true。

const UNIT = '(?:km\\/s|m\\/s|kg\\/m3|kg\\/m³|kJ|kW|MW|MPa|kPa|GPa|Pa|N·m|N\\/m2|N\\/m²|kN|kg\\/m²|kg|mg|km|cm|mm|m|MHz|kHz|GHz|Hz|AU|mV|V|mA|A|mW|W|kJ|J|K|°C|℃|%|‰|°|rad|deg|rpm|bar|psi|atm|torr|lbf|kgf|s|ms|min|h|d|yr)';

function uniqPush(arr, key, value) {
  if (arr.length >= 12) return;
  if (arr.some((x) => x._k === key)) return;
  arr.push(Object.assign({ _k: key }, value));
}
function stripKeys(arr) {
  return arr.map((x) => { const o = Object.assign({}, x); delete o._k; return o; });
}

function ctx(text, index, len, pad = 14) {
  const a = Math.max(0, index - pad), b = Math.min(text.length, index + len + pad);
  return ((a > 0 ? '…' : '') + text.slice(a, b).replace(/\s+/g, ' ').trim() + (b < text.length ? '…' : '')).slice(0, 90);
}

function extractAll(text) {
  const out = {
    numbers: [], unitPairs: [], codes: [], urls: [], paths: [], quoted: [], identifiers: []
  };
  let m;
  // 行内代码
  const codeRe = /`([^`\n]+)`/g;
  while ((m = codeRe.exec(text)) !== null) out.codes.push({ raw: m[1].trim(), index: m.index, len: m[0].length });
  // 代码块围栏里的数字单独处理跳过（下面扫描前先屏蔽代码块）
  const masked = text
    .replace(/```[\s\S]*?```/g, (s) => s.replace(/[^\n]/g, ' '))
    .replace(/`[^`\n]*`/g, (s) => s.replace(/[^\n]/g, ' '))
    .replace(/https?:\/\/[^\s)）\]>]+/g, (s) => s.replace(/[^\n]/g, ' '))
    .replace(/!\[[^\]]*\]\([^)]*\)/g, (s) => s.replace(/[^\n]/g, ' '));

  const urlRe = /https?:\/\/[^\s)）\]>"']+/g;
  while ((m = urlRe.exec(text)) !== null) out.urls.push({ raw: m[0].replace(/[。，,.;；]+$/, ''), index: m.index, len: m[0].length });

  const pathRe = /(?:[A-Za-z]:[\\/]|\.{0,2}\/)?(?:[\w\-\u4e00-\u9fff.]+[\\/])+[\w\-\u4e00-\u9fff]+\.[A-Za-z0-9]{1,6}/g;
  while ((m = pathRe.exec(masked)) !== null) {
    if (/^https?:/i.test(text.slice(Math.max(0, m.index - 8), m.index + 8))) continue;
    out.paths.push({ raw: m[0].trim(), index: m.index, len: m[0].length });
  }

  // 路径里的日期/序号不算独立数字：先把路径与 URL 屏蔽再做数字扫描
  const numberScan = masked
    .replace(pathRe, (s) => s.replace(/[^\n]/g, ' '))
    .replace(/https?:\/\/[^\s)）\]>"']+/g, (s) => s.replace(/[^\n]/g, ' '));
  const numRe = /(?<![\w.])\d+(?:,\d{3})*(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  const unitRe = new RegExp('^\\s?(' + UNIT + ')(?![A-Za-z])');
  while ((m = numRe.exec(numberScan)) !== null) {
    const value = m[0].replace(/,/g, '');
    out.numbers.push({ raw: m[0], value, index: m.index, len: m[0].length, context: ctx(text, m.index, m[0].length) });
    const tail = numberScan.slice(m.index + m[0].length, m.index + m[0].length + 8);
    const um = tail.match(unitRe);
    if (um) out.unitPairs.push({ value, unit: um[1], index: m.index, len: m[0].length + um[0].length });
  }

  const idRe = /\b[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]+\b/g;
  while ((m = idRe.exec(masked)) !== null) out.identifiers.push({ raw: m[0], index: m.index, len: m[0].length });

  const quoteRe = /[“「『]([^”」』\n]{2,60})[”」』]/g;
  while ((m = quoteRe.exec(text)) !== null) out.quoted.push({ raw: m[1].trim(), index: m.index, len: m[0].length });
  return out;
}

function hasRaw(text, raw) {
  return text.indexOf(raw) >= 0;
}

export function verifyRewrite(original, rewritten, opts = {}) {
  if (typeof original !== 'string' || typeof rewritten !== 'string') throw new Error('original 与 rewritten 必须都是字符串');
  if (!original.trim()) throw new Error('original 不能为空');
  if (!rewritten.trim()) throw new Error('rewritten 不能为空');
  const A = extractAll(original);
  const B = extractAll(rewritten);
  const bText = rewritten;
  const bNums = new Set(B.numbers.map((n) => n.value));
  const bPairs = new Set(B.unitPairs.map((p) => p.value + '|' + p.unit));
  const bCodes = B.codes.map((c) => c.raw);

  const missing = { numbers: [], unitPairs: [], codes: [], urls: [], paths: [], quoted: [], identifiers: [] };
  const seenNum = new Set();
  for (const n of A.numbers) {
    if (bNums.has(n.value)) continue;
    if (seenNum.has(n.value)) continue;
    seenNum.add(n.value);
    uniqPush(missing.numbers, n.value, { value: n.value, context: n.context });
  }
  const seenPair = new Set();
  for (const p of A.unitPairs) {
    const key = p.value + '|' + p.unit;
    if (bPairs.has(key)) continue;
    if (seenPair.has(key)) continue;
    seenPair.add(key);
    // 数字仍在、只是单位变了或分开写了，单独标出
    const numStillThere = bNums.has(p.value);
    uniqPush(missing.unitPairs, key, {
      value: p.value, unit: p.unit, numberStillPresent: numStillThere,
      context: ctx(original, p.index, p.len)
    });
  }
  for (const c of A.codes) {
    if (bCodes.includes(c.raw)) continue;
    uniqPush(missing.codes, c.raw, { raw: c.raw, context: ctx(original, c.index, c.len) });
  }
  for (const u of A.urls) {
    if (hasRaw(bText, u.raw)) continue;
    uniqPush(missing.urls, u.raw, { raw: u.raw });
  }
  for (const p of A.paths) {
    if (hasRaw(bText, p.raw) || hasRaw(bText, p.raw.replace(/\\/g, '/'))) continue;
    uniqPush(missing.paths, p.raw, { raw: p.raw, context: ctx(original, p.index, p.len) });
  }
  for (const q of A.quoted) {
    if (hasRaw(bText, q.raw)) continue;
    uniqPush(missing.quoted, q.raw, { raw: q.raw, context: ctx(original, q.index, q.len) });
  }
  for (const id of A.identifiers) {
    if (hasRaw(bText, id.raw)) continue;
    uniqPush(missing.identifiers, id.raw, { raw: id.raw, context: ctx(original, id.index, id.len) });
  }

  // 改写新增的数字（可能是举例或换算，需要人工确认）
  const aNums = new Set(A.numbers.map((n) => n.value));
  const addedNumbers = [];
  const seenAdded = new Set();
  for (const n of B.numbers) {
    if (aNums.has(n.value) || seenAdded.has(n.value)) continue;
    seenAdded.add(n.value);
    if (addedNumbers.length < 12) addedNumbers.push({ value: n.value, context: n.context });
  }

  const countLines = (t, re) => (t.match(re) || []).length;
  const stats = {
    originalChars: original.replace(/\s/g, '').length,
    rewrittenChars: rewritten.replace(/\s/g, '').length,
    lengthRatio: Number((rewritten.replace(/\s/g, '').length / Math.max(1, original.replace(/\s/g, '').length)).toFixed(3)),
    headings: { original: countLines(original, /^#{1,6}\s/gm), rewritten: countLines(rewritten, /^#{1,6}\s/gm) },
    bullets: { original: countLines(original, /^\s*(?:[-*+]|\d+[.)])\s+/gm), rewritten: countLines(rewritten, /^\s*(?:[-*+]|\d+[.)])\s+/gm) },
    tableRows: { original: countLines(original, /^\s*\|/gm), rewritten: countLines(rewritten, /^\s*\|/gm) }
  };

  const counts = {
    numbers: A.numbers.length, unitPairs: A.unitPairs.length, codes: A.codes.length,
    urls: A.urls.length, paths: A.paths.length, quoted: A.quoted.length, identifiers: A.identifiers.length
  };
  const missingTotal = Object.values(missing).reduce((a, b) => a + b.length, 0);
  const warnings = [];
  if (missing.numbers.length) warnings.push(`有 ${missing.numbers.length} 个数字在改写后消失或被改了精度：逐项确认是笔误还是有意改写。`);
  if (missing.unitPairs.length) warnings.push(`有 ${missing.unitPairs.length} 个「数字+单位」组合不再以原样出现：若 numberStillPresent=true，说明数字还在但单位/写法变了。`);
  if (missing.codes.length) warnings.push('反引号内的代码片段有丢失或被改写：代码必须逐字保留。');
  if (missing.urls.length || missing.paths.length) warnings.push('URL 或文件路径有丢失/改写：链接与路径必须原样保留。');
  if (missing.quoted.length) warnings.push('引号内的原文引用有改动：引用须逐字保留。');
  if (missing.identifiers.length) warnings.push('下划线标识符（变量名/固件名/文件名）有改动。');
  if (opts.strict && addedNumbers.length) warnings.push(`strict 模式下改写新增了 ${addedNumbers.length} 个原稿没有的数字。`);
  if (stats.lengthRatio < 0.55) warnings.push(`改写后长度只有原稿的 ${(stats.lengthRatio * 100).toFixed(0)}%：确认没有把必要信息一起删掉。`);
  if (stats.lengthRatio > 1.6) warnings.push(`改写后长度是原稿的 ${(stats.lengthRatio * 100).toFixed(0)}%：去 AI 味通常会变短，检查是否又加了套话。`);
  if (stats.tableRows.rewritten < stats.tableRows.original) warnings.push('有表格行被删除：确认不是误删数据行。');
  if (stats.headings.rewritten < stats.headings.original) warnings.push('有标题层级被删除：确认文档结构仍可读。');

  for (const k of Object.keys(missing)) missing[k] = stripKeys(missing[k]);
  const ok = missingTotal === 0 && !(opts.strict && addedNumbers.length > 0);
  return {
    tool: 'deai_verify',
    ok,
    verdict: ok ? '保真核对通过：原稿的事实标记在改写稿中全部保留' : '保真核对发现问题：请按 missing 逐项修复后再交付',
    extracted: counts,
    missing,
    missingTotal,
    addedNumbers,
    stats,
    warnings
  };
}
