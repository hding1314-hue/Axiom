// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
/* Axiom · 本地航空航天 AI 任务台 —— 原生 ES 模块前端 */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const SESSION_KEY = 'aeropilot.activeSession';
const VIEWS = ['chat', 'skills', 'plugins', 'workspace', 'settings'];
const seenMsgIds = new Set(); // 已渲染过的消息 id：仅首次出现的消息播放入场动画，避免重渲染时闪眼

/* ───────── 基础工具 ───────── */
const esc = (value) => String(value == null ? '' : value)
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll(String.fromCharCode(34), '&quot;').replaceAll(String.fromCharCode(39), '&#39;');
const uniqueId = () => Math.random().toString(36).slice(2, 10);
const modeLabel = (m) => ({ ask: '询问我', auto: '自动执行', readonly: '只读模式' }[m] || m || '询问我');
const riskLabel = (r) => ({ read: '只读', write: '写文件', execute: '执行命令', exec: '执行命令', network: '联网' }[r] || r || '未知');
const fmtTime = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }); };
const fmtBytes = (value) => { const n = Math.max(0, Number(value) || 0); if (n < 1024) return n + ' B'; if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB'; return (n / (1024 * 1024)).toFixed(1) + ' MB'; };
const fmtDate = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }); };
const relTime = (iso) => {
  const t = new Date(iso).getTime(); if (!Number.isFinite(t)) return '';
  const diff = Date.now() - t; if (diff < 0) return '刚刚';
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
  if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
  const d = new Date(t); return (d.getMonth() + 1) + '-' + String(d.getDate()).padStart(2, '0');
};
const prettyArgs = (raw) => { try { return JSON.stringify(JSON.parse(raw || '{}'), null, 2); } catch { return String(raw || ''); } };
const providerNeedsKey = (p) => {
  if (!p || p.kind === 'mock') return false;
  try { const h = new URL(p.baseUrl).hostname.toLowerCase(); return !(h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]'); } catch { return true; }
};
const providerSupportsBalance = (p) => {
  if (!p || p.kind === 'mock') return false;
  if (p.protocol === 'anthropic') return false;
  if (p.apiDialect === 'deepseek' || p.id === 'deepseek') return true;
  try { return new URL(p.baseUrl).hostname.toLowerCase() === 'api.deepseek.com'; } catch { return false; }
};
const providerById = (id) => (state.boot.settings.providers || []).find(p => p.id === id) || null;
const activeProvider = (s) => providerById(s?.providerId) || state.boot.settings.providers[0] || { name: '未知供应商', model: '' };
const draftKey = () => state.activeSessionId || '__new__';

/* ───────── 图标 ───────── */
const ICONS = {
  chat: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  calculator: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h8"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  plug: '<path d="M12 22v-5M9 8V2M15 8V2M18 8v4a6 6 0 0 1-12 0V8z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  key: '<circle cx="7.5" cy="15.5" r="3.5"/><path d="M10 13l9-9 3 3-2 2 1.5 1.5-2 2L16 12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  send: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  alert: '<path d="M10.3 3.9L1.9 18a2 2 0 0 0 1.7 3h16.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  orbit: '<circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(-25 12 12)"/><circle cx="19.5" cy="5" r="1.2" fill="currentColor" stroke="none"/>',
  rocket: '<path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.8-.9.8-2.3-.1-3.2-.9-.9-2.2-.7-2.9.2zM12 15l-3-3c1-4 4-8.5 11-10 0 7-2.5 10-10 11z"/><path d="M9 12H5s.5-3 2-4h4M12 15v4s3-.5 4-2v-4"/>',
  gauge: '<path d="M12 14l4-4"/><path d="M3.3 18a10 10 0 1 1 17.4 0"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  terminal: '<path d="M4 17l6-5-6-5M12 19h8"/>',
  tools: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  pencil: '<path d="M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>',
  chevron: '<path d="M9 18l6-6-6-6"/>',
  dot: '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
  cpu: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 15h3M1 9h3M1 15h3"/>',
  atom: '<circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><ellipse cx="12" cy="12" rx="10" ry="4.2"/><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(120 12 12)"/>',
  wind: '<path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7a2.5 2.5 0 1 1-2.5 2.5"/>',
  layers: '<path d="M12 2l9 5-9 5-9-5z"/><path d="M3 12l9 5 9-5M3 17l9 5 9-5"/>',
  radio: '<circle cx="12" cy="12" r="2"/><path d="M7.5 7.5a6.4 6.4 0 0 0 0 9M16.5 7.5a6.4 6.4 0 0 1 0 9M4 4a11.3 11.3 0 0 0 0 16M20 4a11.3 11.3 0 0 1 0 16"/>',
  signal: '<path d="M4 20v-4M9 20v-8M14 20V8M19 20V4"/>',
  thermometer: '<path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0zM12 8v8"/>',
  chart: '<path d="M3 20h18M6 16v-4M11 16V6M16 16v-7"/>',
  package: '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v9"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  sliders: '<path d="M4 21v-6M4 11V3M12 21v-9M12 8V3M20 21v-4M20 13V3M1 15h6M9 8h6M17 17h6"/>',
  paperclip: '<path d="M21.4 11.6l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 1 1-2.8-2.8l8.5-8.5"/>',
  panel: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M15 3v18"/>',
  arrowLeft: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  arrowRight: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  external: '<path d="M15 3h6v6M10 14L21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  wrap: '<path d="M3 6h18M3 12h13a3 3 0 1 1 0 6h-4l2-2m-2 2l2 2M3 18h6"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  feedback: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>'
};
function ico(name, cls = '') { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (cls ? ' class="' + cls + '"' : '') + '>' + (ICONS[name] || ICONS.dot) + '</svg>'; }

/* ───────── 安全 Markdown 渲染（先转义，再生成标签） ───────── */
function mdRawImageUrl(p, wid) {
  const w = wid || (state.activeSession && state.activeSession.workspaceId) || (state.ws && state.ws.activeId) || '';
  if (!w) return '';
  const rel = String(p || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!rel) return '';
  return '/api/workspaces/' + encodeURIComponent(w) + '/raw?path=' + encodeURIComponent(rel);
}
function mdImageHtml(alt, src, wid) {
  const s = String(src || '').trim();
  if (!s) return '';
  const cap = String(alt || '').trim();
  if (/^https?:\/\//i.test(s)) return '<span class="md-image"><img class="md-img" loading="lazy" alt="' + esc(cap) + '" title="' + esc(cap || s) + '" src="' + esc(s) + '">' + (cap ? '<span class="md-image-cap">' + esc(cap) + '</span>' : '') + '</span>';
  if (!/\.(png|jpe?g)([?#].*)?$/i.test(s)) return '';
  const url = mdRawImageUrl(s, wid); if (!url) return '';
  return '<span class="md-image"><img class="md-img" loading="lazy" alt="' + esc(cap) + '" title="' + esc(cap || s) + '" data-img-path="' + esc(s) + '" src="' + esc(url) + '">' + (cap ? '<span class="md-image-cap">' + esc(cap) + '</span>' : '') + '</span>';
}
function openMdImage(src, alt) {
  if (!src) return;
  const old = document.getElementById('md-image-view'); if (old) old.remove();
  const wrap = document.createElement('div'); wrap.id = 'md-image-view'; wrap.className = 'md-image-view'; wrap.setAttribute('data-action', 'close-image-view');
  const img = document.createElement('img'); img.src = src; img.alt = alt || ''; wrap.appendChild(img);
  if (alt) { const cap = document.createElement('div'); cap.className = 'md-image-view-cap'; cap.textContent = alt; wrap.appendChild(cap); }
  wrap.addEventListener('click', function () { wrap.remove(); });
  document.body.appendChild(wrap);
}
function inlineMd(s, wid) {
  const imgParts = [];
  let src = String(s == null ? '' : s);
  src = src.replace(/!\[([^\]\n]*)\]\(([^)\n]+)\)/g, function (m, alt, p) {
    const html = mdImageHtml(alt, p, wid);
    if (!html) return m;
    imgParts.push(html);
    return '\u0000' + (imgParts.length - 1) + '\u0000';
  });
  let x = esc(src);
  x = x.replace(/`([^`\n]+)`/g, (_, c) => '<code>' + c + '</code>');
  x = x.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => '<a href="' + u + '" target="_blank" rel="noreferrer noopener">' + t + '</a>');
  x = x.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_, pre, u) => pre + '<a href="' + u + '" target="_blank" rel="noreferrer noopener">' + u + '</a>');
  x = x.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  x = x.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  x = x.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  x = x.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  if (imgParts.length) x = x.replace(/\u0000(\d+)\u0000/g, function (m, k) { return imgParts[Number(k)] || ''; });
  return x;
}
function splitTableRow(line) {
  let s = line.trim(); if (s.startsWith('|')) s = s.slice(1); if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map(c => c.trim());
}
function isTableSep(line) { if (!line.includes('-')) return false; const cells = splitTableRow(line); return cells.length > 0 && cells.every(c => /^:?-{3,}:?$/.test(c)); }
function mdCodeBlockHtml(lang, code) {
  const label = lang || '代码块';
  return '<div class="md-code" data-code-wrap="true"><div class="md-code-banner"><span class="md-code-lang">' + esc(label) + '</span>' +
    '<span class="md-code-actions"><button type="button" class="md-code-btn" data-action="code-wrap" title="切换自动换行" aria-label="切换自动换行">' + ico('wrap') + '</button>' +
    '<button type="button" class="md-code-btn" data-action="code-copy" title="复制代码" aria-label="复制代码">' + ico('copy') + '</button></span></div>' +
    '<pre><code>' + esc(code) + '</code></pre></div>';
}
function markdown(src, wid) {
  const lines = String(src == null ? '' : src).replace(/\r\n/g, '\n').split('\n');
  const out = []; let i = 0;
  const isBlockStart = (l) => /^#{1,6}\s/.test(l) || l.startsWith('```') || /^\s*([-*+]|\d+[.)])\s+/.test(l) || l.startsWith('>') || /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(l) || l.includes('|');
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim(); const code = []; i++;
      while (i < lines.length && !lines[i].startsWith('```')) { code.push(lines[i]); i++; }
      if (i < lines.length) i++;
      out.push(mdCodeBlockHtml(lang, code.join('\n')));
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { const lv = h[1].length; out.push('<h' + lv + '>' + inlineMd(h[2], wid) + '</h' + lv + '>'); i++; continue; }
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const heads = splitTableRow(line); i += 2; const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(splitTableRow(lines[i])); i++; }
      let html = '<div class="md-table"><table><thead><tr>' + heads.map(c => '<th>' + inlineMd(c, wid) + '</th>').join('') + '</tr></thead><tbody>';
      html += rows.map(r => '<tr>' + heads.map((_, k) => '<td>' + inlineMd(r[k] || '', wid) + '</td>').join('') + '</tr>').join('');
      out.push(html + '</tbody></table></div>'); continue;
    }
    if (line.startsWith('>')) {
      const buf = []; while (i < lines.length && lines[i].startsWith('>')) { buf.push(lines[i].replace(/^>\s?/, '')); i++; }
      out.push('<blockquote>' + markdown(buf.join('\n'), wid) + '</blockquote>'); continue;
    }
    if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line); const items = [];
      const re = ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/;
      while (i < lines.length && re.test(lines[i])) { items.push(lines[i].replace(re, '')); i++; }
      out.push((ordered ? '<ol>' : '<ul>') + items.map(t => '<li>' + inlineMd(t, wid) + '</li>').join('') + (ordered ? '</ol>' : '</ul>')); continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && (para.length === 0 || !isBlockStart(lines[i]))) { para.push(lines[i]); i++; }
    const onlyImg = para.length === 1 && /^!\[[^\]\n]*\]\([^)\n]+\)$/.test(para[0].trim());
    out.push(onlyImg ? inlineMd(para[0], wid) : '<p>' + para.map(t => inlineMd(t, wid)).join('<br>') + '</p>');
  }
  return out.join('\n');
}

/* ───────── 示例任务与计算器预设 ───────── */
const PROMPTS = [
  { icon: 'orbit', title: '轨道 · 500 km 圆轨道与霍曼转移', text: '请用计算器计算 500 km 圆轨道速度与周期，再做 300 km → 35786 km 霍曼转移的 Δv 预算；列出假设和公式，结果写成表格。' },
  { icon: 'rocket', title: '推进 · 100 km 探空火箭概念', text: '做一枚 100 km 探空火箭的一级概念估算：载荷 2 kg，结构系数 0.15，比冲 235 s。用齐奥尔科夫斯基火箭方程计算达到 100 km 所需 Δv 的推进剂质量，并明确说明忽略了重力和气动损失。' },
  { icon: 'gauge', title: '大气 · ISA 与等熵可压缩流', text: '用 ISA 标准大气计算 11 km 和 30 km 的大气状态；再估算 Mach 2 等熵流动的静温、静压与密度，输入并列出你使用的假设。' },
  { icon: 'globe', title: '系统 · 500 km 无线链路预算', text: '为 2200 MHz、500 km 的星地链路做链路预算：10 W 发射功率、收发天线增益各 3 dBi、其他损耗 2 dB、1000 kbps。说明噪声温度和自由空间损耗假设，并给出链路余量。' }
];
const CALC_PRESETS = {
  aero_rocket_equation: { payloadMassKg: 2, stages: [{ name: '一级', dryMassKg: 450, propellantMassKg: 2600, ispSec: 235 }] },
  aero_orbit_circular: { altitudeKm: 500 },
  aero_hohmann_transfer: { startAltitudeKm: 300, targetAltitudeKm: 35786 },
  aero_orbit_elements: { positionKm: [7000, 0, 0], velocityKmS: [0, 7.55, 0.8], muKm3S2: 398600.4418 },
  aero_isa_atmosphere: { altitudeM: 11000 },
  aero_isentropic_flow: { mach: 2, gamma: 1.4, staticTemperatureK: 250 },
  aero_rocket_nozzle: { chamberPressurePa: 7000000, chamberTemperatureK: 3500, gamma: 1.2, molarMassKgPerMol: 0.022, throatAreaM2: 0.01, exitAreaRatio: 12, ambientPressurePa: 101325 },
  aero_unit_convert: { value: 101.325, from: 'kPa', to: 'psi' },
  aero_mass_budget: { targetMassKg: 65, items: [{ name: '载荷', massKg: 2, quantity: 1, marginPct: 5 }, { name: '航电', massKg: 1.2, quantity: 1, marginPct: 10 }, { name: '结构', massKg: 6, quantity: 1, marginPct: 15 }, { name: '推进剂', massKg: 38, quantity: 1, marginPct: 2 }, { name: '发动机干重', massKg: 8, quantity: 1, marginPct: 10 }] },
  aero_link_budget: { frequencyMHz: 2200, distanceKm: 500, txPowerW: 10, txAntennaGainDbi: 3, rxAntennaGainDbi: 3, otherLossDb: 2, systemNoiseTemperatureK: 300, dataRateKbps: 1000 }
};

/* ───────── 应用状态 ───────── */
const state = {
  boot: null, view: 'chat', sessions: [], tools: [], skills: [], plugins: [],
  activeSessionId: null, activeSession: null, loadingSession: false, sessionLoadError: null,
  stream: null, runningTools: {}, sending: false, approvalSending: false, connected: true,
  drafts: {}, sessionFilter: '', newSession: { workspaceId: '', providerId: '', mode: '' },
  calc: { name: null, drafts: {}, results: {}, errors: {}, ms: {}, running: false },
  skillView: { name: null, loading: false, data: null, error: null, cache: {} },
  ws: { activeId: null, tree: null, treeFor: null, treePath: '.', treeDepth: 2, loadingTree: false, treeError: null, file: null, loadingFile: false, fileError: null, categoryFilter: 'all' },
  forceScroll: false, sidebarOpen: false,
  settingsTab: 'providers',
  local: { data: null, loading: false, error: null, testPrompt: '', testContext: '', busy: false, result: null, resultError: null },
  github: { status: null, loading: false, error: null, repos: null, reposLoading: false, reposError: null },
  audit: { data: null, loading: false, error: null },
  calcWin: { open: true, x: null, y: null, picker: false, query: '', cat: 'all' },
  collab: { loading: false, error: null },
  commandMenu: { open: false, view: 'root', query: '', index: 0, source: '', baseDraft: '' },
  attachmentsByDraft: {}, attachmentBusy: false,
  messageWindow: { sessionId: null, start: null, end: null, tail: true, total: 0 },
  providerBalances: {},
  webBrowser: { started: false, url: '', title: '', loading: false, error: null, canGoBack: false, canGoForward: false },
  webInputError: '',
  preview: { open: false, width: 460, tabs: [], activeId: '', input: '', resetScroll: false, scrollTop: 0 },
  questionDraft: { key: '', selected: [], custom: '', sending: false, error: null },
  goalEditor: null,
  feedbackEditor: null,
  evidencePanel: null,
  snapshotPanel: null,
  searchPanel: null,
  selfcheckPanel: null,
  supervisorPanel: null
};
restoreCalcWindowPrefs();
restorePreviewPrefs();
function allowedSkillList() {
  const sel = state.boot && state.boot.settings && state.boot.settings.skillLibraries && state.boot.settings.skillLibraries.selected;
  if (Array.isArray(sel)) return state.skills.filter(function (s) { return sel.indexOf(s.library) >= 0; });
  return state.skills;
}
function currentCollab() {
  const b = state.boot || {}; const c = b.collab;
  if (c && typeof c === 'object') return c;
  return { enabled: false, sessionIds: [], activeLeases: [], sharedFiles: [], sharedCount: 0 };
}
let sse = null;
let fileDragDepth = 0;
let streamRenderTimer = null;
let streamRenderAt = 0;
function cancelStreamUIUpdate() { if (streamRenderTimer) { clearTimeout(streamRenderTimer); streamRenderTimer = null; } }
function scheduleStreamUIUpdate() {
  if (state.view !== 'chat' || !state.stream || streamRenderTimer) return;
  const wait = Math.max(0, 80 - (performance.now() - streamRenderAt));
  streamRenderTimer = setTimeout(function () {
    streamRenderTimer = null; streamRenderAt = performance.now();
    if (state.view === 'chat' && state.stream) updateStreamUI();
  }, wait);
}

class ApiError extends Error { constructor(message, status, code) { super(message); this.status = status; this.code = code || 'error'; } }
async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET', headers: {} };
  if (opts.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
  let res; try { res = await fetch(path, init); } catch (e) { throw new ApiError('无法连接 Axiom 本地服务：' + (e.message || '网络错误'), 0, 'network'); }
  const text = await res.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) throw new ApiError((data && (data.error || data.message)) || ('请求失败（HTTP ' + res.status + '）'), res.status, data && data.code);
  return data;
}

function toast(message, type = 'info') {
  const root = document.getElementById('toasts'); if (!root) return;
  const el = document.createElement('div'); el.className = 'toast ' + type; el.textContent = String(message);
  root.appendChild(el); setTimeout(() => el.remove(), type === 'error' ? 6000 : 3800);
}

/* ───────── 计算台草稿 ───────── */
function rawFromValue(def, v) {
  if (v === undefined || v === null) return '';
  const type = def && def.type;
  if (type === 'number' || type === 'integer') return String(v);
  if (type === 'boolean') return v ? 'true' : 'false';
  if (type === 'array' || type === 'object') return JSON.stringify(v, null, 2);
  return String(v);
}
function buildCalcDraft(schema, args) {
  const out = {}; const props = (schema && schema.properties) || {};
  for (const key of Object.keys(props)) out[key] = rawFromValue(props[key], (args || {})[key]);
  return out;
}
function aeroTools() { return state.tools.filter(t => /^(?:aero|phys|fluid|thermo)_/.test(t.name) && t.parameters); }
function syncCatalog() {
  const list = aeroTools();
  for (const t of list) {
    if (!state.calc.drafts[t.name]) state.calc.drafts[t.name] = buildCalcDraft(t.parameters, CALC_PRESETS[t.name] || {});
  }
  if (!list.some(t => t.name === state.calc.name)) state.calc.name = list[0] ? list[0].name : null;
  state.calc.seeded = true;
  if (state.skillView.name && !state.skills.some(s => s.name === state.skillView.name)) { state.skillView.name = null; state.skillView.data = null; state.skillView.error = null; }
}

/* ───────── 会话计数据与事件 ───────── */
function sessionPreview(s) {
  const msgs = s.messages || [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i]; if (m.role === 'user' && m.content) return String(m.content).replace(/\s+/g, ' ').slice(0, 70);
    if (m.role === 'assistant' && m.content) return String(m.content).replace(/\s+/g, ' ').slice(0, 70);
  }
  return '';
}
function sessionSummary(s) {
  return { id: s.id, title: s.title, createdAt: s.createdAt, updatedAt: s.updatedAt, workspaceId: s.workspaceId, providerId: s.providerId,
    messageCount: (s.messages || []).length, preview: sessionPreview(s), busy: !!s.busy, approvalMode: s.approvalMode ?? null,
    pendingApproval: !!s.pendingApproval, pendingQuestion: !!s.pendingQuestion,
    usageTotals: s.usageTotals || s.usage || null };
}
function updateSummaryFlags(id, patch) { const it = state.sessions.find(x => x.id === id); if (it) Object.assign(it, patch); }
function applySession(s) {
  if (!s) return; state.activeSession = s; state.activeSessionId = s.id;
  const sum = sessionSummary(s); const idx = state.sessions.findIndex(x => x.id === s.id);
  if (idx >= 0) state.sessions[idx] = { ...state.sessions[idx], ...sum }; else state.sessions.unshift(sum);
}
function updateSummaryBusy(id, busy) { const it = state.sessions.find(x => x.id === id); if (it) it.busy = busy; if (state.activeSession && state.activeSession.id === id) state.activeSession.busy = busy; }
function closeEvents() { cancelStreamUIUpdate(); if (sse) { try { sse.close(); } catch {} sse = null; } }
function connectEvents(id) {
  closeEvents(); state.connected = true;
  const es = new EventSource('/api/sessions/' + encodeURIComponent(id) + '/events'); sse = es;
  const json = (e) => { try { return JSON.parse(e.data); } catch { return null; } };
  es.onopen = () => { if (state.connected) return; state.connected = true; if (state.view === 'chat') renderApp(); };
  es.onerror = () => { if (!state.connected) return; state.connected = false; if (state.view === 'chat') renderApp(); };
  es.addEventListener('session', (e) => {
    const d = json(e); if (!d || !d.session || d.session.id !== state.activeSessionId) return;
    state.loadingSession = false; state.sessionLoadError = null; applySession(d.session);
    if (state.view === 'chat') renderApp();
  });
  es.addEventListener('assistant_start', (e) => {
    const d = json(e); if (!d || d.sessionId !== state.activeSessionId) return;
    cancelStreamUIUpdate(); state.stream = { messageId: d.messageId, content: '', reasoning: '' }; state.runningTools = {};
    if (state.view === 'chat') { renderApp(); }
  });
  es.addEventListener('text', (e) => {
    const d = json(e); if (!d || d.sessionId !== state.activeSessionId) return;
    if (!state.stream || state.stream.messageId !== d.messageId) return;
    state.stream.content += d.delta || ''; if (state.view === 'chat') scheduleStreamUIUpdate();
  });
  es.addEventListener('reasoning', (e) => {
    const d = json(e); if (!d || d.sessionId !== state.activeSessionId) return;
    if (!state.stream || state.stream.messageId !== d.messageId) return;
    state.stream.reasoning += d.delta || ''; if (state.view === 'chat') scheduleStreamUIUpdate();
  });
  es.addEventListener('assistant_done', (e) => {
    const d = json(e); if (!d || d.sessionId !== state.activeSessionId) return;
    cancelStreamUIUpdate(); state.stream = null; if (state.view === 'chat') renderApp();
  });
  es.addEventListener('tool_start', (e) => {
    const d = json(e); if (!d || d.sessionId !== state.activeSessionId) return; state.runningTools[d.toolCallId] = true;
    if (state.view === 'chat') renderApp();
  });
  es.addEventListener('tool_end', (e) => {
    const d = json(e); if (!d || d.sessionId !== state.activeSessionId) return; delete state.runningTools[d.toolCallId];
    if (state.view === 'chat') renderApp();
  });
  es.addEventListener('approval', (e) => {
    const d = json(e); if (!d) return;
    updateSummaryFlags(d.sessionId, { pendingApproval: true, busy: false });
    if (d.sessionId !== state.activeSessionId) { if (state.view === 'chat') renderApp(); return; }
    if (state.activeSession) state.activeSession.pendingApproval = d.approval; state.forceScroll = true;
    if (state.view === 'chat') renderApp();
  });
  es.addEventListener('question', (e) => {
    const d = json(e); if (!d) return;
    updateSummaryFlags(d.sessionId, { pendingQuestion: true, busy: false });
    if (d.sessionId !== state.activeSessionId) { if (state.view === 'chat') renderApp(); return; }
    if (state.activeSession) state.activeSession.pendingQuestion = d.question;
    state.questionDraft = { key: '', selected: [], custom: '', sending: false, error: null };
    state.forceScroll = true;
    if (state.view === 'chat') renderApp();
  });
  es.addEventListener('run', (e) => {
    const d = json(e); if (!d) return;
    updateSummaryBusy(d.sessionId, !!d.busy);
    if (d.sessionId !== state.activeSessionId) { if (state.view === 'chat') renderApp(); return; }
    if (!d.busy) { cancelStreamUIUpdate(); state.runningTools = {}; state.stream = null; state.sending = false; state.approvalSending = false; }
    if (state.view === 'chat') renderApp();
  });
}

/* ───────── 数据加载 ───────── */
function viewFromHash() { const h = location.hash.replace(/^#\/?/, '').split('/')[0]; if (h === 'calc') { state.calcWin.open = true; return 'chat'; } if (h === 'skills') { state.settingsTab = 'skills'; return 'settings'; } return VIEWS.includes(h) ? h : 'chat'; }
function setHashView(view) { const target = '#/' + view; if (location.hash !== target) history.replaceState(null, '', target); state.view = view; }
function go(view) { if (state.commandMenu.open) { closeComposerMenu(true); renderApp(); } if (!VIEWS.includes(view)) view = 'chat'; if (state.view === view) return; setHashView(view); state.forceScroll = state.forceScroll || view === 'chat'; state.sidebarOpen = false; renderApp(); const vs = document.querySelector('.view-scroll'); if (vs) vs.scrollTop = 0; Promise.resolve(ensureViewData()).catch(function (e) { toast(e && e.message ? e.message : '数据加载失败', 'error'); }); }

async function openSession(id) {
  if (state.commandMenu.open) closeComposerMenu(true);
  state.goalEditor = null; state.feedbackEditor = null; closeReliabilityPanels();
  if (state.activeSessionId === id && state.activeSession) { go('chat'); return; }
  closeEvents(); resetPreviewState(); state.activeSessionId = id; state.activeSession = null; state.messageWindow = { sessionId: id, start: null, end: null, tail: true, total: 0 }; state.loadingSession = true; state.sessionLoadError = null; state.stream = null; state.runningTools = {};
  localStorage.setItem(SESSION_KEY, id);
  setHashView('chat'); renderApp();
  try { const r = await api('/api/sessions/' + encodeURIComponent(id)); if (state.activeSessionId !== id) return; state.activeSession = r.session; state.loadingSession = false; applySession(r.session); (r.session.messages || []).forEach(function (m) { if (m.id) seenMsgIds.add(m.id); }); connectEvents(id); state.forceScroll = true; renderApp(); }
  catch (e) { if (state.activeSessionId !== id) return; state.loadingSession = false; state.sessionLoadError = e.message; renderApp(); }
}

function newChat() {
  if (state.commandMenu.open) closeComposerMenu(true);
  state.goalEditor = null; state.feedbackEditor = null; closeReliabilityPanels();
  closeEvents(); resetPreviewState(); state.activeSessionId = null; state.activeSession = null; state.messageWindow = { sessionId: null, start: null, end: null, tail: true, total: 0 }; state.loadingSession = false; state.sessionLoadError = null; state.stream = null; state.runningTools = {};
  localStorage.removeItem(SESSION_KEY); state.connected = true; state.forceScroll = true; setHashView('chat'); renderApp();
  requestAnimationFrame(() => { const el = document.getElementById('composer-input'); if (el) el.focus(); });
}

async function refreshBootstrapSoft() {
  const b = await api('/api/bootstrap'); state.boot = b; state.sessions = b.sessions || state.sessions; state.tools = b.tools || []; state.skills = b.skills || []; state.plugins = b.plugins || [];
  syncCatalog(); renderApp(); return b;
}

function initFromBootstrap(b) {
  state.boot = b; applyCustomTheme(b.settings); state.sessions = Array.isArray(b.sessions) ? b.sessions : []; state.tools = b.tools || []; state.skills = b.skills || []; state.plugins = b.plugins || [];
  state.calc = { name: null, drafts: {}, results: {}, errors: {}, ms: {}, running: false, seeded: false };
  state.skillView = { name: null, loading: false, data: null, error: null, cache: {} };
  state.ws.activeId = (b.workspaces && b.workspaces[0] && b.workspaces[0].id) || null;
  state.newSession = { workspaceId: state.ws.activeId || '', providerId: b.settings.defaultProviderId || '', mode: '' };
  syncCatalog();
  const aero = aeroTools(); if (aero.length) state.calc.name = aero[0].name;
}

async function init() {
  try {
    const b = await api('/api/bootstrap'); initFromBootstrap(b);
    state.view = viewFromHash(); if (!location.hash || location.hash === '#/' || location.hash === '#') history.replaceState(null, '', '#/' + state.view); else if (location.hash !== '#/' + state.view) history.replaceState(null, '', '#/' + state.view);
    await initWebBrowserBridge();
    const saved = localStorage.getItem(SESSION_KEY);
    if (saved && state.sessions.some(s => s.id === saved)) {
      try { const r = await api('/api/sessions/' + encodeURIComponent(saved)); state.activeSessionId = saved; state.activeSession = r.session; (r.session.messages || []).forEach(function (m) { if (m.id) seenMsgIds.add(m.id); }); state.forceScroll = true; } catch { localStorage.removeItem(SESSION_KEY); }
    }
    renderApp();
    if (state.activeSessionId) connectEvents(state.activeSessionId);
    ensureViewData();
  } catch (e) {
    const root = document.getElementById('app');
    root.className = 'boot-shell';
    root.innerHTML = '<div class="boot-card"><div class="boot-name">AXIOM</div><div class="boot-sub">无法连接本地服务</div><div class="empty-note">' + esc(e.message || '未知错误') + '</div><button class="btn primary" data-action="reload-page">重新连接</button></div>';
  }
}

/* ───────── 视图：外壳与对话 ───────── */
function closeSidebarDom() { const sh = document.querySelector('.app-shell'); if (sh) sh.classList.remove('sidebar-open'); }
function openSidebar() { state.sidebarOpen = true; const sh = document.querySelector('.app-shell'); if (sh) sh.classList.add('sidebar-open'); syncWebBrowserView(); }
function closeSidebar() { state.sidebarOpen = false; closeSidebarDom(); syncWebBrowserView(); }

function topbarHtml(kicker, title, sub, actions, titleTip) {
  return '<header class="topbar"><div class="topbar-left"><button class="menu-btn" type="button" data-action="open-sidebar" aria-label="打开导航">' + ico('menu') + '</button><div><div class="topbar-kicker">' + esc(kicker) + '</div><div class="topbar-title-row"><h1 class="topbar-title">' + esc(title) + '</h1>' + (titleTip || '') + '</div>' + (sub ? '<div class="topbar-sub">' + esc(sub) + '</div>' : '') + '</div></div><div class="topbar-right">' + (actions || '') + '</div></header>';
}
function workspaceCategoryName(w) { return String(w && w.category || '').trim() || '未分类'; }
function sortWorkspaceCategories(a, b) { if (a === '未分类') return 1; if (b === '未分类') return -1; return a.localeCompare(b, 'zh-CN'); }
function workspaceSelectOptions(selectedId) {
  const list = state.boot.workspaces || []; let found = false;
  const option = function (w) { if (w.id === selectedId) found = true; return '<option value="' + esc(w.id) + '"' + (w.id === selectedId ? ' selected' : '') + '>' + esc(w.name) + '</option>'; };
  if (!list.some(function (w) { return String(w.category || '').trim(); })) {
    let flat = list.map(option).join('');
    if (!found && selectedId) flat = '<option value="' + esc(selectedId) + '" selected>未知工作区</option>' + flat;
    return flat;
  }
  const groups = new Map();
  for (const w of list) { const cat = workspaceCategoryName(w); if (!groups.has(cat)) groups.set(cat, []); groups.get(cat).push(w); }
  let out = (!found && selectedId) ? '<option value="' + esc(selectedId) + '" selected>未知工作区</option>' : '';
  for (const cat of Array.from(groups.keys()).sort(sortWorkspaceCategories)) out += '<optgroup label="' + esc(cat) + '">' + groups.get(cat).map(option).join('') + '</optgroup>';
  return out;
}
function providerSelectOptions(selectedId) {
  const list = state.boot.settings.providers || []; let found = false; let out = '';
  for (const p of list) { if (p.id === selectedId) found = true; const suffix = p.kind === 'mock' ? ' · 演示' : ((p.protocol === 'anthropic' ? ' · Anthropic' : '') + (providerNeedsKey(p) && !p.hasKey ? ' · 未设 Key' : '')); out += '<option value="' + esc(p.id) + '"' + (p.id === selectedId ? ' selected' : '') + '>' + esc(p.name + suffix) + '</option>'; }
  if (!found && selectedId) out = '<option value="' + esc(selectedId) + '" selected>未知供应商</option>' + out;
  return out;
}
function modeSelectOptions(selected, allowFollow) {
  const def = (state.boot.settings && state.boot.settings.approvalMode) || 'ask'; let out = '';
  if (allowFollow) out += '<option value=""' + (!selected ? ' selected' : '') + '>跟随全局（' + esc(modeLabel(def)) + '）</option>';
  for (const m of ['ask', 'auto', 'readonly']) out += '<option value="' + m + '"' + (selected === m ? ' selected' : '') + '>' + esc(modeLabel(m)) + '</option>';
  return out;
}
function modeChipClass(m) { return m === 'auto' ? 'good' : (m === 'readonly' ? 'accent' : 'warn'); }
function calcToggleHtml() {
  const open = !!state.calcWin.open && !state.preview.open;
  const tip = open ? '收起对话右侧的工程计算器' : (state.preview.open ? '关闭侧边预览并打开工程计算器' : '在对话右侧打开工程计算器');
  return '<button type="button" class="btn sm subtle calc-toggle' + (open ? ' active' : '') + '" data-action="toggle-calc-window" aria-expanded="' + (open ? 'true' : 'false') + '" title="' + tip + '">' + ico('calculator') + '<span class="label">计算器</span></button>';
}
function previewToggleHtml() {
  const open = !!state.preview.open;
  return '<button type="button" class="btn sm subtle preview-toggle' + (open ? ' active' : '') + '" data-action="toggle-preview-pane" aria-expanded="' + (open ? 'true' : 'false') + '" title="' + (open ? '收起右侧预览面板' : '在对话右侧打开预览面板（文件 / 网页标签页）') + '">' + ico('panel') + '<span class="label">预览</span></button>';
}
function webTabToggleHtml() {
  const tab = previewActiveTab(); const active = !!(tab && tab.type === 'web' && state.preview.open);
  return '<button type="button" class="btn sm subtle web-tab-toggle' + (active ? ' active' : '') + '" data-action="open-web-tab" title="在右侧预览面板中打开内嵌网页标签页">' + ico('globe') + '<span class="label">网页</span></button>';
}

function evidenceToggleHtml() {
  return '<button type="button" class="btn sm subtle chat-reliability-btn chat-evidence-toggle" data-action="open-evidence" title="生成本会话可追溯的工程证据报告">' + ico('book') + '<span class="label">证据</span></button>';
}
function snapshotToggleHtml() {
  return '<button type="button" class="btn sm subtle chat-reliability-btn chat-snapshot-toggle" data-action="open-snapshots" title="查看并恢复本会话的文件写入前快照">' + ico('layers') + '<span class="label">快照</span></button>';
}

function hasSupervisorPlugins() {
  return (state.plugins || []).some(function (p) { return p.enabled && Array.isArray(p.supervisors) && p.supervisors.length > 0; });
}
function sidebarHtml() {
  const navItems = [
    ['chat', '对话', 'chat', state.sessions.length],
    ['plugins', '插件', 'plug', state.plugins.length],
    ['workspace', '工作区', 'folder', (state.boot.workspaces || []).length],
    ['settings', '设置', 'shield', 0]
  ];
  const nav = navItems.map(function (it) {
    return '<button type="button" class="nav-item' + (state.view === it[0] ? ' active' : '') + '" data-nav="' + it[0] + '" title="' + esc(it[1]) + '">' + ico(it[2]) + '<span>' + esc(it[1]) + '</span>' + (it[3] ? '<span class="nav-count">' + it[3] + '</span>' : '') + '</button>';
  }).join('');
  const q = state.sessionFilter.trim().toLowerCase();
  let sessions = state.sessions.slice().sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')); });
  if (q) sessions = sessions.filter(function (s) { return ((s.title || '') + ' ' + (s.preview || '')).toLowerCase().includes(q); });
  const sessionButtons = sessions.map(function (s) {
    const st = sessionRailState(s);
    return '<button type="button" class="side-session' + (s.id === state.activeSessionId ? ' active' : '') + (st === 'running' ? ' busy' : st === 'waiting' ? ' waiting' : ' idle') + '" data-action="select-session" data-session-id="' + esc(s.id) + '" title="' + esc((s.title || '未命名任务') + ' · ' + railStateLabel(s)) + '">' +
      '<span class="dot"></span><span class="side-session-body"><span class="side-session-title">' + esc(s.title || '未命名任务') + '</span>' +
      '<span class="side-session-meta"><span>' + esc(relTime(s.updatedAt)) + '</span><span>·</span><span>' + (s.messageCount || 0) + ' 条</span></span></span></button>';
  }).join('');
  const sessionList = sessionButtons || '<div class="side-empty">' + (q ? '没有匹配的任务。' : '还没有任务。点击上方「新任务」开始。') + '</div>';
  const stats = (state.boot.vault && state.boot.vault.stats) || { count: 0 };
  return '<aside class="sidebar" aria-label="主导航"><div class="brand"><span class="brand-mark">' + ico('orbit') + '</span><div><div class="brand-name">AXIOM</div><div class="brand-sub">AEROSPACE SPECIAL EDITION</div></div><span class="brand-ver">v' + esc(state.boot.app.version || '') + '</span></div>' +
    '<button type="button" class="new-thread" data-action="new-chat">' + ico('plus') + '<span>新任务</span><span class="hint">Ctrl K</span></button>' +
    '<nav class="nav">' + nav + '</nav>' +
    '<div class="side-tool-row"><button type="button" class="side-tool" data-action="open-global-search" title="搜索全部会话与工作区文本文件（本机）">' + ico('search') + '<span>全局搜索</span></button><button type="button" class="side-tool" data-action="open-selfcheck" title="运行本地自检并创建核心数据备份">' + ico('shield') + '<span>自检备份</span></button>' + (hasSupervisorPlugins() ? '<button type="button" class="side-tool" data-action="open-supervisor" title="监督中心：选择会话，围绕长期目标自动审查与推进">' + ico('target') + '<span>监督中心</span></button>' : '') + '</div>' +
    '<div class="side-sessions"><div class="side-label"><span>任务</span><span>' + sessions.length + (q ? '/' + state.sessions.length : '') + '</span></div>' +
    '<input id="session-search" class="input side-search" type="search" placeholder="搜索任务…" aria-label="搜索任务" value="' + esc(state.sessionFilter) + '">' + sessionList + '</div>' +
    '<div class="side-foot' + (state.connected ? '' : ' side-foot-offline') + '"><div class="side-foot-line"><span class="dot-live"></span><span>' + (state.connected ? '本地服务在线' : '事件流重连中') + '</span><span class="spacer"></span><code>127.0.0.1:' + esc(state.boot.app.port || '') + '</code></div>' +
    '<div class="side-foot-line">' + ico('lock') + '<span>DPAPI 密钥库 · ' + esc(stats.count || 0) + ' 项</span></div></div></aside>';
}

function sessionRailState(s) {
  if (s.pendingApproval || s.pendingQuestion) return 'waiting';
  if (s.busy) return 'running';
  return 'done';
}
function railStateLabel(s) {
  if (s.pendingApproval) return '等待你的审批';
  if (s.pendingQuestion) return '等待你的回答';
  if (s.busy) return '进行中';
  return '已完成 / 空闲';
}
function chatHeadHtml(session) {
  const s = session; const wsSel = s.workspaceId || (s.workspace && s.workspace.id) || ''; const provSel = s.providerId || ''; const modeSel = s.approvalMode || '';
  const eff = s.effectiveApprovalMode || modeSel || (state.boot.settings.approvalMode || 'ask'); const locked = !!(s.busy || s.pendingApproval || s.pendingQuestion); const dis = locked ? ' disabled' : '';
  return '<header class="chat-head"><div class="chat-head-top"><button class="menu-btn" type="button" data-action="open-sidebar" aria-label="打开导航">' + ico('menu') + '</button>' +
    '<div class="chat-head-text"><div class="topbar-kicker">MISSION THREAD</div><h1 class="chat-title-static" title="' + esc(s.title || '未命名任务') + '">' + esc(s.title || '未命名任务') + '</h1></div>' +
    '<div class="chat-head-actions">' + evidenceToggleHtml() + snapshotToggleHtml() + previewToggleHtml() + webTabToggleHtml() + calcToggleHtml() + '<span class="conn-pill' + (state.connected ? '' : ' offline') + '" title="通过本地 SSE 实时同步"><span class="dot"></span>' + (state.connected ? '实时连接' : '重连中') + '</span>' +
    '<button type="button" class="btn sm subtle" data-action="rename-session" title="重命名当前任务">' + ico('pencil') + '<span class="label">重命名</span></button>' +
    '<button type="button" class="btn sm subtle" data-action="delete-session" title="删除当前任务" aria-label="删除当前任务">' + ico('trash') + '</button></div></div>' +
    '<div class="chat-controls"><label class="mini-field">工作区<select id="chat-workspace" class="select"' + dis + '>' + workspaceSelectOptions(wsSel) + '</select></label>' +
    '<label class="mini-field">模型<select id="chat-provider" class="select"' + dis + '>' + providerSelectOptions(provSel) + '</select></label>' +
    '<label class="mini-field">审批<select id="chat-mode" class="select mode"' + dis + '>' + modeSelectOptions(modeSel, true) + '</select></label>' +
    '<span class="chip ' + modeChipClass(eff) + '">当前：' + esc(modeLabel(eff)) + '</span></div></header>';
}

function heroHtml() {
  const metrics = [
    ['calculator', state.tools.length + ' 个工具', 'accent'],
    ['book', allowedSkillList().length + ' 项领域技能', 'violet'],
    ['plug', state.plugins.filter(function (p) { return p.enabled; }).length + ' 个插件', 'accent'],
    ['lock', 'DPAPI 加密密钥', 'good'],
    ['shield', '仅 127.0.0.1', 'good']
  ].map(function (m) { return '<span class="chip ' + m[2] + '">' + ico(m[0]) + ' ' + esc(m[1]) + '</span>'; }).join('');
  const promptList = quickPromptList();
  const prompts = promptList.length ? '<div class="hero-prompts">' + promptList.map(function (p, i) {
    return '<button type="button" class="prompt-card" data-action="use-prompt" data-prompt-index="' + i + '"><span class="p-icon">' + ico(p.icon || 'chat') + '</span><span><span class="p-title">' + esc(p.title) + '</span><span class="p-text">' + esc(p.text) + '</span></span></button>';
  }).join('') + '</div>' : '';
  const wsSel = state.newSession.workspaceId || ((state.boot.workspaces || [])[0] || {}).id || '';
  const pvSel = state.newSession.providerId || state.boot.settings.defaultProviderId || '';
  return '<section class="chat-hero"><div class="hero-eyebrow">AXIOM · AEROSPACE SPECIAL EDITION</div>' +
    '<h1 class="hero-title">让每一个航天工程判断，<br><span class="grad">有计算、有依据、可复核。</span></h1>' +
    '<div class="hero-metrics">' + metrics + '</div>' +
    '<div class="hero-config"><span class="small faint">新任务设置</span>' +
    '<label class="mini-field">工作区<select id="new-workspace" class="select">' + workspaceSelectOptions(wsSel) + '</select></label>' +
    '<label class="mini-field">模型<select id="new-provider" class="select">' + providerSelectOptions(pvSel) + '</select></label>' +
    '<label class="mini-field">审批<select id="new-approval" class="select mode">' + modeSelectOptions(state.newSession.mode || '', true) + '</select></label></div>' +
    prompts +
    '<div class="hero-foot"><span>' + ico('shield') + '仅监听本机 · 不修改 DSH</span><span>' + ico('lock') + 'API Key 经 Windows DPAPI 加密</span><span>' + ico('info') + '计算器结果须经工程评审</span></div></section>';
}

function fmtMs(n) { if (n == null || !Number.isFinite(Number(n))) return ''; n = Number(n); return n < 1000 ? n + ' ms' : (n / 1000).toFixed(n < 10000 ? 1 : 0) + ' s'; }
function fmtTokenCount(n) { const x = Number(n); return Number.isFinite(x) ? Math.round(x).toLocaleString('en-US') : '0'; }
function hitRatePct(r) { const n = Number(r); if (!Number.isFinite(n)) return null; return Math.round(Math.max(0, Math.min(1, n)) * 1000) / 10; }
function usageText(u) {
  if (!u || typeof u !== 'object') return '';
  const prompt = u.promptTokens != null ? u.promptTokens : (u.prompt_tokens != null ? u.prompt_tokens : (u.input_tokens != null ? u.input_tokens : u.inputTokens));
  const completion = u.completionTokens != null ? u.completionTokens : (u.completion_tokens != null ? u.completion_tokens : (u.output_tokens != null ? u.output_tokens : u.outputTokens));
  const total = u.totalTokens != null ? u.totalTokens : (u.total_tokens != null ? u.total_tokens : ((prompt || 0) + (completion || 0)));
  const cached = u.cachedTokens != null ? u.cachedTokens : (u.cached_tokens != null ? u.cached_tokens : (u.prompt_cache_hit_tokens != null ? u.prompt_cache_hit_tokens : null));
  const parts = [];
  if (prompt != null) parts.push('输入 ' + fmtTokenCount(prompt));
  if (completion != null) parts.push('输出 ' + fmtTokenCount(completion));
  if (total != null && (prompt != null || completion != null)) parts.push('合计 ' + fmtTokenCount(total));
  if (cached != null) { const pct = hitRatePct(u.cacheHitRate); parts.push('命中缓存 ' + fmtTokenCount(cached) + (pct != null ? ' (' + pct + '%)' : '')); }
  if (u.reasoningTokens) parts.push('推理 ' + fmtTokenCount(u.reasoningTokens));
  if (u.estimated) parts.push('估算');
  return parts.length ? parts.join(' · ') : '';
}
function threadUsageHtml(session) {
  const u = session && (session.usageTotals || session.usage); if (!u) return '';
  const total = Number(u.totalTokens || 0); if (!total && !Number(u.calls || 0)) return '';
  const pct = hitRatePct(u.cacheHitRate);
  return '<div class="thread-usage" title="会话内所有模型调用的 token 用量累计">' + ico('gauge') + '<span class="tu-main"><strong>Token 账本</strong><span>输入 ' + fmtTokenCount(u.promptTokens || 0) + '</span><span>输出 ' + fmtTokenCount(u.completionTokens || 0) + '</span><span>合计 ' + fmtTokenCount(total) + '</span><span>命中缓存 ' + fmtTokenCount(u.cachedTokens || 0) + (pct != null ? ' (' + pct + '%)' : '') + '</span><span>' + fmtTokenCount(u.calls || 0) + ' 次调用</span>' + (u.estimated ? '<span class="chip">估算</span>' : '') + '</span></div>';
}
/* ───────── 每轮回答末尾（turn tail）的「本轮新增/改动文件」卡片 ───────── */
function artifactKind(p) {
  const name = String(p || '').toLowerCase();
  const ext = name.indexOf('.') >= 0 ? name.split('.').pop() : '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].indexOf(ext) >= 0) return 'image';
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (['py', 'js', 'mjs', 'cjs', 'ts', 'json', 'html', 'css', 'ps1', 'bat', 'cmd', 'txt', 'yml', 'yaml', 'sh', 'csv'].indexOf(ext) >= 0) return 'code';
  return 'file';
}

// 按「轮」切分会话（从一条 user 消息到下一条 user 消息为一轮），返回 Map<该轮最后一条消息的下标, 文件列表>
function turnTailMap(list) {
  const results = new Map();
  for (const m of list) if (m.role === 'tool' && m.toolCallId) results.set(m.toolCallId, m);
  const collect = (start, end) => {
    const out = new Map();
    for (let i = start; i <= end; i++) {
      const m = list[i];
      if (!m || m.role !== 'assistant' || !Array.isArray(m.toolCalls)) continue;
      for (const tc of m.toolCalls) {
        const tm = results.get(tc.id); if (!tm || !tm.ok) continue;
        let args = {}; try { args = JSON.parse(tc.arguments || '{}'); } catch (e) {}
        if (tc.name === 'write_file' || tc.name === 'edit_file') {
          const p = String(args.path || '').trim();
          if (p) { out.delete(p); out.set(p, { path: p, op: tc.name === 'edit_file' ? 'edit' : 'write' }); }
        } else if (typeof tc.name === 'string' && (tc.name.indexOf('plot_') === 0 || tc.name === 'computer_screenshot' || tc.name === 'send_image')) {
          try { const pr = JSON.parse(tm.content); if (pr && pr.ok && pr.path) { out.delete(pr.path); out.set(pr.path, { path: pr.path, op: 'new' }); } } catch (e) {}
        }
      }
    }
    return Array.from(out.values());
  };
  const map = new Map();
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i].role === 'user' && i > start) { const its = collect(start, i - 1); if (its.length) map.set(i - 1, its); start = i; }
  }
  const tail = collect(start, list.length - 1);
  if (tail.length) map.set(list.length - 1, tail);
  return map;
}

// 「总回答必须标明本轮生成的图片」：找出该轮已生成、但最终回答正文没有提到的图片
function unmarkedTurnImages(list, endIndex, items) {
  if (!Array.isArray(items) || !items.length) return [];
  const imgs = items.filter(function (it) { return artifactKind(it.path) === 'image' && /\.(png|jpe?g|gif|webp)$/i.test(it.path); });
  if (!imgs.length) return [];
  let text = '';
  for (let k = endIndex; k >= 0; k--) {
    const m = list[k]; if (!m) continue;
    if (m.role === 'user') break;
    if (m.role === 'assistant' && typeof m.content === 'string' && m.content.trim()) { text = m.content; break; }
  }
  if (!text) return imgs;
  const norm = text.replace(/\\/g, '/');
  return imgs.filter(function (it) {
    const p = String(it.path).replace(/\\/g, '/').replace(/^\.\//, '');
    const base = p.split('/').pop();
    return norm.indexOf(p) < 0 && (!base || norm.indexOf(base) < 0);
  });
}
function unmarkedTurnImagesHtml(list, endIndex, items, wid) {
  const miss = unmarkedTurnImages(list, endIndex, items); if (!miss.length) return '';
  return '<div class="md-unmarked"><div class="md-unmarked-head">' + ico('alert') + '总回答未标明的本轮图片（' + miss.length + ' 张）</div>' +
    miss.map(function (it) {
      const p = String(it.path).replace(/^\.\//, ''); const url = mdRawImageUrl(p, wid);
      return '<div class="md-unmarked-item">' + (url ? '<span class="md-image"><img class="md-img" loading="lazy" alt="' + esc(p.split('/').pop()) + '" data-img-path="' + esc(p) + '" src="' + esc(url) + '"></span>' : '') + '<code class="md-unmarked-path">' + esc(p) + '</code></div>';
    }).join('') + '</div>';
}
function turnTailHtml(items) {
  if (!items || !items.length) return '';
  const dirs = [];
  for (const it of items) {
    const seg = String(it.path).replace(/\\/g, '/').split('/'); seg.pop();
    const d = seg.join('/');
    if (d && dirs.indexOf(d) < 0) dirs.push(d);
  }
  const cards = [];
  items.forEach(function (it) {
    const kind = artifactKind(it.path);
    const parts = String(it.path).replace(/\\/g, '/').split('/');
    const base = parts.pop() || it.path;
    const dir = parts.join('/');
    const app = kind === 'md' ? 'openmd' : 'vscode';
    const icon = kind === 'md' ? 'book' : kind === 'image' ? 'chart' : 'file';
    const badge = kind === 'md' ? 'Markdown' : kind === 'image' ? '图片' : kind === 'code' ? previewKindLabel(kind, it.path) : '文件';
    if (kind === 'image') {
      cards.push('<button type="button" class="turn-file-card kind-' + kind + '" data-action="open-artifact" data-path="' + esc(it.path) + '" data-app="photo" title="' + esc(it.path) + ' · 用照片查看器打开">' +
        '<span class="tf-ico">' + ico(icon) + '</span><span class="tf-main"><span class="tf-name">' + esc(base) + '</span><span class="tf-sub">' + esc(badge) + (dir ? ' · ' + esc(dir) : '') + '</span></span></button>');
    } else {
      cards.push('<button type="button" class="turn-file-card kind-' + kind + '" data-action="open-preview" data-path="' + esc(it.path) + '" title="' + esc(it.path) + ' · 点击在右侧预览">' +
        '<span class="tf-ico">' + ico(icon) + '</span><span class="tf-main"><span class="tf-name">' + esc(base) + '</span><span class="tf-sub">' + esc(badge) + (dir ? ' · ' + esc(dir) : '') + '</span></span></button>');
    }
  });
  dirs.slice(0, 3).forEach(function (d) {
    cards.push('<button type="button" class="turn-file-card kind-dir" data-action="open-artifact" data-path="' + esc(d) + '" data-app="explorer" title="用系统文件资源管理器打开文件夹：' + esc(d) + '"><span class="tf-ico">' + ico('folder') + '</span><span class="tf-main"><span class="tf-name">' + esc(d.split('/').pop()) + '</span><span class="tf-sub">文件夹 · ' + esc(d) + '</span></span></button>');
  });
  return '<div class="turn-tail" aria-label="本轮新增或改动的文件"><div class="turn-tail-head">' + ico('folder') + '<span>本轮新增 / 改动 <b>' + items.length + '</b> 个文件</span><span class="turn-tail-hint">文本 / Markdown / 源码在右侧预览 · 图片用照片查看器 · 文件夹用资源管理器</span></div><div class="turn-file-grid">' + cards.join('') + '</div></div>';
}

async function openArtifact(relPath, app) {
  const p = String(relPath || '').trim(); if (!p) return;
  const wid = (state.activeSession && state.activeSession.workspaceId) || state.ws.activeId || '';
  const target = app || (/\.md$/i.test(p) ? 'openmd' : artifactKind(p) === 'image' ? 'photo' : 'vscode');
  try {
    await api('/api/open', { method: 'POST', body: { workspaceId: wid, path: p, app: target } });
  } catch (e) { toast(e.message || '打开失败', 'error'); }
}

/* ───────── 0.4.5：对话右侧只读文件预览 ───────── */
const PREVIEW_KEYWORDS = {
  js: new Set(('break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof let new return super switch this throw try typeof var void while with yield async await of static get set true false null undefined').split(' ')),
  py: new Set(('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield self').split(' ')),
  c: new Set(('auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while include define ifdef ifndef endif nullptr true false bool class namespace template public private protected virtual override new delete using try catch constexpr').split(' ')),
  json: new Set(('true false null').split(' ')),
  sh: new Set(('if then else elif fi for while do done case esac function in select until time return exit local export').split(' ')),
  ps1: new Set(('param function if else elseif foreach for while do switch try catch finally return break continue class using process begin end').split(' ')),
  sql: new Set(('SELECT FROM WHERE INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE ALTER DROP INDEX JOIN LEFT RIGHT INNER OUTER ON AS AND OR NOT NULL GROUP BY ORDER LIMIT HAVING UNION CASE WHEN THEN ELSE END DISTINCT').split(' ')),
  config: new Set(('true false null yes no on off').split(' '))
};
PREVIEW_KEYWORDS.ts = new Set([...PREVIEW_KEYWORDS.js, ...('interface type enum implements namespace declare readonly public private protected abstract as satisfies keyof infer is any unknown never number string boolean bigint symbol').split(' ')]);
PREVIEW_KEYWORDS.generic = new Set([...PREVIEW_KEYWORDS.js, ...PREVIEW_KEYWORDS.py, ...PREVIEW_KEYWORDS.c, ...('fn struct impl trait let mut pub use mod match enum interface class public private protected static final void int float double string bool var func package import go defer chan select range map type nil true false null extends implements').split(' ')]);
function previewLangOf(relPath) {
  const name = String(relPath || '').toLowerCase(); const ext = name.indexOf('.') >= 0 ? name.split('.').pop() : '';
  if (['js', 'mjs', 'cjs', 'jsx'].indexOf(ext) >= 0) return 'js';
  if (['ts', 'tsx'].indexOf(ext) >= 0) return 'ts';
  if (ext === 'py') return 'py';
  if (ext === 'json') return 'json';
  if (['html', 'htm', 'xml', 'svg'].indexOf(ext) >= 0) return 'html';
  if (['css', 'scss', 'less'].indexOf(ext) >= 0) return 'text';
  if (['sh', 'bash', 'zsh'].indexOf(ext) >= 0) return 'sh';
  if (['ps1', 'psm1'].indexOf(ext) >= 0) return 'ps1';
  if (['yml', 'yaml', 'toml', 'ini', 'cfg', 'conf', 'properties'].indexOf(ext) >= 0) return 'config';
  if (ext === 'sql') return 'sql';
  if (['c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'm', 'mm'].indexOf(ext) >= 0) return 'c';
  if (['java', 'kt', 'kts', 'cs', 'go', 'rs', 'swift'].indexOf(ext) >= 0) return 'generic';
  return 'text';
}
function previewHighlightLine(line, lang) {
  const s = String(line == null ? '' : line); if (!s) return '';
  if (lang === 'text' || lang === 'md' || lang === 'csv' || lang === 'log' || lang === 'plain') return esc(s);
  const kw = PREVIEW_KEYWORDS[lang] || null; const html = lang === 'html';
  const hashComment = ['py', 'sh', 'ps1', 'config'].indexOf(lang) >= 0; const noSlashComment = html || lang === 'json';
  let out = '', i = 0;
  while (i < s.length) {
    const ch = s.charAt(i), rest = s.slice(i);
    if (html && rest.startsWith('<!--')) { let e = s.indexOf('-->', i + 4); e = e < 0 ? s.length : e + 3; out += '<span class="tok-com">' + esc(s.slice(i, e)) + '</span>'; i = e; continue; }
    if (html && ch === '<') { let e = s.indexOf('>', i); e = e < 0 ? s.length - 1 : e; out += '<span class="tok-tag">' + esc(s.slice(i, e + 1)) + '</span>'; i = e + 1; continue; }
    if (hashComment && ch === '#') { out += '<span class="tok-com">' + esc(rest) + '</span>'; break; }
    if (!noSlashComment && rest.startsWith('//')) { out += '<span class="tok-com">' + esc(rest) + '</span>'; break; }
    if (!noSlashComment && rest.startsWith('/*')) { const e = s.indexOf('*/', i + 2); const end = e < 0 ? s.length : e + 2; out += '<span class="tok-com">' + esc(s.slice(i, end)) + '</span>'; i = end; continue; }
    const code = ch.charCodeAt(0);
    if (code === 34 || code === 39 || code === 96) { let j = i + 1; while (j < s.length) { const cj = s.charCodeAt(j); if (cj === 92) { j += 2; continue; } if (cj === code) { j++; break; } j++; } if (j > s.length) j = s.length; out += '<span class="tok-str">' + esc(s.slice(i, j)) + '</span>'; i = j; continue; }
    if (ch >= '0' && ch <= '9' && !/[A-Za-z_$]/.test(s.charAt(i - 1))) { const m = rest.match(/^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)/); const e = m ? m[0].length : 1; out += '<span class="tok-num">' + esc(s.slice(i, i + e)) + '</span>'; i += e; continue; }
    if (/[A-Za-z_$]/.test(ch)) { let j = i + 1; while (j < s.length && /[A-Za-z0-9_$]/.test(s.charAt(j))) j++; const w = s.slice(i, j); out += (kw && kw.has(w)) ? '<span class="tok-kw">' + esc(w) + '</span>' : esc(w); i = j; continue; }
    out += esc(ch); i++;
  }
  return out;
}
function previewParseReadFile(text) {
  const rows = String(text || '').replace(/\r\n/g, '\n').split('\n'); if (rows.length) rows[0] = rows[0].replace(/^\uFEFF/, '');
  const head = rows.shift() || ''; const m = head.match(/^\[read_file\]\s+(.*?)\s+\((\d+) 行 \/ 共 (\d+) 行, ([^)]+)\)$/);
  const out = { path: m ? m[1] : '', part: m ? Number(m[2]) : 0, total: m ? Number(m[3]) : 0, sizeLabel: m ? m[4] : '', lines: [], nextStart: null };
  for (const row of rows) {
    const lm = row.match(/^\s*(\d+)\t(.*)$/); if (lm) { out.lines.push({ n: Number(lm[1]), text: lm[2] }); continue; }
    const mm = row.match(/^…（还有 (\d+) 行；用 startLine=(\d+) 继续读取）\s*$/); if (mm) out.nextStart = Number(mm[2]);
  }
  return out;
}
const PREVIEW_MIN_W = 320, PREVIEW_MAX_W = 1100, PREVIEW_DEFAULT_W = 460;
let previewLoadSeq = 0, previewTabCounter = 0;
function previewWidthClamped(w) {
  const cap = Math.max(PREVIEW_MIN_W, Math.min(PREVIEW_MAX_W, Math.round(window.innerWidth * 0.8)));
  const n = Number(w); return Math.round(Math.min(Math.max(PREVIEW_MIN_W, Number.isFinite(n) && n > 0 ? n : PREVIEW_DEFAULT_W), cap));
}
function previewWidthNow() { return previewWidthClamped(state.preview.width); }
function restorePreviewPrefs() {
  try { const w = Number(localStorage.getItem('aeropilot.previewWidth')); if (Number.isFinite(w) && w > 0) state.preview.width = Math.min(PREVIEW_MAX_W, Math.max(PREVIEW_MIN_W, Math.round(w))); } catch (e) {}
}
function savePreviewWidth() { try { localStorage.setItem('aeropilot.previewWidth', String(previewWidthClamped(state.preview.width))); } catch (e) {} }
function emptyPreviewState() { return { open: false, width: previewWidthClamped(state.preview ? state.preview.width : PREVIEW_DEFAULT_W), tabs: [], activeId: '', input: '', resetScroll: false, scrollTop: 0 }; }
function resetPreviewState() { state.preview = emptyPreviewState(); state.questionDraft = { key: '', selected: [], custom: '', sending: false, error: null }; }
function previewActiveTab() {
  const pv = state.preview; if (!pv || !Array.isArray(pv.tabs) || !pv.tabs.length) return null;
  return pv.tabs.find(function (t) { return t.id === pv.activeId; }) || pv.tabs[pv.tabs.length - 1] || null;
}
function previewTabIcon(t) { if (t.type === 'web') return 'globe'; return t.kind === 'md' ? 'book' : t.kind === 'image' ? 'image' : 'file'; }
function previewTabLabel(t) { if (t.type === 'web') return '网页'; return previewBaseName(t.path) || '文件'; }
function previewTabTip(t) { if (t.type === 'web') return '内嵌网页' + (state.webBrowser.url ? ' · ' + state.webBrowser.url : ''); return t.workspaceId + '/' + t.path; }
function previewTargetWorkspaceId() {
  const tab = previewActiveTab();
  if (tab && tab.type === 'file' && tab.workspaceId) return tab.workspaceId;
  if (state.activeSession && state.activeSession.workspaceId) return state.activeSession.workspaceId;
  if (!state.activeSessionId && state.newSession && state.newSession.workspaceId) return state.newSession.workspaceId;
  if (state.ws && state.ws.activeId) return state.ws.activeId;
  const first = (state.boot && state.boot.workspaces && state.boot.workspaces[0]) || null; return first ? first.id : '';
}
function dropOtherWorkspacePreviewTabs(wid) {
  const pv = state.preview;
  pv.tabs = pv.tabs.filter(function (t) { return t.type !== 'file' || !t.workspaceId || t.workspaceId === wid; });
  if (!pv.tabs.some(function (t) { return t.id === pv.activeId; })) { const t = pv.tabs[pv.tabs.length - 1] || null; pv.activeId = t ? t.id : ''; }
  if (!pv.tabs.length) pv.open = false;
}
function previewKindLabel(kind, path) {
  if (kind === 'md') return 'Markdown';
  if (kind === 'image') return '图片';
  if (kind === 'code') {
    const plain = ['txt', 'text', 'log', 'csv', 'tsv'];
    return plain.indexOf(String(path || '').toLowerCase().split('.').pop()) >= 0 ? '文本' : '程序源码';
  }
  return '文本';
}
function previewBaseName(p) { return String(p || '').replace(/\\/g, '/').split('/').filter(Boolean).pop() || String(p || ''); }
function previewBodyHtml(t) {
  if (!t) {
    const wid = previewTargetWorkspaceId(); const ws = (state.boot.workspaces || []).find(function (w) { return w.id === wid; });
    return '<div class="preview-empty"><span class="preview-empty-icon">' + ico('panel') + '</span><h3>选择一个文件开始预览</h3>' +
      '<p>点击对话里「本轮新增 / 改动」中的文件卡，即可在右侧只读查看文本、Markdown 或程序源码。也可以输入工作区内的相对路径。右上角「网页」按钮可在同一面板里打开内嵌网页标签页。</p>' +
      '<form data-form="preview-open" class="preview-path-form"><label for="preview-path-input">工作区路径</label><div class="preview-path-row"><input id="preview-path-input" class="input" type="text" autocomplete="off" placeholder="例如 reports/summary.md" value="' + esc(state.preview.input || '') + '"><button class="btn primary sm" type="submit">打开</button></div></form>' +
      '<div class="preview-empty-hint">当前工作区：' + esc(ws ? ws.name : (wid || '未选择')) + ' · 只读 · 不经过模型</div></div>';
  }
  if (t.loading) return '<div class="preview-state"><span class="preview-spinner" aria-hidden="true"></span><strong>正在读取…</strong><span class="preview-state-sub">' + esc(t.path) + '</span></div>';
  if (t.error) return '<div class="preview-error" role="alert"><span class="preview-error-icon">' + ico('alert') + '</span><strong>无法预览这个文件</strong><p>' + esc(t.error) + '</p><button type="button" class="btn sm" data-action="preview-reload">' + ico('refresh') + '重试</button></div>';
  const d = t.data; if (!d) return '';
  if (d.kind === 'image') return '<div class="preview-image-wrap"><img class="preview-image" loading="lazy" src="' + esc(d.url) + '" alt="' + esc(previewBaseName(t.path)) + '"><div class="preview-image-note">图片只读预览 · 不进入模型上下文</div></div>';
  const lang = previewLangOf(t.path);
  if (d.kind === 'md' && t.viewMode !== 'source') {
    return '<article class="preview-md msg-body md" id="preview-content">' + markdown(d.lines.map(function (l) { return l.text; }).join('\n')) + '</article>' +
      (d.lines.some(function (l) { return String(l.text || '').length >= 2000; }) ? '<div class="preview-truncnote">读取接口会把单行超过 2,000 字符的内容截断。</div>' : '') +
      (d.nextStart ? '<div class="preview-more"><span>已加载至第 ' + (d.lines[d.lines.length - 1]?.n || 0) + ' 行 / 共 ' + d.total + ' 行</span><button type="button" class="btn sm" data-action="preview-load-more"' + (t.loadingMore ? ' disabled' : '') + '>' + (t.loadingMore ? '读取中…' : '继续读取 500 行') + '</button></div>' : '') +
      (t.loadMoreError ? '<div class="preview-load-error" role="alert">继续读取失败：' + esc(t.loadMoreError) + '</div>' : '');
  }
  let h = '<div class="preview-source" id="preview-content" role="region" aria-label="只读源码">';
  h += d.lines.map(function (l) { return '<div class="preview-line"><span class="preview-ln" aria-hidden="true">' + l.n + '</span><code class="preview-src">' + (l.text ? previewHighlightLine(l.text, lang) : ' ') + '</code></div>'; }).join('');
  if (d.lines.some(function (l) { return String(l.text || '').length >= 2000; })) h += '<div class="preview-truncnote">读取接口会把单行超过 2,000 字符的内容截断。</div>';
  if (t.loadMoreError) h += '<div class="preview-load-error" role="alert">继续读取失败：' + esc(t.loadMoreError) + '</div>';
  if (d.nextStart) h += '<div class="preview-more"><span>已加载至第 ' + (d.lines[d.lines.length - 1]?.n || 0) + ' 行 / 共 ' + d.total + ' 行</span><button type="button" class="btn sm" data-action="preview-load-more"' + (t.loadingMore ? ' disabled' : '') + '>' + (t.loadingMore ? '读取中…' : '继续读取 500 行') + '</button></div>';
  else if (d.lines.length) h += '<div class="preview-end">已到文件末尾 · 共 ' + d.total + ' 行</div>';
  h += '</div>';
  return h;
}
function previewSidebarHtml() {
  const pv = state.preview; if (!pv.open) return '';
  const tab = previewActiveTab(); const isWeb = !!(tab && tab.type === 'web');
  const path = tab && tab.type === 'file' ? (tab.path || '') : ''; const base = previewBaseName(path); const d = tab && tab.type === 'file' ? tab.data : null;
  const icon = tab ? previewTabIcon(tab) : 'panel';
  let actions = '';
  if (tab && tab.type === 'file' && path) actions += '<button type="button" class="btn sm subtle" data-action="preview-reload" title="重新读取文件" aria-label="重新读取文件">' + ico('refresh') + '</button><button type="button" class="btn sm subtle" data-action="preview-open-external" title="用默认应用打开这个文件">' + ico('folder') + '<span class="preview-label">外部打开</span></button>';
  if (isWeb) actions += '<button type="button" class="btn sm subtle" data-action="web-open-external" title="在系统浏览器中打开当前网页">' + ico('globe') + '<span class="preview-label">外部打开</span></button>';
  actions += '<button type="button" class="btn sm subtle" data-action="close-preview" title="关闭预览面板 (Esc)" aria-label="关闭预览面板">' + ico('x') + '</button>';
  const tabsHtml = pv.tabs.map(function (t) {
    const active = !!tab && t.id === tab.id;
    return '<div class="preview-tab' + (active ? ' active' : '') + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" tabindex="0" data-action="preview-tab-select" data-tab-id="' + esc(t.id) + '" title="' + esc(previewTabTip(t)) + '">' +
      '<span class="preview-tab-icon">' + ico(previewTabIcon(t)) + '</span><span class="preview-tab-name">' + esc(previewTabLabel(t)) + '</span>' +
      '<button type="button" class="preview-tab-x" data-action="preview-tab-close" data-tab-id="' + esc(t.id) + '" aria-label="关闭标签页" title="关闭标签页">' + ico('x') + '</button></div>';
  }).join('');
  let out = '<aside class="preview-sidebar' + (isWeb ? ' is-web' : '') + '" aria-label="预览面板">' +
    '<div class="preview-resizer" data-preview-resizer role="separator" aria-orientation="vertical" aria-label="拖动调整预览宽度" title="拖动调整预览宽度"></div>' +
    '<div class="preview-head"><div class="preview-heading"><span class="preview-eyebrow">PREVIEW</span><strong class="preview-title">' + (isWeb ? '内嵌网页' : '文件 / 网页') + '</strong></div><div class="preview-actions">' + actions + '</div></div>' +
    '<div class="preview-tabs" role="tablist" aria-label="预览标签页">' + (tabsHtml || '<span class="preview-tab-empty">暂无标签页</span>') + '<button type="button" class="preview-tab-add" data-action="open-web-tab" title="新建网页标签页" aria-label="新建网页标签页">' + ico('plus') + '<span>网页</span></button></div>';
  if (isWeb) { out += webTabBodyHtml(); out += '<div class="preview-footnote">内嵌沙箱视图 · 仅 http / https · 不读取本地文件 · 与主界面隔离</div>'; return out + '</aside>'; }
  if (path) out += '<div class="preview-filebar"><span class="preview-fileicon">' + ico(icon) + '</span><div class="preview-filetext"><span class="preview-filename">' + esc(base) + '</span><span class="preview-filepath">' + esc(path) + '</span></div></div>';
  if (d && tab) {
    const stat = d.kind === 'image' ? '只读图片' : '共 ' + d.total + ' 行' + (d.sizeLabel ? ' · ' + d.sizeLabel : '') + ' · 已加载 ' + d.lines.length + ' 行';
    let right = '';
    if (d.kind === 'md') right += '<div class="preview-seg" role="group" aria-label="Markdown 显示方式"><button type="button" class="preview-seg-btn' + (tab.viewMode !== 'source' ? ' active' : '') + '" data-action="preview-view-mode" data-preview-mode="rendered" aria-pressed="' + (tab.viewMode !== 'source' ? 'true' : 'false') + '">渲染</button><button type="button" class="preview-seg-btn' + (tab.viewMode === 'source' ? ' active' : '') + '" data-action="preview-view-mode" data-preview-mode="source" aria-pressed="' + (tab.viewMode === 'source' ? 'true' : 'false') + '">源码</button></div>';
    right += '<span class="preview-stat">' + esc(stat) + '</span>';
    out += '<div class="preview-tools"><div class="preview-badges"><span class="chip accent">' + esc(previewKindLabel(d.kind, tab.path)) + '</span><span class="chip">只读</span></div><div class="preview-tool-right">' + right + '</div></div>';
  }
  out += '<div class="preview-scroll" id="preview-scroll">' + previewBodyHtml(tab && tab.type === 'file' ? tab : null) + '</div><div class="preview-footnote">只读预览 · 不会自动进入模型上下文</div></aside>';
  return out;
}
function openWebTab(url) {
  const pv = state.preview;
  let tab = pv.tabs.find(function (t) { return t.type === 'web'; });
  if (!tab) { tab = { id: 'web', type: 'web' }; pv.tabs.push(tab); }
  pv.open = true; pv.activeId = tab.id; state.calcWin.picker = false;
  renderApp();
  if (url) webNavigateTo(url); else { syncWebBrowserView(); if (!webBridgeApi()) syncWebBrowserView(); }
}
function closePreviewTab(id) {
  const pv = state.preview; const idx = pv.tabs.findIndex(function (t) { return t.id === id; }); if (idx < 0) return;
  pv.tabs.splice(idx, 1);
  if (pv.activeId === id) { const next = pv.tabs[idx] || pv.tabs[idx - 1] || null; pv.activeId = next ? next.id : ''; }
  if (!pv.tabs.length) { pv.open = false; pv.activeId = ''; }
  renderApp();
}
async function openPreviewFile(relPath, opts = {}) {
  const p = String(relPath || '').trim(); if (!p) return;
  const wid = String(opts.workspaceId || previewTargetWorkspaceId()).trim();
  if (!wid) { toast('没有可用工作区，无法预览。', 'error'); return; }
  if (state.commandMenu.open) closeComposerMenu(true);
  const pv = state.preview; const kind = artifactKind(p);
  let tab = pv.tabs.find(function (t) { return t.type === 'file' && t.path === p && t.workspaceId === wid; });
  if (!tab) {
    previewTabCounter += 1;
    tab = { id: 't' + previewTabCounter, type: 'file', path: p, workspaceId: wid, kind: kind, data: null, loading: true, error: null, loadingMore: false, loadMoreError: null, seq: 0, viewMode: kind === 'md' ? 'rendered' : 'source', resetScroll: true };
    pv.tabs.push(tab);
  } else {
    tab.loading = true; tab.error = null; tab.loadingMore = false; tab.loadMoreError = null; tab.resetScroll = true;
    if (kind === 'md' && tab.viewMode !== 'source') tab.viewMode = 'rendered';
  }
  previewLoadSeq += 1; const seq = previewLoadSeq; tab.seq = seq; tab.kind = kind;
  pv.open = true; pv.activeId = tab.id; pv.input = p; pv.resetScroll = true; pv.scrollTop = 0;
  state.calcWin.picker = false; renderApp();
  try {
    if (kind === 'image') {
      const url = '/api/workspaces/' + encodeURIComponent(wid) + '/raw?path=' + encodeURIComponent(p); const res = await fetch(url);
      if (!res.ok) { let msg = '图片读取失败（HTTP ' + res.status + '）'; try { const err = await res.json(); if (err && err.error) msg = err.error; } catch (e) {} throw new Error(msg); }
      if (tab.seq !== seq) return; tab.loading = false; tab.data = { kind: 'image', url: url, path: p };
    } else {
      const r = await api('/api/workspaces/' + encodeURIComponent(wid) + '/file?path=' + encodeURIComponent(p) + '&startLine=1&maxLines=500');
      if (tab.seq !== seq) return; const parsed = previewParseReadFile(r.text || '');
      if (!parsed.lines.length && parsed.total > 0) throw new Error('读取结果无法解析');
      tab.loading = false; tab.data = Object.assign(parsed, { kind: kind }); tab.error = null; tab.resetScroll = true;
    }
    renderApp();
  } catch (e) { if (tab.seq !== seq) return; tab.loading = false; tab.error = e && e.message ? e.message : String(e); tab.data = null; renderApp(); }
}
async function loadMorePreview() {
  const tab = previewActiveTab(); if (!tab || tab.type !== 'file' || tab.loading || tab.loadingMore || !tab.data || !tab.data.nextStart || tab.kind === 'image') return;
  const seq = tab.seq; tab.loadingMore = true; tab.loadMoreError = null; renderApp();
  try {
    const r = await api('/api/workspaces/' + encodeURIComponent(tab.workspaceId) + '/file?path=' + encodeURIComponent(tab.path) + '&startLine=' + encodeURIComponent(tab.data.nextStart) + '&maxLines=500');
    if (tab.seq !== seq) return; const parsed = previewParseReadFile(r.text || ''); const seen = new Set(tab.data.lines.map(function (l) { return l.n; }));
    for (const l of parsed.lines) if (!seen.has(l.n)) tab.data.lines.push(l);
    tab.data.total = parsed.total || tab.data.total; tab.data.sizeLabel = parsed.sizeLabel || tab.data.sizeLabel; tab.data.nextStart = parsed.nextStart;
    tab.loadingMore = false; renderApp();
  } catch (e) { if (tab.seq !== seq) return; tab.loadingMore = false; tab.loadMoreError = e && e.message ? e.message : String(e); renderApp(); }
}


function toolCardHtml(tc, tm) {
  const tool = state.tools.find(function (t) { return t.name === tc.name; });
  const title = (tool && tool.title) || tc.name || '工具'; const risk = (tm && tm.risk) || (tool && tool.risk) || '';
  let cls = ''; let st = '等待中'; let opened = false; let iconName = 'tools';
  if (aeroTools().some(function (t) { return t.name === tc.name; })) iconName = 'calculator'; else if (tc.name === 'run_powershell') iconName = 'terminal'; else if (tc.name === 'read_file' || tc.name === 'write_file' || tc.name === 'edit_file') iconName = 'file'; else if ((tc.name || '').startsWith('github_')) iconName = 'globe'; else if ((tc.name || '').startsWith('plot_')) iconName = 'chart'; else if (tc.name === 'local_llm_consult') iconName = 'cpu';
  if (tm) {
    if (tm.ok) { st = '已完成'; }
    else if (tm.denied) { st = '已拒绝'; cls = ' denied'; opened = true; }
    else if (tm.canceled) { st = '已取消'; cls = ' denied'; opened = true; }
    else { st = '失败'; cls = ' fail'; opened = true; }
  } else if (state.runningTools[tc.id]) { st = '执行中'; cls = ' running'; } else { cls = ' wait'; }
  if (tm && tm.ok && (tc.name === 'computer_screenshot' || tc.name === 'send_image')) opened = true;
  const resultText = tm ? (typeof tm.content === 'string' ? tm.content : (tm.content == null ? '' : JSON.stringify(tm.content, null, 2))) : '';
  let body = '<div class="tool-label">调用参数</div><pre class="tool-pre">' + esc(prettyArgs(tc.arguments)) + '</pre>';
  if (tm) body += '<div class="tool-label">执行结果</div><pre class="tool-pre">' + esc(resultText || '（无返回内容）') + '</pre>';
  const imageTool = typeof tc.name === 'string' && (tc.name.indexOf('plot_') === 0 || tc.name === 'computer_screenshot' || tc.name === 'send_image');
  if (tm && tm.ok && imageTool) {
    try { const pr = JSON.parse(resultText); const wid = (state.activeSession && state.activeSession.workspaceId) || state.ws.activeId || ''; if (pr && pr.ok && typeof pr.path === 'string' && /\.(png|jpe?g)$/i.test(pr.path) && wid) body += '<div class="plot-preview"><div class="tool-label">' + (tc.name === 'computer_screenshot' ? '屏幕截图' : tc.name === 'send_image' ? '图片' : '本地图表预览') + '</div><img loading="lazy" alt="' + esc(pr.title || pr.caption || '图片') + '" src="/api/workspaces/' + encodeURIComponent(wid) + '/raw?path=' + encodeURIComponent(pr.path) + '"><div class="small faint">' + esc(pr.path) + (pr.widthPx ? ' · ' + esc(pr.widthPx) + ' × ' + esc(pr.heightPx || '') : '') + '</div></div>'; } catch (ignore) {}
  }
  if (!tm) {
    if (state.runningTools[tc.id]) body += '<div class="tool-label">执行结果</div><div class="muted small">正在执行…</div>';
    else body += '<div class="tool-label">执行结果</div><div class="muted small">等待执行…</div>';
  }
  return '<details class="tool-card' + cls + '"' + (opened ? ' open' : '') + '><summary><span class="t-ico">' + ico(iconName) + '</span>' +
    '<div class="t-main"><div class="t-name">' + esc(title) + '</div><div class="t-code">' + esc(tc.name) + (risk ? ' · ' + esc(riskLabel(risk)) : '') + '</div></div>' +
    '<span class="t-status">' + st + '</span><span class="t-dur">' + esc(fmtMs(tm && tm.durationMs)) + '</span><span class="chev">▸</span></summary>' +
    '<div class="tool-body">' + body + '</div></details>';
}

function toolOrphanHtml(m) {
  const label = m.name || '工具'; return '<details class="tool-card' + (m.ok ? '' : ' fail') + '"><summary><span class="t-ico">' + ico('tools') + '</span><div class="t-main"><div class="t-name">' + esc(label) + ' · 单独的工具结果</div><div class="t-code">' + esc(m.toolCallId || '') + '</div></div><span class="t-status">' + (m.ok ? '已完成' : '失败') + '</span><span class="chev">▸</span></summary><div class="tool-body"><pre class="tool-pre">' + esc(typeof m.content === 'string' ? m.content : JSON.stringify(m.content, null, 2)) + '</pre></div></details>';
}

function attachmentRawUrl(session, a) {
  const wid = (session && session.workspaceId) || state.ws.activeId || '';
  if (!wid || !a || !a.path) return '';
  return '/api/workspaces/' + encodeURIComponent(wid) + '/raw?path=' + encodeURIComponent(a.path);
}
function attachmentSummaryLine(a) {
  const kind = a && a.kind === 'image' ? 'image' : a && a.kind === 'text' ? 'text' : 'file';
  if (kind === 'text') return '文本 · ' + (a && typeof a.text === 'string' ? a.text.length : 0) + ' 字符' + (a && a.truncated ? ' · 已截断' : '');
  return (kind === 'image' ? '图片 · ' : '文件 · ') + fmtBytes(a && a.size);
}
function sentAttachmentsHtml(session, list) {
  if (!Array.isArray(list) || !list.length) return '';
  return '<div class="msg-attachments">' + list.map(function (a) {
    const kind = a && a.kind === 'image' ? 'image' : a && a.kind === 'text' ? 'text' : 'file';
    const name = (a && a.name) || '未命名附件';
    let body = ''; let raw = '';
    if (kind === 'text') {
      if (typeof a.text === 'string' && a.text.length) body += '<pre class="msg-attachment-text">' + esc(a.text) + '</pre>';
      else body += '<div class="msg-attachment-note">未附带文本原文；已向模型提供文件名与本地路径。</div>';
      if (a.truncated) body += '<div class="msg-attachment-note">摘录已截断：仅展示并发送了前面的 ' + esc(a.text ? a.text.length : 0) + ' 个字符。</div>';
    } else if (kind === 'image') {
      raw = state.boot.settings.sandbox === true ? '' : attachmentRawUrl(session, a);
      if (raw) body += '<img class="msg-attachment-image" loading="lazy" alt="' + esc(name) + '" src="' + esc(raw) + '">';
      else body += '<div class="msg-attachment-note">当前模式不显示已发送图片预览；模型收到图片的文件名、大小与本地路径。</div>';
    } else {
      body += '<div class="msg-attachment-note">此文件未内嵌正文；已把文件名、大小与本地路径告知模型。</div>';
    }
    if (a.path && kind !== 'image') body += '<div class="msg-attachment-path">' + esc(a.path) + '</div>';
    const icon = ico(kind === 'image' ? 'image' : kind === 'text' ? 'file' : 'package');
    return '<details class="msg-attachment"' + (kind === 'image' && raw ? ' open' : '') + '><summary><span class="ma-icon">' + icon + '</span><span class="ma-main"><span class="ma-name">' + esc(name) + '</span><span class="ma-meta">' + esc(attachmentSummaryLine(a)) + '</span></span><span class="ma-chev">▸</span></summary><div class="ma-body">' + body + '</div></details>';
  }).join('') + '</div>';
}
function composerAttachmentsHtml() {
  const list = state.attachmentsByDraft[draftKey()] || []; const busy = !!state.attachmentBusy;
  if (!list.length && !busy) return '';
  let html = '<div class="composer-attachments" aria-label="待发送附件"><div class="attachments-head"><span class="attachments-label">' + ico('paperclip') + '附件 ' + list.length + ' / 8 · 随本条消息发送给模型</span>' + (list.length ? '<button type="button" class="att-clear" data-action="clear-attachments"' + (busy ? ' disabled' : '') + '>清空</button>' : '') + '</div><div class="attachment-chips">';
  for (const a of list) {
    const kind = a.kind === 'image' ? 'image' : a.kind === 'text' ? 'text' : 'file';
    const preview = kind === 'image' && a.previewUrl ? '<img class="att-chip-thumb" src="' + esc(a.previewUrl) + '" alt="">' : '<span class="att-chip-icon">' + ico(kind === 'image' ? 'image' : kind === 'text' ? 'file' : 'package') + '</span>';
    html += '<div class="attachment-chip">' + preview + '<span class="att-chip-meta"><span class="att-chip-name" title="' + esc(a.name) + '">' + esc(a.name) + '</span><span class="att-chip-sub">' + esc(attachmentSummaryLine(a)) + '</span></span><button type="button" class="att-chip-remove" data-action="remove-attachment" data-attachment-id="' + esc(a.localId) + '" aria-label="移除 ' + esc(a.name) + '" title="移除附件"' + (busy ? ' disabled' : '') + '>' + ico('x') + '</button></div>';
  }
  if (busy) html += '<div class="attachments-busy">正在读取附件…</div>';
  return html + '</div></div>';
}

const messageMarkdownCache = new Map();
const MESSAGE_MARKDOWN_CACHE_LIMIT = 800;
function cachedMessageMarkdown(content, wid) {
  const src = content == null ? '' : String(content);
  const key = String(wid || '') + '\u0001' + src;
  const hit = messageMarkdownCache.get(key); if (hit !== undefined) return hit;
  const html = markdown(src, wid);
  if (messageMarkdownCache.size >= MESSAGE_MARKDOWN_CACHE_LIMIT) messageMarkdownCache.delete(messageMarkdownCache.keys().next().value);
  messageMarkdownCache.set(key, html); return html;
}
const MESSAGE_WINDOW_SIZE = 120;
function messageWindowFor(session) {
  const list = (session && session.messages) || []; const n = list.length;
  const sid = (session && session.id) || state.activeSessionId || '';
  let mw = state.messageWindow;
  if (!mw || mw.sessionId !== sid) { mw = state.messageWindow = { sessionId: sid, start: null, end: null, tail: true, total: n }; }
  if (mw.tail === undefined) mw.tail = true;
  // A bounded history window is discarded as soon as new messages exist (for example after sendMessage).
  // Staying on the live tail makes new output visible without an explicit reload.
  if (mw.tail === false && Number.isFinite(mw.total) && n > mw.total) { mw.start = null; mw.end = null; mw.tail = true; state.forceScroll = true; }
  if (mw.tail !== false) mw.total = n;
  // Do not cache start=0 while a session is still loading an empty placeholder.
  if (!n) { mw.start = null; mw.end = 0; mw.total = 0; if (mw.tail !== false) mw.tail = true; return mw; }
  if (mw.tail !== false) mw.end = n;
  else if (!Number.isFinite(mw.end) || mw.end > n) mw.end = n;
  if (mw.start == null || !Number.isFinite(mw.start) || mw.start < 0 || mw.start >= mw.end) {
    let start = Math.max(0, mw.end - MESSAGE_WINDOW_SIZE);
    if (mw.tail !== false) {
      // Include the latest user prompt even when its turn has many tool / assistant messages.
      let lastUser = -1; for (let i = n - 1; i >= 0; i--) if (list[i] && list[i].role === 'user') { lastUser = i; break; }
      if (lastUser >= 0 && lastUser < start && start - lastUser <= MESSAGE_WINDOW_SIZE) start = lastUser;
    }
    mw.start = start;
  }
  if (!Number.isFinite(mw.end) || mw.end > n) mw.end = n;
  return mw;
}
function messageIndexForTurn(session, turnIndex) {
  const idx = Number(turnIndex); const list = (session && session.messages) || [];
  if (!Number.isInteger(idx) || idx < 0) return -1;
  let n = -1;
  for (let i = 0; i < list.length; i++) if (list[i] && list[i].role === 'user') { n++; if (n === idx) return i; }
  return -1;
}
let messagesHtmlMemo = null;
function messagesHtmlMemoKey(session) {
  const list = session.messages || [];
  const wid = (session && session.workspaceId) || (state.ws && state.ws.activeId) || '';
  const providers = (state.boot && state.boot.settings && state.boot.settings.providers) || [];
  return { list: list, wid: wid, tools: state.tools, toolsLen: state.tools.length, name: assistantName(), sandbox: state.boot.settings.sandbox === true, running: Object.keys(state.runningTools).filter(function (k) { return state.runningTools[k]; }).sort().join(','), providers: providers.map(function (p) { return (p.id || '') + ':' + (p.model || ''); }).join('|'), winStart: messageWindowFor(session).start, winEnd: messageWindowFor(session).end };
}
function messagesHtml(session) {
  const list = session.messages || []; if (!list.length) return '<div class="empty-note">这个任务还没有消息，输入一个工程问题开始。</div>';
  const wid = (session && session.workspaceId) || (state.ws && state.ws.activeId) || '';
  const mk = messagesHtmlMemoKey(session); const memo = messagesHtmlMemo;
  if (memo && memo.list === mk.list && memo.wid === mk.wid && memo.tools === mk.tools && memo.toolsLen === mk.toolsLen && memo.name === mk.name && memo.sandbox === mk.sandbox && memo.running === mk.running && memo.providers === mk.providers && memo.winStart === mk.winStart && memo.winEnd === mk.winEnd) return memo.html;
  const toolResults = new Map(); const referenced = new Set();
  for (const m of list) if (m.role === 'tool' && m.toolCallId) toolResults.set(m.toolCallId, m);
  for (const m of list) if (m.role === 'assistant' && Array.isArray(m.toolCalls)) for (const tc of m.toolCalls) referenced.add(tc.id);
  const turnTails = turnTailMap(list);
  const winStart = mk.winStart; const winEnd = mk.winEnd;
  let html = '';
  let turnNumber = 0;
  for (let t = 0; t < winStart; t++) if (list[t] && list[t].role === 'user') turnNumber++;
  if (winStart > 0) {
    const meta = winEnd < list.length
      ? '当前显示第 ' + (winStart + 1).toLocaleString('zh-CN') + '–' + winEnd.toLocaleString('zh-CN') + ' 条（共 ' + list.length.toLocaleString('zh-CN') + ' 条）；可用右侧刻度跳转，或回到最新消息。'
      : '当前已加载最近 ' + (list.length - winStart).toLocaleString('zh-CN') + ' 条原始消息，以降低长对话渲染的开销';
    html += '<div class="msg-window-gate"><button type="button" class="btn sm msg-earlier-btn" id="load-earlier-messages" data-action="load-earlier-messages">显示更早消息（还有 ' + winStart.toLocaleString('zh-CN') + ' 条）</button><span class="msg-window-meta">' + meta + '</span></div>';
  }
  for (let i = winStart; i < winEnd; i++) {
    const m = list[i];
    const fresh = !!m.id && !seenMsgIds.has(m.id); if (m.id) seenMsgIds.add(m.id);
    if (m.role === 'user') {
      html += '<article class="msg user' + (fresh ? ' msg-in' : '') + '" data-message-index="' + i + '" data-turn-index="' + (turnNumber++) + '"><div class="msg-main"><div class="msg-meta"><span class="who">你</span>' + (m.imported ? '<span class="chip" title="' + esc(m.importSessionTitle || '来自 DSH 历史') + '">DSH 历史</span>' : '') + '<span>' + esc(fmtTime(m.createdAt)) + '</span></div>' + (m.content ? '<div class="msg-body md">' + cachedMessageMarkdown(m.content, wid) + '</div>' : '') + sentAttachmentsHtml(session, m.attachments) + '</div></article>';
    } else if (m.role === 'assistant') {
      const p = (state.boot.settings.providers || []).find(function (x) { return x.id === m.providerId; });
      const modelText = m.model || (p && p.model) || ''; const u = usageText(m.usage);
      html += '<article class="msg assistant' + (fresh ? ' msg-in' : '') + '" data-message-index="' + i + '"' + (turnNumber > 0 ? ' data-turn-index="' + (turnNumber - 1) + '"' : '') + '><div class="msg-main"><div class="msg-meta"><span class="who">' + esc(assistantName()) + '</span>' + (m.imported ? '<span class="chip" title="' + esc(m.importSessionTitle || '来自 DSH 历史') + '">DSH 历史</span>' : '') + (modelText ? '<span>' + esc(modelText) + '</span>' : '') + '<span>' + esc(fmtTime(m.createdAt)) + '</span>' + (m.stopped ? '<span class="chip warn">已停止</span>' : '') + (m.finishReason === 'length' ? '<span class="chip warn">长度截断</span>' : '') + '</div>' +
        (m.reasoning ? '<details class="reasoning"><summary>思考过程</summary><div class="reasoning-body">' + esc(m.reasoning) + '</div></details>' : '') +
        (m.content ? '<div class="msg-body md">' + cachedMessageMarkdown(m.content, wid) + '</div>' : '') +
        ((!m.content && !(m.toolCalls && m.toolCalls.length) && !m.stopped) ? '<div class="muted small">（模型没有返回文本）</div>' : '') +
        (u ? '<div class="msg-usage">' + esc(u) + '</div>' : '') +
        (Array.isArray(m.toolCalls) ? m.toolCalls.map(function (tc) { return toolCardHtml(tc, toolResults.get(tc.id)); }).join('') : '') +
        '</div></article>';
    } else if (m.role === 'tool' && !referenced.has(m.toolCallId)) html += toolOrphanHtml(m);
    if (turnTails.has(i)) { html += turnTailHtml(turnTails.get(i)); html += unmarkedTurnImagesHtml(list, i, turnTails.get(i), wid); }
  }
  if (winEnd < list.length) {
    html += '<div class="msg-window-gate msg-window-later-gate"><button type="button" class="btn sm msg-earlier-btn" id="load-later-messages" data-action="load-later-messages">加载后续消息（还有 ' + (list.length - winEnd).toLocaleString('zh-CN') + ' 条）</button><button type="button" class="btn sm msg-earlier-btn" id="show-latest-messages" data-action="show-latest-messages">回到最新消息</button><span class="msg-window-meta">较早片段不会一次渲染整段长对话；右侧刻度可直接跳到其他轮次。</span></div>';
  }
  messagesHtmlMemo = Object.assign({}, mk, { html: html.indexOf(' msg-in') >= 0 ? html.replace(/ msg-in/g, '') : html });
  return html;
}


/* ───────── 0.4.20：TurnNavigator 轮次导航 ───────── */
let turnRailItemsMemo = null;
let turnRailRaf = 0, turnRailSettle = 0;
function turnRailPlainText(value, limit) {
  let s = String(value == null ? '' : value)
    .replace(/```[\w+.-]*\s*/g, ' ').replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/^\s{0,3}[-*+]\s+/gm, '')
    .replace(/[*_~>|]/g, ' ').replace(/\s+/g, ' ').trim();
  if (limit && s.length > limit * 8) s = s.slice(0, limit * 8);
  if (limit && s.length > limit) s = s.slice(0, limit - 1).trimEnd() + '…';
  return s;
}
function turnRailItems(session) {
  const list = (session && Array.isArray(session.messages)) ? session.messages : [];
  if (turnRailItemsMemo && turnRailItemsMemo.list === list) return turnRailItemsMemo.items;
  const groups = [];
  for (const m of list) {
    if (!m) continue;
    if (m.role === 'user') {
      let prompt = turnRailPlainText(m.content, 180);
      if (!prompt) { const names = Array.isArray(m.attachments) ? m.attachments.map(function (a) { return a && a.name ? String(a.name) : ''; }).filter(Boolean) : []; prompt = names.length ? ('附件：' + names.join('、')) : '（无文字消息）'; }
      groups.push({ prompt: prompt || '（无文字消息）', responses: [], responseLen: 0 });
    } else if (m.role === 'assistant' && groups.length && m.content) {
      const g = groups[groups.length - 1]; if (g.responseLen < 360) { const text = turnRailPlainText(m.content, 360); if (text) { g.responses.push(text); g.responseLen += text.length + 1; } }
    }
  }
  const items = groups.map(function (g, i) { return { index: i, num: i + 1, prompt: g.prompt, response: turnRailPlainText(g.responses.join(' '), 360) || '（暂无文字回复）' }; });
  turnRailItemsMemo = { list: list, items: items }; return items;
}
function turnRailHtml(session) {
  const items = turnRailItems(session); if (items.length < 2) return '';
  const busy = !!(session && session.busy);
  const marks = items.map(function (it, i) {
    const isBusy = busy && i === items.length - 1;
    return '<button type="button" class="turn-rail-mark' + (isBusy ? ' is-busy' : '') + '" data-turn-index="' + it.index + '" data-turn-num="' + it.num + '" data-turn-total="' + items.length + '" data-turn-prompt="' + esc(it.prompt) + '" data-turn-response="' + esc(it.response) + '" aria-label="跳转到第 ' + it.num + ' 轮：' + esc(it.prompt.slice(0, 70)) + '"' + (isBusy ? ' aria-busy="true"' : '') + ' tabindex="-1"><span class="turn-rail-tick" aria-hidden="true"></span></button>';
  }).join('');
  return '<aside class="turn-rail" id="turn-rail" aria-label="轮次导航"><div class="turn-rail-scroller" role="group" aria-label="会话轮次">' + marks + '</div><div class="turn-rail-preview" id="turn-rail-preview" aria-hidden="true" hidden><div class="turn-rail-preview-kicker"></div><div class="turn-rail-preview-prompt"></div><div class="turn-rail-preview-response"></div></div></aside>';
}
function turnRailHidePreview() {
  const preview = document.getElementById('turn-rail-preview'); if (preview) { preview.hidden = true; preview.style.top = ''; }
  document.querySelectorAll('.turn-rail-mark.is-preview').forEach(function (m) { m.classList.remove('is-preview'); });
}
function turnRailShowPreview(mark) {
  const rail = mark.closest('.turn-rail'); const preview = rail && document.getElementById('turn-rail-preview'); if (!preview) return;
  preview.querySelector('.turn-rail-preview-kicker').textContent = '第 ' + (mark.getAttribute('data-turn-num') || '?') + ' / ' + (mark.getAttribute('data-turn-total') || '?') + ' 轮';
  preview.querySelector('.turn-rail-preview-prompt').textContent = mark.getAttribute('data-turn-prompt') || '';
  preview.querySelector('.turn-rail-preview-response').textContent = mark.getAttribute('data-turn-response') || '';
  rail.querySelectorAll('.turn-rail-mark.is-preview').forEach(function (m) { m.classList.remove('is-preview'); });
  mark.classList.add('is-preview'); preview.hidden = false;
  const rr = rail.getBoundingClientRect(); const mr = mark.getBoundingClientRect(); const ph = preview.offsetHeight;
  const center = mr.top + mr.height / 2 - rr.top;
  const top = Math.max(ph / 2 + 6, Math.min(rr.height - ph / 2 - 6, center));
  preview.style.top = top + 'px';
}
function updateTurnRailActive() {
  const rail = document.getElementById('turn-rail'); const sc = document.getElementById('chat-scroll'); if (!rail || !sc) return;
  const marks = Array.from(rail.querySelectorAll('.turn-rail-mark')); if (!marks.length) return;
  const anchors = Array.from(sc.querySelectorAll('.msg[data-turn-index]'));
  let activeIdx = '';
  if (anchors.length) {
    const sr = sc.getBoundingClientRect(); const line = sr.top + Math.min(160, sc.clientHeight * 0.33);
    let active = anchors[0];
    for (const a of anchors) { if (a.getBoundingClientRect().top <= line) active = a; else break; }
    if (sc.scrollHeight - sc.scrollTop - sc.clientHeight < 4) active = anchors[anchors.length - 1];
    activeIdx = String(active.getAttribute('data-turn-index') || '0');
  } else {
    const list = (state.activeSession && state.activeSession.messages) || []; const start = messageWindowFor(state.activeSession || {}).start;
    let before = 0; for (let i = 0; i < start; i++) if (list[i] && list[i].role === 'user') before++;
    activeIdx = String(Math.max(0, before - 1));
  }
  let currentMark = null;
  for (const m of marks) { const on = m.getAttribute('data-turn-index') === activeIdx; m.setAttribute('aria-current', on ? 'true' : 'false'); m.tabIndex = on ? 0 : -1; if (on) currentMark = m; }
  if (currentMark) { const scr = rail.querySelector('.turn-rail-scroller'); if (scr) { const br = scr.getBoundingClientRect(); const mr = currentMark.getBoundingClientRect(); if (mr.top < br.top + 24) scr.scrollTop -= (br.top + 24 - mr.top); else if (mr.bottom > br.bottom - 24) scr.scrollTop += (mr.bottom - (br.bottom - 24)); } }
}
function scheduleTurnRailActive() { if (!turnRailRaf) turnRailRaf = requestAnimationFrame(function () { turnRailRaf = 0; updateTurnRailActive(); }); clearTimeout(turnRailSettle); turnRailSettle = setTimeout(function () { turnRailSettle = 0; updateTurnRailActive(); }, 180); }
function jumpToTurn(index) {
  const idx = String(Number(index)); if (!/^\d+$/.test(idx)) return;
  const sess = state.activeSession; if (!sess) return;
  const raw = messageIndexForTurn(sess, Number(idx)); if (raw < 0) return;
  const mw = messageWindowFor(sess);
  if (raw < mw.start || raw >= mw.end) {
    // Jump with a bounded window around the target instead of expanding the whole history to the bottom.
    if (sess.messages.length - raw <= MESSAGE_WINDOW_SIZE * 1.5) { mw.tail = true; mw.start = null; mw.end = null; }
    else { mw.start = Math.max(0, raw - 24); mw.end = Math.min(sess.messages.length, mw.start + MESSAGE_WINDOW_SIZE); mw.tail = mw.end >= sess.messages.length; mw.total = sess.messages.length; }
    renderApp();
  }
  const sc = document.getElementById('chat-scroll'); if (!sc) return;
  const anchor = sc.querySelector('.msg.user[data-turn-index="' + idx + '"]'); if (!anchor) return;
  // .msg 用了 content-visibility:auto，未渲染消息位置是估计值；跳转前临时关闭，量到真实位置
  const inner = sc.querySelector('.chat-inner'); if (inner) inner.classList.add('cv-off');
  const top = anchor.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 16;
  if (inner) setTimeout(function () { if (inner.isConnected) inner.classList.remove('cv-off'); }, 900);
  const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  sc.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
  turnRailHidePreview();
  anchor.classList.remove('turn-jump-flash'); void anchor.offsetWidth; anchor.classList.add('turn-jump-flash');
  setTimeout(function () { if (anchor.isConnected) anchor.classList.remove('turn-jump-flash'); }, 1300);
  const mark = document.querySelector('#turn-rail .turn-rail-mark[data-turn-index="' + idx + '"]'); if (mark) { document.querySelectorAll('.turn-rail-mark').forEach(function (m) { const on = m === mark; m.setAttribute('aria-current', on ? 'true' : 'false'); m.tabIndex = on ? 0 : -1; }); }
}

/* 流式回答增量渲染：已闭合的顶层块只渲染一次，每个节流周期只重算尾部一块 */
function liveMdCut(src) {
  let i = 0, fence = false, cut = 0; const n = src.length;
  while (i < n) {
    const nl = src.indexOf('\n', i); if (nl < 0) break;
    const line = src.slice(i, nl).trim();
    if (line.startsWith('```')) fence = !fence;
    const next = nl + 1;
    if (!fence && line === '' && next < n) cut = next;
    i = next;
  }
  return cut;
}
function liveMdHtml(st, wid) {
  const src = st.content || ''; if (!src) return '';
  const c = st._mdCache;
  if (c && src.length >= c.prefix && src.startsWith(c.prefixSrc)) {
    const tail = src.slice(c.prefix);
    if (tail.length <= 6000) return c.html + '\n' + markdown(tail, wid);
  }
  const cut = liveMdCut(src);
  const html = markdown(src, wid);
  st._mdCache = (cut > 0 && src.length - cut <= 6000) ? { prefix: cut, prefixSrc: src.slice(0, cut), html: markdown(src.slice(0, cut), wid) } : null;
  return html;
}
function liveAssistantHtml() {
  const st = state.stream; if (!st) return '';
  const sess = state.activeSession; if (sess && (sess.messages || []).some(function (m) { return m.id === st.messageId; })) return '';
  const p = activeProvider(sess || {}); const hasText = !!(st.content || st.reasoning);
  const fresh = !!st.messageId && !seenMsgIds.has(st.messageId); if (st.messageId) seenMsgIds.add(st.messageId);
  return '<article class="msg assistant' + (fresh ? ' msg-in' : '') + '" data-live-assistant data-message-id="' + esc(st.messageId || '') + '"><div class="msg-main"><div class="msg-meta"><span class="who">' + esc(assistantName()) + '</span><span>' + esc(p.model || '') + '</span><span>生成中…</span></div>' +
    '<div class="live-thinking"' + (hasText ? ' hidden' : '') + '><div class="live-indicator"><span class="live-orb"></span><span>模型正在思考…</span></div></div>' +
    '<details class="reasoning live-reasoning"' + (st.reasoning ? '' : ' hidden') + '><summary>思考过程</summary><div class="reasoning-body">' + esc(st.reasoning || '') + '</div></details>' +
    '<div class="msg-body md live-md">' + (st.content ? liveMdHtml(st, (sess && sess.workspaceId) || (state.ws && state.ws.activeId) || '') + '<span class="stream-cursor"></span>' : '') + '</div></div></article>';
}
function updateStreamUI() {
  const st = state.stream; if (!st) return; const host = document.querySelector('[data-live-assistant]'); if (!host) return;
  const liveSess = state.activeSession || {};
  const md = host.querySelector('.live-md'); if (md) md.innerHTML = st.content ? liveMdHtml(st, liveSess.workspaceId || (state.ws && state.ws.activeId) || '') + '<span class="stream-cursor"></span>' : '';
  const reas = host.querySelector('.live-reasoning'); if (reas) { reas.hidden = !st.reasoning; const b = reas.querySelector('.reasoning-body'); if (b) b.textContent = st.reasoning || ''; }
  const think = host.querySelector('.live-thinking'); if (think) think.hidden = !!(st.content || st.reasoning);
  const sc = document.querySelector('.chat-scroll'); if (sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 140) sc.scrollTop = sc.scrollHeight;
}

function approvalHtml(pending) {
  if (!pending || !pending.items || !pending.items.length) return '';
  const sending = !!state.approvalSending;
  const items = pending.items.map(function (it) {
    return '<div class="approval-item"><label><input type="checkbox" data-approval-tool="' + esc(it.toolCallId) + '"' + (sending ? ' disabled' : '') + ' checked>' +
      '<div><div class="a-name">' + esc(it.title || it.name) + ' <span class="chip warn">' + esc(riskLabel(it.risk)) + '</span></div><div class="a-desc">' + esc(it.description || '') + '</div><pre>' + esc(prettyArgs(it.arguments)) + '</pre></div></label></div>';
  }).join('');
  return '<section class="approval-panel" aria-label="工具调用审批"><div class="approval-head">' + ico('shield') + '<span>需要你的批准 · ' + pending.items.length + ' 个工具调用</span><span class="sub">未选中的调用将被拒绝</span></div>' + items +
    '<div class="approval-actions"><button type="button" class="btn sm" data-action="deny-all"' + (sending ? ' disabled' : '') + '>全部拒绝</button><button type="button" class="btn sm primary" data-action="approve-selected"' + (sending ? ' disabled' : '') + '>' + ico('check') + (sending ? '提交中…' : '批准所选并继续') + '</button></div></section>';
}

function questionDraftFor(q) {
  const key = q && q.id ? q.id : '';
  if (!state.questionDraft || state.questionDraft.key !== key) state.questionDraft = { key: key, selected: [], custom: '', sending: false, error: null };
  return state.questionDraft;
}
function questionHtml(q) {
  if (!q || !q.id) return '';
  const d = questionDraftFor(q);
  const opts = Array.isArray(q.options) ? q.options : [];
  const multi = !!q.allowMultiple;
  const sending = !!d.sending; const dis = sending ? ' disabled' : '';
  const sel = d.selected || [];
  const optionRows = opts.map(function (o, i) {
    const on = sel.indexOf(o) >= 0;
    return '<button type="button" class="question-opt' + (on ? ' selected' : '') + '" role="' + (multi ? 'checkbox' : 'radio') + '" aria-checked="' + (on ? 'true' : 'false') + '" data-action="question-toggle-option" data-option-index="' + i + '"' + dis + '><span class="q-check" aria-hidden="true">' + (on ? ico('check') : '') + '</span><span class="q-opt-text">' + esc(o) + '</span></button>';
  }).join('');
  return '<section class="question-panel" aria-label="Agent 提问"><div class="question-head">' + ico('chat') + '<span>需要你的回答</span><span class="sub">' + (multi ? '可多选 · 也可以在「其他」中自行填写' : '选择一项，或在「其他」中自行填写') + '</span></div>' +
    (q.context ? '<div class="question-context">' + esc(q.context) + '</div>' : '') +
    '<div class="question-text">' + esc(q.question) + '</div>' +
    '<div class="question-opts">' + optionRows +
    '<div class="question-other"><div class="q-other-head"><span class="q-check" aria-hidden="true">' + (String(d.custom || '').trim() ? ico('pencil') : '') + '</span><label class="q-other-label" for="question-custom-input">其他（自行填写）</label></div>' +
    '<textarea id="question-custom-input" class="input question-custom" rows="2" maxlength="2000" placeholder="如果上面的选项都不合适，可以在这里写下你的看法或补充条件…"' + dis + '>' + esc(d.custom || '') + '</textarea></div></div>' +
    (d.error ? '<div class="question-error" role="alert">' + ico('alert') + '<span>' + esc(d.error) + '</span></div>' : '') +
    '<div class="question-actions"><button type="button" class="btn sm subtle" data-action="question-skip"' + dis + ' title="不回答，让模型按自己的判断继续">跳过</button><button type="button" class="btn sm primary" data-action="question-submit"' + dis + '>' + ico('check') + (sending ? '提交中…' : '提交回答') + '</button></div></section>';
}
function questionToggleOption(index) {
  const s = state.activeSession; const q = s && s.pendingQuestion; if (!q) return;
  const d = questionDraftFor(q); if (d.sending) return;
  const opts = Array.isArray(q.options) ? q.options : []; const val = opts[Number(index)]; if (val == null) return;
  if (q.allowMultiple) { const i = d.selected.indexOf(val); if (i >= 0) d.selected.splice(i, 1); else d.selected.push(val); }
  else { d.selected = (d.selected.length === 1 && d.selected[0] === val) ? [] : [val]; }
  d.error = null; renderApp();
}
async function submitQuestion(skipped) {
  const s = state.activeSession; const q = s && s.pendingQuestion; if (!s || !q) return;
  const d = questionDraftFor(q); if (d.sending) return;
  const custom = String(d.custom || '').trim();
  const selected = Array.isArray(d.selected) ? d.selected.slice() : [];
  if (!skipped && !selected.length && !custom) { d.error = '请选择一个选项，或在「其他」中填写你的看法；也可以直接点「跳过」。'; renderApp(); const el = document.getElementById('question-custom-input'); if (el) el.focus(); return; }
  d.sending = true; d.error = null; renderApp();
  try {
    const r = await api('/api/sessions/' + encodeURIComponent(s.id) + '/question', { method: 'POST', body: { questionId: q.id, selected: skipped ? [] : selected, custom: skipped ? '' : custom, skipped: !!skipped } });
    state.questionDraft = { key: '', selected: [], custom: '', sending: false, error: null };
    if (r && r.session) applySession(r.session);
    state.forceScroll = true; renderApp();
  } catch (e) { d.sending = false; d.error = e && e.message ? e.message : '提交回答失败'; renderApp(); }
}

function composerHtml(session) {
  const busy = !!(session && session.busy); const locked = !!(session && (session.pendingApproval || session.pendingQuestion)); const draft = state.drafts[draftKey()] || '';
let ph = '描述任务，或贴入数据、约束和期望输出…（输入 / 快捷指令，或拖入文件、粘贴图片）'; if (session && session.pendingApproval) ph = '请先处理上方的工具调用审批…'; else if (session && session.pendingQuestion) ph = '请先回答上方的提问，或点「跳过」…'; else if (busy) ph = '模型正在执行本轮任务，可先写下一条需求…';
const right = busy ? '<button type="button" class="stop-btn" data-action="stop-generation">' + ico('stop') + '停止</button>'
    : '<button type="button" class="send-btn" data-action="send-message"' + ((locked || state.sending || state.attachmentBusy) ? ' disabled' : '') + '>' + ico('send') + (state.sending ? '提交中…' : '发送') + '</button>';
  return '<div class="composer-wrap">' + composerCommandMenuHtml() + '<div class="composer-box' + (busy ? ' thinking' : '') + '">' + composerAttachmentsHtml() + '<input type="file" id="attachment-input" multiple hidden aria-hidden="true" tabindex="-1"><textarea id="composer-input" rows="1" placeholder="' + esc(ph) + '" aria-label="输入任务（输入斜杠打开快捷指令）" autocomplete="off" aria-expanded="' + (state.commandMenu.open ? 'true' : 'false') + '" aria-controls="composer-command-list"' + (locked ? ' disabled' : '') + '>' + esc(draft) + '</textarea>' +
    '<div class="composer-bar">' + composerQuickbarHtml(session) + '<span class="composer-tip"><button type="button" class="composer-attach-btn" data-action="pick-attachments" aria-label="添加附件" title="添加附件（也可拖入文件，或 Ctrl+V 粘贴图片）"' + (state.attachmentBusy ? ' disabled' : '') + '>' + ico('paperclip') + '</button><span class="composer-tip-keys"><kbd>Enter</kbd> 发送 · <kbd>/</kbd> 快捷指令</span></span><div class="composer-send">' + right + '</div></div></div></div>';
}

const ATTACHMENT_TEXT_EXT = /\.(txt|md|markdown|json|jsonl|csv|tsv|ya?ml|toml|ini|cfg|conf|log|c|h|cc|cpp|cxx|hpp|hh|cs|java|kt|kts|py|rb|go|rs|swift|m|mm|js|mjs|cjs|ts|tsx|jsx|css|scss|sass|less|html?|xhtml|xml|svg|tex|bib|sh|bash|zsh|ps1|psm1|bat|cmd|sql|graphql|gql|vue|svelte|cmake|gradle|properties|env|gitignore|gitattributes|editorconfig|lock|ipynb)$/i;
const ATTACHMENT_TEXT_MIME = /^(text\/|application\/(json|xml|javascript|x-javascript|x-yaml|yaml|toml|x-toml|x-sh|x-shellscript|x-httpd-php|x-python|sql|x-ndjson|graphql))/i;
const ATTACHMENT_TEXT_NAMES = /^(readme|license|licence|makefile|dockerfile|procfile|gemfile|rakefile|cmakelists)(\.|$)/i;
function attachmentKindFor(file) {
  const name = String((file && file.name) || ''); const mime = String((file && file.type) || '').toLowerCase();
  if (/\.(png|jpe?g)$/i.test(name) || /^image\/(png|jpeg|jpg)$/.test(mime)) return 'image';
  if (ATTACHMENT_TEXT_EXT.test(name) || ATTACHMENT_TEXT_NAMES.test(name) || ATTACHMENT_TEXT_MIME.test(mime)) return 'text';
  return 'file';
}
function filePreviewDataUrl(file) {
  return new Promise(function (resolve) {
    try { const fr = new FileReader(); fr.onload = function () { resolve(typeof fr.result === 'string' ? fr.result : ''); }; fr.onerror = function () { resolve(''); }; fr.readAsDataURL(file); } catch (e) { resolve(''); }
  });
}
async function addAttachmentFiles(fileList) {
  const files = Array.from(fileList || []).filter(Boolean); if (!files.length) return;
  if (state.view !== 'chat') { toast('请先回到对话视图再添加附件'); return; }
  if (state.attachmentBusy) { toast('附件正在读取中，请稍候…'); return; }
  const key = draftKey(); const existing = state.attachmentsByDraft[key] || [];
  const room = Math.max(0, 8 - existing.length); if (!room) { toast('每条消息最多添加 8 个附件'); return; }
  const picked = files.slice(0, room); if (files.length > room) toast('每条消息最多 8 个附件，已忽略多出的 ' + (files.length - room) + ' 个文件');
  state.attachmentBusy = true; renderApp();
  const added = [];
  try {
    let textBudget = Math.max(0, 80000 - existing.reduce(function (n, a) { return n + (a && a.kind === 'text' && typeof a.text === 'string' ? a.text.length : 0); }, 0));
    for (const file of picked) {
      const rawName = String(file.name || '未命名附件').split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 240) || '未命名附件';
      let mime = String(file.type || '').slice(0, 160); let kind = attachmentKindFor(file); let text = ''; let truncated = false; let previewUrl = '';
      if (kind === 'text') {
        let raw = ''; try { raw = await file.slice(0, 100000).text(); } catch (e) { raw = ''; }
        if (raw.indexOf('\u0000') !== -1) kind = 'file';
        else { const take = Math.min(20000, textBudget); text = raw.slice(0, take); truncated = file.size > 100000 || raw.length > text.length || !take; textBudget = Math.max(0, textBudget - text.length); }
      } else if (kind === 'image' && file.size <= 6 * 1024 * 1024) { previewUrl = await filePreviewDataUrl(file); }
      let filePath = ''; try { if (window.aeroDesktop && typeof window.aeroDesktop.getPathForFile === 'function') filePath = window.aeroDesktop.getPathForFile(file) || ''; } catch (e) {}
      if (!filePath && typeof file.path === 'string') filePath = file.path;
      filePath = String(filePath || '').replace(/\u0000/g, '').slice(0, 4096);
      // 剪贴板里的图片没有磁盘路径：先把 data URL 交给本地服务落盘，之后发送、预览与重试共用同一路径。
      if (kind === 'image' && !filePath) {
        if (!previewUrl) throw new Error('剪贴板图片需为 6 MB 以内的 PNG/JPEG');
        const uploaded = await api('/api/attachments/images', { method: 'POST', body: { dataUrl: previewUrl } });
        if (!uploaded || !uploaded.path) throw new Error('图片保存失败：服务端没有返回路径');
        filePath = String(uploaded.path); mime = uploaded.mime || mime;
      }
      added.push({ localId: 'local_' + uniqueId(), name: rawName, size: Math.max(0, Number(file.size) || 0), mime, kind, path: filePath, text, truncated, previewUrl });
    }
    if (added.length) state.attachmentsByDraft[key] = (state.attachmentsByDraft[key] || []).concat(added);
    if (state.view === 'chat') toast('已添加 ' + added.length + ' 个附件');
  } catch (e) { toast('读取附件失败：' + (e && e.message ? e.message : String(e))); }
  finally { state.attachmentBusy = false; if (state.view === 'chat') { renderApp(); focusComposerInput(); } else renderApp(); }
}

function sessionIntentHtml(s) {
  if (!s) return '';
  const goal = String(s.goal || '').trim();
  const plan = s.planMode === true;
  if (!goal && !plan) return '';
  let html = '<section class="session-intent' + (plan ? ' is-plan' : '') + '" aria-label="当前会话目标与计划状态">';
  if (plan) html += '<div class="session-intent-row session-plan-row"><span class="session-intent-tag">' + ico('list') + '计划模式</span><span class="session-intent-text">只读规划 · 写入与执行工具会被拒绝</span><button type="button" class="session-intent-btn" data-action="toggle-plan-mode" title="退出计划模式，恢复原有权限规则">退出计划</button></div>';
  if (goal) html += '<div class="session-intent-row session-goal-row"><span class="session-intent-tag">' + ico('target') + '长期目标</span><span class="session-intent-text session-goal-text" title="' + esc(goal) + '">' + esc(goal) + '</span><button type="button" class="session-intent-btn" data-action="edit-session-goal">编辑</button></div>';
  html += '</section>';
  return html;
}

function goalDialogHtml() {
  const ed = state.goalEditor; if (!ed) return '';
  const s = state.activeSession;
  return '<div class="intent-dialog-layer"><button type="button" class="intent-dialog-scrim" data-action="close-goal-editor" tabindex="-1" aria-hidden="true"></button>' +
    '<section class="intent-dialog" role="dialog" aria-modal="true" aria-labelledby="goal-dialog-title">' +
      '<div class="intent-dialog-head"><div><div class="intent-dialog-kicker">SESSION GOAL</div><h2 id="goal-dialog-title">长期目标</h2></div><button type="button" class="btn subtle icon-only intent-dialog-close" data-action="close-goal-editor" aria-label="关闭长期目标编辑">' + ico('x') + '</button></div>' +
      '<p class="intent-dialog-desc">设置当前会话的长期方向。它会在之后每次请求中作为独立的运行时上下文提供给模型，不替代本轮具体指令。当前会话：' + esc((s && (s.title || '未命名会话')) || '') + '</p>' +
      (ed.error ? '<div class="intent-dialog-error" role="alert">' + esc(ed.error) + '</div>' : '') +
      '<form data-form="goal-editor"><label class="intent-dialog-label" for="goal-editor-input">目标内容</label>' +
      '<textarea id="goal-editor-input" class="textarea intent-dialog-input" rows="5" maxlength="2000" placeholder="例如：两周内完成某飞行器的概念方案，给出可追溯的计算依据与待验证项。">' + esc(ed.value || '') + '</textarea>' +
      '<div class="intent-dialog-foot"><span class="intent-dialog-hint">最多 2000 字符 · 留空保存可清除目标 · 仅保存在本机会话</span><span class="intent-dialog-actions"><button type="button" class="btn" data-action="close-goal-editor">取消</button><button type="submit" class="btn primary">保存目标</button></span></div></form>' +
    '</section></div>';
}

function feedbackDialogHtml() {
  const ed = state.feedbackEditor; if (!ed) return '';
  const s = state.activeSession || {};
  return '<div class="intent-dialog-layer"><button type="button" class="intent-dialog-scrim" data-action="close-feedback-editor" tabindex="-1" aria-hidden="true"></button>' +
    '<section class="intent-dialog" role="dialog" aria-modal="true" aria-labelledby="feedback-dialog-title">' +
      '<div class="intent-dialog-head"><div><div class="intent-dialog-kicker">SESSION FEEDBACK</div><h2 id="feedback-dialog-title">发送关于当前会话的反馈</h2></div><button type="button" class="btn subtle icon-only intent-dialog-close" data-action="close-feedback-editor" aria-label="关闭反馈编辑">' + ico('x') + '</button></div>' +
      '<p class="intent-dialog-desc">反馈会保存在本机的 <code>data/feedback.jsonl</code>，不会自动上传或发送给模型。当前会话：' + esc(s.title || '未命名会话') + ' · ' + ((s.messages || []).length) + ' 条消息</p>' +
      (ed.error ? '<div class="intent-dialog-error" role="alert">' + esc(ed.error) + '</div>' : '') +
      '<form data-form="feedback-editor"><label class="intent-dialog-label" for="feedback-editor-input">反馈内容</label>' +
      '<textarea id="feedback-editor-input" class="textarea intent-dialog-input" rows="5" maxlength="4000" placeholder="这条会话哪里好用、哪里不对，或你希望怎样改进？">' + esc(ed.value || '') + '</textarea>' +
      '<div class="intent-dialog-foot"><span class="intent-dialog-hint">本机保存 · 不会发送到网络 · 最多 4000 字符</span><span class="intent-dialog-actions"><button type="button" class="btn" data-action="close-feedback-editor">取消</button><button type="submit" class="btn primary">保存反馈</button></span></div></form>' +
    '</section></div>';
}

function evidenceDialogHtml() {
  const p = state.evidencePanel; if (!p) return '';
  const d = p.data; const rep = d && d.report ? d.report : null; const st = rep && rep.stats ? rep.stats : null;
  const vals = [1, 3, 6, 10, 20, 50];
  const opts = vals.map(function (n) { return '<option value="' + n + '"' + (Number(p.turns) === n ? ' selected' : '') + '>' + (n === 1 ? '最近 1 轮' : '最近 ' + n + ' 轮') + '</option>'; }).join('');
  const statHtml = st ? '<span class="evidence-stat">' + st.turns + ' / ' + st.totalTurns + ' 轮</span><span class="evidence-stat">' + st.messages + ' / ' + st.totalMessages + ' 条消息</span><span class="evidence-stat">工具 ' + st.tools + ' 次 · 成功 ' + st.toolsOk + ' · 失败或拒绝 ' + st.toolsFailed + '</span>' : '';
  return '<div class="intent-dialog-layer reliability-layer">' +
    '<button type="button" class="intent-dialog-scrim" data-action="close-evidence" tabindex="-1" aria-hidden="true"></button>' +
    '<section class="intent-dialog review-dialog" role="dialog" aria-modal="true" aria-labelledby="evidence-dialog-title">' +
      '<div class="intent-dialog-head"><div><div class="intent-dialog-kicker">ENGINEERING EVIDENCE</div><h2 id="evidence-dialog-title">工程证据报告</h2></div><button type="button" class="btn subtle icon-only intent-dialog-close" data-action="close-evidence" aria-label="关闭工程证据报告">' + ico('x') + '</button></div>' +
      '<p class="intent-dialog-desc">从本机会话记录生成只读 Markdown 证据，分开呈现用户输入、工具实际返回与模型文字，并列出待验证项。不调用模型、不消耗 tokens；不包含隐藏推理与系统提示。</p>' +
      (p.error ? '<div class="intent-dialog-error" role="alert">' + esc(p.error) + '</div>' : '') +
      '<form class="evidence-toolbar" data-form="evidence-load"><label for="evidence-turns">报告范围</label><select id="evidence-turns" class="select">' + opts + '</select><button type="submit" class="btn sm">' + ico('refresh') + '生成报告</button><span class="evidence-stats">' + statHtml + '</span></form>' +
      (p.loading ? '<div class="reliability-empty">正在生成证据报告…</div>' : (rep ? '<textarea id="evidence-markdown" class="textarea evidence-report" readonly spellcheck="false" aria-label="工程证据报告 Markdown">' + esc(rep.markdown) + '</textarea>' : '<div class="reliability-empty">选择轮次后点击「生成报告」。</div>')) +
      (p.savedPath ? '<div class="evidence-saved">已保存到工作区：<code>' + esc(p.savedPath) + '</code>' + (p.savedBytes ? ' · ' + fmtBytes(p.savedBytes) : '') + '</div>' : '') +
      '<div class="intent-dialog-foot"><span class="intent-dialog-hint">报告是复核材料，不是正确性证明；保存会写入当前工作区 reports/evidence/。</span><span class="intent-dialog-actions evidence-actions">' +
        '<button type="button" class="btn sm" data-action="evidence-copy"' + (rep && !p.loading ? '' : ' disabled') + '>' + ico('copy') + '复制 Markdown</button>' +
        '<button type="button" class="btn sm" data-action="evidence-save"' + (rep && !p.loading && !p.saving ? '' : ' disabled') + '>' + (p.saving ? '保存中…' : '保存到工作区') + '</button>' +
        '<button type="button" class="btn sm" data-action="evidence-to-draft"' + (d && d.reviewPrompt ? '' : ' disabled') + '>填入复核提示</button>' +
        '<button type="button" class="btn primary sm" data-action="close-evidence">关闭</button>' +
      '</span></div>' +
    '</section></div>';
}

function snapshotActionName(action) { return ({ write: '写入前', edit: '编辑前', append: '追写前', restore: '恢复前' }[action] || action || '写入前'); }

function snapshotDiffHtml(it, p) {
  if (p.diffId !== it.id) return '';
  let body = '';
  if (p.diffLoading) body = '<div class="snapshot-diff-empty">正在比较快照前与当前内容…</div>';
  else if (p.diffError) body = '<div class="intent-dialog-error" role="alert">' + esc(p.diffError) + '</div>';
  else if (p.diffData) {
    const d = p.diffData;
    if (!d.available) body = '<div class="snapshot-diff-empty">' + esc(d.reason || '此快照无法比较差异。') + '</div>';
    else if (!d.changed) body = '<div class="snapshot-diff-empty">快照前与当前内容一致，无需恢复。</div>';
    else {
      const lines = Array.isArray(d.lines) ? d.lines : [];
      const summary = '<div class="snapshot-diff-summary"><span class="snap-add">+ ' + Number(d.added || 0) + ' 当前新增</span><span class="snap-del">− ' + Number(d.removed || 0) + ' 快照前有</span><span>快照前 → 当前</span>' + (d.truncated ? '<span>差异较长，仅显示首尾</span>' : '') + '</div>';
      const rows = lines.map(function (l) { const t = (l && l.t) || 'same'; const sign = t === 'add' ? '+' : t === 'del' ? '−' : t === 'note' ? '…' : ' '; return '<div class="snapshot-diff-line is-' + esc(t) + '"><span class="snapshot-diff-sign" aria-hidden="true">' + sign + '</span><span class="snapshot-diff-text">' + esc(l.text || ' ') + '</span></div>'; }).join('');
      body = summary + '<div class="snapshot-diff-lines" tabindex="0" role="region" aria-label="快照前后差异">' + (rows || '<div class="snapshot-diff-empty">没有可显示的差异行。</div>') + '</div><div class="snapshot-diff-note">恢复会用「快照前」内容替换当前文件；+ 行是快照之后新增的当前内容。</div>';
    }
  }
  return '<div class="snapshot-diff" role="region" aria-label="快照差异"><div class="snapshot-diff-title">差异预览</div>' + body + '</div>';
}

function snapshotDialogHtml() {
  const p = state.snapshotPanel; if (!p) return '';
  const list = Array.isArray(p.snapshots) ? p.snapshots : [];
  const lock = !!(p.restoringId || p.busy);
  const items = list.map(function (it) {
    const pathText = it.displayPath || it.targetPath || '（未知路径）';
    const confirm = p.confirmId === it.id;
    const confirmingDelete = p.confirmDeleteId === it.id;
    const restoring = p.restoringId === it.id;
    let acts = '';
    if (confirmingDelete) acts = '<span class="snapshot-warn">删除这条快照？不会改变文件内容</span><button type="button" class="btn sm danger" data-action="snapshot-confirm-delete" data-snapshot-id="' + esc(it.id) + '"' + (lock ? ' disabled' : '') + '>确认删除</button><button type="button" class="btn sm" data-action="snapshot-cancel-delete">取消</button>';
    else if (confirm) acts = '<span class="snapshot-warn">确认恢复？当前文件会被替换</span><button type="button" class="btn sm primary" data-action="snapshot-confirm-restore" data-snapshot-id="' + esc(it.id) + '"' + (lock ? ' disabled' : '') + '>确认恢复</button><button type="button" class="btn sm" data-action="snapshot-cancel-restore">取消</button>';
    else {
      if (it.restorable === false) acts = '<span class="snapshot-skip-tag">不可恢复</span>';
      else acts = '<button type="button" class="btn sm" data-action="snapshot-ask-restore" data-snapshot-id="' + esc(it.id) + '"' + (lock ? ' disabled' : '') + '>' + (restoring ? '恢复中…' : '恢复…') + '</button>';
      acts += '<button type="button" class="btn sm subtle" data-action="snapshot-diff" data-snapshot-id="' + esc(it.id) + '"' + (lock ? ' disabled' : '') + '>' + (p.diffId === it.id ? '收起差异' : '差异') + '</button>';
      acts += '<button type="button" class="btn sm subtle" data-action="snapshot-ask-delete" data-snapshot-id="' + esc(it.id) + '"' + (lock ? ' disabled' : '') + '>删除</button>';
    }
    return '<article class="snapshot-item' + (confirm ? ' confirming' : '') + '"><div class="snapshot-main"><div class="snapshot-path">' + ico('file') + '<span>' + esc(pathText) + '</span></div><div class="snapshot-meta"><span class="chip">' + esc(snapshotActionName(it.action)) + '</span><span>' + esc(fmtDate(it.createdAt)) + '</span><span>' + (it.existed === false ? '原文件当时不存在' : '原有 ' + fmtBytes(it.beforeSize || 0)) + '</span>' + ((it.restoreCount || 0) > 0 ? '<span>已恢复 ' + esc(it.restoreCount) + ' 次</span>' : '') + '</div>' + (it.skipReason ? '<div class="snapshot-skip-tag">' + esc(it.skipReason) + '</div>' : '') + '</div><div class="snapshot-actions">' + acts + '</div>' + snapshotDiffHtml(it, p) + '</article>';
  }).join('');
  const summary = p.loading ? '' : '<div class="snapshot-summary-line"><span class="chip">当前会话 ' + list.length + ' 条</span><span class="chip">本机共 ' + (Number(p.total) || list.length) + ' 条</span></div>';
  const clearRow = (!p.loading && list.length) ? '<div class="snapshot-clear-row">' + (p.confirmClear ? '<span class="snapshot-warn">清理当前会话全部 ' + list.length + ' 条快照？文件内容不会改变</span><button type="button" class="btn sm danger" data-action="snapshot-confirm-clear"' + (lock ? ' disabled' : '') + '>确认清理</button><button type="button" class="btn sm" data-action="snapshot-cancel-clear">取消</button>' : '<button type="button" class="btn sm subtle" data-action="snapshot-ask-clear"' + (lock ? ' disabled' : '') + '>清理本会话快照</button>') + '</div>' : '';
  return '<div class="intent-dialog-layer reliability-layer">' +
    '<button type="button" class="intent-dialog-scrim" data-action="close-snapshots" tabindex="-1" aria-hidden="true"></button>' +
    '<section class="intent-dialog review-dialog" role="dialog" aria-modal="true" aria-labelledby="snapshot-dialog-title">' +
      '<div class="intent-dialog-head"><div><div class="intent-dialog-kicker">FILE SNAPSHOTS</div><h2 id="snapshot-dialog-title">文件快照与恢复</h2></div><button type="button" class="btn subtle icon-only intent-dialog-close" data-action="close-snapshots" aria-label="关闭文件快照">' + ico('x') + '</button></div>' +
      '<p class="intent-dialog-desc">在 write_file / edit_file 改动文件前，Axiom 会把原有内容保存为本机快照。这里只列出当前会话的快照；可以先查看差异，再决定恢复或清理。恢复文件不调用模型，如可用可再撤销。</p>' +
      summary +
      (p.error ? '<div class="intent-dialog-error" role="alert">' + esc(p.error) + '</div>' : '') +
      (p.notice ? '<div class="reliability-notice" role="status"><span>' + esc(p.notice) + '</span>' + (p.undoId ? '<button type="button" class="btn sm" data-action="snapshot-undo">撤销这次恢复</button>' : '') + '</div>' : '') +
      (p.loading ? '<div class="reliability-empty">正在读取文件快照…</div>' : (items ? '<div class="snapshot-list">' + items + '</div>' : '<div class="reliability-empty">当前会话还没有写入前快照。模型通过 write_file 或 edit_file 修改已有文件时，会在这里留下可恢复的记录。</div>')) +
      clearRow +
      '<div class="intent-dialog-foot"><span class="intent-dialog-hint">仅恢复工作区中的文件内容 · 同一工作区有会话正在运行时暂不能恢复。</span><span class="intent-dialog-actions">' +
        '<button type="button" class="btn sm" data-action="snapshot-refresh">' + ico('refresh') + '刷新</button>' +
        '<button type="button" class="btn primary sm" data-action="close-snapshots">关闭</button>' +
      '</span></div>' +
    '</section></div>';
}

function globalSearchRoleLabel(role) { return ({ user: '你', assistant: '模型', tool: '工具', system: '系统' }[role] || role || ''); }
function markSearchText(text, query) { const src = String(text || ''); const q = String(query || '').trim(); if (!q) return esc(src); const low = src.toLowerCase(); const n = q.toLowerCase(); let out = ''; let pos = 0; let hits = 0; while (hits < 30) { const idx = low.indexOf(n, pos); if (idx < 0) break; out += esc(src.slice(pos, idx)) + '<mark class="search-mark">' + esc(src.slice(idx, idx + n.length)) + '</mark>'; pos = idx + n.length; hits++; } return out + esc(src.slice(pos)); }

function globalSearchDialogHtml() {
  const p = state.searchPanel; if (!p) return '';
  const d = p.data; let results = '';
  if (p.error) results += '<div class="intent-dialog-error" role="alert">' + esc(p.error) + '</div>';
  if (p.loading) results = '<div class="reliability-empty">正在搜索本机会话与文件…</div>';
  else if (d) {
    const ss = Array.isArray(d.sessions) ? d.sessions : []; const ff = Array.isArray(d.files) ? d.files : [];
    let h = '<div class="search-summary"><span><strong>' + ((d.counts && d.counts.sessions) || 0) + '</strong> 条会话命中</span><span><strong>' + ((d.counts && d.counts.files) || 0) + '</strong> 个文件命中</span><span>' + (Number(d.tookMs) || 0) + ' ms</span>' + (d.truncated ? '<span class="chip warn">结果已截断</span>' : '') + '</div>';
    if (!ss.length && !ff.length) h += '<div class="reliability-empty">没有找到与「' + esc(d.query || p.query) + '」匹配的内容。</div>';
    if (ss.length) h += '<div class="search-group-title">' + ico('chat') + '会话</div>' + ss.map(function (it) { return '<button type="button" class="search-hit" data-action="search-open-session" data-session-id="' + esc(it.sessionId) + '" data-message-index="' + esc(it.messageIndex) + '"><span class="search-hit-icon">' + ico('chat') + '</span><span class="search-hit-body"><span class="search-hit-title">' + esc(it.title || '未命名会话') + '<em>' + esc(globalSearchRoleLabel(it.role) + (it.inAttachment ? ' · 附件' : '')) + '</em></span><span class="search-hit-snippet">' + markSearchText(it.snippet || '', d.query || p.query) + '</span><span class="search-hit-meta">' + esc(it.name || '') + ' · 第 ' + (Number(it.messageIndex) + 1) + ' 条消息 · ' + (it.hitCount || 1) + ' 处匹配</span></span></button>'; }).join('');
    if (ff.length) h += '<div class="search-group-title">' + ico('file') + '工作区文件</div>' + ff.map(function (it) { return '<button type="button" class="search-hit" data-action="search-open-file" data-workspace-id="' + esc(it.workspaceId) + '" data-path="' + esc(it.path) + '"><span class="search-hit-icon">' + ico('file') + '</span><span class="search-hit-body"><span class="search-hit-title">' + esc(it.name || it.path) + '<em>' + esc(it.workspaceName || '') + '</em></span><span class="search-hit-snippet">' + markSearchText(it.snippet || '', d.query || p.query) + '</span><span class="search-hit-meta">' + esc(it.path) + ' · 第 ' + esc(it.line) + ' 行 · ' + (it.hitCount || 1) + ' 处匹配</span></span></button>'; }).join('');
    const firstEnd = h.indexOf('</div>') + 6;
    const summaryHtml = h.slice(0, firstEnd);
    const hitsHtml = h.slice(firstEnd);
    results = summaryHtml + (hitsHtml ? '<div class="search-results-wrap">' + hitsHtml + '</div>' : '');
  }
  return '<div class="intent-dialog-layer reliability-layer">' +
    '<button type="button" class="intent-dialog-scrim" data-action="close-global-search" tabindex="-1" aria-hidden="true"></button>' +
    '<section class="intent-dialog review-dialog search-dialog" role="dialog" aria-modal="true" aria-labelledby="global-search-title">' +
      '<div class="intent-dialog-head"><div><div class="intent-dialog-kicker">LOCAL SEARCH</div><h2 id="global-search-title">全局搜索</h2></div><button type="button" class="btn subtle icon-only intent-dialog-close" data-action="close-global-search" aria-label="关闭全局搜索">' + ico('x') + '</button></div>' +
      '<p class="intent-dialog-desc">在本机会话消息（含附件文本）与工作区文本文件中搜索，关键词会高亮。只读，不调用模型、不消耗 tokens；文件结果会在右侧预览面板打开。</p>' +
      '<form class="global-search-form" data-form="global-search"><div class="search-row"><input id="global-search-input" class="input" type="search" maxlength="200" autocomplete="off" placeholder="输入关键词或短语，例如：轨道 / Δv / 热流" value="' + esc(p.query || '') + '" aria-label="全局搜索关键词"><select id="global-search-scope" class="select" aria-label="搜索范围"><option value="all"' + (p.scope === 'all' ? ' selected' : '') + '>全部</option><option value="sessions"' + (p.scope === 'sessions' ? ' selected' : '') + '>仅会话</option><option value="files"' + (p.scope === 'files' ? ' selected' : '') + '>仅工作区文件</option></select><button type="submit" class="btn primary sm">' + ico('search') + '搜索</button></div></form>' +
      (p.loading ? '' : results) +
      '<div class="intent-dialog-foot"><span class="intent-dialog-hint">最多返回 30 条会话命中与 30 个文件命中；按 Enter 搜索，Esc 关闭。</span><span class="intent-dialog-actions"><button type="button" class="btn sm" data-action="close-global-search">关闭</button></span></div>' +
    '</section></div>';
}

function selfcheckDialogHtml() {
  const p = state.selfcheckPanel; if (!p) return '';
  const d = p.data; let body = '';
  if (d) {
    const cs = Array.isArray(d.checks) ? d.checks : []; const bs = Array.isArray(d.backups) ? d.backups : [];
    const checksHtml = cs.map(function (c) {
      const st = c.status === 'ok' ? 'ok' : c.status === 'warn' ? 'warn' : 'fail';
      const ic = st === 'ok' ? 'check' : st === 'warn' ? 'alert' : 'x';
      return '<div class="selfcheck-check is-' + st + '"><span class="selfcheck-icon">' + ico(ic) + '</span><div class="selfcheck-text"><strong>' + esc(c.label || c.id) + '</strong><span>' + esc(c.detail || '') + '</span></div></div>';
    }).join('');
    const busy = !!(p.backupBusy || p.restoreBusy);
    const bkHtml = bs.length ? '<div class="backup-list">' + bs.map(function (b) {
      const confirming = p.confirmRestoreName === b.name;
      const verifying = p.backupBusy && p.verifyName === b.name;
      let acts = '';
      if (confirming) acts = '<span class="snapshot-warn">确认恢复？当前设置、工作区登记与会话将被替换，恢复前会自动备份当前数据</span><button type="button" class="btn sm primary" data-action="backup-confirm-restore" data-backup-name="' + esc(b.name) + '"' + (busy ? ' disabled' : '') + '>' + (p.restoreBusy ? '恢复中…' : '确认恢复') + '</button><button type="button" class="btn sm" data-action="backup-cancel-restore">取消</button>';
      else acts = '<button type="button" class="btn sm subtle" data-action="backup-verify" data-backup-name="' + esc(b.name) + '"' + (busy ? ' disabled' : '') + '>' + (verifying ? '校验中…' : '校验') + '</button><button type="button" class="btn sm subtle" data-action="backup-ask-restore" data-backup-name="' + esc(b.name) + '"' + (busy ? ' disabled' : '') + '>恢复…</button>';
      return '<div class="backup-item' + (confirming ? ' confirming' : '') + '"><div class="backup-item-info"><span class="backup-name">' + esc(b.name) + '</span><span class="backup-meta">' + esc(fmtDate(b.modifiedAt)) + ' · ' + fmtBytes(b.bytes) + '</span></div><div class="backup-actions">' + acts + '</div></div>';
    }).join('') + '</div>' : '<div class="reliability-empty">尚无本地备份。点击「立即备份」创建第一份。</div>';
    const pol = d.backupPolicy || { autoEnabled: true, intervalHours: 24, keep: 10 };
    const policy = '<form class="backup-policy" data-form="backup-policy">' +
      '<div class="backup-policy-head"><h3>自动备份策略</h3><span class="small faint">按间隔在后台创建并自动轮换；恢复前会先备份当前数据。</span></div>' +
      '<div class="backup-policy-row"><label class="perm-check backup-auto"><input type="checkbox" id="backup-policy-auto" name="autoEnabled"' + (pol.autoEnabled ? ' checked' : '') + '><span><strong>开启自动备份</strong></span></label>' +
      '<label class="backup-field" for="backup-policy-interval"><span>间隔（小时）</span><input type="number" class="input" id="backup-policy-interval" name="intervalHours" min="1" max="168" step="1" required value="' + esc(pol.intervalHours) + '"></label>' +
      '<label class="backup-field" for="backup-policy-keep"><span>保留份数</span><input type="number" class="input" id="backup-policy-keep" name="keep" min="1" max="100" step="1" required value="' + esc(pol.keep) + '"></label>' +
      '<button type="submit" class="btn sm">保存自动备份设置</button></div></form>';
    body = '<div class="selfcheck-overview ' + (d.ok ? 'ok' : 'fail') + '"><strong>' + (d.ok ? '核心自检通过' : '发现需要处理的检查失败') + '</strong><span>' + ((d.warnings || 0) ? (d.warnings + ' 个提醒') : '无提醒') + ' · ' + ((d.failures || 0) ? (d.failures + ' 个失败') : '0 个失败') + ' · ' + esc(d.appVersion || '') + '</span><span class="small faint">' + esc(fmtDate(d.at)) + '</span></div>' +
      '<div class="selfcheck-checks">' + checksHtml + '</div>' +
      '<div class="backup-head"><h3>本地核心数据备份</h3><span class="small faint">仅设置、工作区登记与会话 JSON；不含 DPAPI 密钥密文、附件或工作区文件。</span></div>' + bkHtml + policy;
  } else if (p.loading) body = '<div class="reliability-empty">正在运行本地自检…</div>';
  return '<div class="intent-dialog-layer reliability-layer">' +
    '<button type="button" class="intent-dialog-scrim" data-action="close-selfcheck" tabindex="-1" aria-hidden="true"></button>' +
    '<section class="intent-dialog review-dialog" role="dialog" aria-modal="true" aria-labelledby="selfcheck-dialog-title">' +
      '<div class="intent-dialog-head"><div><div class="intent-dialog-kicker">SELF-CHECK & BACKUP</div><h2 id="selfcheck-dialog-title">本地自检与备份</h2></div><button type="button" class="btn subtle icon-only intent-dialog-close" data-action="close-selfcheck" aria-label="关闭自检与备份">' + ico('x') + '</button></div>' +
      '<p class="intent-dialog-desc">检查数据目录、磁盘空间、会话与工作区、插件、上下文压缩、密钥库解密、本地备份和文件快照。只读检查；备份保存在本机 data/backups。可校验备份完整性，或从备份恢复（会先自动备份当前数据）。</p>' +
      (p.error ? '<div class="intent-dialog-error" role="alert">' + esc(p.error) + '</div>' : '') +
      (p.notice ? '<div class="reliability-notice" role="status">' + esc(p.notice) + '</div>' : '') +
      body +
      '<div class="intent-dialog-foot"><span class="intent-dialog-hint">诊断与备份均不调用模型、不消耗 tokens。恢复会重新载入页面。</span><span class="intent-dialog-actions">' +
        '<button type="button" class="btn sm" data-action="selfcheck-refresh"' + (p.loading ? ' disabled' : '') + '>' + ico('refresh') + '刷新</button>' +
        '<button type="button" class="btn primary sm" data-action="selfcheck-backup"' + (p.backupBusy ? ' disabled' : '') + '>' + (p.backupBusy ? '备份中…' : '立即备份') + '</button>' +
        '<button type="button" class="btn sm" data-action="close-selfcheck">关闭</button>' +
      '</span></div>' +
    '</section></div>';
}

function chatBodyHtml(mainHtml) {
  const calcOpen = !!state.calcWin.open && !state.preview.open;
  const railOn = !!(state.activeSession && turnRailItems(state.activeSession).length >= 2);
  return '<div class="chat-body' + (calcOpen ? ' calc-open' : '') + (state.preview.open ? ' preview-open' : '') + (railOn ? ' has-turn-rail' : '') + '" style="--preview-w:' + previewWidthNow() + 'px"><div class="chat-main">' + mainHtml + '</div>' + turnRailHtml(state.activeSession) + previewSidebarHtml() + calcWindowHtml() + '</div>';
}

function chatViewHtml() {
  if (state.activeSessionId && state.sessionLoadError) {
    return '<div class="chat-view">' + topbarHtml('MISSION THREAD', '无法载入任务', '本地会话读取失败', '') + '<div class="view-scroll"><div class="view-inner"><div class="empty-note">' + esc(state.sessionLoadError) + '<div style="margin-top:12px"><button class="btn primary" type="button" data-action="retry-session">重试</button></div></div></div></div></div>';
  }
  if (state.activeSessionId && !state.activeSession) {
    return '<div class="chat-view">' + topbarHtml('MISSION THREAD', '正在载入任务…', '读取本地会话与工具记录', '') + '<div class="view-scroll"><div class="view-inner"><div class="empty-note"><span class="live-orb" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>正在从本地会话库恢复任务…</div></div></div></div>';
  }
  if (!state.activeSessionId) {
    return '<div class="chat-view"><header class="chat-head"><div class="chat-head-top"><button class="menu-btn" type="button" data-action="open-sidebar" aria-label="打开导航">' + ico('menu') + '</button><div class="chat-head-text"><div class="topbar-kicker">AXIOM / NEW MISSION</div><div class="chat-title-static">新任务</div></div><div class="chat-head-actions">' + previewToggleHtml() + webTabToggleHtml() + calcToggleHtml() + '<span class="conn-pill' + (state.connected ? '' : ' offline') + '"><span class="dot"></span>' + (state.connected ? '本地服务就绪' : '事件流重连中') + '</span></div></div></header>' +
      chatBodyHtml('<div class="chat-hero-wrap">' + heroHtml() + '</div>' + composerHtml(null)) + '</div>';
  }
  const s = state.activeSession;
  const err = s.lastError ? '<div class="chat-error">' + ico('alert') + '<div><strong>本轮运行出错：</strong>' + esc(s.lastError.message || '未知错误') + (s.lastError.code ? ' <span class="mono faint">(' + esc(s.lastError.code) + ')</span>' : '') + '</div></div>' : '';
  return '<div class="chat-view">' + chatHeadHtml(s) + chatBodyHtml(sessionIntentHtml(s) + '<div class="chat-scroll" id="chat-scroll"><div class="chat-inner">' + messagesHtml(s) + liveAssistantHtml() + err + approvalHtml(s.pendingApproval) + questionHtml(s.pendingQuestion) + '</div></div>' + composerHtml(s) + threadUsageHtml(s)) + '</div>';
}

/* ───────── 0.4.10：内嵌网页浏览器（Electron WebContentsView） ───────── */
const WEB_SHORTCUTS = [
  { label: 'GitHub', desc: '代码仓库、Issue 与文档', url: 'https://github.com', icon: 'globe' },
  { label: 'arXiv', desc: '航空航天与物理预印本', url: 'https://arxiv.org', icon: 'book' },
  { label: 'NASA', desc: '任务、数据与工程资料', url: 'https://www.nasa.gov', icon: 'rocket' },
  { label: 'DeepSeek', desc: '模型与开放平台文档', url: 'https://www.deepseek.com', icon: 'cpu' },
  { label: 'Bing', desc: '网址或关键词搜索', url: 'https://www.bing.com', icon: 'search' }
];
let webBridgeAttached = false;
let webNativeVisible = false;
function webBridgeApi() { return (window.aeroDesktop && window.aeroDesktop.browser) ? window.aeroDesktop.browser : null; }
function normalizeWebBrowserState(s) {
  const x = s || {};
  return { started: !!x.started, url: String(x.url || ''), title: String(x.title || ''), loading: !!x.loading, error: x.error ? String(x.error) : null, canGoBack: !!x.canGoBack, canGoForward: !!x.canGoForward };
}
function webHostOf(url) { try { return new URL(url).hostname; } catch (e) { return ''; } }
function webPageTitleFor(w) { return String(w.title || '').trim() || (w.url ? webHostOf(w.url) : '起始页'); }
function webStatusLabel(w) { if (w.loading) return '正在载入…'; if (w.error) return '载入失败'; if (w.started) return '已载入'; return '等待访问'; }
function webStartHtml(hasBridge) {
  const cards = WEB_SHORTCUTS.map(function (s) {
    return '<button type="button" class="web-shortcut" data-action="web-open-url" data-url="' + esc(s.url) + '"' + (hasBridge ? '' : ' disabled') + '><span class="web-shortcut-icon">' + ico(s.icon) + '</span><span class="web-shortcut-text"><strong>' + esc(s.label) + '</strong><small>' + esc(s.desc) + '</small></span></button>';
  }).join('');
  return '<section class="web-start"><div class="web-start-mark">' + ico('globe') + '</div><div class="web-start-kicker">IN-APP WEB BROWSER</div><h2>在 Axiom 内打开网页</h2>' +
    '<p class="web-start-lead">在上方地址栏输入网址、域名或搜索词，按 Enter 即可在软件内打开。浏览区域是独立的沙箱 WebContentsView，页面脚本拿不到 Axiom 的本地文件、凭证或 Node 接口。</p>' +
    (hasBridge ? '' : '<div class="web-start-warning">' + ico('info') + '<span>当前窗口未连接桌面内嵌浏览器桥。请用 Axiom 的 Electron 窗口访问本页；浏览器预览仅显示此起始页。</span></div>') +
    '<div class="web-start-suggest">' + cards + '</div>' +
    '<div class="web-start-foot">' + ico('shield') + '仅允许 http / https · 摄像头、麦克风、定位等权限默认拒绝 · 需要时可在工具栏用「外部打开」交给系统浏览器</div></section>';
}
function webToolbarHtml(hasBridge) {
  const w = state.webBrowser; const can = hasBridge ? '' : ' disabled';
  return '<div class="web-toolbar" role="toolbar" aria-label="网页浏览控制">' +
    '<div class="web-nav-group"><button type="button" class="web-nav-icon" id="web-back" data-action="web-back" title="后退" aria-label="后退"' + (w.canGoBack ? '' : ' disabled') + '>' + ico('arrowLeft') + '</button>' +
    '<button type="button" class="web-nav-icon" id="web-forward" data-action="web-forward" title="前进" aria-label="前进"' + (w.canGoForward ? '' : ' disabled') + '>' + ico('arrowRight') + '</button>' +
    '<button type="button" class="web-nav-icon" id="web-reload" data-action="web-reload" title="刷新当前网页" aria-label="刷新"' + (w.loading ? ' hidden' : ((hasBridge && w.started) ? '' : ' disabled')) + '>' + ico('refresh') + '</button>' +
    '<button type="button" class="web-nav-icon" id="web-stop" data-action="web-stop" title="停止载入" aria-label="停止载入"' + (w.loading ? '' : ' hidden') + can + '>' + ico('x') + '</button></div>' +
    '<form class="web-address-form" data-form="web-navigate"><label class="web-address-wrap" for="web-address"><span class="web-address-icon">' + ico(w.url.indexOf('https:') === 0 ? 'lock' : 'globe') + '</span><input id="web-address" name="web-address" class="input web-address" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="输入网址或搜索词，例如 example.com" aria-label="网址或搜索词" value="' + esc(w.url) + '"' + can + '></label><button type="submit" class="btn primary sm web-go-btn"' + can + '>前往</button></form>' +
    '<button type="button" class="btn subtle sm web-open-external" id="web-open-external" data-action="web-open-external" title="在系统默认浏览器打开当前网页"' + (w.url && hasBridge ? '' : ' disabled') + '>' + ico('external') + '<span class="label">外部打开</span></button>' +
    '</div>';
}
function webTabActive() {
  if (state.view !== 'chat') return false;
  const pv = state.preview; if (!pv || !pv.open) return false;
  const tab = previewActiveTab(); return !!(tab && tab.type === 'web');
}
function webTabBodyHtml() {
  const hasBridge = !!webBridgeApi(); const w = state.webBrowser; const msg = state.webInputError || w.error || '';
  return '<div class="preview-web">' + webToolbarHtml(hasBridge) +
    '<div id="web-error" class="web-error" role="alert"' + (msg ? '' : ' hidden') + '>' + ico('alert') + '<span id="web-error-text">' + esc(msg) + '</span></div>' +
    '<div class="web-meta"><div class="web-page-title" id="web-page-title">' + esc(webPageTitleFor(w)) + '</div><div class="web-status" id="web-status" aria-live="polite"><span class="web-status-dot' + (w.loading ? ' loading' : '') + (w.error ? ' error' : '') + '"></span><span id="web-status-text">' + esc(webStatusLabel(w)) + '</span></div></div>' +
    '<div class="web-stage"><div class="web-viewport' + (w.started ? ' is-live' : '') + '" id="web-viewport" aria-label="网页内容区域">' + (w.started ? '<div class="web-live-note">' + ico('globe') + '<span>网页正在内嵌视图中渲染…</span></div>' : webStartHtml(hasBridge)) + '</div></div></div>';
}
function updateWebBrowserDom() {
  if (!webTabActive()) return;
  const w = state.webBrowser;
  const addr = document.getElementById('web-address'); if (addr && document.activeElement !== addr) addr.value = w.url || '';
  const back = document.getElementById('web-back'); if (back) back.disabled = !w.canGoBack;
  const fwd = document.getElementById('web-forward'); if (fwd) fwd.disabled = !w.canGoForward;
  const reload = document.getElementById('web-reload'); if (reload) { reload.hidden = !!w.loading; reload.disabled = !webBridgeApi() || !w.started; }
  const stop = document.getElementById('web-stop'); if (stop) stop.hidden = !w.loading;
  const title = document.getElementById('web-page-title'); if (title) title.textContent = webPageTitleFor(w);
  const st = document.getElementById('web-status-text'); if (st) st.textContent = webStatusLabel(w);
  const dot = document.querySelector('.web-status-dot'); if (dot) dot.className = 'web-status-dot' + (w.loading ? ' loading' : '') + (w.error ? ' error' : '');
  const errEl = document.getElementById('web-error'); if (errEl) { const msg = state.webInputError || w.error || ''; errEl.hidden = !msg; const et = document.getElementById('web-error-text'); if (et) et.textContent = msg; }
  const ext = document.getElementById('web-open-external'); if (ext) ext.disabled = !(w.url && webBridgeApi());
  const vp = document.getElementById('web-viewport'); if (vp) vp.classList.toggle('is-live', !!w.started);
  const icon = document.querySelector('.web-address-icon'); if (icon) icon.innerHTML = ico(w.url.indexOf('https:') === 0 ? 'lock' : 'globe');
  if (webTabActive()) document.title = (w.started && w.title) ? ('Axiom · ' + w.title.replace(/\s+/g, ' ').trim().slice(0, 90)) : 'Axiom · 网页';
}
function applyWebBrowserState(next) {
  state.webBrowser = normalizeWebBrowserState(next);
  if (webTabActive()) updateWebBrowserDom();
  syncWebBrowserView();
}
async function initWebBrowserBridge() {
  const bridge = webBridgeApi(); if (!bridge) return;
  if (!webBridgeAttached) {
    webBridgeAttached = true;
    try { if (typeof bridge.onState === 'function') bridge.onState(function (s) { applyWebBrowserState(s); }); } catch (e) {}
  }
  try { const res = await bridge.getState(); if (res && res.ok && res.state) state.webBrowser = normalizeWebBrowserState(res.state); } catch (e) {}
  if (!webTabActive()) { try { await bridge.hide(); } catch (e) {} webNativeVisible = false; }
}
async function webNavigateTo(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) { state.webInputError = '请输入网址或搜索词'; if (webTabActive()) updateWebBrowserDom(); const a = document.getElementById('web-address'); if (a) a.focus(); return; }
  const bridge = webBridgeApi(); if (!bridge) { state.webInputError = '当前窗口未连接桌面内嵌浏览器桥，请用 Axiom 的 Electron 窗口'; if (webTabActive()) updateWebBrowserDom(); return; }
  let res = null;
  try { res = await bridge.navigate(raw); } catch (e) { state.webInputError = '网页导航失败：' + ((e && e.message) || e); if (webTabActive()) updateWebBrowserDom(); return; }
  if (res && res.state) state.webBrowser = normalizeWebBrowserState(res.state);
  if (!res || !res.ok) { state.webInputError = (res && res.error) || '无法打开这个网页'; if (webTabActive()) updateWebBrowserDom(); const a = document.getElementById('web-address'); if (a) a.focus(); return; }
  state.webInputError = '';
  if (document.activeElement && document.activeElement.id === 'web-address') document.activeElement.blur();
  if (webTabActive()) renderApp(); else syncWebBrowserView();
}
async function webBrowserCommand(name) {
  const bridge = webBridgeApi(); if (!bridge) return;
  state.webInputError = '';
  let res = null;
  try { res = await bridge.command(name); } catch (e) { state.webInputError = '浏览控制失败：' + ((e && e.message) || e); if (webTabActive()) updateWebBrowserDom(); return; }
  if (res && res.state) state.webBrowser = normalizeWebBrowserState(res.state);
  if (res && res.ok === false) state.webInputError = res.error || '浏览操作失败';
  if (webTabActive()) updateWebBrowserDom();
}
async function webOpenExternalCurrent() {
  const bridge = webBridgeApi(); if (!bridge) return;
  let res = null; try { res = await bridge.openExternal(); } catch (e) { state.webInputError = '打开系统浏览器失败：' + ((e && e.message) || e); updateWebBrowserDom(); return; }
  if (res && res.ok === false) { state.webInputError = res.error || '当前没有可打开的网页'; updateWebBrowserDom(); }
}
function syncWebBrowserView() {
  const bridge = webBridgeApi(); if (!bridge) return;
  const sidebarCovers = !!(state.sidebarOpen && window.innerWidth <= 860);
  const shouldShow = webTabActive() && !!state.webBrowser.started && !sidebarCovers;
  if (!shouldShow) {
    if (webNativeVisible) { webNativeVisible = false; try { Promise.resolve(bridge.hide()).catch(function () {}); } catch (e) {} }
    return;
  }
  requestAnimationFrame(function () {
    const br = webBridgeApi(); if (!br) return;
    if (!webTabActive() || !state.webBrowser.started || (state.sidebarOpen && window.innerWidth <= 860)) { if (webNativeVisible) { webNativeVisible = false; try { Promise.resolve(br.hide()).catch(function () {}); } catch (e) {} } return; }
    const el = document.getElementById('web-viewport'); if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width < 40 || r.height < 40) { if (webNativeVisible) { webNativeVisible = false; try { Promise.resolve(br.hide()).catch(function () {}); } catch (e) {} } return; }
    webNativeVisible = true;
    Promise.resolve(br.show({ x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) })).then(function (res) { if (res && res.ok === false) { webNativeVisible = false; console.warn('内嵌网页显示失败：' + (res.error || '')); } }).catch(function (e) { webNativeVisible = false; console.warn('内嵌网页显示失败：' + ((e && e.message) || e)); });
  });
}

function viewHtml() {
  if (state.view === 'chat') return chatViewHtml();
  if (state.view === 'skills') return skillsViewHtml();
  if (state.view === 'plugins') return pluginsViewHtml();
  if (state.view === 'workspace') return workspaceViewHtml();
  if (state.view === 'settings') return settingsViewHtml();
  return chatViewHtml();
}

/* 输入框自适应高度：优先交给 CSS field-sizing:content，避免每键读 scrollHeight 触发整页同步重排 */
const FIELD_SIZING_OK = (function () { try { return typeof CSS !== 'undefined' && !!CSS.supports && CSS.supports('field-sizing', 'content'); } catch (e) { return false; } })();
function autoGrow(el) {
  if (!el || FIELD_SIZING_OK) return;
  const v = String(el.value || ''); const rows = 1 + (v.match(/\n/g) || []).length + Math.floor(v.length / 60);
  if (el._agRows === rows) return;
  el._agRows = rows; el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 200) + 'px';
}

let imeComposing = false, imePendingRender = false, imeGuardTimer = 0;
document.addEventListener('compositionstart', function () { imeComposing = true; }, true);
document.addEventListener('compositionend', function () { imeComposing = false; clearTimeout(imeGuardTimer); if (imePendingRender) { imePendingRender = false; renderApp(); } }, true);

function renderApp() {
  if (!state.boot) return;
  if (imeComposing) { imePendingRender = true; clearTimeout(imeGuardTimer); imeGuardTimer = setTimeout(function () { imeComposing = false; if (imePendingRender) { imePendingRender = false; renderApp(); } }, 4000); return; }
  const ae = document.activeElement; let focus = null;
  if (ae && ae.id && typeof ae.selectionStart === 'number') focus = { id: ae.id, start: ae.selectionStart, end: ae.selectionEnd };
  else if (ae && ae.id) focus = { id: ae.id };
  const chatScroll = document.querySelector('.chat-scroll'); const chatTop = chatScroll ? chatScroll.scrollTop : 0; const nearBottom = chatScroll ? (chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight < 160) : false;
  const pageScroll = document.querySelector('.view-scroll'); const pageTop = pageScroll ? pageScroll.scrollTop : 0;
  const tabsEl = document.querySelector('.settings-tabs'); const tabsLeft = tabsEl ? tabsEl.scrollLeft : 0;
  const previewEl = document.getElementById('preview-scroll'); const previewTop = previewEl ? previewEl.scrollTop : (state.preview.scrollTop || 0);
  const root = document.getElementById('app'); if (!root) return;
  root.className = '';
  root.innerHTML = '<div class="app-shell' + (state.sidebarOpen ? ' sidebar-open' : '') + '">' + sidebarHtml() + '<button type="button" class="side-scrim" data-action="close-sidebar" aria-label="关闭导航"></button><main class="main">' + viewHtml() + '</main></div>' + goalDialogHtml() + feedbackDialogHtml() + evidenceDialogHtml() + snapshotDialogHtml() + globalSearchDialogHtml() + selfcheckDialogHtml() + supervisorDialogHtml();
  document.title = (webTabActive() && state.webBrowser.started && state.webBrowser.title)
    ? ('Axiom · ' + state.webBrowser.title.replace(/\s+/g, ' ').trim().slice(0, 90))
    : ('Axiom · ' + ({ chat: '对话', skills: '领域技能', plugins: '插件与工具', workspace: '工作区与文件', settings: '设置' }[state.view] || '任务台'));
  if (focus) { const f = document.getElementById(focus.id); if (f) { try { f.focus({ preventScroll: true }); if (focus.start != null && typeof f.setSelectionRange === 'function') f.setSelectionRange(focus.start, focus.end); } catch {} } }
  const sc = document.querySelector('.chat-scroll'); if (sc) { if (state.forceScroll || nearBottom) sc.scrollTop = sc.scrollHeight; else sc.scrollTop = chatTop; }
  const vs = document.querySelector('.view-scroll'); if (vs && pageScroll) vs.scrollTop = pageTop;
  const nextTabs = document.querySelector('.settings-tabs'); if (nextTabs) { nextTabs.scrollLeft = tabsLeft; ensureActiveSettingsTabVisible(nextTabs); }
  const ps = document.getElementById('preview-scroll'); if (ps) ps.scrollTop = state.preview.resetScroll ? 0 : previewTop;
  if (state.preview.resetScroll) state.preview.resetScroll = false;
  state.forceScroll = false;
  autoGrow(document.getElementById('composer-input'));
  if (state.commandMenu.open) requestAnimationFrame(scrollActiveCommandIntoView);
  if (state.calcWin.open && !state.preview.open) ensureCalcWindowInBounds();
  updateTurnRailActive();
  syncWebBrowserView();
}

/* ───────── 视图：航空计算台 ───────── */
function calcFieldHtml(tool, key, def, required, raw) {
  const id = 'calc-field-' + key; const type = (def && def.type) || 'string';
  const label = '<label for="' + id + '">' + esc(key) + (required ? ' <span class="req">*</span>' : '') + '</label>';
  let control = '';
  if (def && Array.isArray(def.enum)) {
    const val = raw == null ? '' : String(raw);
    control = '<select class="select" id="' + id + '" data-calc-field="' + esc(key) + '"' + (required ? ' required' : '') + '>' + def.enum.map(function (v) { return '<option value="' + esc(v) + '"' + (String(v) === val ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('') + '</select>';
  } else if (type === 'boolean') {
    control = '<select class="select" id="' + id + '" data-calc-field="' + esc(key) + '"><option value="true"' + (String(raw) === 'true' ? ' selected' : '') + '>true</option><option value="false"' + (String(raw) === 'false' ? ' selected' : '') + '>false</option></select>';
  } else if (type === 'number' || type === 'integer') {
    const extras = (def.minimum !== undefined ? ' min="' + esc(def.minimum) + '"' : '') + (def.maximum !== undefined ? ' max="' + esc(def.maximum) + '"' : '');
    control = '<input class="input" id="' + id + '" type="number" step="any" data-calc-field="' + esc(key) + '" value="' + esc(raw) + '"' + extras + ' autocomplete="off">';
  } else if (type === 'array' || type === 'object') {
    control = '<textarea class="textarea" id="' + id + '" data-calc-field="' + esc(key) + '" rows="6" spellcheck="false" autocomplete="off">' + esc(raw) + '</textarea>';
  } else {
    control = '<input class="input" id="' + id + '" type="text" data-calc-field="' + esc(key) + '" value="' + esc(raw) + '" autocomplete="off">';
  }
  const tags = [];
  if (type === 'array') tags.push('JSON 数组'); else if (type === 'object') tags.push('JSON 对象'); else if (type === 'number' || type === 'integer') tags.push('数值');
  if (!required) tags.push('可选');
  if (def.minimum !== undefined || def.maximum !== undefined) tags.push('范围 ' + (def.minimum === undefined ? '−∞' : def.minimum) + ' ~ ' + (def.maximum === undefined ? '∞' : def.maximum));
  const desc = (def.description || '') + (tags.length ? '（' + tags.join(' · ') + '）' : '');
  const long = type === 'array' || type === 'object';
  return '<div class="field' + (long ? ' full' : '') + '">' + label + control + (desc ? '<div class="hint">' + esc(desc) + '</div>' : '') + '</div>';
}

/* ───────── 0.4：对话右侧的可拖动工程计算器 ───────── */
function calcWindowInlineStyle() {
  const x = state.calcWin.x, y = state.calcWin.y;
  if (x == null || y == null || !Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) return '';
  return ' style="left:' + Math.round(Number(x)) + 'px;top:' + Math.round(Number(y)) + 'px;right:auto;bottom:auto"';
}
function calcPickerFiltered(tools, cat, query) {
  const q = String(query || '').trim().toLowerCase();
  return tools.filter(function (t) {
    const c = t.category || '未分类';
    if (cat !== 'all' && c !== cat) return false;
    if (!q) return true;
    return [t.title || '', t.name || '', c, t.description || ''].join(' ').toLowerCase().includes(q);
  });
}
function calcPickerHtml() {
  if (!state.calcWin.picker) return '';
  const tools = aeroTools();
  const cats = Array.from(new Set(tools.map(function (t) { return t.category || '未分类'; })));
  const activeCat = state.calcWin.cat === 'all' || cats.indexOf(state.calcWin.cat) >= 0 ? state.calcWin.cat : 'all';
  const filtered = calcPickerFiltered(tools, activeCat, state.calcWin.query);
  const catButtons = ['<button type="button" class="calc-picker-cat' + (activeCat === 'all' ? ' active' : '') + '" data-action="calc-picker-cat" data-calc-cat="all">全部</button>'].concat(cats.map(function (c) {
    return '<button type="button" class="calc-picker-cat' + (activeCat === c ? ' active' : '') + '" data-action="calc-picker-cat" data-calc-cat="' + esc(c) + '">' + esc(c) + '</button>';
  })).join('');
  const grid = filtered.length ? filtered.map(function (t) {
    return '<button type="button" class="calc-pick' + (t.name === state.calc.name ? ' active' : '') + '" data-action="select-calc" data-calc-name="' + esc(t.name) + '"><span class="calc-pick-title">' + ico('calculator') + esc(t.title || t.name) + '</span><span class="calc-pick-code">' + esc((t.category || '未分类') + ' · ' + t.name) + '</span><span class="calc-pick-desc">' + esc(t.description || '') + '</span></button>';
  }).join('') : '<div class="calc-picker-empty">没有找到匹配的计算器。请更换关键词，或选择「全部」类别。</div>';
  return '<div class="calc-picker-layer"><button type="button" class="calc-picker-scrim" data-action="close-calc-picker" tabindex="-1" aria-label="关闭计算器选择器"></button>' +
    '<section class="calc-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="calc-picker-title">' +
    '<div class="calc-picker-head"><div><div class="calc-picker-eyebrow">CALCULATOR SWITCHER</div><h2 class="calc-picker-title" id="calc-picker-title">选择工程计算器</h2><p class="calc-picker-desc">共 ' + tools.length + ' 个本地确定性计算器。按名称、类别或关键词搜索，选中后直接回到对话右侧的窗口。</p></div><button type="button" class="btn sm subtle calc-win-btn" data-action="close-calc-picker" aria-label="关闭计算器选择器" title="关闭 (Esc)">' + ico('x') + '</button></div>' +
    '<label class="calc-picker-search" for="calc-picker-search">' + ico('search') + '<input id="calc-picker-search" type="search" autocomplete="off" placeholder="搜索名称、变量或用途，例如 orbit / 喷管 / 雷诺" value="' + esc(state.calcWin.query) + '"></label>' +
    '<div class="calc-picker-cats" role="group" aria-label="按类别筛选">' + catButtons + '</div>' +
    '<div class="calc-picker-grid">' + grid + '</div>' +
    '<div class="calc-picker-foot"><span>显示 ' + filtered.length + ' / ' + tools.length + ' 个</span><span>Esc 关闭 · 点击后立即更换</span></div>' +
    '</section></div>';
}
function calcWindowHtml() {
  if (!state.calcWin.open || state.preview.open) return '';
  const tools = aeroTools();
  const head = '<header class="calc-window-head" title="按住空白处拖动整个计算器窗口"><span class="calc-window-grip" aria-hidden="true">⠿</span><span class="calc-window-title">工程计算器</span><span class="calc-window-hint">按住标题栏拖动</span><button type="button" class="btn sm subtle calc-win-btn" data-action="reset-calc-window" title="把窗口移回对话右侧" aria-label="把窗口移回对话右侧">' + ico('refresh') + '</button><button type="button" class="btn sm subtle calc-win-btn" data-action="close-calc-window" title="收起计算器（对话头部可重新打开）" aria-label="收起计算器">' + ico('x') + '</button></header>';
  if (!tools.length) return '<section class="calc-window" data-calc-window aria-label="工程计算器浮动窗口"' + calcWindowInlineStyle() + '>' + head + '<div class="calc-window-body" id="calc-window-body"><div class="empty-note">当前没有可用的计算器。请到「插件」页面启用计算器插件（如 aerospace-core）。</div></div></section>' + calcPickerHtml();
  if (!state.calc.name || !tools.some(function (t) { return t.name === state.calc.name; })) state.calc.name = tools[0].name;
  const cur = tools.find(function (t) { return t.name === state.calc.name; }) || tools[0];
  const schema = cur.parameters || {}; const props = schema.properties || {}; const req = schema.required || [];
  const draft = state.calc.drafts[cur.name] || (state.calc.drafts[cur.name] = buildCalcDraft(schema, {}));
  const fields = Object.keys(props).map(function (key) { return calcFieldHtml(cur, key, props[key] || {}, req.indexOf(key) >= 0, draft[key] == null ? '' : draft[key]); }).join('');
  const err = state.calc.errors[cur.name]; const result = state.calc.results[cur.name]; const ms = state.calc.ms[cur.name];
  let resultHtml = '';
  if (err) resultHtml = '<div class="calc-result error" role="alert"><div class="calc-result-head"><span>参数或计算错误</span><span class="chip bad">未通过</span></div>' + esc(err) + '</div>';
  else if (result !== undefined) resultHtml = '<div class="calc-result"><div class="calc-result-head"><span>计算结果</span><span>' + esc(fmtMs(ms)) + '</span></div><pre>' + esc(JSON.stringify(result, null, 2)) + '</pre></div>';
  return '<section class="calc-window" data-calc-window aria-label="工程计算器浮动窗口"' + calcWindowInlineStyle() + '>' + head +
    '<div class="calc-window-body" id="calc-window-body">' +
    '<button type="button" class="calc-picker-current" data-action="open-calc-picker" aria-haspopup="dialog" aria-expanded="' + (state.calcWin.picker ? 'true' : 'false') + '"><span class="calc-picker-current-icon">' + ico('calculator') + '</span><span class="calc-picker-current-text"><span class="calc-picker-caption">当前计算器 · 点击更换</span><strong>' + esc(cur.title || cur.name) + '</strong><span class="calc-picker-sub">' + esc((cur.category || '工程计算') + ' · ' + cur.name) + '</span></span><span class="calc-picker-arrow">更换 <span aria-hidden="true">›</span></span></button>' +
    '<div class="calc-meta"><span class="chip accent">' + esc(cur.category || '工程计算') + '</span><span class="chip violet">' + req.length + ' 个必填字段</span><span class="chip good">纯本地 · 确定性</span></div>' +
    '<h2 class="calc-form-title">' + esc(cur.title || cur.name) + '</h2><p class="calc-desc">' + esc(cur.description || '') + '</p>' +
    '<form data-form="calc" novalidate><div class="form-grid">' + fields + '</div><div class="calc-actions"><button type="submit" class="btn primary"' + (state.calc.running ? ' disabled' : '') + '>' + ico('calculator') + (state.calc.running ? '计算中…' : '计算结果') + '</button><button type="button" class="btn" data-action="calc-reset">恢复示例参数</button>' + (ms ? '<span class="small faint">上次 ' + esc(fmtMs(ms)) + '</span>' : '') + '</div></form>' + resultHtml +
    '<div class="schema-note">数组/对象字段用 JSON 语法。这里是本地确定性计算，不含模型猜测；结果须结合假设与适用边界复核，也可在对话中让模型调用同一计算器。</div>' +
    '</div></section>' + calcPickerHtml();
}

function restoreCalcWindowPrefs() {
  try { const p = JSON.parse(localStorage.getItem('aeropilot.calcWindow') || 'null'); if (p && typeof p === 'object') { if (typeof p.open === 'boolean') state.calcWin.open = p.open; if (Number.isFinite(p.x)) state.calcWin.x = Math.round(p.x); if (Number.isFinite(p.y)) state.calcWin.y = Math.round(p.y); } } catch (e) {}
}
function saveCalcWindowPrefs() {
  try { localStorage.setItem('aeropilot.calcWindow', JSON.stringify({ open: !!state.calcWin.open, x: state.calcWin.x, y: state.calcWin.y })); } catch (e) {}
}
function ensureCalcWindowInBounds() {
  const w = document.querySelector('.calc-window'); const host = w && w.parentElement; if (!w || !host) return;
  if (state.calcWin.x == null || state.calcWin.y == null) return;
  const maxX = Math.max(8, host.clientWidth - w.offsetWidth - 8); const maxY = Math.max(8, host.clientHeight - w.offsetHeight - 8);
  const x = Math.min(Math.max(8, Number(state.calcWin.x) || 8), maxX); const y = Math.min(Math.max(8, Number(state.calcWin.y) || 8), maxY);
  if (x !== state.calcWin.x || y !== state.calcWin.y) { state.calcWin.x = x; state.calcWin.y = y; saveCalcWindowPrefs(); }
  w.style.left = x + 'px'; w.style.top = y + 'px'; w.style.right = 'auto'; w.style.bottom = 'auto';
}
let calcDragState = null;
function finishCalcDrag(ev) {
  const d = calcDragState; if (!d) return; if (ev && ev.pointerId !== undefined && ev.pointerId !== d.pointerId) return;
  d.win.classList.remove('is-dragging'); document.body.classList.remove('calc-window-dragging');
  try { d.head.releasePointerCapture(d.pointerId); } catch (e) {}
  calcDragState = null; ensureCalcWindowInBounds(); saveCalcWindowPrefs();
}
let previewDragState = null;
function beginPreviewResize(ev, rz) {
  const sb = document.querySelector('.preview-sidebar'); const body = document.querySelector('.chat-body'); if (!sb || !body) return;
  const rect = sb.getBoundingClientRect();
  previewDragState = { pointerId: ev.pointerId, startX: ev.clientX, startW: rect.width, sb: sb, body: body, raf: 0 };
  sb.classList.add('is-resizing'); document.body.classList.add('preview-resizing');
  ev.preventDefault();
}
function movePreviewResize(ev) {
  const d = previewDragState; if (!d || ev.pointerId !== d.pointerId) return; ev.preventDefault();
  const w = previewWidthClamped(d.startW + (d.startX - ev.clientX));
  state.preview.width = w;
  d.body.style.setProperty('--preview-w', w + 'px');
  d.sb.style.width = w + 'px';
  if (!d.raf) d.raf = requestAnimationFrame(function () { if (previewDragState) previewDragState.raf = 0; syncWebBrowserView(); });
}
function finishPreviewResize(ev) {
  const d = previewDragState; if (!d) return; if (ev && ev.pointerId !== undefined && ev.pointerId !== d.pointerId) return;
  if (d.raf) { cancelAnimationFrame(d.raf); d.raf = 0; }
  d.sb.classList.remove('is-resizing'); document.body.classList.remove('preview-resizing');
  previewDragState = null; savePreviewWidth(); syncWebBrowserView();
}

/* ───────── 视图：领域技能 ───────── */
function skillsViewHtml() {
  const list = state.skills || []; const sk = state.skillView; const d = sk.data;
  const listHtml = list.map(function (s) {
    return '<button type="button" class="skill-item' + (s.name === sk.name ? ' active' : '') + '" data-action="select-skill" data-skill-name="' + esc(s.name) + '"><div class="s-title">' + ico('book') + esc(s.title || s.name) + '</div><div class="s-desc">' + esc(s.description || '') + '</div><div class="s-name">' + esc(s.name) + '</div></button>';
  }).join('');
  let reader = '';
  if (!list.length) reader = '<div class="empty-note">没有启用的领域技能。请到「插件」页面启用 mission-skills 技能包。</div>';
  else if (!sk.name) reader = '<div class="empty-note">从左侧选择一项技能开始阅读。</div>';
  else if (sk.loading && !d) reader = '<div class="empty-note"><span class="live-orb" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>正在读取技能文档…</div>';
  else if (sk.error) reader = '<div class="empty-note">读取失败：' + esc(sk.error) + '</div>';
  else if (d) reader = '<section class="panel skill-reader"><div class="skill-reader-head"><div class="topbar-kicker">DOMAIN SKILL</div><h2 class="skill-reader-title">' + esc(d.title || d.name) + '</h2><p class="panel-desc">' + esc(d.description || '') + '</p><div class="row wrap" style="margin-top:9px"><span class="chip violet">' + ico('book') + esc(d.name) + '</span>' + (d.pluginId ? '<span class="chip">' + esc(d.pluginId) + '</span>' : '') + '<span class="chip good">随对话按需加载</span></div></div><div class="md">' + markdown(d.content || '') + '</div></section>';
  else reader = '<div class="empty-note">从左侧选择一项技能开始阅读。</div>';
  return topbarHtml('DOMAIN PLAYBOOKS', '领域技能', '工程方法、检查清单与任务流程 · 模型可按需加载到上下文', '<span class="chip violet">' + list.length + ' 项技能</span>') +
    '<div class="view-scroll"><div class="view-inner"><div class="alert" style="margin-bottom:18px">' + ico('book') + '<div>技能是显式可读的方法文档。对话中模型需调用 <code>load_skill</code> 才把内容载入上下文；也可以在这里直接阅读。<strong>模型仍可能出错，数值与结论要复核。</strong></div></div>' +
    '<div class="skill-layout"><aside class="skill-list">' + (listHtml || '') + '</aside><div>' + reader + '</div></div></div></div>';
}

/* ───────── 视图：插件与工具 ───────── */
function pluginCardHtml(p) {
  const tools = p.tools || []; const skills = p.skills || [];
  const toolChips = tools.length ? tools.map(function (t) { return '<span class="plugin-chip" title="' + esc(t.description || '') + '">' + esc(t.title || t.name) + '</span>'; }).join('') : '<span class="small faint">没有工具</span>';
  const skillChips = skills.length ? skills.map(function (s) { return '<span class="plugin-chip" title="' + esc(s.description || '') + '">' + esc(s.title || s.name) + '</span>'; }).join('') : '<span class="small faint">没有技能</span>';
  return '<article class="plugin-card' + (p.enabled ? '' : ' disabled') + '"><div class="plugin-top"><div class="plugin-icon"' + (p.accent ? ' style="color:' + esc(p.accent) + '"' : '') + '>' + ico(p.icon || 'plug') + '</div><div><h3 class="plugin-name">' + esc(p.name) + (p.builtin ? ' <span class="chip">内置</span>' : '') + '</h3><div class="plugin-id">' + esc(p.id) + ' · v' + esc(p.version) + '</div></div></div>' +
    '<div class="plugin-desc">' + esc(p.description || '') + '</div>' +
    '<div class="plugin-tags"><span class="chip ' + (p.enabled ? 'good' : 'warn') + '">' + (p.enabled ? '已启用' : '已停用') + '</span><span class="chip accent">' + tools.length + ' 工具</span><span class="chip violet">' + skills.length + ' 技能</span>' + (p.author ? '<span class="chip">' + esc(p.author) + '</span>' : '') + '</div>' +
    '<details class="fold"><summary><span class="fold-mark"></span> <span class="small muted">查看工具与技能</span></summary><div class="plugin-details-body"><div class="small faint">工具</div><div class="plugin-items">' + toolChips + '</div><div class="small faint">技能</div><div class="plugin-items">' + skillChips + '</div></div></details>' +
    '<div class="plugin-foot"><span class="small faint">' + (p.builtin ? '随 Axiom 交付 · 本地运行' : '独立插件') + '</span><button type="button" class="switch" role="switch" aria-checked="' + (p.enabled ? 'true' : 'false') + '" aria-label="' + (p.enabled ? '停用' : '启用') + '插件 ' + esc(p.name) + '" data-action="toggle-plugin" data-plugin-id="' + esc(p.id) + '"></button></div></article>';
}
function pluginsViewHtml() {
  const plugins = state.plugins || []; const enabled = plugins.filter(function (p) { return p.enabled; }).length;
  const tableRows = state.tools.length ? state.tools.map(function (t) {
    const p = plugins.find(function (x) { return x.id === t.pluginId; });
    return '<tr><td>' + esc(t.name) + '</td><td>' + esc(t.title || '工具') + ' <span class="chip">' + esc(riskLabel(t.risk)) + '</span><div class="small faint">' + esc(p ? p.name : (t.pluginId || '内置')) + (t.category ? ' · ' + esc(t.category) : '') + '</div></td><td>' + esc(t.description || '') + '</td></tr>';
  }).join('') : '<tr><td colspan="3" class="muted">当前没有可用工具。</td></tr>';
  return topbarHtml('PLUGIN RUNTIME', '插件与工具', '航空计算器、领域技能和本地代理工具 · 可按需启停', '<button type="button" class="btn subtle" data-action="reload-plugins">' + ico('refresh') + '<span class="btn-label">重新加载插件</span></button>') +
    '<div class="view-scroll"><div class="view-inner"><div class="alert" style="margin-bottom:18px">' + ico('plug') + '<div>插件从本地 <code>plugins/</code> 目录加载。停用插件后，其工具与技能会立即从模型可用列表移除；正在执行的会话不受影响。<strong>本机插件不是沙箱：只启用你信任的本地插件。</strong></div></div>' +
    dshPluginPanelHtml() +
    '<div class="row wrap" style="margin-bottom:12px"><span class="chip good">' + enabled + ' / ' + plugins.length + ' 个插件已启用</span><span class="chip accent">' + state.tools.length + ' 个可用工具</span><span class="chip violet">' + state.skills.length + ' 项技能</span></div>' +
    (plugins.length ? '<div class="plugin-grid">' + plugins.map(pluginCardHtml).join('') + '</div>' : '<div class="empty-note">未发现插件。</div>') +
    '<h2 class="section-title">当前可用工具 <span class="count">' + state.tools.length + '</span></h2><div class="panel tight tools-table-wrap"><table class="tools-table"><tbody>' + tableRows + '</tbody></table></div>' +
    '<p class="schema-note" style="margin-top:14px">内置工具包含 list_directory / read_file / write_file / edit_file / search_files / run_powershell / load_skill；写文件与执行命令需要按审批策略确认（或切到「自动执行」）。</p></div></div>';
}

/* ───────── 视图：工作区与文件 ───────── */
function wsTreeHtml() {
  const text = state.ws.tree || '';
  const lines = String(text).split(/\r?\n/).filter(Boolean);
  const head = lines.find(function (l) { return l.startsWith('工作区: '); }) || '';
  const base = head ? head.slice('工作区: '.length).replace(/\\/g, '/').replace(/\/+$/, '') : '';
  let rows = ''; let shown = 0;
  for (const line of lines) {
    if (/^(工作区:|共 |…|（空目录）|文件 )/.test(line)) continue;
    const isDir = line.endsWith('/');
    let p = line; let size = '';
    if (isDir) p = p.slice(0, -1);
    else {
      const m = line.match(/^(.*) {2}([0-9][0-9.]* ?(?:[A-Za-z]+)?)$/);
      if (m) { p = m[1]; size = m[2]; }
    }
    if (!p) continue;
    let depth = Math.max(0, p.split('/').length - 1);
    if (base && base !== '.' && p.indexOf(base + '/') === 0) depth = Math.max(0, p.slice(base.length + 1).split('/').length - 1);
    const pad = 6 + depth * 16;
    shown++;
    rows += '<button type="button" class="tree-row ' + (isDir ? 'tree-dir' : 'tree-file') + '" style="padding-left:' + pad + 'px" data-action="' + (isDir ? 'ws-enter-dir' : 'open-ws-file') + '" data-path="' + esc(p) + '" title="' + esc((isDir ? '打开目录 ' : '预览文件 ') + p) + '">' + ico(isDir ? 'folder' : 'file') + '<span class="tree-meta">' + esc(p) + (isDir ? '/' : '') + '</span>' + (size ? '<span class="tree-size">' + esc(size) + '</span>' : '') + '</button>';
  }
  if (!shown) return '<pre class="tree-pre">' + esc(text) + '</pre>';
  const footer = lines.find(function (l) { return l.startsWith('共 '); }) || '';
  const truncated = lines.some(function (l) { return l.startsWith('…（条目超过'); });
  return '<div class="tree-list" aria-label="工作区文件树">' + rows + '</div>' + (footer || truncated ? '<div class="small faint" style="margin-top:8px">' + esc(footer) + (truncated ? ' · 文件树已截断，可在上方输入子目录继续查看' : '') + '</div>' : '');
}

function workspaceViewHtml() {
  const list = state.boot.workspaces || [];
  const w = list.find(function (x) { return x.id === state.ws.activeId; }) || list[0] || null;
  if (w && state.ws.activeId !== w.id) state.ws.activeId = w.id;
  const categories = Array.from(new Set(list.map(workspaceCategoryName))).sort(sortWorkspaceCategories);
  const categoryFilter = state.ws.categoryFilter && (state.ws.categoryFilter === 'all' || categories.includes(state.ws.categoryFilter)) ? state.ws.categoryFilter : 'all';
  if (state.ws.categoryFilter !== categoryFilter) state.ws.categoryFilter = categoryFilter;
  const filteredList = categoryFilter === 'all' ? list : list.filter(function (item) { return workspaceCategoryName(item) === categoryFilter; });
  const grouped = new Map();
  for (const item of filteredList) { const cat = workspaceCategoryName(item); if (!grouped.has(cat)) grouped.set(cat, []); grouped.get(cat).push(item); }
  const cards = Array.from(grouped.keys()).sort(sortWorkspaceCategories).map(function (cat) {
    return '<div class="ws-group-heading"><span>' + esc(cat) + '</span><span class="ws-group-count">' + grouped.get(cat).length + '</span></div>' + grouped.get(cat).map(function (item) {
      return '<div class="ws-card' + (item.id === state.ws.activeId ? ' active' : '') + '"><button type="button" class="ws-card-select" data-action="select-workspace" data-workspace-id="' + esc(item.id) + '" title="打开工作区：' + esc(item.name) + '"><span class="wicon">' + ico('folder') + '</span><span class="ws-card-body"><span class="wname">' + esc(item.name) + (item.isDefault ? ' <span class="chip">默认</span>' : '') + '</span><span class="wpath">' + esc(item.path) + '</span></span></button><button type="button" class="ws-cat-edit" data-action="edit-workspace-category" data-workspace-id="' + esc(item.id) + '" title="设置「' + esc(item.name) + '」的分类" aria-label="设置工作区分类">分类 · ' + esc(cat) + '</button></div>';
    }).join('');
  }).join('');
  const filterHtml = '<div class="ws-filter"><label for="ws-category-filter">按分类查看</label><select id="ws-category-filter" class="select" aria-label="按分类筛选工作区"><option value="all"' + (categoryFilter === 'all' ? ' selected' : '') + '>全部工作区（' + list.length + '）</option>' + categories.map(function (cat) { return '<option value="' + esc(cat) + '"' + (categoryFilter === cat ? ' selected' : '') + '>' + esc(cat) + '</option>'; }).join('') + '</select></div>';
  const catOptions = '<datalist id="ws-category-options">' + categories.filter(function (c) { return c !== '未分类'; }).map(function (c) { return '<option value="' + esc(c) + '"></option>'; }).join('') + '</datalist>';
  const createForm = '<form class="ws-create" data-form="ws-create"><div class="small faint">新建或接入工作区</div>' +
    '<input id="ws-new-name" class="input" type="text" maxlength="60" placeholder="工作区名称（例如：推进组）" aria-label="工作区名称" autocomplete="off">' +
    '<div class="ws-dir-row"><input id="ws-new-dir" class="input" type="text" placeholder="已有目录的绝对路径（可选）" aria-label="已有目录的绝对路径" autocomplete="off"><button type="button" class="btn ws-browse-btn" data-action="browse-workspace-dir" title="浏览并选择本机文件夹">' + ico('folder') + '浏览…</button></div>' +
    '<input id="ws-new-category" class="input" type="text" maxlength="30" list="ws-category-options" placeholder="分类（可选，例如：推进 / 飞控）" aria-label="工作区分类" autocomplete="off">' + catOptions +
    '<button type="submit" class="btn primary block">' + ico('plus') + '创建工作区</button>' +
    '</form>';
  let right = '<div class="empty-note">还没有工作区。先在左侧创建一个本地工作区。</div>';
  if (w) {
    const depths = [1, 2, 3, 4].map(function (d) { return '<option value="' + d + '"' + (Number(state.ws.treeDepth) === d ? ' selected' : '') + '>' + d + ' 层</option>'; }).join('');
    let treeBlock;
    if (state.ws.loadingTree) treeBlock = '<div class="empty-note"><span class="live-orb" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>正在读取文件树…</div>';
    else if (state.ws.treeError) treeBlock = '<div class="calc-result error" role="alert"><div class="calc-result-head"><span>目录读取失败</span><span class="chip bad">错误</span></div>' + esc(state.ws.treeError) + '</div>';
    else if (state.ws.tree) treeBlock = wsTreeHtml();
    else treeBlock = '<div class="empty-note">输入路径后点「刷新」读取目录。</div>';
    let fileBlock;
    if (state.ws.loadingFile) fileBlock = '<div class="empty-note"><span class="live-orb" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>正在读取文件预览…</div>';
    else if (state.ws.fileError) fileBlock = '<div class="calc-result error" role="alert"><div class="calc-result-head"><span>文件读取失败</span><span class="chip bad">错误</span></div>' + esc(state.ws.fileError) + '</div>';
    else if (state.ws.file && typeof state.ws.file === 'object' && state.ws.file.image) fileBlock = '<div class="ws-image-wrap"><img class="ws-image" src="' + esc(state.ws.file.url) + '" alt="' + esc(state.ws.file.path) + '" loading="lazy"><div class="small faint" style="margin-top:8px">' + esc(state.ws.file.path) + ' · 本地图片预览（PNG/JPG，最多 25MB）</div></div>';
    else if (state.ws.file != null) fileBlock = '<pre class="file-pre">' + esc(state.ws.file) + '</pre>';
    else fileBlock = '<div class="empty-note">点击文件树中的文件，或输入相对/绝对路径后读取。预览为只读，不会修改文件。</div>';
    right = '<div class="stack">' +
      '<section class="panel"><div class="panel-head"><div><div class="panel-title">' + ico('folder') + '工作区文件树</div><div class="panel-desc">' + esc(w.name) + ' · ' + esc(w.path) + '</div></div><span class="chip good">只读查看</span></div>' +
      '<form class="file-bar" data-form="ws-tree"><input id="ws-tree-path" class="input" type="text" value="' + esc(state.ws.treePath || '.') + '" aria-label="文件树路径" placeholder="输入目录路径（. 表示工作区根；沙箱关闭时可输入绝对路径）" autocomplete="off"><label class="mini-field">深度 <select id="ws-tree-depth" class="select">' + depths + '</select></label><button class="btn" type="submit">' + ico('refresh') + '刷新</button></form>' + treeBlock + '</section>' +
      '<section class="panel"><div class="panel-head"><div><div class="panel-title">' + ico('file') + '文件预览</div><div class="panel-desc">只读预览 · 每次最多 300 行 · 写文件通过对话工具并在审批下进行</div></div><span class="chip">只读</span></div>' +
      '<form class="file-bar" data-form="ws-file"><input id="ws-file-path" class="input" type="text" value="' + esc(state.ws.filePath || '') + '" aria-label="待预览文件路径" placeholder="输入路径，例如 README.md 或绝对路径" autocomplete="off"><button class="btn" type="submit">读取文件</button></form>' + fileBlock + '</section></div>';
  }
  return topbarHtml('LOCAL WORKSPACE', '工作区与文件', '本地文件树的只读查看 · 模型经工具读写你的任务工作区', '<span class="chip accent">' + list.length + ' 个工作区</span>') +
    '<div class="view-scroll"><div class="view-inner"><div class="ws-layout"><aside class="ws-list"><div class="section-title">选择工作区 <span class="count">' + list.length + '</span></div>' + filterHtml + (cards || '<div class="empty-note">' + (list.length ? '这个分类下暂无工作区。' : '暂无工作区') + '</div>') + createForm + '</aside>' + right + '</div></div></div>';
}

/* ───────── 视图：模型、供应商与加密密钥 ───────── */
function providerBadgeText(p) {
  if (p.kind === 'mock') return 'DEMO';
  const latin = String(p.name || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
  return latin || String(p.name || 'AI').slice(0, 2);
}
function providerStateChip(p) {
  if (p.kind === 'mock') return '<span class="chip accent">演示 · 无需 Key</span>';
  if (p.hasKey) return '<span class="chip good">' + ico('lock') + 'Key 已加密</span>';
  if (providerNeedsKey(p)) return '<span class="chip warn">未设 Key</span>';
  return '<span class="chip good">本机 · 通常无需 Key</span>';
}
function providerProtocolBadge(p) {
  if (!p || p.kind === 'mock') return '';
  return p.protocol === 'anthropic' ? '<span class="chip accent">Anthropic 原生协议</span>' : '<span class="chip">OpenAI 兼容</span>';
}
function providerProtocolOptions(selected) {
  const cur = selected === 'anthropic' ? 'anthropic' : 'openai';
  return '<option value="openai"' + (cur === 'openai' ? ' selected' : '') + '>OpenAI 兼容（Chat Completions）</option>' +
    '<option value="anthropic"' + (cur === 'anthropic' ? ' selected' : '') + '>Anthropic 原生（Messages）</option>';
}
function providerBalanceHtml(p) {
  const id = esc(p.id);
  const b = (state.providerBalances && state.providerBalances[p.id]) || {};
  const data = b.data || null;
  const balances = data && Array.isArray(data.balances) ? data.balances : [];
  const hasKey = !!p.hasKey;
  const loading = !!b.loading;
  const btnLabel = loading ? '查询中…' : (data ? '刷新余额' : '查询余额');
  const btn = '<button type="button" class="btn sm' + (data ? '' : ' primary') + '" data-action="query-balance" data-provider-id="' + id + '"' + (loading || !hasKey ? ' disabled' : '') + '>' + ico(data ? 'refresh' : 'gauge') + btnLabel + '</button>';
  let body;
  if (!hasKey) {
    body = '<div class="balance-state">先保存 DeepSeek API Key，之后可在这里只读查询账户余额。</div>';
  } else if (loading) {
    body = '<div class="balance-state"><span class="mini-spinner" aria-hidden="true"></span>正在查询 DeepSeek 余额接口…</div>';
  } else if (b.error) {
    body = '<div class="balance-error" role="alert"><strong>余额查询失败</strong> · ' + esc(b.error) + '</div>';
  } else if (data) {
    body = balances.length ? '<div class="balance-list">' + balances.map(function (x) {
      const cur = String(x.currency || '').toUpperCase();
      const symbol = cur === 'CNY' ? '¥' : (cur === 'USD' ? '$' : '');
      return '<div class="balance-item"><div class="balance-total">' + (symbol ? '<span class="balance-symbol">' + symbol + '</span>' : '') + esc(x.totalBalance || '0') + '<span class="balance-code">' + esc(cur || '余额') + '</span></div>' +
        '<div class="balance-sub">充值余额 ' + esc(x.toppedUpBalance || '0') + ' · 赠金余额 ' + esc(x.grantedBalance || '0') + '</div></div>';
    }).join('') + '</div>' : '<div class="balance-state">接口已返回，但账户没有可显示的余额明细。</div>';
  } else {
    body = '<div class="balance-state">点击「查询余额」，使用已加密保存的 Key 读取 DeepSeek 账户余额。只读，不进入模型上下文。</div>';
  }
  let foot = '';
  if (data) foot = '<div class="balance-foot"><span class="chip ' + (data.isAvailable ? 'good' : 'warn') + '">' + (data.isAvailable ? '可用于 API 调用' : '当前不可用于 API 调用') + '</span><span class="balance-time">' + esc(fmtDate(data.fetchedAt)) + ' 查询</span></div>';
  return '<div class="full provider-balance" aria-label="DeepSeek 账户余额"><div class="balance-head"><div><div class="balance-title">' + ico('gauge') + '账户余额</div><div class="balance-desc">DeepSeek 余额接口 · 只读 · 不进入模型上下文</div></div>' + btn + '</div>' + body + foot + '</div>';
}

function settingsProviderHtml(p) {
  const id = esc(p.id); const isDefault = state.boot.settings.defaultProviderId === p.id; const isMock = p.kind === 'mock'; const dis = isMock ? ' disabled' : ''; const proto = p.protocol === 'anthropic' ? 'anthropic' : 'openai'; const protoLabel = proto === 'anthropic' ? 'Anthropic Messages' : 'OpenAI 兼容';
  let keyBlock;
  if (isMock) {
    keyBlock = '<div class="full provider-detail-block"><div class="hint">演示模型在本机生成示例回复，不调用网络，也不需要 API Key。可用于体验工具调用与审批流程。</div></div>';
  } else {
    keyBlock = '<div class="full provider-detail-block"><label for="provider-key-' + id + '">API Key 加密凭据</label>' +
      '<form class="provider-keyform" data-form="provider-key" data-provider-id="' + id + '"><input class="input" id="provider-key-' + id + '" type="password" name="value" placeholder="' + (p.hasKey ? '已加密保存，输入新值可替换…' : '输入 API Key（不会回显）') + '" autocomplete="new-password" spellcheck="false">' +
      '<button type="submit" class="btn primary">' + ico('lock') + (p.hasKey ? '更新并加密' : '加密保存') + '</button></form>' +
      '<div class="hint">经 Windows DPAPI CurrentUser + 应用熵加密保存，界面不会回显明文。' + (p.hasKey ? ' <button type="button" class="btn sm subtle" data-action="delete-key" data-provider-id="' + id + '">删除已存 Key</button>' : '') + '</div>' +
      (providerNeedsKey(p) ? '' : '<div class="hint">这个地址在本机或局域网直连，通常无需 API Key。</div>') + '</div>';
  }
  const balanceBlock = providerSupportsBalance(p) ? providerBalanceHtml(p) : '';
  const models = Array.isArray(p.models) ? p.models : [];
  const activeModel = models.find(function (m) { return m.id === p.model; });
  const modelPresetHtml = models.length ? '<div class="full model-presets"><div class="small faint">DeepSeek 官方模型 · 点击填入，保存后生效（2026-12-18 核对官方文档）</div><div class="model-preset-list">' + models.map(function (m) {
    return '<button type="button" class="model-preset' + (m.id === p.model ? ' active' : '') + '" data-action="pick-provider-model" data-provider-id="' + id + '" data-model="' + esc(m.id) + '"><span class="mp-top"><b>' + esc(m.name || m.id) + '</b><span class="chip accent">' + esc(m.badge || '') + '</span></span><span class="mp-id">' + esc(m.id) + ' · ' + esc(m.contextWindow || 0) + ' tokens</span><span class="mp-desc">' + esc(m.summary || '') + '</span></button>';
  }).join('') + '</div><div class="small faint">官方说明：1M 上下文，最大输出 384K，思考模式默认开启。Axiom 对 DeepSeek 会在多轮工具调用中自动回传 reasoning_content。</div></div>' : '';
  const editBlock = '<form class="full provider-detail-block" data-form="edit-provider" data-provider-id="' + id + '"><div class="small faint">连接与模型参数</div><div class="form-grid">' + modelPresetHtml +
        (isMock ? '' : '<div class="field"><label for="provider-protocol-' + id + '">接口协议</label><select id="provider-protocol-' + id + '" name="protocol" class="select">' + providerProtocolOptions(proto) + '</select><div class="hint">Anthropic 原生使用 /v1/messages 与 x-api-key；OpenAI 兼容使用 Chat Completions。</div></div>') +
    '<div class="field"><label for="provider-name-' + id + '">显示名称</label><input id="provider-name-' + id + '" name="name" class="input" type="text" value="' + esc(p.name) + '" maxlength="60"></div>' +
    '<div class="field"><label for="provider-model-' + id + '">模型名</label><input id="provider-model-' + id + '" name="model" class="input" type="text" value="' + esc(p.model) + '"' + dis + '></div>' +
    '<div class="field full"><label for="provider-baseurl-' + id + '">接口地址（' + protoLabel + '）</label><input id="provider-baseurl-' + id + '" name="baseUrl" class="input" type="text" value="' + esc(p.baseUrl || '') + '" placeholder="https://…/v1"' + dis + '></div>' +
    '<div class="field"><label for="provider-cw-' + id + '">上下文窗口（tokens）</label><input id="provider-cw-' + id + '" name="contextWindow" class="input" type="number" min="1024" max="10000000" step="1" value="' + esc(p.contextWindow || '') + '"' + dis + '></div>' +
    '<div class="field"><label for="provider-note-' + id + '">备注</label><input id="provider-note-' + id + '" name="note" class="input" type="text" value="' + esc(p.note || '') + '" maxlength="300"></div>' +
    '</div><div class="calc-actions"><button type="submit" class="btn">保存供应商设置</button><span class="small faint">' + (isMock ? '演示模型不可修改接口地址、模型名和上下文窗口。' : (p.isPreset ? '内置供应商可按需改模型名或地址。' : '自定义供应商可修改。')) + '</span></div></form>';
  const remove = (isMock || p.isPreset) ? '<div class="full small faint">内置供应商不可删除；可改名、改模型、改地址和加密保存自己的 Key。</div>' : '<div class="full row wrap"><button type="button" class="btn danger sm" data-action="delete-provider" data-provider-id="' + id + '"' + (isDefault ? ' disabled' : '') + '>' + ico('trash') + '删除这个自定义供应商</button><span class="hint">仅在不是默认供应商、且没有会话引用时可删除。删除会一并移除它绑定的密钥；改为默认前请先删除。</span></div>';
  const header = '<div class="provider-main"><div class="provider-badge">' + esc(providerBadgeText(p)) + '</div><div class="provider-info"><div class="provider-name">' + esc(p.name) + (isDefault ? ' <span class="chip accent">默认</span>' : '') + (p.isPreset ? ' <span class="chip">内置</span>' : '') + providerStateChip(p) + (isMock ? '' : ' ' + providerProtocolBadge(p)) + '</div>' +
    '<div class="provider-model">' + esc(p.model || '—') + (activeModel ? ' · ' + esc(activeModel.name) : '') + (isMock ? ' · 本地演示，不联网' : ' · ' + esc(p.baseUrl || '—')) + '</div>' +
    (p.note ? '<div class="small muted" style="margin-top:5px;line-height:1.6">' + esc(p.note) + '</div>' : '') + '</div>' +
    '<div class="provider-actions">' + (!isDefault ? '<button type="button" class="btn sm subtle" data-action="set-default-provider" data-provider-id="' + id + '">设为默认</button>' : '') + '</div></div>';
  return '<article class="provider-card">' + header + '<details class="fold provider-fold"' + (state._openProvider === p.id ? ' open' : '') + '><summary><span class="fold-mark"></span> 管理密钥与连接参数</summary><div class="provider-detail">' + keyBlock + balanceBlock + editBlock + remove + '</div></details></article>';
}

function settingsContextCompressionHtml() {
  const st = (state.boot && state.boot.settings) || {};
  const cc = st.contextCompression || {};
  const on = cc.enabled === true;
  const runtime = (state.boot && state.boot.contextCompression) || {};
  const running = runtime.running === true;
  const runtimeError = runtime.error ? String(runtime.error) : '';
  const status = running ? '<span class="chip good" id="cc-runtime-status">运行中</span>' : (on ? '<span class="chip warn" id="cc-runtime-status">已启用 · 未运行</span>' : '<span class="chip" id="cc-runtime-status">已关闭</span>');
  let meta = '';
  if (running) {
    const bits = [];
    if (runtime.endpoint) bits.push('本地端点 <code>' + esc(runtime.endpoint) + '</code>');
    if (runtime.version) bits.push('版本 ' + esc(String(runtime.version)));
    if (runtime.pid) bits.push('PID ' + esc(String(runtime.pid)));
    meta = '<div class="cc-meta">' + bits.join(' <span class="cc-dot">·</span> ') + '</div>';
  }
  const errorBox = runtimeError ? '<div class="alert warn cc-error" role="alert">' + ico('alert') + '<div><strong>上下文压缩代理启动或运行失败。</strong> ' + esc(runtimeError) + '</div></div>' : '';
  const whenOn = on
    ? (running ? '已启用。除演示模型外的聊天请求会先经过这个本地代理；费用仍由模型供应商按调用计。' : '已启用，但本地代理当前没有运行。请重新保存本设置，或查看下方错误并检查本机端口和安装文件。')
    : '当前关闭。开启后，除演示模型外的聊天请求会改经本机回环的 billion-context 代理；它只改变发送给模型的上下文，不改本地会话原文。点击保存前不会发起任何请求。';
  const details = '<details class="fold cc-details"><summary><span class="fold-mark"></span> billion-context 会做什么</summary><div class="cc-details-body">' +
    '<p>由本地代理按会话处理长上下文：模型可在对话中调用 compress、decompress、search_context 等压缩/检索工具，代理会处理这些工具调用并把结果交还给模型。</p>' +
    '<p>请求会带会话 ID 经本机回环转发，代理状态与日志隔离在 <code>data/billion-context</code>；停用后立即恢复直连。压缩会改变请求前缀，因此在长会话中开启、关闭或让代理改写历史后，下一次请求可能冷启动缓存。</p></div></details>';
  return '<h2 class="section-title">上下文压缩 <span class="count">billion-context</span></h2>' +
    '<div class="panel cc-panel" id="context-compression">' +
    '<div class="panel-head"><div><div class="panel-title">' + ico('gauge') + '长对话上下文压缩 <span class="chip accent">本地代理</span> ' + status + '</div>' +
    '<div class="panel-desc">通过本地回环代理启用 billion-context 的上下文压缩能力。只改发出给模型的内容，不改本地会话原文。</div></div></div>' +
    '<form data-form="context-compression">' +
    '<label class="perm-check"><input type="checkbox" id="set-context-compression" name="enabled"' + (on ? ' checked' : '') + '><span><strong>启用 billion-context 上下文压缩</strong><span class="hint">' + whenOn + '</span></span></label>' +
    meta + errorBox + details +
    '<div class="calc-actions"><button type="submit" class="btn primary">' + ico('check') + '保存上下文压缩设置</button><span class="small faint">由本机 Axiom 管理代理进程；重启后按此开关自动恢复。</span></div>' +
    '</form></div>';
}

function settingsViewProvidersHtml() {
  const st = state.boot.settings; const providers = st.providers || []; const vault = state.boot.vault || { stats: {}, entries: [] }; const entries = vault.entries || []; const vcount = (vault.stats && vault.stats.count) || entries.length;
  const vaultRows = entries.length ? entries.map(function (e) {
    const p = providers.find(function (x) { return x.id === e.providerId; });
    const inUse = !!(p && p.hasKey);
    return '<div class="vault-item"><span class="vid">' + esc(e.id) + '</span><span class="vinfo">' + esc(p ? p.name : '未绑定供应商') + ' · ' + esc(e.label || '未命名') + ' · 更新于 ' + esc(fmtDate(e.updatedAt)) + (inUse ? ' <span class="chip good">绑定中</span>' : '') + '</span><button type="button" class="btn sm subtle" data-action="delete-vault-entry" data-vault-id="' + esc(e.id) + '"' + (inUse ? ' disabled title="该密钥正被供应商使用，请先在对应供应商处删除或更换 Key"' : '') + '>删除</button></div>';
  }).join('') : '<div class="empty-note">还没有保存任何密钥。在上方非演示供应商的「管理密钥与连接参数」中保存。</div>';
  const addForm = '<details class="fold panel" style="margin-top:14px"><summary><span class="fold-mark"></span><span class="panel-title" style="display:inline">添加自定义供应商</span> <span class="small faint">· OpenAI 兼容 / Anthropic 原生 Messages</span></summary>' +
    '<p class="panel-desc" style="margin-top:10px">适合自建网关、Azure、OpenRouter 或其他 OpenAI 兼容 / Anthropic Messages 兼容接口。添加后，请在供应商卡片中单独加密保存 API Key。</p>' +
    '<form data-form="add-provider"><div class="form-grid">' +
        '<div class="field"><label for="add-provider-protocol">接口协议</label><select id="add-provider-protocol" name="protocol" class="select">' + providerProtocolOptions('openai') + '</select><div class="hint">Anthropic 原生与 OpenAI 兼容接口二选一。</div></div>' +
    '<div class="field"><label for="add-provider-name">显示名称</label><input class="input" id="add-provider-name" name="name" type="text" maxlength="60" placeholder="例如：本地研究网关" required></div>' +
    '<div class="field"><label for="add-provider-model">模型名</label><input class="input" id="add-provider-model" name="model" type="text" maxlength="200" placeholder="例如：deepseek-flash" required></div>' +
    '<div class="field full"><label for="add-provider-baseurl">接口地址（Base URL）</label><input class="input" id="add-provider-baseurl" name="baseUrl" type="text" placeholder="https://api.example.com/v1" required></div>' +
    '<div class="field"><label for="add-provider-cw">上下文窗口（tokens）</label><input class="input" id="add-provider-cw" name="contextWindow" type="number" min="1024" max="10000000" step="1" value="128000"></div>' +
    '<div class="field"><label for="add-provider-note">备注</label><input class="input" id="add-provider-note" name="note" type="text" maxlength="300" placeholder="可选"></div>' +
    '</div><div class="calc-actions"><button type="submit" class="btn primary">' + ico('plus') + '添加供应商</button><span class="small faint">API Key 不在此表单里提交。</span></div></form></details>';
  const gs = '<h2 class="section-title">全局运行参数</h2><div class="panel"><p class="panel-desc" style="margin-bottom:12px">默认供应商与审批模式只影响新会话，或会话选择「跟随全局」时；已有会话可单独覆盖。</p>' +
    '<form data-form="global-settings"><div class="form-grid settings-grid">' +
    '<div class="field"><label for="set-default-provider">默认供应商</label><select id="set-default-provider" class="select">' + providerSelectOptions(st.defaultProviderId) + '</select><div class="hint">新任务默认使用的模型。</div></div>' +
    '<div class="field"><label for="set-approval-mode">全局审批策略</label><select id="set-approval-mode" class="select mode">' + modeSelectOptions(st.approvalMode, false) + '</select><div class="hint">ask：写文件与执行命令逐项确认；readonly：只读工具；auto：自动执行，请谨慎。</div></div>' +
    '<div class="field"><label for="set-max-steps">最大推理步数</label><input class="input" id="set-max-steps" type="number" min="0" max="1000" step="1" value="' + esc(st.maxSteps) + '"><div class="hint">0 表示不限制（默认）。正整数为每轮最多推理步数（1–1000），每次工具往返算一步。</div></div>' +
    '<div class="field"><label for="set-temperature">temperature</label><input class="input" id="set-temperature" type="number" min="0" max="2" step="0.05" value="' + esc(st.temperature) + '"><div class="hint">0–2，默认 0.2；工程计算建议保持较低值。</div></div>' +
    '<div class="field full"><label for="set-proxy">网络代理（可选）</label><input class="input" id="set-proxy" type="text" value="' + esc((st.network && st.network.proxy) || '') + '" placeholder="http://127.0.0.1:7890"><div class="hint">只支持 http:// 或 https:// 地址。保存后会更新当前服务进程的代理环境变量，并提示是否建议重启 Axiom。</div></div>' +
    '</div><div class="calc-actions"><button type="submit" class="btn primary">' + ico('check') + '保存运行设置</button><span class="small faint">参数写入本地 settings.json，不涉及云端。</span></div></form></div>';
  const vaultPanel = '<h2 class="section-title">加密密钥库 <span class="count">' + esc(vcount) + '</span></h2><div class="panel">' +
    '<div class="panel-head"><div><div class="panel-title">' + ico('lock') + 'Windows DPAPI 加密凭据</div><div class="panel-desc">' + esc(vault.stats && vault.stats.scheme ? vault.stats.scheme : 'Windows DPAPI CurrentUser') + ' · 仅当前 Windows 用户可解密</div></div><span class="chip good">' + esc(vcount) + ' 项</span></div>' +
    '<div class="vault-list">' + vaultRows + '</div>' +
    '<div class="small faint" style="margin-top:11px;line-height:1.7">密文存放在 Axiom 的 data/vault 目录；如复制到其他 Windows 用户或电脑，DPAPI 将无法解密。删除供应商 Key 或替换 Key 后，旧密钥文件会被清除或更新。</div></div>';
  const about = '<h2 class="section-title">关于与边界</h2><div class="about-grid">' +
    '<div class="about-card"><div class="num">v' + esc(state.boot.app.version || '') + '</div><div class="lbl">Axiom 本地版</div><div class="hint">独立服务 · 127.0.0.1:' + esc(state.boot.app.port || '') + '</div></div>' +
    '<div class="about-card"><div class="num">' + state.tools.length + '</div><div class="lbl">可用工具 · ' + state.skills.length + ' 项领域技能</div><div class="hint">' + state.plugins.filter(function (p) { return p.enabled; }).length + ' 个插件已启用</div></div>' +
    '<div class="about-card"><div class="num">' + esc(vcount) + '</div><div class="lbl">DPAPI 加密凭据</div><div class="hint">以当前 Windows 用户身份绑定</div></div></div>' +
    settingsInfoTip("本平台完全独立于 DSH，不写入 DSH 的配置、插件或会话目录。模型输出、工具参数与工程计算结果都需要人工复核；不要把概念估算当作经过验证的工程设计。", "平台与工程边界", { up: true });
  const titleTip = settingsInfoTip("<strong>密钥只会在本机加密保存。</strong>提交后经本机 API 交给 Axiom 服务，以 Windows DPAPI（当前用户 + 应用熵）加密落盘；界面与 API 永不回显明文。请保护好 Windows 账户并定期轮换 Key。", "密钥保存说明");
  return topbarHtml('SETTINGS · MODELS', '设置 · 模型与供应商', 'OpenAI 兼容 / Anthropic Messages · DPAPI 加密凭据 · 本地运行参数', '<span class="chip good">' + ico('lock') + '本地加密密钥库</span>', titleTip) +
    '<div class="view-scroll"><div class="view-inner">' + settingsTabsHtml('providers') +
    '<h2 class="section-title">模型与供应商 <span class="count">' + providers.length + '</span></h2><div class="provider-list">' + providers.map(settingsProviderHtml).join('') + '</div>' + addForm + gs + settingsContextCompressionHtml() + vaultPanel + about + '</div></div>';
}

/* ───────── 数据加载与视图辅助 ───────── */
function applyPluginPayload(r) {
  if (Array.isArray(r.plugins)) state.plugins = r.plugins;
  if (Array.isArray(r.skills)) state.skills = r.skills;
  if (Array.isArray(r.tools)) state.tools = r.tools;
  if (state.boot) { state.boot.plugins = state.plugins; state.boot.skills = state.skills; state.boot.tools = state.tools; }
  if (!hasSupervisorPlugins()) state.supervisorPanel = null;
  state.skillView.cache = {}; state.skillView.data = null; state.skillView.error = null; state.skillView.loading = false;
  syncCatalog(); renderApp();
}

async function ensureViewData() {
  if (!state.boot) return;
  if (state.view === 'skills') {
    if (!state.skills.length) return;
    const name = state.skillView.name || state.skills[0].name;
    if (state.skillView.name !== name) { await openSkill(name); return; }
    if (!state.skillView.data && !state.skillView.error && !state.skillView.loading) await openSkill(name);
  }
  if (state.view === 'workspace') {
    const list = state.boot.workspaces || [];
    if (!state.ws.activeId || !list.some(function (w) { return w.id === state.ws.activeId; })) state.ws.activeId = list[0] ? list[0].id : null;
    if (state.ws.activeId && state.ws.treeFor !== state.ws.activeId && !state.ws.loadingTree && !state.ws.treeError) await loadWorkspaceTree(state.ws.treePath || '.', state.ws.treeDepth || 2);
  }
  if (state.view === 'settings') {
    if (state.settingsTab === 'skills') {
      const avail = allowedSkillList();
      if (!avail.length) { if (state.skillView.name || state.skillView.data || state.skillView.loading) { state.skillView.name = null; state.skillView.data = null; state.skillView.error = null; state.skillView.loading = false; renderApp(); } }
      else if (!state.skillView.name || !avail.some(function (s) { return s.name === state.skillView.name; })) await openSkill(avail[0].name);
      else if (!state.skillView.data && !state.skillView.error && !state.skillView.loading) await openSkill(state.skillView.name);
    }
    else if (state.settingsTab === 'collab') { await loadCollab(); }
    else if (state.settingsTab === 'local') { if (!state.local.data && !state.local.loading) await loadLocalModels(); }
    else if (state.settingsTab === 'github') { if (!state.github.loading) await loadGithubStatus(); }
    else if (state.settingsTab === 'audit') { if (!state.audit.loading) await loadAudit(); }
  }
}

async function openSkill(name) {
  if (!name) return;
  state.skillView.name = name; state.skillView.error = null;
  const cached = state.skillView.cache[name];
  if (cached) { state.skillView.data = cached; state.skillView.loading = false; renderApp(); return; }
  state.skillView.data = null; state.skillView.loading = true; renderApp();
  try { const r = await api('/api/skills/' + encodeURIComponent(name)); if (state.skillView.name !== name) return; state.skillView.cache[name] = r; state.skillView.data = r; state.skillView.loading = false; state.skillView.error = null; }
  catch (e) { if (state.skillView.name !== name) return; state.skillView.loading = false; state.skillView.error = e.message || '读取失败'; state.skillView.data = null; }
  renderApp();
}

function resetWorkspacePanels(id) {
  state.ws.activeId = id || null;
  state.ws.tree = null; state.ws.treeFor = null; state.ws.treeError = null; state.ws.treePath = '.'; state.ws.treeDepth = 2; state.ws.loadingTree = false;
  state.ws.file = null; state.ws.filePath = ''; state.ws.fileError = null; state.ws.loadingFile = false;
  state.ws.treeSeq = (state.ws.treeSeq || 0) + 1; state.ws.fileSeq = (state.ws.fileSeq || 0) + 1;
}

async function switchWorkspaceTo(id) {
  if (!id || id === state.ws.activeId) return;
  resetWorkspacePanels(id); renderApp(); await loadWorkspaceTree('.', 2);
}

async function loadWorkspaceTree(pathArg, depthArg) {
  const id = state.ws.activeId; if (!id) return;
  let path = pathArg == null ? (state.ws.treePath || '.') : String(pathArg); path = path.trim() || '.';
  let depth = Number(depthArg == null ? state.ws.treeDepth : depthArg); if (!Number.isFinite(depth)) depth = 2; depth = Math.max(1, Math.min(4, Math.round(depth)));
  state.ws.treePath = path; state.ws.treeDepth = depth; state.ws.loadingTree = true; state.ws.treeError = null;
  state.ws.treeSeq = (state.ws.treeSeq || 0) + 1; const seq = state.ws.treeSeq;
  renderApp();
  try {
    const r = await api('/api/workspaces/' + encodeURIComponent(id) + '/tree?path=' + encodeURIComponent(path) + '&depth=' + depth);
    if (seq !== state.ws.treeSeq || state.ws.activeId !== id) return;
    state.ws.tree = r.text || ''; state.ws.treeFor = id; state.ws.loadingTree = false; state.ws.treeError = null;
  } catch (e) {
    if (seq !== state.ws.treeSeq || state.ws.activeId !== id) return;
    state.ws.tree = null; state.ws.treeFor = null; state.ws.loadingTree = false; state.ws.treeError = e.message || '读取目录失败';
  }
  renderApp();
}

async function loadWorkspaceFile(pathArg) {
  const id = state.ws.activeId; if (!id) return;
  const path = String(pathArg == null ? (state.ws.filePath || '') : pathArg).trim(); state.ws.filePath = path;
  if (!path) { state.ws.file = null; state.ws.loadingFile = false; state.ws.fileError = '请输入文件路径，例如 README.md'; renderApp(); return; }
  state.ws.loadingFile = true; state.ws.fileError = null; state.ws.file = null;
  state.ws.fileSeq = (state.ws.fileSeq || 0) + 1; const seq = state.ws.fileSeq;
  renderApp();
  if (/\.(png|jpe?g)$/i.test(path)) {
    const imageUrl = '/api/workspaces/' + encodeURIComponent(id) + '/raw?path=' + encodeURIComponent(path);
    try {
      const resp = await fetch(imageUrl, { cache: 'no-store' });
      if (seq !== state.ws.fileSeq || state.ws.activeId !== id) return;
      if (!resp.ok) { let detail = null; try { detail = await resp.json(); } catch (ignore) {} throw new Error((detail && detail.error) || ('图片读取失败：HTTP ' + resp.status)); }
      state.ws.file = { image: true, path: path, url: imageUrl }; state.ws.loadingFile = false; state.ws.fileError = null;
    } catch (e) {
      if (seq !== state.ws.fileSeq || state.ws.activeId !== id) return;
      state.ws.file = null; state.ws.loadingFile = false; state.ws.fileError = e.message || '图片读取失败';
    }
    renderApp(); return;
  }
  try {
    const r = await api('/api/workspaces/' + encodeURIComponent(id) + '/file?path=' + encodeURIComponent(path) + '&startLine=1&maxLines=300');
    if (seq !== state.ws.fileSeq || state.ws.activeId !== id) return;
    state.ws.file = r.text || ''; state.ws.loadingFile = false; state.ws.fileError = null;
  } catch (e) {
    if (seq !== state.ws.fileSeq || state.ws.activeId !== id) return;
    state.ws.file = null; state.ws.loadingFile = false; state.ws.fileError = e.message || '读取文件失败';
  }
  renderApp();
}

/* ───────── 计算台、发送、审批与任务动作 ───────── */
async function runCalc(form) {
  const name = state.calc.name; const tool = aeroTools().find(function (t) { return t.name === name; });
  if (!tool) { toast('计算器不可用，请确认 aerospace-core 插件已启用', 'error'); return; }
  const schema = tool.parameters || {}; const props = schema.properties || {}; const required = new Set(schema.required || []);
  const els = Array.prototype.slice.call(form.querySelectorAll('[data-calc-field]'));
  const draft = {}; const args = {}; let err = null;
  for (const key of Object.keys(props)) {
    const el = els.find(function (x) { return x.getAttribute('data-calc-field') === key; });
    const raw = el ? el.value : ''; draft[key] = raw; const def = props[key] || {}; const s = String(raw == null ? '' : raw).trim();
    if (s === '') { if (required.has(key)) err = err || ('参数「' + key + '」为必填项'); continue; }
    const type = def.type || 'string';
    if (type === 'number' || type === 'integer') {
      const n = Number(s);
      if (!Number.isFinite(n)) { err = err || ('参数「' + key + '」必须是数字'); continue; }
      if (type === 'integer' && !Number.isInteger(n)) { err = err || ('参数「' + key + '」必须是整数'); continue; }
      args[key] = n;
    } else if (type === 'boolean') {
      if (s === 'true' || s === 'false') args[key] = s === 'true'; else err = err || ('参数「' + key + '」必须是 true 或 false');
    } else if (type === 'array' || type === 'object') {
      let v; try { v = JSON.parse(s); } catch (e) { err = err || ('参数「' + key + '」的 JSON 语法无效：' + (e.message || e)); continue; }
      if (type === 'array' && !Array.isArray(v)) { err = err || ('参数「' + key + '」必须是 JSON 数组'); continue; }
      if (type === 'object' && (v === null || Array.isArray(v) || typeof v !== 'object')) { err = err || ('参数「' + key + '」必须是 JSON 对象'); continue; }
      args[key] = v;
    } else { if (Array.isArray(def.enum) && def.enum.length && !def.enum.includes(s)) { err = err || ('参数「' + key + '」不在允许的取值中'); continue; } args[key] = s; }
  }
  state.calc.drafts[name] = draft;
  if (err) { state.calc.errors[name] = err; delete state.calc.results[name]; delete state.calc.ms[name]; renderApp(); toast(err, 'error'); return; }
  delete state.calc.errors[name]; state.calc.running = true; renderApp();
  try { const r = await api('/api/calculators/' + encodeURIComponent(name) + '/run', { method: 'POST', body: { args: args } }); state.calc.results[name] = r.result; state.calc.ms[name] = r.ms; }
  catch (e) { state.calc.errors[name] = e.message || '计算失败'; delete state.calc.results[name]; delete state.calc.ms[name]; }
  state.calc.running = false; renderApp(); const wb = document.getElementById('calc-window-body'); if (wb) wb.scrollTop = wb.scrollHeight;
}

function resetCalc() {
  const name = state.calc.name; const tool = aeroTools().find(function (t) { return t.name === name; }); if (!tool) return;
  state.calc.drafts[name] = buildCalcDraft(tool.parameters, CALC_PRESETS[name] || {});
  delete state.calc.results[name]; delete state.calc.errors[name]; delete state.calc.ms[name]; renderApp(); toast('已恢复示例参数', 'info');
}

async function sendMessage() {
  if (state.commandMenu.open) { closeComposerMenu(true); renderApp(); return; }
  if (state.sending) return;
  if (state.attachmentBusy) { toast('附件正在读取中，请稍候…', 'info'); return; }
  const s0 = state.activeSession; if (s0 && s0.busy) { toast('模型正在执行本轮任务，请稍候或先停止生成', 'info'); return; }
  if (s0 && s0.pendingApproval) { toast('请先批准或拒绝待处理的工具调用', 'info'); return; }
  if (s0 && s0.pendingQuestion) { toast('请先回答待处理的提问，或点「跳过」', 'info'); return; }
  const key = draftKey(); const text = String(state.drafts[key] || '').trim();
  const pending = (state.attachmentsByDraft[key] || []).slice();
  if (!text && !pending.length) { toast('请输入任务内容或添加附件', 'error'); const el = document.getElementById('composer-input'); if (el) el.focus(); return; }
  const outgoing = pending.map(function (a) { return { name: a.name, size: a.size, mime: a.mime, kind: a.kind, path: a.path, text: a.text, truncated: !!a.truncated }; });
  state.sending = true; renderApp();
  try {
    let sid = state.activeSessionId;
    if (!sid) {
      const wsel = state.newSession.workspaceId || ((state.boot.workspaces || [])[0] || {}).id || '';
      if (!wsel) { toast('还没有工作区，请先到「工作区」页面创建一个。', 'error'); state.sending = false; renderApp(); return; }
      const psel = state.newSession.providerId || state.boot.settings.defaultProviderId || '';
      const created = await api('/api/sessions', { method: 'POST', body: { workspaceId: wsel, providerId: psel, approvalMode: state.newSession.mode || null } });
      const ns = created.session; applySession(ns); sid = ns.id;
      if (state.drafts[key] != null) { state.drafts[sid] = state.drafts[key]; delete state.drafts[key]; }
      if (state.attachmentsByDraft[key] != null) { state.attachmentsByDraft[sid] = state.attachmentsByDraft[key]; delete state.attachmentsByDraft[key]; }
      localStorage.setItem(SESSION_KEY, sid); setHashView('chat'); state.forceScroll = true; renderApp(); connectEvents(sid);
    }
    const r = await api('/api/sessions/' + encodeURIComponent(sid) + '/messages', { method: 'POST', body: { content: text, attachments: outgoing } });
    if (r && r.session) applySession(r.session);
    if (String(state.drafts[sid] || '').trim() === text) delete state.drafts[sid];
    const sentIds = new Set(pending.map(function (a) { return a.localId; }));
    const left = (state.attachmentsByDraft[sid] || []).filter(function (a) { return !sentIds.has(a.localId); });
    if (left.length) state.attachmentsByDraft[sid] = left; else delete state.attachmentsByDraft[sid];
    state.sending = false; state.forceScroll = true; renderApp();
    const el = document.getElementById('composer-input'); if (el) el.focus();
  } catch (e) {
    state.sending = false; renderApp(); toast(e.message || '发送失败', 'error');
  }
}

async function stopGeneration() {
  const s = state.activeSession; if (!s) return;
  try { const r = await api('/api/sessions/' + encodeURIComponent(s.id) + '/cancel', { method: 'POST' }); toast(r && r.cancelled ? '已请求停止当前生成' : '当前没有正在执行的任务', 'info'); }
  catch (e) { toast(e.message || '停止失败', 'error'); }
}

async function submitApprovalFromDom(denyAll) {
  const s = state.activeSession; if (!s || !s.pendingApproval || state.approvalSending) return;
  const pending = s.pendingApproval; let payload;
  if (denyAll) payload = { approvalId: pending.id, decision: 'deny' };
  else {
    const boxes = Array.prototype.slice.call(document.querySelectorAll('input[data-approval-tool]')); const decisions = {}; let approved = 0;
    for (const it of pending.items) { const cb = boxes.find(function (x) { return x.getAttribute('data-approval-tool') === it.toolCallId; }); const on = !!(cb && cb.checked); decisions[it.toolCallId] = on; if (on) approved++; }
    payload = { approvalId: pending.id, decisions: decisions };
    if (approved === 0) { if (!window.confirm('没有勾选任何工具调用，发送后会全部拒绝。仍要继续吗？')) return; }
  }
  state.approvalSending = true; renderApp();
  try { const r = await api('/api/sessions/' + encodeURIComponent(s.id) + '/approval', { method: 'POST', body: payload }); state.approvalSending = false; if (r && r.session) applySession(r.session); state.forceScroll = true; renderApp(); }
  catch (e) { state.approvalSending = false; toast(e.message || '审批提交失败', 'error'); renderApp(); }
}

async function renameSession() {
  const s = state.activeSession; if (!s) return;
  const next = window.prompt('重命名任务（最多 120 字符）', s.title || ''); if (next === null) return;
  const title = next.trim(); if (!title) { toast('标题不能为空', 'error'); return; }
  try { const r = await api('/api/sessions/' + encodeURIComponent(s.id), { method: 'PATCH', body: { title: title } }); if (r && r.session) applySession(r.session); renderApp(); }
  catch (e) { toast(e.message || '重命名失败', 'error'); }
}

async function deleteCurrentSession() {
  const s = state.activeSession; if (!s) return;
  if (s.busy) { toast('任务正在执行中，请先停止生成再删除', 'error'); return; }
  if (!window.confirm('确定删除任务「' + (s.title || '未命名任务') + '」？此操作不可撤销。')) return;
  try {
    await api('/api/sessions/' + encodeURIComponent(s.id), { method: 'DELETE' });
    closeEvents(); state.sessions = state.sessions.filter(function (x) { return x.id !== s.id; });
    state.activeSessionId = null; state.activeSession = null; state.messageWindow = { sessionId: null, start: null, end: null, tail: true, total: 0 }; state.loadingSession = false; state.sessionLoadError = null; state.stream = null; state.runningTools = {};
    localStorage.removeItem(SESSION_KEY); state.forceScroll = true; renderApp(); toast('已删除任务', 'info');
  } catch (e) { toast(e.message || '删除失败', 'error'); }
}

/* ───────── 插件、技能与工作区动作 ───────── */
async function togglePlugin(el) {
  const id = el.getAttribute('data-plugin-id'); const p = state.plugins.find(function (x) { return x.id === id; }); if (!p) return;
  el.disabled = true;
  try { const r = await api('/api/plugins/' + encodeURIComponent(id), { method: 'PATCH', body: { enabled: !p.enabled } }); applyPluginPayload(r); toast('插件「' + p.name + '」已' + (!p.enabled ? '启用' : '停用'), 'info'); await ensureViewData(); }
  catch (e) { el.disabled = false; toast(e.message || '切换插件失败', 'error'); }
}

async function reloadPlugins() {
  const btn = document.querySelector('[data-action="reload-plugins"]'); if (btn) btn.disabled = true;
  try { const r = await api('/api/plugins/reload', { method: 'POST' }); applyPluginPayload(r); toast('已重新加载插件：' + state.plugins.filter(function (p) { return p.enabled; }).length + ' 个启用', 'info'); await ensureViewData(); }
  catch (e) { if (btn) btn.disabled = false; toast(e.message || '重新加载插件失败', 'error'); }
}

async function createWorkspace(form) {
  const nameEl = document.getElementById('ws-new-name'); const dirEl = document.getElementById('ws-new-dir'); const catEl = document.getElementById('ws-new-category');
  const name = nameEl ? nameEl.value.trim() : ''; const dir = dirEl ? dirEl.value.trim() : ''; const category = catEl ? catEl.value.trim() : '';
  if (!name) { toast('请输入工作区名称', 'error'); if (nameEl) nameEl.focus(); return; }
  const body = { name: name }; if (dir) body.dir = dir; if (category) body.category = category;
  const btn = form.querySelector('button[type="submit"]'); if (btn) btn.disabled = true;
  try { const r = await api('/api/workspaces', { method: 'POST', body: body }); state.boot.workspaces = r.workspaces || state.boot.workspaces || []; state.ws.categoryFilter = 'all'; resetWorkspacePanels((r.workspace || {}).id || state.ws.activeId); if (!state.newSession.workspaceId) state.newSession.workspaceId = state.ws.activeId || ''; renderApp(); toast('已创建工作区：' + ((r.workspace || {}).name || name), 'info'); await loadWorkspaceTree('.', 2); }
  catch (e) { if (btn) btn.disabled = false; toast(e.message || '创建工作区失败', 'error'); }
}


async function editWorkspaceCategory(id) {
  const list = state.boot.workspaces || []; const w = list.find(function (x) { return x.id === id; }); if (!w) return;
  const input = window.prompt('设置工作区分类（最多 30 字；留空表示未分类）', w.category || '');
  if (input === null) return;
  const next = String(input).trim().slice(0, 30);
  try {
    const r = await api('/api/workspaces/' + encodeURIComponent(id), { method: 'PATCH', body: { category: next } });
    state.boot.workspaces = r.workspaces || state.boot.workspaces || [];
    if (state.ws.categoryFilter !== 'all' && state.ws.categoryFilter !== (next || '未分类')) state.ws.categoryFilter = 'all';
    renderApp(); toast(next ? '已归入「' + next + '」分类' : '已设为未分类', 'info');
  } catch (e) { toast(e.message || '保存工作区分类失败', 'error'); }
}

async function browseWorkspaceDirectory() {
  const desk = window.aeroDesktop;
  if (!desk || typeof desk.chooseDirectory !== 'function') { toast('当前环境不支持系统文件夹选择，请手动输入路径', 'info'); return; }
  let chosen = null;
  try { chosen = await desk.chooseDirectory(); } catch (e) { toast('无法打开文件夹选择器：' + (e && e.message ? e.message : String(e)), 'error'); return; }
  if (!chosen) return;
  const dirEl = document.getElementById('ws-new-dir'); if (!dirEl) return;
  dirEl.value = String(chosen);
  const nameEl = document.getElementById('ws-new-name');
  if (nameEl && !nameEl.value.trim()) {
    const parts = String(chosen).replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean);
    nameEl.value = (parts.pop() || '新工作区').slice(0, 60);
  }
  toast('已选择文件夹：' + chosen, 'info');
  if (nameEl) nameEl.focus();
}

/* ───────── 供应商、设置与加密密钥动作 ───────── */
async function saveProviderKey(form) {
  const id = form.getAttribute('data-provider-id') || ''; const input = form.querySelector('input[name="value"]'); const value = input ? input.value.trim() : '';
  if (!value) { toast('请输入 API Key', 'error'); if (input) input.focus(); return; }
  state._openProvider = id; const btn = form.querySelector('button[type="submit"]'); if (btn) btn.disabled = true;
  try { await api('/api/providers/' + encodeURIComponent(id) + '/key', { method: 'PUT', body: { value: value } }); delete state.providerBalances[id]; await refreshBootstrapSoft(); state._openProvider = id; renderApp(); toast('API Key 已加密保存，不会回显明文', 'info'); }
  catch (e) { if (btn) btn.disabled = false; toast(e.message || '保存 API Key 失败', 'error'); }
}

async function deleteKey(id) {
  const p = (state.boot.settings.providers || []).find(function (x) { return x.id === id; }); if (!p) return;
  if (!window.confirm('确定删除「' + p.name + '」已保存的 API Key？删除后该供应商将无法调用，直至重新保存。')) return;
  state._openProvider = id;
  try { await api('/api/providers/' + encodeURIComponent(id) + '/key', { method: 'DELETE' }); delete state.providerBalances[id]; await refreshBootstrapSoft(); state._openProvider = id; renderApp(); toast('已删除该供应商的 API Key', 'info'); }
  catch (e) { toast(e.message || '删除 Key 失败', 'error'); }
}

async function saveProviderEdits(form) {
  const id = form.getAttribute('data-provider-id') || ''; const p = (state.boot.settings.providers || []).find(function (x) { return x.id === id; }); if (!p) return;
  const val = function (n) { const el = form.querySelector('[name="' + n + '"]'); return el ? el.value.trim() : ''; };
  const name = val('name'); if (!name || name.length > 60) { toast('显示名称不能为空，最多 60 字符', 'error'); return; }
  const body = { name: name, note: val('note') };
  if (p.kind !== 'mock') {
    const model = val('model'); const baseUrl = val('baseUrl'); if (!model || !baseUrl) { toast('模型名和接口地址不能为空', 'error'); return; }
    body.model = model; body.baseUrl = baseUrl; body.protocol = val('protocol') === 'anthropic' ? 'anthropic' : 'openai'; const cwRaw = val('contextWindow');
    if (cwRaw !== '') { const cw = Number(cwRaw); if (!Number.isInteger(cw) || cw < 1024 || cw > 10000000) { toast('上下文窗口必须是 1024–10000000 的整数', 'error'); return; } body.contextWindow = cw; }
  }
  try { const r = await api('/api/providers/' + encodeURIComponent(id), { method: 'PATCH', body: body }); delete state.providerBalances[id]; state.boot.settings = r.settings; state._openProvider = id; renderApp(); toast('供应商设置已保存', 'info'); }
  catch (e) { toast(e.message || '保存供应商设置失败', 'error'); }
}


async function queryProviderBalance(providerId) {
  const p = providerById(providerId);
  if (!providerSupportsBalance(p) || !p.hasKey) return;
  const current = state.providerBalances[providerId];
  if (current && current.loading) return;
  state._openProvider = providerId;
  state.providerBalances[providerId] = { loading: true, error: null, data: null };
  renderApp();
  try {
    const r = await api('/api/providers/' + encodeURIComponent(providerId) + '/balance');
    if (!r || !Array.isArray(r.balances)) throw new Error('余额接口返回了无法识别的数据');
    state.providerBalances[providerId] = { loading: false, error: null, data: r };
  } catch (e) {
    state.providerBalances[providerId] = { loading: false, error: e.message || '余额查询失败', data: null };
  }
  renderApp();
}

async function addProvider(form) {
  const val = function (n) { const el = form.querySelector('[name="' + n + '"]'); return el ? el.value.trim() : ''; };
  const name = val('name'); const model = val('model'); const baseUrl = val('baseUrl'); const cwRaw = val('contextWindow'); const note = val('note');
  if (!name || !model || !baseUrl) { toast('请完整填写显示名称、模型名和接口地址', 'error'); return; }
  const body = { name: name, model: model, baseUrl: baseUrl, note: note, protocol: val('protocol') === 'anthropic' ? 'anthropic' : 'openai' };
  if (cwRaw !== '') { const cw = Number(cwRaw); if (!Number.isInteger(cw) || cw < 1024 || cw > 10000000) { toast('上下文窗口必须是 1024–10000000 的整数', 'error'); return; } body.contextWindow = cw; }
  try { const r = await api('/api/providers', { method: 'POST', body: body }); state.boot.settings = r.settings; state._openProvider = r.provider.id; renderApp(); toast('已添加供应商。展开它的卡片并保存 API Key。', 'info'); }
  catch (e) { toast(e.message || '添加供应商失败', 'error'); }
}

async function setDefaultProvider(id) {
  try { const r = await api('/api/settings', { method: 'PATCH', body: { defaultProviderId: id } }); state.boot.settings = r.settings; state.newSession.providerId = r.settings.defaultProviderId; renderApp(); toast('已设为默认供应商', 'info'); }
  catch (e) { toast(e.message || '设置默认供应商失败', 'error'); }
}

async function deleteProvider(id) {
  const p = (state.boot.settings.providers || []).find(function (x) { return x.id === id; }); if (!p) return;
  if (!window.confirm('确定删除供应商「' + p.name + '」？它绑定的加密 Key 也会一并删除，且不可恢复。')) return;
  state._openProvider = null;
  try { await api('/api/providers/' + encodeURIComponent(id), { method: 'DELETE' }); delete state.providerBalances[id]; await refreshBootstrapSoft(); if (state.newSession.providerId === id) state.newSession.providerId = state.boot.settings.defaultProviderId; renderApp(); toast('已删除供应商「' + p.name + '」', 'info'); }
  catch (e) { toast(e.message || '删除供应商失败', 'error'); }
}

async function deleteVaultEntry(id) {
  if (!window.confirm('确定删除这条加密密钥？删除后不可恢复。\n' + id)) return;
  try { await api('/api/vault/' + encodeURIComponent(id), { method: 'DELETE' }); await refreshBootstrapSoft(); toast('已删除加密密钥', 'info'); }
  catch (e) { toast(e.message || '删除加密密钥失败', 'error'); }
}

async function saveGlobalSettings(form) {
  const val = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
  const defaultProviderId = val('set-default-provider').trim(); const approvalMode = val('set-approval-mode').trim();
  const msRaw = val('set-max-steps').trim(); const tempRaw = val('set-temperature').trim(); const proxy = val('set-proxy').trim();
  const maxSteps = Number(msRaw); const temperature = Number(tempRaw);
  if (msRaw === '' || !Number.isInteger(maxSteps) || maxSteps < 0 || maxSteps > 1000) { toast('最大推理步数必须是 0–1000 的整数（0 表示不限制）', 'error'); return; }
  if (tempRaw === '' || !Number.isFinite(temperature) || temperature < 0 || temperature > 2) { toast('temperature 必须在 0–2 之间', 'error'); return; }
  if (!defaultProviderId || !approvalMode) { toast('请选择默认供应商与审批模式', 'error'); return; }
  const prevDefault = state.boot.settings.defaultProviderId;
  const network = Object.assign({}, state.boot.settings.network || {}, { proxy: proxy });
  try {
    const r = await api('/api/settings', { method: 'PATCH', body: { defaultProviderId: defaultProviderId, approvalMode: approvalMode, maxSteps: maxSteps, temperature: temperature, network: network } });
    state.boot.settings = r.settings;
    if (!state.newSession.providerId || state.newSession.providerId === prevDefault) state.newSession.providerId = r.settings.defaultProviderId;
    if (state.activeSession && state.activeSession.approvalMode == null) state.activeSession.effectiveApprovalMode = r.settings.approvalMode;
    renderApp(); toast(r.restartRequired ? '运行设置已保存；代理已切换，若外部请求仍失败请重启 Axiom。' : '运行设置已保存', 'info');
  } catch (e) { toast(e.message || '保存运行设置失败', 'error'); }
}

/* ───────── 表单与动作分发 ───────── */
async function saveContextCompression(form) {
  const cb = form.querySelector('input[name="enabled"]');
  const wanted = !!(cb && cb.checked);
  const btn = form.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    const r = await api('/api/settings', { method: 'PATCH', body: { contextCompression: { enabled: wanted } } });
    state.boot.settings = r.settings || state.boot.settings;
    if (r.contextCompression) state.boot.contextCompression = r.contextCompression;
    renderApp();
    if (wanted) {
      const st = state.boot.contextCompression || {};
      toast(st.running ? 'billion-context 上下文压缩已启用；后续模型请求将经过本地代理。' : '上下文压缩设置已保存，但代理尚未运行。', st.running ? 'info' : 'error');
    } else toast('billion-context 上下文压缩已关闭，模型请求恢复直连。', 'info');
  } catch (e) {
    toast(e.message || '保存上下文压缩设置失败', 'error');
    try { await refreshBootstrapSoft(); } catch (_) {}
    renderApp();
  }
}

async function handleFormSubmit(kind, form) {
  if (kind === 'calc') return runCalc(form);
  if (kind === 'ws-create') return createWorkspace(form);
  if (kind === 'ws-tree') { const p = document.getElementById('ws-tree-path'); const d = document.getElementById('ws-tree-depth'); state.ws.treePath = (p && p.value.trim()) || '.'; state.ws.treeDepth = Number(d && d.value) || 2; return loadWorkspaceTree(state.ws.treePath, state.ws.treeDepth); }
  if (kind === 'ws-file') { const p = document.getElementById('ws-file-path'); const path = p ? p.value.trim() : ''; if (!path) { state.ws.filePath = ''; state.ws.file = null; state.ws.fileError = '请输入文件路径，例如 README.md'; renderApp(); return; } return loadWorkspaceFile(path); }
  if (kind === 'provider-key') return saveProviderKey(form);
  if (kind === 'edit-provider') return saveProviderEdits(form);
  if (kind === 'add-provider') return addProvider(form);
  if (kind === 'global-settings') return saveGlobalSettings(form);
  if (kind === 'context-compression') return saveContextCompression(form);
  if (kind === 'permissions') return savePermissions(form);
  if (kind === 'local-models') return saveLocalModels(form);
  if (kind === 'github-settings') return saveGithubSettings(form);
  if (kind === 'github-key') return saveGithubKey(form);
  if (kind === 'custom-settings') return saveCustomSettings(form);
  if (kind === 'dsh-import') return importDshPlugin(form);
  if (kind === 'skill-libraries') return saveSkillLibraries(form);
  if (kind === 'collab-settings') return saveCollabSettings(form);
  if (kind === 'preview-open') { const el = document.getElementById('preview-path-input'); const p = String((el && el.value) || state.preview.input || '').trim(); if (!p) { toast('请输入要预览的工作区相对路径', 'error'); if (el) el.focus(); return; } state.preview.input = p; await openPreviewFile(p); return; }
  if (kind === 'goal-editor') return saveGoalEditor(form);
  if (kind === 'feedback-editor') return saveFeedbackEditor(form);
  if (kind === 'evidence-load') { const sel = form.querySelector('#evidence-turns'); return loadEvidenceReport(Number(sel && sel.value) || (state.evidencePanel ? state.evidencePanel.turns : 6)); }
  if (kind === 'global-search') return runGlobalSearch(form);
  if (kind === 'backup-policy') return saveBackupPolicy(form);
  if (kind === 'supervisor-config') return saveSupervisorConfig(form);
  if (kind === 'question-answer') { await submitQuestion(false); return; }
  if (kind === 'web-navigate') { const el = form.querySelector('input[name="web-address"]'); await webNavigateTo(el ? el.value : ''); return; }
}

async function handleAction(action, el) {
  if (action === 'reload-page') { location.reload(); return; }
  if (action === 'guide-jump') {
    const jumpId = el && el.getAttribute ? el.getAttribute('data-guide-jump') || '' : '';
    const target = jumpId ? document.getElementById(jumpId) : null;
    if (target) { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); if (typeof target.focus === 'function') target.focus({ preventScroll: true }); }
    return;
  }
  if (action === 'code-copy') {
    const box = el.closest ? el.closest('.md-code') : null; const pre = box ? box.querySelector('pre code') : null;
    const text = pre ? pre.textContent : '';
    try { await navigator.clipboard.writeText(text); el.classList.add('copied'); el.title = '已复制'; setTimeout(function () { el.classList.remove('copied'); el.title = '复制代码'; }, 1600); } catch (e) { toast('复制失败：' + (e && e.message ? e.message : e), 'error'); }
    return;
  }
  if (action === 'code-wrap') {
    const box = el.closest ? el.closest('.md-code') : null; if (!box) return;
    const cur = box.getAttribute('data-code-wrap') !== 'false';
    box.setAttribute('data-code-wrap', cur ? 'false' : 'true');
    el.classList.toggle('on', cur); el.title = cur ? '切换自动换行（当前不换行）' : '切换自动换行（当前换行）';
    return;
  }
  if (action === 'close-image-view') { const lb = document.getElementById('md-image-view'); if (lb) lb.remove(); return; }
  if (action === 'open-sidebar') { openSidebar(); return; }
  if (action === 'close-sidebar') { closeSidebar(); return; }
  if (action === 'load-earlier-messages') {
    const s = state.activeSession; if (!s) return;
    const sc0 = document.getElementById('chat-scroll'); if (!sc0) return;
    const oldH = sc0.scrollHeight; const oldTop = sc0.scrollTop;
    const mw = messageWindowFor(s); if (mw.start <= 0) return;
    // content-visibility:auto makes offscreen message heights estimates. Anchor by the first
    // visible raw message instead of scrollHeight math, and measure with full layout for the
    // one-shot prepend; otherwise the viewport can drift while skipped heights settle.
    const sr0 = sc0.getBoundingClientRect();
    const anchor0 = Array.from(sc0.querySelectorAll('.msg')).find(function (m) { return m.getBoundingClientRect().bottom > sr0.top + 2; }) || null;
    const anchorIndex = anchor0 ? anchor0.getAttribute('data-message-index') : null;
    const anchorInset = anchor0 ? anchor0.getBoundingClientRect().top - sr0.top : 0;
    mw.start = Math.max(0, mw.start - MESSAGE_WINDOW_SIZE);
    renderApp();
    const sc1 = document.getElementById('chat-scroll'); if (!sc1) return;
    const inner1 = sc1.querySelector('.chat-inner'); if (inner1) inner1.classList.add('cv-off');
    const anchor1 = anchorIndex !== null ? sc1.querySelector('.msg[data-message-index="' + anchorIndex + '"]') : null;
    if (anchor1) { const sr1 = sc1.getBoundingClientRect(); sc1.scrollTop = Math.max(0, anchor1.getBoundingClientRect().top - sr1.top + sc1.scrollTop - anchorInset); }
    else sc1.scrollTop = oldTop + Math.max(0, sc1.scrollHeight - oldH);
    if (inner1) setTimeout(function () { if (inner1.isConnected) inner1.classList.remove('cv-off'); }, 900);
    updateTurnRailActive();
    return;
  }
  if (action === 'load-later-messages') {
    const s = state.activeSession; if (!s) return;
    const sc0 = document.getElementById('chat-scroll'); if (!sc0) return;
    const oldTop = sc0.scrollTop; const mw = messageWindowFor(s); const n = (s.messages || []).length;
    if (mw.end >= n) return;
    mw.end = Math.min(n, mw.end + MESSAGE_WINDOW_SIZE); mw.total = n;
    if (mw.end >= n) mw.tail = true;
    renderApp();
    const sc1 = document.getElementById('chat-scroll'); if (sc1) sc1.scrollTop = oldTop;
    updateTurnRailActive();
    return;
  }
  if (action === 'show-latest-messages') {
    const s = state.activeSession; if (!s) return;
    state.messageWindow = { sessionId: s.id, start: null, end: null, tail: true, total: 0 }; state.forceScroll = true;
    renderApp();
    const sc = document.getElementById('chat-scroll'); if (sc) sc.scrollTop = sc.scrollHeight;
    updateTurnRailActive();
    return;
  }
  if (action === 'toggle-composer-commands') { if (state.commandMenu.open) { closeComposerMenu(true); renderApp(); requestAnimationFrame(focusComposerInput); } else { openComposerCommandMenuFromButton('root'); } return; }
  if (action === 'open-command-menu') { openComposerCommandMenuFromButton(el.getAttribute('data-command-view') || 'root'); return; }
  if (action === 'run-composer-command') { await runComposerCommand(Number(el.getAttribute('data-command-index'))); return; }
  if (action === 'command-menu-back') { setComposerCommandView('root'); return; }
  if (action === 'close-composer-command') { closeComposerMenu(true); renderApp(); requestAnimationFrame(focusComposerInput); return; }
  if (action === 'edit-session-goal') { openGoalEditorDialog(); return; }
  if (action === 'close-goal-editor') { state.goalEditor = null; renderApp(); requestAnimationFrame(focusComposerInput); return; }
  if (action === 'close-feedback-editor') { state.feedbackEditor = null; renderApp(); requestAnimationFrame(focusComposerInput); return; }
  if (action === 'toggle-plan-mode') { await toggleSessionPlanMode(); return; }
  if (action === 'open-evidence') { await openEvidenceDialog(); return; }
  if (action === 'close-evidence') { state.evidencePanel = null; renderApp(); requestAnimationFrame(focusComposerInput); return; }
  if (action === 'evidence-copy') { await copyEvidenceToClipboard(); return; }
  if (action === 'evidence-save') { await saveEvidenceReport(); return; }
  if (action === 'evidence-to-draft') { evidenceReviewPromptToDraft(); return; }
  if (action === 'open-snapshots') { await openSnapshotDialog(); return; }
  if (action === 'close-snapshots') { state.snapshotPanel = null; renderApp(); requestAnimationFrame(focusComposerInput); return; }
  if (action === 'snapshot-refresh') { await loadSnapshotList(); return; }
  if (action === 'snapshot-ask-restore') { if (state.snapshotPanel) { state.snapshotPanel.confirmId = el.getAttribute('data-snapshot-id') || ''; state.snapshotPanel.error = ''; renderApp(); } return; }
  if (action === 'snapshot-cancel-restore') { if (state.snapshotPanel) { state.snapshotPanel.confirmId = ''; renderApp(); } return; }
  if (action === 'snapshot-confirm-restore') { await restoreSnapshot(el.getAttribute('data-snapshot-id') || ''); return; }
  if (action === 'snapshot-undo') { if (state.snapshotPanel && state.snapshotPanel.undoId) await restoreSnapshot(state.snapshotPanel.undoId); return; }
  if (action === 'snapshot-diff') { await loadSnapshotDiff(el.getAttribute('data-snapshot-id') || ''); return; }
  if (action === 'snapshot-ask-delete') { if (state.snapshotPanel) { state.snapshotPanel.confirmDeleteId = el.getAttribute('data-snapshot-id') || ''; state.snapshotPanel.confirmId = ''; state.snapshotPanel.confirmClear = false; state.snapshotPanel.error = ''; renderApp(); } return; }
  if (action === 'snapshot-cancel-delete') { if (state.snapshotPanel) { state.snapshotPanel.confirmDeleteId = ''; renderApp(); } return; }
  if (action === 'snapshot-confirm-delete') { await deleteSnapshot(el.getAttribute('data-snapshot-id') || ''); return; }
  if (action === 'snapshot-ask-clear') { if (state.snapshotPanel) { state.snapshotPanel.confirmClear = true; state.snapshotPanel.confirmId = ''; state.snapshotPanel.confirmDeleteId = ''; renderApp(); } return; }
  if (action === 'snapshot-cancel-clear') { if (state.snapshotPanel) { state.snapshotPanel.confirmClear = false; renderApp(); } return; }
  if (action === 'snapshot-confirm-clear') { await clearSessionSnapshots(); return; }
  if (action === 'open-global-search') { openGlobalSearchDialog(); return; }
  if (action === 'close-global-search') { state.searchPanel = null; renderApp(); return; }
  if (action === 'search-open-session') { await openSearchSessionHit(el); return; }
  if (action === 'search-open-file') { await openSearchFileHit(el); return; }
  if (action === 'open-selfcheck') { await openSelfcheckDialog(); return; }
  if (action === 'close-selfcheck') { state.selfcheckPanel = null; renderApp(); return; }
  if (action === 'open-supervisor') { await openSupervisorDialog(); return; }
  if (action === 'close-supervisor') { state.supervisorPanel = null; renderApp(); return; }
  if (action === 'supervisor-refresh') { await loadSupervisor(); return; }
  if (action === 'supervisor-act') { await runSupervisorAction(el.getAttribute('data-supervisor-id') || '', el.getAttribute('data-supervisor-action') || '', el.getAttribute('data-session-id') || ''); return; }
  if (action === 'selfcheck-refresh') { await loadSelfcheck(); return; }
  if (action === 'selfcheck-backup') { await createLocalBackup(); return; }
  if (action === 'backup-verify') { await verifyLocalBackup(el.getAttribute('data-backup-name') || ''); return; }
  if (action === 'backup-ask-restore') { if (state.selfcheckPanel) { state.selfcheckPanel.confirmRestoreName = el.getAttribute('data-backup-name') || ''; state.selfcheckPanel.error = ''; renderApp(); } return; }
  if (action === 'backup-cancel-restore') { if (state.selfcheckPanel) { state.selfcheckPanel.confirmRestoreName = ''; renderApp(); } return; }
  if (action === 'backup-confirm-restore') { await restoreLocalBackup(el.getAttribute('data-backup-name') || ''); return; }
  if (action === 'select-session') { const id = el.getAttribute('data-session-id'); if (id) await openSession(id); return; }
  if (action === 'new-chat') { state.sidebarOpen = false; newChat(); return; }
  if (action === 'use-prompt') { const p = quickPromptList()[Number(el.getAttribute('data-prompt-index'))]; if (!p) return; state.drafts[draftKey()] = p.text; renderApp(); const c = document.getElementById('composer-input'); if (c) { c.focus(); try { c.setSelectionRange(c.value.length, c.value.length); } catch (e) {} autoGrow(c); } return; }
  if (action === 'rename-session') { await renameSession(); return; }
  if (action === 'delete-session') { await deleteCurrentSession(); return; }
  if (action === 'retry-session') { if (state.activeSessionId) await openSession(state.activeSessionId); return; }
  if (action === 'open-artifact') { await openArtifact(el.getAttribute('data-path') || '', el.getAttribute('data-app') || ''); return; }
  if (action === 'open-preview') { await openPreviewFile(el.getAttribute('data-path') || ''); return; }
  if (action === 'toggle-preview-pane') {
    state.preview.open = !state.preview.open;
    if (state.preview.open) { const t = previewActiveTab(); state.preview.activeId = t ? t.id : ''; state.calcWin.picker = false; }
    renderApp(); return;
  }
  if (action === 'close-preview') { state.preview.open = false; renderApp(); return; }
  if (action === 'open-web-tab') { openWebTab(''); return; }
  if (action === 'preview-tab-select') { const id = el.getAttribute('data-tab-id') || ''; if (id && state.preview.tabs.some(function (t) { return t.id === id; })) { state.preview.activeId = id; state.preview.resetScroll = true; state.preview.scrollTop = 0; renderApp(); } return; }
  if (action === 'preview-tab-close') { closePreviewTab(el.getAttribute('data-tab-id') || ''); return; }
  if (action === 'preview-reload') { const t = previewActiveTab(); if (t && t.type === 'file' && t.path) await openPreviewFile(t.path, { workspaceId: t.workspaceId }); return; }
  if (action === 'preview-open-external') { const t = previewActiveTab(); if (t && t.type === 'file' && t.path) await openArtifact(t.path, ''); return; }
  if (action === 'preview-view-mode') { const m = el.getAttribute('data-preview-mode'); const t = previewActiveTab(); if (t && t.type === 'file' && (m === 'rendered' || m === 'source')) { t.viewMode = m; t.resetScroll = true; state.preview.resetScroll = true; state.preview.scrollTop = 0; renderApp(); } return; }
  if (action === 'preview-load-more') { await loadMorePreview(); return; }
  if (action === 'question-toggle-option') { questionToggleOption(Number(el.getAttribute('data-option-index'))); return; }
  if (action === 'question-submit') { await submitQuestion(false); return; }
  if (action === 'question-skip') { await submitQuestion(true); return; }
  if (action === 'web-back') { await webBrowserCommand('back'); return; }
  if (action === 'web-forward') { await webBrowserCommand('forward'); return; }
  if (action === 'web-reload') { await webBrowserCommand('reload'); return; }
  if (action === 'web-stop') { await webBrowserCommand('stop'); return; }
  if (action === 'web-open-external') { await webOpenExternalCurrent(); return; }
  if (action === 'web-open-url') { await webNavigateTo(el.getAttribute('data-url') || ''); return; }
  if (action === 'send-message') { await sendMessage(); return; }
  if (action === 'pick-attachments') { const input = document.getElementById('attachment-input'); if (input && !state.attachmentBusy) input.click(); return; }
  if (action === 'remove-attachment') { const key = draftKey(); const aid = el.getAttribute('data-attachment-id') || ''; const left = (state.attachmentsByDraft[key] || []).filter(function (a) { return a.localId !== aid; }); if (left.length) state.attachmentsByDraft[key] = left; else delete state.attachmentsByDraft[key]; renderApp(); focusComposerInput(); return; }
  if (action === 'clear-attachments') { if (state.attachmentBusy) return; delete state.attachmentsByDraft[draftKey()]; renderApp(); focusComposerInput(); return; }
  if (action === 'stop-generation') { await stopGeneration(); return; }
  if (action === 'approve-selected') { await submitApprovalFromDom(false); return; }
  if (action === 'deny-all') { await submitApprovalFromDom(true); return; }
  if (action === 'select-calc') {
    const n = el.getAttribute('data-calc-name');
    if (n && aeroTools().some(function (t) { return t.name === n; })) { state.calc.name = n; state.calcWin.picker = false; state.calcWin.query = ''; state.calcWin.cat = 'all'; renderApp(); const wb = document.getElementById('calc-window-body'); if (wb) wb.scrollTop = 0; const trigger = document.querySelector('.calc-picker-current'); if (trigger) trigger.focus(); }
    return;
  }
  if (action === 'calc-reset') { resetCalc(); return; }
  if (action === 'toggle-calc-window') { if (state.preview.open) { state.preview.open = false; state.calcWin.open = true; state.calcWin.picker = false; saveCalcWindowPrefs(); renderApp(); return; } state.calcWin.open = !state.calcWin.open; if (!state.calcWin.open) state.calcWin.picker = false; saveCalcWindowPrefs(); renderApp(); return; }
  if (action === 'close-calc-window') { state.calcWin.open = false; state.calcWin.picker = false; saveCalcWindowPrefs(); renderApp(); return; }
  if (action === 'reset-calc-window') { state.calcWin.x = null; state.calcWin.y = null; saveCalcWindowPrefs(); renderApp(); toast('计算器窗口已移回右侧', 'info'); return; }
  if (action === 'open-calc-picker') { state.calcWin.picker = true; state.calcWin.query = ''; state.calcWin.cat = 'all'; renderApp(); const inp = document.getElementById('calc-picker-search'); if (inp) inp.focus(); return; }
  if (action === 'close-calc-picker') { state.calcWin.picker = false; renderApp(); const trigger = document.querySelector('.calc-picker-current'); if (trigger) trigger.focus(); return; }
  if (action === 'calc-picker-cat') { const cat = el.getAttribute('data-calc-cat') || 'all'; state.calcWin.cat = (cat === 'all' || aeroTools().some(function (t) { return (t.category || '未分类') === cat; })) ? cat : 'all'; renderApp(); const inp = document.getElementById('calc-picker-search'); if (inp) inp.focus(); return; }
  if (action === 'select-skill') { await openSkill(el.getAttribute('data-skill-name')); return; }
  if (action === 'toggle-plugin') { await togglePlugin(el); return; }
  if (action === 'reload-plugins') { await reloadPlugins(); return; }
  if (action === 'select-workspace') { await switchWorkspaceTo(el.getAttribute('data-workspace-id')); return; }
  if (action === 'edit-workspace-category') { await editWorkspaceCategory(el.getAttribute('data-workspace-id') || ''); return; }
  if (action === 'browse-workspace-dir') { await browseWorkspaceDirectory(); return; }
  if (action === 'ws-enter-dir') { const p = el.getAttribute('data-path') || '.'; state.ws.treePath = p; await loadWorkspaceTree(p, state.ws.treeDepth || 2); return; }
  if (action === 'open-ws-file') { const p = el.getAttribute('data-path') || ''; state.ws.filePath = p; await loadWorkspaceFile(p); return; }
  if (action === 'delete-key') { await deleteKey(el.getAttribute('data-provider-id')); return; }
  if (action === 'query-balance') { await queryProviderBalance(el.getAttribute('data-provider-id') || ''); return; }
  if (action === 'delete-provider') { await deleteProvider(el.getAttribute('data-provider-id')); return; }
  if (action === 'set-default-provider') { await setDefaultProvider(el.getAttribute('data-provider-id')); return; }
  if (action === 'pick-provider-model') {
    const pid = el.getAttribute('data-provider-id') || '';
    const mid = el.getAttribute('data-model') || '';
    const p = (state.boot.settings.providers || []).find(function (x) { return x.id === pid; });
    const m = p && (p.models || []).find(function (x) { return x.id === mid; });
    if (!m) return;
    const mi = document.getElementById('provider-model-' + pid);
    const cw = document.getElementById('provider-cw-' + pid);
    if (mi) mi.value = m.id;
    if (cw && m.contextWindow) cw.value = String(m.contextWindow);
    const list = el.closest('.model-preset-list');
    if (list) list.querySelectorAll('[data-action="pick-provider-model"]').forEach(function (b) { b.classList.toggle('active', b === el); b.setAttribute('aria-pressed', b === el ? 'true' : 'false'); });
    toast('已填入 ' + (m.name || m.id) + '，请点「保存供应商设置」生效', 'info');
    return;
  }
  if (action === 'delete-vault-entry') { await deleteVaultEntry(el.getAttribute('data-vault-id')); return; }
  if (action === 'set-settings-tab') { const tab = el.getAttribute('data-settings-tab'); if (tab && SETTINGS_TABS.some(function (t) { return t[0] === tab; })) { state.settingsTab = tab; renderApp(); const vs = document.querySelector('.view-scroll'); if (vs) vs.scrollTop = 0; await ensureViewData(); } return; }
  if (action === 'skills-select-all' || action === 'skills-select-none') { document.querySelectorAll('input[name="skill-library-option"]').forEach(function (b) { b.checked = action === 'skills-select-all'; }); updateSkillLibraryCountUi(); return; }
  if (action === 'collab-refresh') { await loadCollab(); return; }
  if (action === 'collab-clear-shared') { await clearCollabShared(); return; }
  if (action === 'local-refresh') { await loadLocalModels(); return; }
  if (action === 'local-consult') { await consultLocal(); return; }
  if (action === 'github-refresh') { await loadGithubStatus(); return; }
  if (action === 'github-delete-key') { await deleteGithubKey(); return; }
  if (action === 'github-load-repos') { await loadGithubRepos(); return; }
  if (action === 'audit-refresh') { await loadAudit(); return; }
  if (action === 'audit-clear') { await clearAudit(); return; }
  if (action === 'dsh-remove') { await removeDshPlugin(el.getAttribute('data-plugin-id')); return; }
}

async function patchActiveSession(patch) {
  const s = state.activeSession; if (!s) return false;
  try { const r = await api('/api/sessions/' + encodeURIComponent(s.id), { method: 'PATCH', body: patch }); if (r && r.session) applySession(r.session); renderApp(); return true; }
  catch (e) { toast(e.message || '更新会话失败', 'error'); renderApp(); return false; }
}

function openGoalEditorDialog() {
  const s = state.activeSession; if (!s) { toast('请先打开一条会话，再设置长期目标。', 'info'); return; }
  state.goalEditor = { value: s.goal || '', error: '' }; state.feedbackEditor = null;
  renderApp();
  requestAnimationFrame(function () { const el = document.getElementById('goal-editor-input'); if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} } });
}

async function saveGoalEditor(form) {
  const s = state.activeSession; const ed = state.goalEditor; if (!s || !ed) return;
  const input = form && form.querySelector ? form.querySelector('#goal-editor-input') : null;
  const raw = String(input ? input.value : (ed.value || '')); const goal = raw.trim();
  ed.value = raw; ed.error = '';
  if (goal.length > 2000) { ed.error = '长期目标最多 2000 个字符。'; renderApp(); return; }
  try {
    const r = await api('/api/sessions/' + encodeURIComponent(s.id), { method: 'PATCH', body: { goal: goal || null } });
    state.goalEditor = null; if (r && r.session) applySession(r.session); renderApp();
    toast(goal ? '长期目标已保存。' : '长期目标已清除。', 'info');
  } catch (e) {
    if (state.goalEditor) { state.goalEditor.value = raw; state.goalEditor.error = (e && e.message) || '保存长期目标失败'; }
    renderApp();
  }
}

function openFeedbackDialog() {
  const s = state.activeSession; if (!s) { toast('请先打开一条会话，再发送关于该会话的反馈。', 'info'); return; }
  state.feedbackEditor = { value: '', error: '' }; state.goalEditor = null;
  renderApp();
  requestAnimationFrame(function () { const el = document.getElementById('feedback-editor-input'); if (el) el.focus(); });
}

async function saveFeedbackEditor(form) {
  const s = state.activeSession; const ed = state.feedbackEditor; if (!ed) return;
  const input = form && form.querySelector ? form.querySelector('#feedback-editor-input') : null;
  const raw = String(input ? input.value : (ed.value || '')); const text = raw.trim();
  ed.value = raw; ed.error = '';
  if (!text) { ed.error = '请填写反馈内容后再提交。'; renderApp(); return; }
  if (text.length > 4000) { ed.error = '反馈内容最多 4000 个字符。'; renderApp(); return; }
  try {
    await api('/api/feedback', { method: 'POST', body: { text: text, sessionId: s ? s.id : null } });
    state.feedbackEditor = null; renderApp(); toast('反馈已保存在本机 data/feedback.jsonl。', 'info');
  } catch (e) {
    if (state.feedbackEditor) { state.feedbackEditor.value = raw; state.feedbackEditor.error = (e && e.message) || '保存反馈失败'; }
    renderApp();
  }
}

async function toggleSessionPlanMode() {
  const s = state.activeSession; if (!s) { toast('请先打开一条会话，再进入计划模式。', 'info'); return; }
  if (s.busy || s.pendingApproval || s.pendingQuestion) { toast('当前回合正在运行或等待审批，结束后再切换计划模式。', 'error'); return; }
  const next = s.planMode !== true;
  try {
    const r = await api('/api/sessions/' + encodeURIComponent(s.id), { method: 'PATCH', body: { planMode: next } });
    if (r && r.session) applySession(r.session); renderApp();
    toast(next ? '已进入计划模式：仅允许只读工具。' : '已退出计划模式。', 'info');
  } catch (e) { toast((e && e.message) || '切换计划模式失败', 'error'); }
}

function closeReliabilityPanels() {
  state.evidencePanel = null; state.snapshotPanel = null; state.searchPanel = null; state.selfcheckPanel = null; state.supervisorPanel = null;
}

async function loadEvidenceReport(turns) {
  const p = state.evidencePanel; const s = state.activeSession; if (!p || !s) return;
  const n = Math.max(1, Math.min(50, Math.round(Number(turns) || 6)));
  p.turns = n; p.loading = true; p.error = ''; p.data = null; p.savedPath = ''; p.savedBytes = 0; renderApp();
  const sid = s.id;
  try {
    const d = await api('/api/sessions/' + encodeURIComponent(sid) + '/evidence?turns=' + n);
    if (state.evidencePanel !== p) return; p.data = d; p.loading = false; renderApp();
  } catch (e) {
    if (state.evidencePanel !== p) return; p.loading = false; p.error = (e && e.message) || '生成证据报告失败'; renderApp();
  }
}

async function openEvidenceDialog() {
  const s = state.activeSession; if (!s) { toast('请先打开一条会话，再生成工程证据报告。', 'info'); return; }
  closeReliabilityPanels();
  state.evidencePanel = { turns: 6, loading: true, error: '', data: null, saving: false, savedPath: '', savedBytes: 0 };
  await loadEvidenceReport(6);
}

async function saveEvidenceReport() {
  const p = state.evidencePanel; const s = state.activeSession; if (!p || !s || p.saving || !p.data) return;
  p.saving = true; p.error = ''; p.savedPath = ''; p.savedBytes = 0; renderApp();
  try {
    const r = await api('/api/sessions/' + encodeURIComponent(s.id) + '/evidence', { method: 'POST', body: { save: true, turns: p.turns } });
    if (state.evidencePanel !== p) return;
    p.saving = false; p.savedPath = r.path || ''; p.savedBytes = Number(r.bytes) || 0; renderApp();
    toast('证据报告已保存：' + (r.path || ''), 'info');
  } catch (e) {
    if (state.evidencePanel !== p) return; p.saving = false; p.error = (e && e.message) || '保存证据报告失败'; renderApp(); toast(p.error, 'error');
  }
}

async function copyEvidenceToClipboard() {
  const p = state.evidencePanel; const text = p && p.data && p.data.report ? p.data.report.markdown : '';
  if (!text) { toast('还没有生成证据报告。', 'info'); return; }
  try { await navigator.clipboard.writeText(text); toast('已复制证据报告 Markdown。', 'info'); }
  catch (e) { toast('复制失败：' + ((e && e.message) || e), 'error'); }
}

function evidenceReviewPromptToDraft() {
  const p = state.evidencePanel; const d = p && p.data; if (!d || !d.reviewPrompt) return;
  const key = draftKey(); const cur = String(state.drafts[key] || '').trimEnd();
  state.drafts[key] = cur ? cur + String.fromCharCode(10, 10) + d.reviewPrompt : d.reviewPrompt;
  state.evidencePanel = null; renderApp();
  requestAnimationFrame(function () { const el = document.getElementById('composer-input'); if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} autoGrow(el); } });
  toast('复核提示已填入输入框；请确认后再发送。', 'info');
}

async function loadSnapshotList() {
  const p = state.snapshotPanel; const s = state.activeSession; if (!p || !s) return;
  p.loading = true; p.error = ''; renderApp();
  try {
    const d = await api('/api/snapshots?limit=100&sessionId=' + encodeURIComponent(s.id));
    if (state.snapshotPanel !== p) return;
    p.snapshots = Array.isArray(d.snapshots) ? d.snapshots : []; p.total = Number(d.total) || 0; p.loading = false; renderApp();
  } catch (e) {
    if (state.snapshotPanel !== p) return; p.loading = false; p.error = (e && e.message) || '读取文件快照失败'; renderApp();
  }
}

async function openSnapshotDialog() {
  const s = state.activeSession; if (!s) { toast('请先打开一条会话，再查看文件快照。', 'info'); return; }
  closeReliabilityPanels();
  state.snapshotPanel = { loading: true, error: '', snapshots: [], total: 0, confirmId: '', restoringId: '', undoId: '', notice: '', diffId: '', diffLoading: false, diffError: '', diffData: null, confirmDeleteId: '', confirmClear: false, busy: false };
  await loadSnapshotList();
}

async function restoreSnapshot(id) {
  const p = state.snapshotPanel; const s = state.activeSession; if (!p || !s || !id || p.restoringId) return;
  const before = (p.snapshots || []).find(function (x) { return x.id === id; });
  p.restoringId = id; p.error = ''; p.confirmId = ''; renderApp();
  try {
    const r = await api('/api/snapshots/' + encodeURIComponent(id) + '/restore', { method: 'POST', body: {} });
    if (state.snapshotPanel !== p) return;
    p.undoId = (r && r.undoSnapshot && r.undoSnapshot.id) || '';
    p.notice = '已恢复：' + ((before && (before.displayPath || before.targetPath)) || '文件内容');
    toast('文件已从快照恢复。', 'info');
    let d = null; try { d = await api('/api/snapshots?limit=100&sessionId=' + encodeURIComponent(s.id)); } catch (e) {}
    if (state.snapshotPanel !== p) return;
    if (d) { p.snapshots = Array.isArray(d.snapshots) ? d.snapshots : p.snapshots; p.total = Number(d.total) || p.total; }
    p.restoringId = ''; p.loading = false; p.diffId = ''; p.diffData = null; p.diffError = ''; p.confirmDeleteId = ''; p.confirmClear = false; renderApp();
  } catch (e) {
    if (state.snapshotPanel !== p) return; p.restoringId = ''; p.error = (e && e.message) || '恢复快照失败'; renderApp(); toast(p.error, 'error');
  }
}

async function loadSnapshotDiff(id) {
  const p = state.snapshotPanel; if (!p || !id || p.restoringId || p.busy) return;
  if (p.diffId === id) { p.diffId = ''; p.diffLoading = false; p.diffError = ''; p.diffData = null; renderApp(); return; }
  p.diffId = id; p.diffLoading = true; p.diffError = ''; p.diffData = null; p.confirmId = ''; p.confirmDeleteId = ''; p.confirmClear = false; p.error = ''; renderApp();
  try {
    const d = await api('/api/snapshots/' + encodeURIComponent(id) + '/diff');
    if (state.snapshotPanel !== p || p.diffId !== id) return;
    p.diffLoading = false; p.diffData = d; renderApp();
  } catch (e) {
    if (state.snapshotPanel !== p) return; p.diffLoading = false; p.diffError = (e && e.message) || '读取差异失败'; renderApp();
  }
}

async function deleteSnapshot(id) {
  const p = state.snapshotPanel; if (!p || !id || p.busy) return;
  p.busy = true; p.error = ''; p.confirmDeleteId = ''; renderApp();
  try {
    await api('/api/snapshots/' + encodeURIComponent(id), { method: 'DELETE' });
    if (state.snapshotPanel !== p) return;
    p.busy = false; p.notice = '已删除这条快照；文件内容未改变。'; p.undoId = '';
    if (p.diffId === id) { p.diffId = ''; p.diffData = null; p.diffError = ''; }
    await loadSnapshotList(); toast('已删除文件快照。', 'info');
  } catch (e) {
    if (state.snapshotPanel !== p) return; p.busy = false; p.error = (e && e.message) || '删除快照失败'; renderApp(); toast(p.error, 'error');
  }
}

async function clearSessionSnapshots() {
  const p = state.snapshotPanel; const s = state.activeSession; if (!p || !s || p.busy) return;
  p.busy = true; p.error = ''; p.confirmClear = false; renderApp();
  try {
    const r = await api('/api/snapshots?sessionId=' + encodeURIComponent(s.id), { method: 'DELETE' });
    if (state.snapshotPanel !== p) return;
    p.busy = false; p.undoId = ''; p.diffId = ''; p.diffData = null; p.diffError = ''; p.confirmDeleteId = ''; p.confirmId = '';
    p.notice = '已清理本会话 ' + (Number(r && r.removed) || 0) + ' 条快照；文件内容未改变。';
    await loadSnapshotList(); toast('已清理本会话文件快照。', 'info');
  } catch (e) {
    if (state.snapshotPanel !== p) return; p.busy = false; p.error = (e && e.message) || '清理快照失败'; renderApp(); toast(p.error, 'error');
  }
}

function openGlobalSearchDialog() {
  state.goalEditor = null; state.feedbackEditor = null; closeReliabilityPanels(); state.sidebarOpen = false;
  state.searchPanel = { query: '', scope: 'all', loading: false, error: '', data: null }; renderApp();
  requestAnimationFrame(function () { const el = document.getElementById('global-search-input'); if (el) el.focus(); });
}

async function runGlobalSearch(form) {
  const p = state.searchPanel; if (!p) return;
  const input = form && form.querySelector ? form.querySelector('#global-search-input') : null;
  const scopeEl = form && form.querySelector ? form.querySelector('#global-search-scope') : null;
  const q = String(input ? input.value : (p.query || '')).trim();
  let scope = String(scopeEl ? scopeEl.value : (p.scope || 'all'));
  if (scope !== 'all' && scope !== 'sessions' && scope !== 'files') scope = 'all';
  p.query = q; p.scope = scope; p.error = '';
  if (!q) { p.data = null; p.loading = false; p.error = '请输入搜索关键词。'; renderApp(); requestAnimationFrame(function () { const el = document.getElementById('global-search-input'); if (el) el.focus(); }); return; }
  if (q.length > 200) { p.data = null; p.loading = false; p.error = '搜索关键词最多 200 个字符。'; renderApp(); return; }
  p.loading = true; p.data = null; renderApp();
  try {
    const d = await api('/api/search?q=' + encodeURIComponent(q) + '&scope=' + encodeURIComponent(scope) + '&limit=30');
    if (state.searchPanel !== p) return; p.data = d; p.loading = false; renderApp();
  } catch (e) {
    if (state.searchPanel !== p) return; p.loading = false; p.error = (e && e.message) || '搜索失败'; renderApp();
  }
}

async function openSearchSessionHit(el) {
  const sid = el.getAttribute('data-session-id') || ''; const mi = Number(el.getAttribute('data-message-index'));
  if (!sid) return;
  state.searchPanel = null;
  await openSession(sid);
  if (state.activeSessionId !== sid || !state.activeSession) return;
  const msgs = state.activeSession.messages || []; let turn = -1;
  for (let i = 0; i <= mi && i < msgs.length; i++) { if (msgs[i] && msgs[i].role === 'user') turn++; }
  renderApp();
  if (turn >= 0) requestAnimationFrame(function () { jumpToTurn(turn); });
}

async function openSearchFileHit(el) {
  const wid = el.getAttribute('data-workspace-id') || ''; const path = el.getAttribute('data-path') || '';
  state.searchPanel = null;
  if (state.view !== 'chat') go('chat');
  await openPreviewFile(path, { workspaceId: wid });
}

async function loadSelfcheck() {
  const p = state.selfcheckPanel; if (!p) return;
  p.loading = true; p.error = ''; renderApp();
  try {
    const d = await api('/api/selfcheck'); if (state.selfcheckPanel !== p) return;
    p.data = d; p.loading = false; renderApp();
  } catch (e) {
    if (state.selfcheckPanel !== p) return; p.loading = false; p.error = (e && e.message) || '本地自检失败'; renderApp();
  }
}

async function openSelfcheckDialog() {
  state.goalEditor = null; state.feedbackEditor = null; closeReliabilityPanels(); state.sidebarOpen = false;
  state.selfcheckPanel = { loading: true, error: '', data: null, backupBusy: false, notice: '', verifyName: '', verifyResult: null, confirmRestoreName: '', restoreBusy: false };
  await loadSelfcheck();
}

async function createLocalBackup() {
  const p = state.selfcheckPanel; if (!p || p.backupBusy) return;
  p.backupBusy = true; p.error = ''; p.notice = ''; renderApp();
  try {
    const r = await api('/api/backups', { method: 'POST', body: {} });
    if (state.selfcheckPanel !== p) return;
    p.notice = '已创建备份：' + (r.path || r.name || '') + ' · ' + fmtBytes(r.bytes || 0) + ' · ' + (r.sessions || 0) + ' 个会话';
    toast('已创建核心数据备份：' + (r.name || ''), 'info');
    const d = await api('/api/selfcheck'); if (state.selfcheckPanel !== p) return;
    p.data = d; p.loading = false; p.backupBusy = false; renderApp();
  } catch (e) {
    if (state.selfcheckPanel !== p) return; p.loading = false; p.backupBusy = false; p.error = (e && e.message) || '创建备份失败'; renderApp(); toast(p.error, 'error');
  }
}

async function verifyLocalBackup(name) {
  const p = state.selfcheckPanel; if (!p || !name || p.backupBusy || p.restoreBusy) return;
  p.backupBusy = true; p.verifyName = name; p.error = ''; p.notice = ''; renderApp();
  try {
    const r = await api('/api/backups/verify', { method: 'POST', body: { name: name } });
    if (state.selfcheckPanel !== p) return;
    const c = r.counts || {};
    p.backupBusy = false; p.verifyName = ''; p.verifyResult = r;
    p.notice = '备份校验通过：' + name + ' · ' + (Number(c.sessions) || 0) + ' 个会话 / ' + (Number(c.workspaces) || 0) + ' 个工作区 / ' + (Number(c.messages) || 0) + ' 条消息 · SHA-256 ' + String(r.sha256 || '').slice(0, 16) + '…';
    renderApp(); toast('备份完整性校验通过。', 'info');
  } catch (e) {
    if (state.selfcheckPanel !== p) return; p.backupBusy = false; p.verifyName = ''; p.error = '备份校验失败：' + ((e && e.message) || e); renderApp(); toast(p.error, 'error');
  }
}

async function saveBackupPolicy(form) {
  const p = state.selfcheckPanel; if (!p) return;
  const autoEl = form.querySelector('#backup-policy-auto'); const ihEl = form.querySelector('#backup-policy-interval'); const keepEl = form.querySelector('#backup-policy-keep');
  const auto = !!(autoEl && autoEl.checked); const ih = Number(ihEl && ihEl.value); const keep = Number(keepEl && keepEl.value);
  if (!Number.isInteger(ih) || ih < 1 || ih > 168) { p.error = '自动备份间隔必须是 1–168 的整数小时。'; renderApp(); return; }
  if (!Number.isInteger(keep) || keep < 1 || keep > 100) { p.error = '备份保留份数必须是 1–100 的整数。'; renderApp(); return; }
  p.error = ''; renderApp();
  try {
    const r = await api('/api/settings', { method: 'PATCH', body: { backups: { autoEnabled: auto, intervalHours: ih, keep: keep } } });
    if (state.selfcheckPanel !== p) return;
    if (r && r.settings) state.boot.settings = r.settings;
    p.notice = '已保存自动备份设置：' + (auto ? '开启' : '关闭') + '，每 ' + ih + ' 小时检查，保留最近 ' + keep + ' 份。'; renderApp();
    toast('自动备份设置已保存。', 'info'); await loadSelfcheck();
  } catch (e) {
    if (state.selfcheckPanel !== p) return; p.error = (e && e.message) || '保存自动备份设置失败'; renderApp(); toast(p.error, 'error');
  }
}

async function restoreLocalBackup(name) {
  const p = state.selfcheckPanel; if (!p || !name || p.restoreBusy || p.backupBusy) return;
  p.restoreBusy = true; p.confirmRestoreName = ''; p.error = ''; p.notice = ''; renderApp();
  try {
    const r = await api('/api/backups/restore', { method: 'POST', body: { name: name } });
    if (state.selfcheckPanel !== p) return;
    const rr = (r && r.restored) || {};
    p.restoreBusy = false; p.notice = '已从备份恢复：' + (Number(rr.sessions) || 0) + ' 个会话、' + (Number(rr.workspaces) || 0) + ' 个工作区。恢复前安全备份：' + (r.safetyBackup || '—') + '。正在重新载入…';
    renderApp(); toast('备份已恢复，正在重新载入…', 'info'); setTimeout(function () { location.reload(); }, 700);
  } catch (e) {
    if (state.selfcheckPanel !== p) return; p.restoreBusy = false; p.error = '恢复备份失败：' + ((e && e.message) || e); renderApp(); toast(p.error, 'error');
  }
}

function supervisorStatusLabel(st) {
  const m = { watching: '观察中', working: '推进中', needs_user: '等待你', done: '已达成目标', paused: '已暂停', budget_exhausted: '达到推进上限' };
  return m[st] || st || '未知状态';
}
function supervisorDecisionLabel(d) {
  const m = { advance: '自动推进', answer: '自动回答', done: '判定达成', wait: '继续观察', needs_user: '交由你决定', retry: '待重试', error: '审查失败' };
  return m[d] || '—';
}
function supervisorDialogHtml() {
  const p = state.supervisorPanel; if (!p) return '';
  const d = p.data; let body = '';
  if (p.error) body += '<div class="intent-dialog-error" role="alert">' + esc(p.error) + '</div>';
  if (p.busy) body += '<div class="reliability-notice" role="status">正在执行监督器操作，请稍候…</div>';
  else if (p.notice) body += '<div class="reliability-notice" role="status">' + esc(p.notice) + '</div>';
  if (p.loading && !d) body += '<div class="reliability-empty">正在读取监督器状态…</div>';
  if (d) {
    const sups = Array.isArray(d.supervisors) ? d.supervisors : [];
    const sessions = Array.isArray(d.sessions) ? d.sessions : [];
    body += '<div class="supervisor-overview"><span class="chip ' + (d.running ? 'good' : 'warn') + '">' + (d.running ? '后台轮询运行中' : '后台轮询未启动') + '</span><span class="small faint">扫描间隔 ' + (Number(d.intervalMs) || 0) + ' ms · 监督器 ' + sups.length + ' 个</span>' + (d.lastTickAt ? '<span class="small faint">最近扫描 ' + esc(fmtDate(d.lastTickAt)) + '</span>' : '') + '</div>';
    if (!sups.length) body += '<div class="reliability-empty">尚无启用的监督器插件。请到「插件」页确认 Dots 项目监督已启用。</div>';
    for (let i = 0; i < sups.length; i++) {
      const sup = sups[i] || {}; const st = sup.state && typeof sup.state === 'object' ? sup.state : null;
      const watched = st && st.watched && typeof st.watched === 'object' ? st.watched : null;
      const sidAttr = esc(sup.id || 'dots');
      if (!watched) {
        body += '<div class="supervisor-box"><div class="supervisor-box-head"><div><strong>' + esc(sup.name || sup.id || '监督器') + '</strong><span class="small faint">独立插件 ' + esc(sup.pluginId || '') + '</span></div>' + (sup.lastError ? '<span class="chip bad">有错误</span>' : '<span class="chip">已加载</span>') + '</div>' + (sup.description ? '<div class="supervisor-desc">' + esc(sup.description) + '</div>' : '') + (sup.lastError ? '<div class="supervisor-error">' + esc(String(sup.lastError).slice(0, 500)) + '</div>' : '') + '</div>';
        continue;
      }
      const max = Math.max(1, Number(st.maxAutoTurns) || 8);
      const ids = Object.keys(watched).filter(function (k) { return watched[k] && watched[k].watching !== false; });
      body += '<section class="supervisor-box" data-supervisor-section="' + sidAttr + '">' +
        '<div class="supervisor-box-head"><div><strong>' + esc(sup.name || 'Dots 项目监督') + '</strong><span class="small faint">独立插件 ' + esc(sup.pluginId || '') + ' · 只监督下面选中的会话</span></div><span class="chip">已监督 ' + ids.length + ' 个</span></div>' +
        '<div class="supervisor-desc">' + esc(sup.description || '选择会话，Dots 会按该会话的长期目标审查进展并推进下一步。') + '</div>' +
        '<form class="supervisor-config" data-form="supervisor-config" data-supervisor-id="' + sidAttr + '"><label for="supervisor-max-auto">每个监督循环最多自动推进</label><input class="input supervisor-turns" id="supervisor-max-auto" name="maxAutoTurns" type="number" min="1" max="30" step="1" value="' + max + '"' + (p.busy ? ' disabled' : '') + '><span class="small faint">轮（1–30）</span><button type="submit" class="btn sm"' + (p.busy ? ' disabled' : '') + '>保存上限</button><span class="small faint">上限耗尽后暂停；达到目标或需要你决定时也会停下。Dots 不会自动批准工具调用。</span></form>';
      if (!ids.length) body += '<div class="reliability-empty">还没有监督会话。在下面选择一条已设置长期目标的会话交给 Dots。</div>';
      else {
        body += '<div class="supervisor-list">';
        for (let k = 0; k < ids.length; k++) {
          const sessionId = ids[k]; const w = watched[sessionId] || {};
          const statusCls = (w.status === 'done' || w.status === 'working') ? 'good' : (w.status === 'needs_user' || w.status === 'paused' || w.status === 'budget_exhausted' ? 'warn' : '');
          body += '<article class="supervisor-item" data-supervisor-session="' + esc(sessionId) + '">' +
            '<div class="supervisor-item-head"><span class="supervisor-session-title">' + esc(w.title || sessionId) + '</span><span class="chip ' + statusCls + '">' + esc(supervisorStatusLabel(w.status)) + '</span></div>' +
            (w.goal ? '<div class="supervisor-goal">目标：' + esc(String(w.goal).slice(0, 260)) + '</div>' : '') +
            (w.reason ? '<div class="supervisor-reason">' + esc(String(w.reason).slice(0, 600)) + '</div>' : '') +
            '<div class="supervisor-meta"><span>自动推进 ' + (Number(w.autoTurns) || 0) + ' / ' + max + ' 轮</span><span>审查 ' + (Number(w.reviewCount) || 0) + ' 次</span><span>最近决策：' + esc(supervisorDecisionLabel(w.lastDecision)) + '</span><span>最近审查：' + (w.lastReviewAt ? esc(fmtDate(w.lastReviewAt)) : '—') + '</span></div>' +
            (w.lastError ? '<div class="supervisor-error">' + esc(String(w.lastError).slice(0, 500)) + '</div>' : '') +
            '<div class="supervisor-actions">' +
              '<button type="button" class="btn sm" data-action="supervisor-act" data-supervisor-id="' + sidAttr + '" data-supervisor-action="reviewNow" data-session-id="' + esc(sessionId) + '"' + (p.busy ? ' disabled' : '') + '>立即审查</button>' +
              ((w.status === 'paused' || w.status === 'budget_exhausted') ? '<button type="button" class="btn sm primary" data-action="supervisor-act" data-supervisor-id="' + sidAttr + '" data-supervisor-action="resume" data-session-id="' + esc(sessionId) + '"' + (p.busy ? ' disabled' : '') + '>继续监督</button>' : '<button type="button" class="btn sm" data-action="supervisor-act" data-supervisor-id="' + sidAttr + '" data-supervisor-action="pause" data-session-id="' + esc(sessionId) + '"' + (p.busy ? ' disabled' : '') + '>暂停</button>') +
              '<button type="button" class="btn sm subtle" data-action="supervisor-act" data-supervisor-id="' + sidAttr + '" data-supervisor-action="unwatch" data-session-id="' + esc(sessionId) + '"' + (p.busy ? ' disabled' : '') + '>取消监督</button>' +
            '</div></article>';
        }
        body += '</div>';
      }
      const under = {}; ids.forEach(function (x) { under[x] = true; });
      const candidates = sessions.filter(function (s) { return s && !under[s.id]; });
      body += '<div class="supervisor-add-head"><h3>交给 Dots 监督</h3><span class="small faint">只在你明确点击后添加。建议先给会话设置长期目标；没有目标的会话不能设为监督。</span></div>';
      if (!candidates.length) body += '<div class="reliability-empty">没有其他可监督的会话。</div>';
      else {
        body += '<div class="supervisor-candidates">';
        for (let c = 0; c < candidates.length; c++) {
          const s0 = candidates[c]; const goal = String(s0.goal || '').trim(); const hasGoal = !!goal;
          body += '<div class="supervisor-candidate"><div class="supervisor-candidate-info"><strong>' + esc(s0.title || '未命名会话') + '</strong><span class="supervisor-goal">' + (hasGoal ? '目标：' + esc(goal.slice(0, 220)) : '尚未设置长期目标（可在对话页的快捷指令 → 目标中设置）') + '</span></div>' +
            '<button type="button" class="btn sm' + (hasGoal ? '' : ' subtle') + '" data-action="supervisor-act" data-supervisor-id="' + sidAttr + '" data-supervisor-action="watch" data-session-id="' + esc(s0.id || '') + '"' + (hasGoal && !p.busy ? '' : ' disabled') + '>' + (hasGoal ? '设为监督' : '需先设置目标') + '</button></div>';
        }
        body += '</div>';
      }
    }
    const errs = Array.isArray(d.errors) ? d.errors : [];
    if (errs.length) body += '<details class="supervisor-errors"><summary>最近的监督器错误（' + errs.length + '）</summary>' + errs.slice(-5).map(function (e) { return '<div>' + esc(fmtDate(e.at) + ' · ' + (e.supervisorId || '') + ' · ' + String(e.message || '').slice(0, 300)) + '</div>'; }).join('') + '</details>';
  }
  return '<div class="intent-dialog-layer reliability-layer">' +
    '<button type="button" class="intent-dialog-scrim" data-action="close-supervisor" tabindex="-1" aria-hidden="true"></button>' +
    '<section class="intent-dialog review-dialog supervisor-dialog" role="dialog" aria-modal="true" aria-labelledby="supervisor-dialog-title">' +
      '<div class="intent-dialog-head"><div><div class="intent-dialog-kicker">DOTS · SUPERVISOR</div><h2 id="supervisor-dialog-title">Dots 监督中心</h2></div><button type="button" class="btn subtle icon-only intent-dialog-close" data-action="close-supervisor" aria-label="关闭 Dots 监督中心">' + ico('x') + '</button></div>' +
      '<p class="intent-dialog-desc">Dots 是独立的监督插件，通过 Axiom 的通用 Supervisor 接口运行。只监督你在这里选中的会话：围绕该会话的长期目标审查下一步和待答问题，在明确合理时自动推进；达到「基本功能完善、无明显 bug、可正常使用」或需要你判断时停止。不会自动批准工具调用，不替你做不可逆决定。</p>' +
      (p.loading && d ? '<div class="small faint supervisor-loading">正在刷新状态…</div>' : '') +
      body +
      '<div class="intent-dialog-foot"><span class="intent-dialog-hint">监督器在后台按间隔运行；点击「刷新」查看最新状态。Esc 关闭。</span><span class="intent-dialog-actions">' +
        '<button type="button" class="btn sm" data-action="supervisor-refresh"' + (p.loading ? ' disabled' : '') + '>' + ico('refresh') + (p.loading ? '刷新中…' : '刷新') + '</button>' +
        '<button type="button" class="btn sm" data-action="close-supervisor">关闭</button>' +
      '</span></div>' +
    '</section></div>';
}
async function loadSupervisor() {
  const p = state.supervisorPanel; if (!p) return;
  p.loading = true; p.error = ''; renderApp();
  try {
    const data = await api('/api/supervisor'); if (state.supervisorPanel !== p) return;
    p.data = data; p.loading = false; renderApp();
  } catch (e) {
    if (state.supervisorPanel !== p) return; p.loading = false; p.error = (e && e.message) || '读取监督器状态失败'; renderApp();
  }
}
async function openSupervisorDialog() {
  if (!hasSupervisorPlugins()) return;
  state.goalEditor = null; state.feedbackEditor = null; closeReliabilityPanels(); state.sidebarOpen = false;
  state.supervisorPanel = { loading: true, error: '', notice: '', data: null, busy: false };
  await loadSupervisor();
}
async function runSupervisorAction(supervisorId, action, sessionId) {
  const p = state.supervisorPanel; if (!p || !p.data || p.busy) return;
  if (!action || ['watch', 'unwatch', 'pause', 'resume', 'reviewNow'].indexOf(action) < 0) return;
  if (action !== 'pause' && action !== 'resume' && action !== 'reviewNow' && action !== 'watch' && action !== 'unwatch') return;
  const body = { id: supervisorId || 'dots', action: action };
  if (sessionId) body.sessionId = sessionId;
  if ((action === 'watch' || action === 'unwatch' || action === 'pause' || action === 'resume' || action === 'reviewNow') && !sessionId) return;
  p.busy = true; p.error = ''; p.notice = ''; renderApp();
  try {
    const data = await api('/api/supervisor/command', { method: 'POST', body: body });
    if (state.supervisorPanel !== p) return;
    p.data = data; p.loading = false; p.busy = false;
    p.notice = ({ watch: '已将会话加入 Dots 监督。', unwatch: '已取消该会话的 Dots 监督。', pause: '已暂停该会话的自动推进。', resume: '已恢复该会话的 Dots 监督。', reviewNow: 'Dots 已完成一次即时审查并更新了状态。' })[action] || '监督器操作已完成。';
    renderApp(); toast(p.notice, 'info');
  } catch (e) {
    if (state.supervisorPanel !== p) return; p.loading = false; p.busy = false; p.error = (e && e.message) || '监督器操作失败'; renderApp(); toast(p.error, 'error');
  }
}
async function saveSupervisorConfig(form) {
  const p = state.supervisorPanel; if (!p || p.busy) return;
  const inp = form.querySelector('#supervisor-max-auto'); const supervisorId = form.getAttribute('data-supervisor-id') || '';
  const n = Number(inp && inp.value);
  if (!Number.isInteger(n) || n < 1 || n > 30) { p.error = '每个监督循环的自动推进上限必须是 1–30 的整数。'; renderApp(); return; }
  p.busy = true; p.error = ''; p.notice = ''; renderApp();
  try {
    const data = await api('/api/supervisor/command', { method: 'POST', body: { id: supervisorId || 'dots', action: 'configure', maxAutoTurns: n } });
    if (state.supervisorPanel !== p) return;
    p.data = data; p.loading = false; p.busy = false;
    p.notice = '已保存自动推进上限：每个监督循环最多 ' + n + ' 轮。'; renderApp(); toast('Dots 自动推进上限已保存。', 'info');
  } catch (e) {
    if (state.supervisorPanel !== p) return; p.loading = false; p.busy = false; p.error = (e && e.message) || '保存监督器设置失败'; renderApp(); toast(p.error, 'error');
  }
}

function attachEvents() {
  document.addEventListener('click', function (ev) {
    const t = ev.target && ev.target.closest ? ev.target : (ev.target && ev.target.parentElement); if (!t) return;
    const clickedInfo = t.closest ? t.closest('.settings-info') : null;
    document.querySelectorAll('.settings-info[open]').forEach(function (d) { if (d !== clickedInfo) d.removeAttribute('open'); });
    const turnMark = t.closest ? t.closest('.turn-rail-mark') : null;
    if (turnMark) { ev.preventDefault(); const turnIdx = turnMark.getAttribute('data-turn-index'); if (state.commandMenu.open) { closeComposerMenu(true); renderApp(); } jumpToTurn(turnIdx); return; }
    if (state.commandMenu.open) {
      const inMenu = !!t.closest('.composer-command-menu'); const inComposerText = !!t.closest('#composer-input');
      const isPickerTrigger = !!(t.closest('[data-action="toggle-composer-commands"]') || t.closest('[data-action="open-command-menu"]'));
      if (!inMenu && !inComposerText && !isPickerTrigger) { closeComposerMenu(true); renderApp(); }
    }
    const navEl = t.closest('[data-nav]'); if (navEl) { ev.preventDefault(); const targetView = navEl.getAttribute('data-nav'); state.sidebarOpen = false; if (state.view === targetView) closeSidebar(); else go(targetView); return; }
    const mdImg = t.closest('.md-image .md-img'); if (mdImg && !t.closest('[data-action]')) { ev.preventDefault(); openMdImage(mdImg.getAttribute('src') || '', mdImg.getAttribute('alt') || ''); return; }
    const el = t.closest('[data-action]'); if (!el) return; if (el.disabled) return;
    const action = el.getAttribute('data-action');
    Promise.resolve(handleAction(action, el)).catch(function (e) { toast(e && e.message ? e.message : '操作失败', 'error'); });
  });
  document.addEventListener('error', function (ev) {
    const im = ev.target; if (!im || im.tagName !== 'IMG' || !im.classList || !im.classList.contains('md-img')) return;
    const host = im.closest ? im.closest('.md-image') : null; if (!host) return;
    const p = im.getAttribute('data-img-path') || im.getAttribute('src') || '';
    host.classList.add('missing'); host.textContent = '图片无法显示：' + p;
  }, true);
  document.addEventListener('submit', function (ev) {
    const form = ev.target && ev.target.closest ? ev.target.closest('form[data-form]') : null; if (!form) return;
    ev.preventDefault(); const kind = form.getAttribute('data-form');
    Promise.resolve(handleFormSubmit(kind, form)).catch(function (e) { toast(e && e.message ? e.message : '提交失败', 'error'); });
  });
  document.addEventListener('input', function (ev) {
    const el = ev.target; if (!el) return;
    if (el.id === 'composer-input') {
      const prevDraft = state.drafts[draftKey()] || ''; state.drafts[draftKey()] = el.value; autoGrow(el);
      if (el.value.startsWith('/')) {
        if (!state.commandMenu.open || state.commandMenu.source !== 'slash') { state.commandMenu.open = true; state.commandMenu.view = 'root'; state.commandMenu.source = 'slash'; state.commandMenu.baseDraft = prevDraft; }
        state.commandMenu.query = el.value.slice(1); state.commandMenu.index = 0; renderApp(); return;
      }
      if (state.commandMenu.open && state.commandMenu.source === 'slash') { closeComposerMenu(false); renderApp(); }
      return;
    }
    if (el.id === 'composer-command-search') { state.commandMenu.query = el.value; state.commandMenu.index = 0; renderApp(); return; }
    if (el.id === 'goal-editor-input' && state.goalEditor) { state.goalEditor.value = el.value; state.goalEditor.error = ''; return; }
    if (el.id === 'feedback-editor-input' && state.feedbackEditor) { state.feedbackEditor.value = el.value; state.feedbackEditor.error = ''; return; }
    if (el.id === 'global-search-input' && state.searchPanel) { state.searchPanel.query = el.value; state.searchPanel.error = ''; return; }
    if (el.id === 'preview-path-input') { state.preview.input = el.value; return; }
    if (el.id === 'question-custom-input') {
      const s = state.activeSession; const q = s && s.pendingQuestion;
      if (q) { const d = questionDraftFor(q); d.custom = el.value; d.error = null; const box = el.closest('.question-other'); if (box) box.classList.toggle('has-text', !!el.value.trim()); }
      return;
    }
    if (el.id === 'custom-font-scale') {
      const scale = fontScaleValue(Number(el.value) / 100); applyUiFontScale(scale);
      const lbl = document.getElementById('custom-font-scale-val'); if (lbl) lbl.textContent = Math.round(scale * 100) + '%';
      return;
    }
    if (el.id === 'session-search') { state.sessionFilter = el.value; renderApp(); return; }
    if (el.id === 'calc-picker-search') { state.calcWin.query = el.value; renderApp(); return; }
    if (el.hasAttribute('data-calc-field')) { const name = state.calc.name; if (name) { if (!state.calc.drafts[name]) state.calc.drafts[name] = {}; state.calc.drafts[name][el.getAttribute('data-calc-field')] = el.value; } return; }
    if (el.id === 'ws-tree-path') { state.ws.treePath = el.value; return; }
    if (el.id === 'ws-file-path') { state.ws.filePath = el.value; return; }
    if (el.id === 'local-test-prompt') { state.local.testPrompt = el.value; return; }
    if (el.id === 'local-test-context') { state.local.testContext = el.value; return; }
  });
  document.addEventListener('change', function (ev) {
    const el = ev.target; if (!el) return;
    if (el.id === 'new-workspace') { const changed = state.preview.tabs.some(function (t) { return t.type === 'file' && t.workspaceId && t.workspaceId !== el.value; }); state.newSession.workspaceId = el.value; if (changed) { dropOtherWorkspacePreviewTabs(el.value); renderApp(); } return; }
    if (el.id === 'custom-font-scale') { Promise.resolve(saveUiFontScale(Number(el.value) / 100)).catch(function (err) { toast(err && err.message ? err.message : '保存字体大小失败', 'error'); }); return; }
    if (el.id === 'new-provider') { state.newSession.providerId = el.value; return; }
    if (el.id === 'new-approval') { state.newSession.mode = el.value; return; }
    if (el.id === 'attachment-input') { const pickedFiles = Array.from(el.files || []); el.value = ''; addAttachmentFiles(pickedFiles).catch(function (e) { state.attachmentBusy = false; toast(e && e.message ? e.message : '读取附件失败', 'error'); renderApp(); }); return; }
    if (el.id === 'chat-workspace') { const s = state.activeSession; if (s && s.workspaceId !== el.value) { if (state.preview.tabs.some(function (t) { return t.type === 'file' && t.workspaceId && t.workspaceId !== el.value; })) dropOtherWorkspacePreviewTabs(el.value); patchActiveSession({ workspaceId: el.value }); } return; }
    if (el.id === 'chat-provider') { const s = state.activeSession; if (s && s.providerId !== el.value) patchActiveSession({ providerId: el.value }); return; }
    if (el.id === 'chat-mode') { const s = state.activeSession; const next = el.value || null; if (s && (s.approvalMode == null ? null : s.approvalMode) !== next) patchActiveSession({ approvalMode: next }); return; }
    if (el.id === 'ws-category-filter') { state.ws.categoryFilter = el.value || 'all'; renderApp(); return; }
    if (el.id === 'ws-tree-depth') { state.ws.treeDepth = Number(el.value) || 2; return; }
    if (el.name === 'skill-library-option') { updateSkillLibraryCountUi(); return; }
  });
  document.addEventListener('paste', function (ev) {
    if (state.view !== 'chat') return;
    const tgt = ev.target; if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA') && tgt.id !== 'composer-input') return;
    const cd = ev.clipboardData; if (!cd) return;
    const files = [];
    try {
      for (const item of Array.from(cd.items || [])) {
        if (item && item.kind === 'file' && /^image\//i.test(item.type || '')) { const f = item.getAsFile(); if (f) files.push(f); }
      }
      if (!files.length) for (const f of Array.from(cd.files || [])) { if (f && /^image\//i.test(f.type || '')) files.push(f); }
    } catch (e) {}
    if (!files.length) return;
    ev.preventDefault();
    if (state.commandMenu.open) closeComposerMenu(false);
    Promise.resolve(addAttachmentFiles(files)).catch(function (e) { state.attachmentBusy = false; toast(e && e.message ? e.message : '读取附件失败', 'error'); renderApp(); });
  });
  document.addEventListener('keydown', function (ev) {
    const el = ev.target;
    if (ev.key === 'Escape' && (state.goalEditor || state.feedbackEditor || state.evidencePanel || state.snapshotPanel || state.searchPanel || state.selfcheckPanel || state.supervisorPanel)) { ev.preventDefault(); state.goalEditor = null; state.feedbackEditor = null; closeReliabilityPanels(); renderApp(); requestAnimationFrame(focusComposerInput); return; }
    if ((ev.ctrlKey || ev.metaKey) && String(ev.key || '') === 'Enter' && el && (el.id === 'goal-editor-input' || el.id === 'feedback-editor-input')) { ev.preventDefault(); const f = el.closest('form'); if (f) f.requestSubmit(); return; }
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && String(ev.key || '').toLowerCase() === 'k') { ev.preventDefault(); state.sidebarOpen = false; newChat(); return; }
    if (state.commandMenu.open) {
      if (ev.key === 'Escape') { ev.preventDefault(); closeComposerMenu(true); renderApp(); requestAnimationFrame(focusComposerInput); return; }
      const inCmdField = el && (el.id === 'composer-input' || el.id === 'composer-command-search');
      if (inCmdField && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
        ev.preventDefault(); const n = commandMenuVisibleItems().length;
        if (n) { const at = Number.isInteger(state.commandMenu.index) ? state.commandMenu.index : 0; state.commandMenu.index = (at + (ev.key === 'ArrowDown' ? 1 : -1) + n) % n; renderApp(); requestAnimationFrame(scrollActiveCommandIntoView); }
        return;
      }
      if (inCmdField && ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
        ev.preventDefault();
        if (commandMenuVisibleItems().length) { Promise.resolve(runComposerCommand(state.commandMenu.index)).catch(function (err) { toast(err && err.message ? err.message : '执行快捷指令失败', 'error'); }); }
        return;
      }
    }
    if (ev.key === 'Escape') { const infoOpen = document.querySelector('.settings-info[open]'); if (infoOpen) { ev.preventDefault(); const sum = infoOpen.querySelector('summary'); infoOpen.removeAttribute('open'); if (sum) sum.focus(); return; } }
    if (ev.key === 'Escape' && state.calcWin.picker) { ev.preventDefault(); state.calcWin.picker = false; renderApp(); const trig = document.querySelector('.calc-picker-current'); if (trig) trig.focus(); return; }
    if (ev.key === 'Escape' && state.preview.open) { ev.preventDefault(); state.preview.open = false; renderApp(); return; }
    if (ev.key === 'Escape' && state.sidebarOpen) { closeSidebar(); return; }
    if (!el) return;
    if (el.closest && el.closest('.turn-rail-mark')) {
      const marks = Array.from(document.querySelectorAll('.turn-rail-mark')); const at = marks.indexOf(el);
      let next = -1;
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') next = (at + 1) % marks.length;
      else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') next = (at - 1 + marks.length) % marks.length;
      else if (ev.key === 'Home') next = 0; else if (ev.key === 'End') next = marks.length - 1;
      if (next >= 0) { ev.preventDefault(); marks[next].focus(); return; }
    }
    if (el.id === 'composer-input' && ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); if (!state.sending) sendMessage(); return; }
    if (el.hasAttribute && el.hasAttribute('data-calc-field') && el.tagName === 'TEXTAREA' && ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); const f = el.closest('form[data-form="calc"]'); if (f) f.requestSubmit(); return; }
  });
  window.addEventListener('hashchange', function () {
    if (state.commandMenu.open) closeComposerMenu(true);
    state.goalEditor = null; state.feedbackEditor = null; closeReliabilityPanels();
    const v = viewFromHash(); if (v === state.view) return; state.view = v; state.sidebarOpen = false; renderApp();
    const vs = document.querySelector('.view-scroll'); if (vs) vs.scrollTop = 0;
    Promise.resolve(ensureViewData()).catch(function () {});
  });
  document.addEventListener('pointerdown', function (ev) {
    if (ev.button !== 0 || !ev.target || !ev.target.closest) return;
    const rz = ev.target.closest('[data-preview-resizer]');
    if (rz) { beginPreviewResize(ev, rz); return; }
    const head = ev.target.closest('.calc-window-head'); if (!head) return;
    if (ev.target.closest('button, a, input, select, textarea')) return;
    const win = head.closest('.calc-window'); const host = win && win.parentElement; if (!win || !host) return;
    const wr = win.getBoundingClientRect(); const hr = host.getBoundingClientRect();
    calcDragState = { pointerId: ev.pointerId, head: head, win: win, host: host, sx: ev.clientX, sy: ev.clientY, x: wr.left - hr.left, y: wr.top - hr.top, width: wr.width, height: wr.height, hostWidth: host.clientWidth, hostHeight: host.clientHeight };
    state.calcWin.x = Math.round(calcDragState.x); state.calcWin.y = Math.round(calcDragState.y);
    win.classList.add('is-dragging'); document.body.classList.add('calc-window-dragging');
    try { head.setPointerCapture(ev.pointerId); } catch (e) {}
    ev.preventDefault();
  });
  document.addEventListener('pointermove', function (ev) {
    const pref = ev.target && ev.target.closest ? ev.target.closest('.pref-option') : null;
    if (pref) positionPrefTip(pref, ev.clientX, ev.clientY);
    if (previewDragState) { movePreviewResize(ev); return; }
    const d = calcDragState; if (!d || ev.pointerId !== d.pointerId) return; ev.preventDefault();
    const nx = Math.min(Math.max(8, d.x + ev.clientX - d.sx), Math.max(8, d.hostWidth - d.width - 8));
    const ny = Math.min(Math.max(8, d.y + ev.clientY - d.sy), Math.max(8, d.hostHeight - d.height - 8));
    state.calcWin.x = Math.round(nx); state.calcWin.y = Math.round(ny);
    d.win.style.left = state.calcWin.x + 'px'; d.win.style.top = state.calcWin.y + 'px'; d.win.style.right = 'auto'; d.win.style.bottom = 'auto';
  });
  document.addEventListener('pointerup', finishPreviewResize);
  document.addEventListener('pointercancel', finishPreviewResize);
  document.addEventListener('pointerup', finishCalcDrag);
  document.addEventListener('pointercancel', finishCalcDrag);
  window.addEventListener('resize', function () {
    if (state.preview.open) { const w = previewWidthNow(); const body = document.querySelector('.chat-body'); if (body) body.style.setProperty('--preview-w', w + 'px'); const sb = document.querySelector('.preview-sidebar'); if (sb) sb.style.width = w + 'px'; }
    if (state.calcWin.open && !state.preview.open) ensureCalcWindowInBounds();
    turnRailHidePreview();
    syncWebBrowserView();
  });
  document.addEventListener('scroll', function (ev) { const t = ev.target; if (t && t.id === 'preview-scroll') state.preview.scrollTop = t.scrollTop; if (t && t.id === 'chat-scroll') scheduleTurnRailActive(); }, true);
  document.addEventListener('pointerover', function (ev) { const mark = ev.target && ev.target.closest ? ev.target.closest('.turn-rail-mark') : null; if (mark) turnRailShowPreview(mark); });
  document.addEventListener('pointerout', function (ev) { const mark = ev.target && ev.target.closest ? ev.target.closest('.turn-rail-mark') : null; if (mark && !(ev.relatedTarget && mark.contains(ev.relatedTarget))) turnRailHidePreview(); });
  document.addEventListener('focusin', function (ev) { const mark = ev.target && ev.target.closest ? ev.target.closest('.turn-rail-mark') : null; if (mark) turnRailShowPreview(mark); const pref = ev.target && ev.target.closest ? ev.target.closest('.pref-option') : null; if (pref) { const r = ev.target.getBoundingClientRect(); positionPrefTip(pref, r.left, r.bottom); } });
  document.addEventListener('focusout', function (ev) { const mark = ev.target && ev.target.closest ? ev.target.closest('.turn-rail-mark') : null; if (mark) turnRailHidePreview(); });
  let dropOverlay = document.getElementById('file-drop-overlay');
  if (!dropOverlay) {
    dropOverlay = document.createElement('div'); dropOverlay.id = 'file-drop-overlay'; dropOverlay.className = 'file-drop-overlay'; dropOverlay.setAttribute('aria-hidden', 'true');
    dropOverlay.innerHTML = '<div class="file-drop-card"><div class="file-drop-icon">' + ico('paperclip') + '</div><div class="file-drop-title">松开以添加附件</div><div class="file-drop-desc">文本、代码、JSON、PNG/JPG 图片 · 每条消息最多 8 个文件 · 支持 Ctrl+V 粘贴图片</div></div>';
    document.body.appendChild(dropOverlay);
  }
  const showFileDropOverlay = function (show) { dropOverlay.classList.toggle('show', !!show); dropOverlay.setAttribute('aria-hidden', show ? 'false' : 'true'); };
  const dragHasFiles = function (ev) { return !!(ev.dataTransfer && Array.from(ev.dataTransfer.types || []).indexOf('Files') >= 0); };
  window.addEventListener('dragenter', function (ev) { if (!dragHasFiles(ev)) return; ev.preventDefault(); if (state.view !== 'chat') return; fileDragDepth++; showFileDropOverlay(true); });
  window.addEventListener('dragover', function (ev) { if (!dragHasFiles(ev)) return; ev.preventDefault(); if (ev.dataTransfer) ev.dataTransfer.dropEffect = state.view === 'chat' ? 'copy' : 'none'; });
  window.addEventListener('dragleave', function (ev) { if (!dragHasFiles(ev)) return; fileDragDepth = Math.max(0, fileDragDepth - 1); if (!fileDragDepth) showFileDropOverlay(false); });
  window.addEventListener('drop', function (ev) { if (!dragHasFiles(ev)) return; ev.preventDefault(); fileDragDepth = 0; showFileDropOverlay(false); if (state.view !== 'chat') { toast('请切换到对话页面后再拖入附件', 'info'); return; } addAttachmentFiles(ev.dataTransfer.files).catch(function (e) { state.attachmentBusy = false; toast(e && e.message ? e.message : '读取附件失败', 'error'); renderApp(); }); });
  window.addEventListener('dragend', function () { fileDragDepth = 0; showFileDropOverlay(false); });
}

/* ───────── 设置中心：主题、页签、权限与本地模型 ───────── */
function assistantName() { const c = state.boot && state.boot.settings && state.boot.settings.custom; return (c && c.assistantName) || 'Axiom'; }
function quickPromptList() {
  const q = state.boot && state.boot.settings && state.boot.settings.custom && state.boot.settings.custom.quickPrompts;
  if (Array.isArray(q) && q.length) return q.map(function (text) { const first = String(text).split(/\r?\n/)[0]; const title = first.length > 28 ? first.slice(0, 28) + '…' : first; return { icon: 'chat', title: title, text: text }; });
  return [];
}
function applyCustomTheme(settings) {
  const c = (settings && settings.custom) || {}; const ok = ['cyan', 'violet', 'emerald', 'amber', 'rose'];
  document.documentElement.dataset.accent = ok.indexOf(c.accent) >= 0 ? c.accent : 'cyan';
  document.documentElement.dataset.theme = settings && settings.theme === 'light' ? 'light' : 'dark';
  applyUiFontScale(settings && settings.uiFontScale);
}
function fontScaleValue(v) {
  const n = Number(v); if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(Math.min(1.8, Math.max(0.7, n)) * 100) / 100;
}
function applyUiFontScale(scale) {
  document.documentElement.style.setProperty('--fs-scale', String(fontScaleValue(scale)));
}
async function saveUiFontScale(raw) {
  const scale = fontScaleValue(Number(raw) || 1);
  try {
    const r = await api('/api/settings', { method: 'PATCH', body: { uiFontScale: scale } });
    state.boot.settings = r.settings; applyUiFontScale(scale);
    toast('界面字体大小已保存：' + Math.round(scale * 100) + '%', 'info');
  } catch (e) {
    applyUiFontScale((state.boot.settings || {}).uiFontScale);
    if (state.view === 'settings' && state.settingsTab === 'custom') renderApp();
    toast(e && e.message ? e.message : '保存字体大小失败', 'error');
  }
}

/* ───────── 0.4.3：输入框快捷指令菜单（/ 唤起） ───────── */
function commandMenuProvider(session) {
  const s = (session && session.id) ? session : null;
  const def = (state.boot.settings && state.boot.settings.defaultProviderId) || '';
  const id = s ? (s.providerId || def) : (state.newSession.providerId || def);
  const p = providerById(id) || ((state.boot.settings.providers || [])[0]) || null;
  if (!p) return { id: '', name: '未知模型', model: '', models: [], hasKey: false, __activeName: '模型', __badge: '' };
  const am = (Array.isArray(p.models) ? p.models : []).find(function (m) { return m.id === p.model; }) || null;
  const out = Object.assign({}, p);
  out.__activeName = am ? (am.name || p.model) : (p.model || p.name || '');
  out.__badge = am && am.badge ? String(am.badge).replace('最新 · ', '').trim() : '';
  return out;
}
function commandMenuMode(session) {
  const globalMode = (state.boot.settings && state.boot.settings.approvalMode) || 'ask';
  if (session && session.id) { const own = session.approvalMode || null; return { own: own || '', eff: session.effectiveApprovalMode || own || globalMode, global: globalMode }; }
  const ownNew = state.newSession.mode || '';
  return { own: ownNew, eff: ownNew || globalMode, global: globalMode };
}
function composerCommandItems(view) {
  const v = view || state.commandMenu.view || 'root';
  if (v === 'model') {
    const cur = commandMenuProvider(state.activeSession);
    const items = (state.boot.settings.providers || []).map(function (p) {
      const models = Array.isArray(p.models) ? p.models : [];
      const am = models.find(function (m) { return m.id === p.model; }) || null;
      const bits = []; if (am && am.name) bits.push(am.name);
      if (p.kind === 'mock') bits.push('本地演示 · 不联网'); else if (!providerNeedsKey(p)) bits.push('本地端点'); else if (p.hasKey) bits.push('Key 已加密保存'); else bits.push('未设 Key');
      if (p.id === cur.id) bits.push('当前会话');
      return { id: 'model:' + p.id, group: '选择模型', title: p.name || p.id, term: p.model || p.id, desc: bits.join(' · '), icon: p.kind === 'mock' ? 'dot' : 'cpu', action: 'pick-model', value: p.id, current: p.id === cur.id, keywords: 'model provider 模型 供应商 ' + (p.id || '') + ' ' + (p.model || '') + ' ' + (p.name || '') };
    });
    items.push({ id: 'model-manage', group: '设置', title: '管理模型与供应商', term: 'providers', desc: '打开设置 · 配置 API Key、接口与默认模型', icon: 'key', action: 'settings', value: 'providers', keywords: 'model settings 供应商 设置 key api 模型' });
    return items;
  }
  if (v === 'permission') {
    const cur = commandMenuMode(state.activeSession);
    const gm = modeLabel((state.boot.settings && state.boot.settings.approvalMode) || 'ask');
    const mk = function (val, label, term, desc, icon) { return { id: 'permission:' + val, group: '本会话权限', title: label, term: term, desc: desc, icon: icon, action: 'pick-permission', value: val, current: val === (cur.own || ''), keywords: 'permission approval mode 权限 审批 ' + term + ' ' + label }; };
    const items = [
      mk('', '跟随全局', 'follow global', '使用全局审批模式（当前：' + gm + '）', 'refresh'),
      mk('ask', '询问我', 'ask', '写文件与执行命令逐项审批；只读工具自动放行', 'shield'),
      mk('auto', '自动执行', 'auto', '按工具风险与权限规则自动放行，仍保留只读与安全防线', 'shield'),
      mk('readonly', '只读模式', 'readonly', '只允许只读工具；写文件与执行命令一律拒绝', 'lock')
    ];
    items.push({ id: 'permission-manage', group: '设置', title: '全局权限设置', term: 'permissions', desc: '打开设置 · 工具授权矩阵、沙箱与命令防护规则', icon: 'sliders', action: 'settings', value: 'permissions', keywords: 'settings 权限 设置 安全 沙箱 审批' });
    return items;
  }
  if (v === 'settings') {
    const descs = { providers: '模型、API Key 与全局运行参数', permissions: '审批策略、工具授权、命令防护与文件沙箱', skills: '按学科库启用并预览领域技能', local: '连接 Ollama，让主 Agent 调用本机模型', github: '原生 GitHub 仓库、Issue 与文件读写', collab: '多会话共享文件索引与同文件互斥', custom: '助手名、主题色与背景、系统指令、快捷问题', audit: '本机工具调用与审批决定留痕', guide: 'Axiom 操作提示、上下文与费用要点、快捷键速查' };
    return SETTINGS_TABS.map(function (t) { return { id: 'settings:' + t[0], group: '设置中心', title: t[1], term: t[0], desc: descs[t[0]] || '', icon: t[2], action: 'settings', value: t[0], keywords: 'settings 设置 地址 ' + t[1] + ' ' + t[0] }; });
  }
  const active = state.activeSession;
  return [
    { id: 'root-file', group: '添加', title: '文件', term: 'file', desc: '打开工作区：文件树、文本预览与图片', icon: 'folder', action: 'workspace', keywords: 'file workspace 文件 工作区 预览 目录' },
    { id: 'root-file-pick', group: '添加', title: '选择文件', term: 'file picker', desc: '进入文件资源管理器选择', icon: 'paperclip', action: 'pick-files', keywords: 'file picker explorer 文件 资源管理器 选择 附件 上传 本地' },
    { id: 'root-goal', group: '添加', title: '目标', term: 'goal', desc: '设置或查看长期任务目标', icon: 'target', action: 'goal', keywords: 'goal objective 目标 长期 任务 方向' },
    { id: 'root-plan', group: '添加', title: '计划', term: 'plan', desc: active && active.planMode === true ? '计划模式已开启 · 点击退出' : '进入或退出计划模式', icon: 'list', action: 'plan', current: !!(active && active.planMode === true), keywords: 'plan mode 计划 只读 规划 方案' },
    { id: 'root-feedback', group: '添加', title: '反馈', term: 'feedback', desc: '发送关于当前会话的反馈', icon: 'feedback', action: 'feedback', keywords: 'feedback 反馈 意见 建议 评价' }
  ];
}
function commandMenuVisibleItems() {
  const all = composerCommandItems(state.commandMenu.view);
  const q = String(state.commandMenu.query || '').trim().toLowerCase();
  if (!q) return all;
  const tokens = q.split(' ').filter(function (x) { return !!x; });
  return all.filter(function (it) { const hay = [it.title, it.term, it.desc, it.keywords || ''].join(' ').toLowerCase(); return tokens.every(function (tk) { return hay.indexOf(tk) >= 0; }); });
}
function composerCommandMenuHtml() {
  if (!state.commandMenu.open) return '';
  const m = state.commandMenu; const items = commandMenuVisibleItems(); const total = composerCommandItems(m.view).length;
  if (items.length === 0) m.index = 0; else if (!Number.isInteger(m.index) || m.index < 0 || m.index >= items.length) m.index = 0;
  const titles = { root: ['COMMAND PALETTE', '快捷指令'], model: ['MODEL PICKER', '选择模型'], permission: ['PERMISSION MODE', '切换权限'], settings: ['SETTINGS SHORTCUTS', '设置中心'] };
  const meta = titles[m.view] || titles.root;
  const head = '<div class="cmd-head">' + (m.view === 'root' ? '' : '<button type="button" class="cmd-back" data-action="command-menu-back" aria-label="返回快捷指令">← 返回</button>') + '<div class="cmd-head-title"><span class="cmd-kicker">' + esc(meta[0]) + '</span><strong>' + esc(meta[1]) + '</strong></div><button type="button" class="cmd-close" data-action="close-composer-command" aria-label="关闭快捷指令">' + ico('x') + '</button></div>';
  let list = '<div class="cmd-list" id="composer-command-list" role="listbox" aria-label="快捷指令列表">'; let last = null; let at = 0;
  for (const it of items) {
    if (it.group !== last) { list += '<div class="cmd-group">' + esc(it.group) + '</div>'; last = it.group; }
    const active = at === m.index;
    list += '<button type="button" class="cmd-item' + (active ? ' active' : '') + '" role="option" id="composer-command-option-' + at + '" aria-selected="' + (active ? 'true' : 'false') + '" data-action="run-composer-command" data-command-index="' + at + '"><span class="cmd-icon">' + ico(it.icon || 'dot') + '</span><span class="cmd-main"><span class="cmd-title-line"><strong>' + esc(it.title) + '</strong><span class="cmd-term">' + esc(it.term || '') + '</span>' + (it.current ? '<span class="chip accent">当前</span>' : '') + '</span><span class="cmd-desc">' + esc(it.desc || '') + '</span></span><span class="cmd-tail">' + (active ? '↵' : (it.current ? ico('check') : '')) + '</span></button>';
    at++;
  }
  if (!items.length) list += '<div class="cmd-empty">' + ico('search') + '没有匹配的指令。换个关键词，或按 Esc 关闭。</div>';
  list += '</div>';
  const q = String(m.query || '').trim(); const counter = (q ? '匹配 ' + items.length + ' / ' + total : '共 ' + total + ' 项');
  return '<section class="composer-command-menu" aria-label="快捷指令面板">' + head + '<div class="cmd-search-row">' + ico('search') + '<input id="composer-command-search" class="cmd-search" type="search" placeholder="筛选指令：输入关键词，例如 file / goal / plan / feedback…" aria-label="筛选快捷指令" autocomplete="off" value="' + esc(m.query || '') + '"></div>' + list + '<div class="cmd-foot"><span>' + esc(counter) + '</span><span><kbd>↑</kbd><kbd>↓</kbd> 选择 · <kbd>Enter</kbd> 执行 · <kbd>Esc</kbd> 关闭</span></div></section>';
}
function scrollActiveCommandIntoView() {
  const list = document.getElementById('composer-command-list'); if (!list) return;
  const a = list.querySelector('.cmd-item.active'); if (!a) return;
  const lr = list.getBoundingClientRect(); const ar = a.getBoundingClientRect();
  if (ar.top < lr.top) list.scrollTop -= (lr.top - ar.top + 6); else if (ar.bottom > lr.bottom) list.scrollTop += (ar.bottom - lr.bottom + 6);
}
function focusComposerCommandField() {
  const id = state.commandMenu.source === 'slash' ? 'composer-input' : 'composer-command-search';
  const el = document.getElementById(id); if (!el) return;
  try { el.focus({ preventScroll: true }); if (id === 'composer-input') el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} 
}
function focusComposerInput() { const el = document.getElementById('composer-input'); if (el) { try { el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} } }
function openComposerCommandMenuFromButton(view) {
  if (state.commandMenu.open) closeComposerMenu(true);
  state.commandMenu = { open: true, view: view || 'root', query: '', index: 0, source: 'button', baseDraft: '' };
  renderApp(); requestAnimationFrame(focusComposerCommandField);
}
function setComposerCommandView(view) {
  if (!state.commandMenu.open) return;
  state.commandMenu.view = view || 'root'; state.commandMenu.query = ''; state.commandMenu.index = 0;
  if (state.commandMenu.source === 'slash') state.drafts[draftKey()] = '/';
  renderApp(); requestAnimationFrame(focusComposerCommandField);
}
function closeComposerMenu(restore) {
  if (restore && state.commandMenu.open && state.commandMenu.source === 'slash') state.drafts[draftKey()] = state.commandMenu.baseDraft || '';
  state.commandMenu = { open: false, view: 'root', query: '', index: 0, source: '', baseDraft: '' };
}
function openSettingsTab(tab) {
  if (!SETTINGS_TABS.some(function (t) { return t[0] === tab; })) return;
  state.settingsTab = tab;
  if (state.view === 'settings') { renderApp(); const vs = document.querySelector('.view-scroll'); if (vs) vs.scrollTop = 0; Promise.resolve(ensureViewData()).catch(function (e) { toast(e && e.message ? e.message : '数据加载失败', 'error'); }); return; }
  go('settings');
}
function safeFileStem(text) { return String(text || 'aeropilot-session').split('').map(function (ch) { return ('<>:"/|?*' + String.fromCharCode(92)).indexOf(ch) >= 0 ? '_' : ch; }).join('').trim().slice(0, 64) || 'aeropilot-session'; }
function exportSessionMarkdown() {
  const s = state.activeSession; if (!s) { toast('当前没有打开的任务可以导出。先打开或开始一条会话。', 'error'); return; }
  const lines = ['# ' + (s.title || '未命名任务'), ''];
  lines.push('- 导出时间：' + new Date().toLocaleString('zh-CN'));
  if (s.createdAt) lines.push('- 创建时间：' + new Date(s.createdAt).toLocaleString('zh-CN'));
  lines.push('- 会话 ID：' + s.id);
  if (s.usageTotals) lines.push('- Token 账本：' + usageText(s.usageTotals));
  lines.push('');
  for (const m of (s.messages || [])) {
    if (!m || m.role === 'system') continue;
    if (m.role === 'user') lines.push('## 用户', '', String(m.content || ''), '');
    else if (m.role === 'assistant') {
      lines.push('## 助手' + (m.model ? ' · ' + m.model : '') + (m.createdAt ? ' · ' + fmtDate(m.createdAt) : ''), '');
      if (m.reasoning) lines.push('<details><summary>思考过程</summary>', '', String(m.reasoning), '', '</details>', '');
      if (m.content) lines.push(String(m.content), '');
      if (Array.isArray(m.toolCalls) && m.toolCalls.length) { lines.push('### 工具调用'); for (const tc of m.toolCalls) lines.push('- `' + tc.name + '` `' + tc.id + '`', '', '```json', prettyArgs(tc.arguments), '```'); lines.push(''); }
      if (m.usage) lines.push('> ' + usageText(m.usage), '');
    } else if (m.role === 'tool') {
      lines.push('### 工具结果 · ' + (m.name || 'tool') + ' ' + (m.ok ? '成功' : '失败'), '', '```', String(m.content || '').slice(0, 20000), '```', '');
    }
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = safeFileStem(s.title) + '.md';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  toast('当前会话已导出为 Markdown（' + (blob.size / 1024).toFixed(1) + ' KB）', 'info');
}
async function executeComposerCommand(item) {
  if (!item) return;
  if (item.action === 'subview') { setComposerCommandView(item.value); return; }
  if (item.action === 'settings') { closeComposerMenu(true); openSettingsTab(item.value); return; }
  if (item.action === 'workspace') { closeComposerMenu(true); go('workspace'); return; }
  if (item.action === 'pick-files') { closeComposerMenu(true); renderApp(); await handleAction('pick-attachments'); return; }
  if (item.action === 'calculator') { closeComposerMenu(true); state.preview.open = false; if (!state.calcWin.open) { state.calcWin.open = true; saveCalcWindowPrefs(); } state.calcWin.picker = true; state.calcWin.query = ''; state.calcWin.cat = 'all'; renderApp(); requestAnimationFrame(function () { const inp = document.getElementById('calc-picker-search'); if (inp) inp.focus(); }); return; }
  if (item.action === 'usage') {
    closeComposerMenu(true); renderApp(); const s = state.activeSession;
    if (!s) { toast('新任务还没有 Token 记录。开始对话后，用量会记在任务账本里。', 'info'); return; }
    const u = s.usageTotals || s.usage; if (!u || (!u.totalTokens && !u.calls)) { toast('当前会话还没有 Token 用量记录。', 'info'); return; }
    const ledger = document.querySelector('.thread-usage'); if (ledger && typeof ledger.scrollIntoView === 'function') ledger.scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast('当前任务 Token 账本 · ' + usageText(u), 'info'); return;
  }
  if (item.action === 'export') { closeComposerMenu(true); renderApp(); exportSessionMarkdown(); return; }
  if (item.action === 'theme') {
    const next = state.boot.settings.theme === 'light' ? 'dark' : 'light'; closeComposerMenu(true); renderApp();
    try { const r = await api('/api/settings', { method: 'PATCH', body: { theme: next } }); state.boot.settings = r.settings; applyCustomTheme(r.settings); renderApp(); toast(next === 'light' ? '已切换为浅色纸感' : '已切换为深空夜色', 'info'); }
    catch (e) { toast(e.message || '主题切换失败', 'error'); }
    return;
  }
  if (item.action === 'new-chat') { closeComposerMenu(true); newChat(); return; }
  if (item.action === 'goal') { const s = state.activeSession; closeComposerMenu(true); if (!s) { renderApp(); toast('请先打开一条会话，再设置长期目标。', 'info'); return; } openGoalEditorDialog(); return; }
  if (item.action === 'plan') { const s = state.activeSession; closeComposerMenu(true); if (!s) { renderApp(); toast('请先打开一条会话，再进入计划模式。', 'info'); return; } renderApp(); await toggleSessionPlanMode(); return; }
  if (item.action === 'feedback') { const s = state.activeSession; closeComposerMenu(true); if (!s) { renderApp(); toast('请先打开一条会话，再发送关于该会话的反馈。', 'info'); return; } openFeedbackDialog(); return; }
  if (item.action === 'pick-model') {
    const p = (state.boot.settings.providers || []).find(function (x) { return x.id === item.value; }); if (!p) { closeComposerMenu(true); renderApp(); return; }
    if (state.activeSession) {
      if (state.activeSession.busy || state.activeSession.pendingApproval) { closeComposerMenu(true); renderApp(); toast('当前回合正在运行或等待审批，结束后再切换模型。', 'error'); return; }
      const already = (state.activeSession.providerId || state.boot.settings.defaultProviderId) === p.id; closeComposerMenu(true);
      if (!already) await patchActiveSession({ providerId: p.id }); else renderApp();
      toast(already ? '当前会话已在使用 ' + p.name : '当前会话模型已切换为 ' + p.name, 'info');
    } else { state.newSession.providerId = p.id; closeComposerMenu(true); renderApp(); toast('新任务将使用 ' + p.name + '（开始对话后生效）', 'info'); }
    requestAnimationFrame(focusComposerInput); return;
  }
  if (item.action === 'pick-permission') {
    const val = item.value || null;
    if (state.activeSession) {
      if (state.activeSession.busy || state.activeSession.pendingApproval) { closeComposerMenu(true); renderApp(); toast('当前回合正在运行或等待审批，结束后再切换权限。', 'error'); return; }
      const cur = state.activeSession.approvalMode == null ? null : state.activeSession.approvalMode; closeComposerMenu(true);
      if (cur !== val) await patchActiveSession({ approvalMode: val }); else renderApp();
      toast('当前会话权限：' + modeLabel(val || state.boot.settings.approvalMode || 'ask'), 'info');
    } else { state.newSession.mode = val || ''; closeComposerMenu(true); renderApp(); toast('新任务审批：' + (val ? modeLabel(val) : '跟随全局（' + modeLabel(state.boot.settings.approvalMode || 'ask') + '）'), 'info'); }
    requestAnimationFrame(focusComposerInput); return;
  }
}
async function runComposerCommand(index) { const item = commandMenuVisibleItems()[index]; if (item) await executeComposerCommand(item); }
function composerQuickbarHtml(session) {
  const p = commandMenuProvider(session); const mm = commandMenuMode(session);
  const mname = p.__activeName || p.model || p.name || '模型';
  const displayName = mname.length > 30 ? mname.slice(0, 29) + '…' : mname;
  return '<div class="composer-quickbar">' +
    '<button type="button" class="composer-add' + (state.commandMenu.open ? ' is-open' : '') + '" data-action="toggle-composer-commands" aria-label="快捷指令" aria-haspopup="listbox" aria-expanded="' + (state.commandMenu.open ? 'true' : 'false') + '" title="快捷指令（也可以输入 /）">' + ico('plus') + '</button>' +
    '<button type="button" class="composer-quick' + (state.commandMenu.open && state.commandMenu.view === 'permission' ? ' is-open' : '') + '" data-action="open-command-menu" data-command-view="permission" title="权限模式 · 点击切换会话的审批策略">' + ico('shield') + '<span class="cq-label">' + esc(modeLabel(mm.eff)) + '</span><span class="cq-chev">▾</span></button>' +
    '<button type="button" class="composer-quick model' + (state.commandMenu.open && state.commandMenu.view === 'model' ? ' is-open' : '') + '" data-action="open-command-menu" data-command-view="model" title="选择当前会话使用的模型">' + (p.__badge ? '<span class="cq-badge">' + esc(p.__badge) + '</span>' : '') + ico('cpu') + '<span class="cq-label">' + esc(displayName) + '</span><span class="cq-chev">▾</span></button>' +
  '</div>';
}
const SETTINGS_TABS = [['providers', '模型与供应商', 'key'], ['permissions', '安全与权限', 'shield'], ['skills', '领域技能', 'book'], ['local', '本地模型', 'cpu'], ['github', 'GitHub', 'globe'], ['collab', '多会话协作', 'chat'], ['custom', '界面与自定义', 'pencil'], ['audit', '审计日志', 'file'], ['guide', '使用说明', 'book']];
function settingsTabsHtml(active) {
  return '<nav class="settings-tabs" aria-label="设置分区">' + SETTINGS_TABS.map(function (t) {
    return '<button type="button" class="settings-tab' + (t[0] === active ? ' active' : '') + '" data-action="set-settings-tab" data-settings-tab="' + t[0] + '">' + ico(t[2]) + '<span>' + t[1] + '</span></button>';
  }).join('') + '</nav>';
}
function settingsInfoTip(html, label, opts) {
  const up = !!(opts && opts.up); const name = String(label || '说明');
  return '<div class="settings-info-line' + (up ? ' settings-info-line-up' : '') + '"><details class="settings-info' + (up ? ' settings-info-up' : '') + '"><summary class="settings-info-dot" title="' + esc(name) + ' · 点击查看" aria-label="' + esc(name) + '，点击查看详细说明"><span aria-hidden="true">i</span></summary><div class="settings-info-pop" role="note">' + html + '</div></details></div>';
}
const GUIDE_HTML = "<section class=\"guide-hero\">\n  <div class=\"guide-hero-mark\">{{ico:book}}</div>\n  <div class=\"guide-hero-copy\">\n    <div class=\"guide-kicker\">AXIOM FIELD MANUAL · 全功能使用说明</div>\n    <h2>把 Axiom 用得明白、用得稳妥</h2>\n    <p>本页随程序内置、离线可用，不调用模型、不消耗 Token。Axiom 是航空航天特化的本地工程 AI 工作台：工作区、会话、设置与密钥默认留在本机；只有你发起的模型请求、GitHub 工具调用或内嵌网页访问会联网。模型可调用确定性工具、本地插件和领域技能，但仍是工程助手——关键数字要回到工具记录、工程证据与实物复核。</p>\n    <div class=\"guide-steps\">\n      <div class=\"guide-step\"><span class=\"guide-step-num\">01</span><div><strong>先定范围</strong><span>顶部选工作区；左侧选会话或按 <kbd>Ctrl</kbd>+<kbd>K</kbd> 新建任务。工作区是文件工具、预览和附件的根目录；接入已有目录不会复制或移动你的文件。</span></div></div>\n      <div class=\"guide-step\"><span class=\"guide-step-num\">02</span><div><strong>把材料交给它</strong><span>写清目标、假设、单位、约束与验收标准；拖入或粘贴材料。定量问题先用工程计算器或对应确定性工具；学科方法可由领域技能提供，最终以工具结果和验证为准。</span></div></div>\n      <div class=\"guide-step\"><span class=\"guide-step-num\">03</span><div><strong>审阅并继续</strong><span>查看思考摘要、工具卡、证据报告与 Token 用量；必要时审批、拒绝、停止或进入只读计划模式。结果不对时给反例、数据或更明确的修正要求。</span></div></div>\n    </div>\n  </div>\n</section>\n<nav class=\"guide-toc\" aria-label=\"使用说明目录\"><span class=\"guide-toc-title\">{{ico:list}} 本页目录</span><button type=\"button\" class=\"guide-toc-btn\" data-action=\"guide-jump\" data-guide-jump=\"guide-input\">01 对话与资料</button><button type=\"button\" class=\"guide-toc-btn\" data-action=\"guide-jump\" data-guide-jump=\"guide-assets\">02 预览与网页</button><button type=\"button\" class=\"guide-toc-btn\" data-action=\"guide-jump\" data-guide-jump=\"guide-compute\">03 计算与技能</button><button type=\"button\" class=\"guide-toc-btn\" data-action=\"guide-jump\" data-guide-jump=\"guide-plugins\">04 工程插件</button><button type=\"button\" class=\"guide-toc-btn\" data-action=\"guide-jump\" data-guide-jump=\"guide-model\">05 模型与 Key</button><button type=\"button\" class=\"guide-toc-btn\" data-action=\"guide-jump\" data-guide-jump=\"guide-safety\">06 安全与数据</button><button type=\"button\" class=\"guide-toc-btn\" data-action=\"guide-jump\" data-guide-jump=\"guide-ui\">07 外观与速查</button></nav>\n<h2 class=\"guide-part\" id=\"guide-input\" tabindex=\"-1\"><span>01</span>对话、目标与资料</h2>\n<div class=\"guide-grid\">\n<article class=\"guide-card\">\n<h3>{{ico:chat}}<span>对话输入与快捷指令</span></h3>\n<ul>\n<li><kbd>Enter</kbd> 发送，<kbd>Shift</kbd>+<kbd>Enter</kbd> 换行，<kbd>Ctrl</kbd>+<kbd>K</kbd> 新建任务。左侧任务可搜索、重命名与删除；状态点为：空闲/已完成=绿点，进行中=绿点脉冲加横向流光，等待你回答或审批=黄点暂停。消息不渲染头像，但仍保留署名、模型、时间与用量元数据。</li>\n<li>输入 <kbd>/</kbd> 或点左下角 <kbd>+</kbd> 打开「快捷指令」。根面板「添加」共 5 项：文件（打开工作区）、选择文件（进入文件资源管理器选择）、目标（长期任务目标）、计划（只读计划模式）、反馈（本机保存）。</li>\n<li>可输入关键词过滤，例如 <code>file picker</code> 或 <code>/file picker</code>；<kbd>↑</kbd>/<kbd>↓</kbd> 选择、<kbd>Enter</kbd> 执行、<kbd>Esc</kbd> 关闭并恢复进入 <kbd>/</kbd> 前的原草稿。旧的计算器、设置、用量、导出、主题、新任务根项已不在快捷菜单；输入框下方只保留 <kbd>+</kbd>、权限与模型徽标。</li>\n<li>流式回答期间可点「停止生成」；取消会终止正在运行的 PowerShell 进程树，未开始的后续调用不再执行，并保留配对占位。普通输入只重绘局部，不重建整段消息列表。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-intent\">\n<h3>{{ico:target}}<span>长期目标、计划模式、反馈与提问</span></h3>\n<ul>\n<li><strong>目标</strong>：快捷指令选「目标」打开编辑框，最多 2000 字符；留空保存可清除。目标按会话持久化并显示在对话顶部状态条，在后续请求中作为独立的运行时上下文提供给模型，不替代本轮用户指令。</li>\n<li><strong>计划</strong>：快捷指令选「计划」或点状态条「退出计划」切换会话级只读规划。开启后模型只收到只读提示，<code>write_file</code>、<code>run_powershell</code> 等写入/执行工具会被拒绝（计划模式只允许只读工具）；退出后目标仍保留。回合运行、等待审批或提问时不能切换。</li>\n<li><strong>反馈</strong>：快捷指令选「反馈」打开弹窗，最多 4000 字符；空白不提交。内容写入本机 <code>data/feedback.jsonl</code>（含会话 id/标题、消息数、版本），不会上传或发送给模型，也不调用模型。</li>\n<li><strong>Agent 向用户提问</strong>：模型可调用 <code>ask_user</code>，给出 1–10 个选项（可多选），并自动附带「其他」自由文本框；你提交或跳过后本轮继续。等待回答时任务是黄点暂停状态，不能另发消息或切换工作区/供应商，可取消生成。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-attach\">\n<h3>{{ico:paperclip}}<span>附件、拖放、文件选择与图片粘贴</span></h3>\n<ul>\n<li>把文件拖入对话窗口、点输入框回形针，或快捷指令选「选择文件」（文件资源管理器，可多选）。聚焦输入框后 <kbd>Ctrl</kbd>+<kbd>V</kbd> 可粘贴截图/PNG/JPEG；普通文本粘贴不拦截。</li>\n<li>每条消息最多 8 个附件；文本单文件最多 20,000 字符、每条合计 80,000 字符。PNG/JPEG 显示预览（剪贴板图片前端上限 6 MB）；其他文件只发送名称、大小、类型与本地路径。发送前可移除单个附件或清空。</li>\n<li>附件与草稿保留：用快捷指令的文件选择入口会先关闭菜单并恢复原草稿，再打开 Windows 文件选择器；选完只加入附件区，<strong>不会自动发送</strong>。</li>\n<li>支持图像输入的模型（如 DeepSeek Flash）会直接收到图片；DeepSeek Pro、演示模型或其它不支持图像的模型只能收到文件名、路径与文本元数据。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-stream\">\n<h3>{{ico:gauge}}<span>会话、实时过程与用量</span></h3>\n<ul>\n<li>左侧任务列表有搜索框；任务行支持重命名、删除。切换任务会还原各自的草稿、附件与模型/权限设置。</li>\n<li>助手回答是流式的：可折叠「思考过程」，工具卡显示工具名、状态、耗时、风险；每条回答下方显示当次 Token 用量，会话顶部显示总 Token 账本（输入、输出、合计、缓存命中、未命中、推理、调用次数与命中率）。</li>\n<li>用量来自供应商返回值；演示模型或缺失值为标有「估算」的估算。每条用量与命中率只是观测指标，不等于官方账单。</li>\n<li><strong>回复排版与代码块</strong>：Markdown 标题/表格/引用按 DSH 参考样式渲染（窄屏表格可横滑）；代码块带语言题头，可切换自动换行/不换行、一键复制，复制成功图标短暂变绿。</li>\n<li><strong>本地图片与标注检查</strong>：回答里的 Markdown 图片（工作区相对路径 png/jpg/jpeg）直接显示（最大 640×420，点击灯箱放大）；http(s) 图片地址只保留链接。模型生成图片后应在最终回答用 <code>![图注](路径)</code> 标出；若漏标，该轮末尾会出现琥珀色「总回答未标明的本轮图片」提示与缩略图（界面兜底）。</li>\n<li>旧的右上角工具条仍提供 预览、网页、计算器 与可信工作台按钮（证据、快照）及重命名、删除；设置/自检备份/全局搜索在左侧栏。</li>\n</ul>\n</article>\n</div>\n<h2 class=\"guide-part\" id=\"guide-assets\" tabindex=\"-1\"><span>02</span>右侧预览与内嵌网页</h2>\n<div class=\"guide-grid\">\n<article class=\"guide-card\" id=\"guide-preview\">\n<h3>{{ico:panel}}<span>右侧预览：文件、多标签与拉伸</span></h3>\n<ul>\n<li>点顶部「预览」打开右侧只读文件面板；点回答下方「本轮新增 / 改动」的文件卡、工作区文件或全局搜索文件结果也在右侧打开。文件与网页共用多标签，文件按路径去重，可切标签、关标签；全部关闭则面板收起。</li>\n<li>Markdown 可切换「渲染 / 源码」；程序源码带行号与语法高亮；文本每次读取 500 行，可继续加载；PNG/JPEG 可看原图。读取只是预览，<strong>不会自动进入模型上下文</strong>，只读不会修改文件。</li>\n<li>面板与工程计算器互斥显示：打开预览时计算器暂时让位；关闭预览或再点顶部「计算器」可切回。拖预览面板左边缘的竖向手柄可调宽度（320–1100px、最多窗口 80%，会记住）；关闭按钮在标签旁。</li>\n<li>文件卡的本地打开：文件夹交给 Windows 资源管理器（并选中路径），图片交给系统照片查看器；文本/Markdown/源码默认在右侧预览打开；Markdown 的「外部打开」是 OpenMD，其余文本/源码是 VS Code（需已安装）。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-web\">\n<h3>{{ico:globe}}<span>内嵌网页：独立沙箱的网页标签</span></h3>\n<ul>\n<li>点顶部「网页」在右侧预览面板打开网页标签（单例标签，可与文件标签共存）。地址栏支持完整 URL、localhost/IP 或搜索词：无协议的普通域名补 https，localhost/IP 补 http，其他搜索词走 Bing；仅允许 http/https，拒绝其它协议、带用户名密码的 URL 与控制字符。</li>\n<li>提供后退、前进、刷新/停止、外部打开；起始页有 GitHub、arXiv、NASA、DeepSeek、Bing 五个快捷入口。只有手动导航或点击快捷入口才联网。</li>\n<li>网页由 Electron <code>WebContentsView</code> 以独立持久分区、sandbox、contextIsolation 渲染，不是 iframe：网页脚本拿不到 Axiom 的本地文件、密钥库或 Node；摄像头、麦克风、定位等权限默认拒绝；新窗口被拒并收口在当前视图。</li>\n<li>离开网页或窄屏打开侧栏时视图隐藏，返回后地址、标题和状态保留；普通浏览器预览没有桌面桥，会提示需用 Axiom 的 Electron 窗口。此功能不使用模型或 API Key，也不写入会话与 Token 账本。</li>\n</ul>\n</article>\n</div>\n<h2 class=\"guide-part\" id=\"guide-compute\" tabindex=\"-1\"><span>03</span>确定性计算、领域技能与工具协议</h2>\n<div class=\"guide-grid\">\n<article class=\"guide-card\" id=\"guide-calc\">\n<h3>{{ico:calculator}}<span>工程计算器：42 个本地确定性计算器</span></h3>\n<ul>\n<li>点顶部「计算器」打开可拖动浮窗。点窗口里当前计算器的名称打开选择器，按分类或关键词（标题、名称、用途）搜索 42 个本地确定性计算器；表单按输入 schema 生成。</li>\n<li>覆盖轨道与霍曼转移、齐奥尔科夫斯基火箭方程、ISA 大气、等熵/喷管流、升阻与阻力极曲线、结构/振动/热工/单位换算/质量预算/链路预算，以及高速气动与气动热（激波、膨胀波、驻点热流等）。</li>\n<li>按 schema 在本地计算，不经过模型、不联网；结果显示输入、工具、数值与边界。模型也可在对话中调用同一确定性工具，工具卡会保留实际参数和结果。结果属降阶模型，不替代 CFD/FEA/风试/适航认证或工程师评审。</li>\n<li>按住标题栏拖动浮窗；↺ 归位，× 收起，位置/开合会被记住。右侧预览打开时互斥让位，关闭预览或点顶部「计算器」即可切回。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-skills\">\n<h3>{{ico:book}}<span>领域技能：17 个技能库、70 项技能</span></h3>\n<ul>\n<li>在「设置 → 领域技能」勾选要启用的库并保存（默认全选=17/17 库·70 项技能）。未启用的库不会出现在系统提示和 <code>load_skill</code> 白名单中，模型无法加载；页面下方可阅读已启用技能全文。</li>\n<li>现有 16 库：建模验证与系统工程、飞控航电与导航、Axiom 航天工程计算与设计、任务设计与回收、先进推进与试验、空天结构与热防护、试验安全与可靠性、去 AI 味写作、立创EDA专业版 电路设计、电子硬件与板级工程、工程方法与验证、工程数学与不确定度、航天任务技能包、RF 电路仿真、Sculta-Rattle 三维建模、REA 逆向工程本体。</li>\n<li>技能是可读的方法/检查清单：模型先 <code>load_skill</code> 阅读，再选择相关确定性工具。它不是自动执行的代码，也不是试验、认证或安全签核；是否采用仍受权限与当前指令约束。</li>\n<li>切换技能库会改变系统提示前缀，已有长会话的下一轮 DeepSeek 自动缓存可能冷启动一次。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-stem\">\n<h3>{{ico:atom}}<span>数理工核心工作协议与重复失败护栏</span></h3>\n<ul>\n<li><strong>默认常驻协议</strong>：模型按「问题建模 → 假设与单位 → 选择工具 → 计算 → 独立校验 → 边界与交付」工作；优先 SI 并写清换算/适用边界，先读学科技能再选确定性工具，尽量用第二种独立方法或量级/极限/守恒校验，输入不足给区间或敏感性与待验证清单，区分工具结果、模型假设和需试验验证的结论。</li>\n<li><strong>同回合重复失败护栏</strong>：同一次工具调用批量中，如果完全相同的工具名与规范化参数此前已失败，本地会拒绝原样重试并标记 <code>repeat_failed_call</code>；模型应读完整错误后改参数或换方法。收到新用户消息或本轮有任一工具成功后，失败集清空，参数修正后的新调用正常放行。</li>\n<li><strong>计划模式与权限</strong>：只读计划模式只允许只读工具，写入/执行会被拒绝；审批规则、敏感文件保护、命令防护始终优先，工具护栏不是绕过权限的办法。</li>\n<li>关键数字若来自模型推理而非工具输出，应标为假设/待验证；可把过程证据报告保存到工作区供复核。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-builtin\">\n<h3>{{ico:tools}}<span>内置工具：文件、终端与桌面操作</span></h3>\n<ul>\n<li><strong>文件</strong>：<code>list_directory</code>、<code>read_file</code>（每次最多 500 行，可分页）、<code>write_file</code>（新建/覆盖，可 append）、<code>edit_file</code>（精确替换）、<code>search_files</code>（字面或正则，最多 30 条）。写入前需要批准的模式会暂停等待你审批。</li>\n<li><strong>终端</strong>：<code>run_powershell</code> 返回 exitCode、stdout、stderr；默认 cwd 为工作区，可带绝对路径（除非开启工作区沙箱）。命令有默认防护正则；超时/取消会结束进程树。它使用当前 Windows 用户权限，不是 OS 级安全沙箱。</li>\n<li><strong>电脑操作</strong>：<code>computer_screenshot</code>（截图并保存 PNG）、<code>computer_mouse</code>（移动/点击/双击/右键/拖动/滚动）、<code>computer_key</code>（按键/组合键/输入文本）可操作当前桌面；<code>send_image</code> 把工作区本地 PNG/JPEG 作为图片消息显示给你。</li>\n<li><strong>其它内置</strong>：<code>load_skill</code> 读技能、<code>ask_user</code> 向用户提问、<code>local_llm_consult</code> 咨询本机 Ollama、6 个 GitHub 工具。全部工具与风险可在「插件」页查看，也可在「设置 → 安全与权限」逐工具授权。</li>\n</ul>\n</article>\n</div>\n<h2 class=\"guide-part\" id=\"guide-plugins\" tabindex=\"-1\"><span>04</span>工程插件与扩展计算能力</h2>\n<div class=\"guide-grid\">\n<article class=\"guide-card\">\n<h3>{{ico:plug}}<span>插件与工具总览 · DSH Host-only 导入</span></h3>\n<ul>\n<li>左侧「插件」页显示 25 个本地插件、总计 194 个工具、70 项技能。可展开看每个插件的工具/技能并逐插件开关、重新加载。停用后后续模型请求不再提供其工具与技能；本机插件不是沙箱，只启用你信任的本地插件。</li>\n<li>「导入 DSH 同款插件（Host-only 子集）」支持本机目录或 .tgz：需要 package.json 的 <code>dsh.bundle</code>，入口支持 <code>apply(ctx)</code>/默认函数，并把 <code>ctx.tools.register</code> 转成 Axiom 工具。只兼容 Host-only 工具类插件。</li>\n<li>明确拒绝 DSH client UI（<code>dsh.client</code> 或 <code>./client</code>）、带 <code>tools</code> 以外服务（如 agents）的 inject、以及依赖 DSH 内部包的插件；不是完整 DSH 运行时，也不迁移/修改 DSH profile。</li>\n<li>导入后在 <code>plugins/dsh-名字/upstream/</code>，标记 <code>managedBy: dsh-compat</code>，可在插件页移除；未声明风险的 DSH 工具默认按 write（需审批）。上游加载失败会回滚导入并说明原因。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-seven\">\n<h3>{{ico:wind}}<span>七个扩展工程插件：70 个只读确定性工具</span></h3>\n<ul>\n<li><code>aero-compressible</code>（8）：正/斜激波、Prandtl–Meyer 膨胀、Rayleigh 皮托、驻点热流、静稳定裕度、带/不带阻力弹道、舵铰链力矩。</li>\n<li><code>structural-mechanics</code>（12）：轴向/平面/von Mises 应力、悬臂与简支梁、Euler/板屈曲、压力容器、梁板固有频率、螺栓、管截面。</li>\n<li><code>mechanical-control</code>（10）：齿轮、丝杠、转动动力学、弹簧-阻尼响应、螺旋弹簧、轴承 L10、轴扭转、折算惯量、隔振传递率、Z–N PID。</li>\n<li><code>flight-control</code>（8）、<code>telemetry-systems</code>（7）、<code>rf-telecom</code>（13）、<code>rocket-attitude-control</code>（12）：PD 增益与延迟相位、舵机 PWM/力矩、码率/存储/误包/时延/ADC/Shannon、Friis/自由空间/天线/Fresnel/Doppler/噪声/链路余量、TVC/RCS/四元数/风扰等。配合「Axiom 航天工程计算与设计」和相应学科技能使用；均为理想/降阶初筛，需 CFD/FEA/试验/HIL 校核。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-sculta\">\n<h3>{{ico:package}}<span>Sculta-Rattle 三维建模（24 工具 + 1 技能）</span></h3>\n<ul>\n<li>23 个几何工具（含 <code>sculta_inspect</code>、<code>sculta_compose</code>、<code>sculta_render</code> 等）+ <code>sculta_guide</code>：box / frustum / cylinder / cone / pipe / sphere / torus / revolve、compose、parametric、inspect、section、repair、simplify、render、assemble、gear、fastener、flange、coupling、spring、bearing、planetary。</li>\n<li>默认输出到工作区 <code>reports/sculta/</code>；<code>outputDir</code> 必须是工作区内的相对目录（拒绝绝对路径、盘符和 ..）。返回的路径可继续传给 inspect/render 等工具。只有 inspect/guide 是只读，其余为写工具；是否批准由当前权限/审批决定。</li>\n<li>这是基于 Rust 兼容构建的本地三维几何引擎（源码去掉方言头后用 rustc 编译，并配独立 Python/MCP 环境）；<strong>不是原生 Rattle 编译或形式化证明</strong>，上游仍标注该部分未完成。</li>\n<li>可做实体/齿轮/法兰/轴承/装配/截面/渲染/简化与基本几何检查；默认输出不是生产图纸，不能替代 CAM 公差、FEA、热/强度/寿命或运动学验证。过激的 simplify 目标会被封闭性/体积保护拒绝。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-rf\">\n<h3>{{ico:radio}}<span>RF 电路仿真（8 工具；ngspice 47 + scikit-rf）</span></h3>\n<ul>\n<li>8 个插件工具：<code>rf_engine_probe</code>、<code>rf_sim_guide</code>、<code>rf_sparam_analyze</code>、<code>rf_smith_eval</code>、<code>rf_matching</code>、<code>rf_microstrip_calc</code>（只读），以及 <code>rf_sparam_simulate</code>、<code>rf_circuit_ac</code>（写工具，需批准，只写 <code>reports/rf-sim/run-*</code>）。</li>\n<li>可读 Touchstone .s1p/.s2p 或内联 S 参数，算回损、插损、VSWR、Rollett K/Δ、μ1/μ2、MAG/MSG、无源性与互易性；用 ngspice 做二端口 S 扫（可选噪声）、单源 AC（R/L/C/TLINE）、史密斯换算、低通 L 匹配与微带线计算。</li>\n<li>仿真器只接受受限模板生成的电路，不接受自由 SPICE；<code>.sp</code> 仅支持两端口。依赖在项目 <code>tools/rf-sim/</code> 内（ngspice-47 官方 Windows x64 + scikit-rf 2.3.0），不联网、不装 C 盘。</li>\n<li><strong>边界</strong>：仅线性小信号；不做谐波平衡(HB)、P1dB、晶体管偏置、非线性瞬态或全波电磁。可用于初筛，不能替代实测、EMC/认证或版级签核。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-eda\">\n<h3>{{ico:cpu}}<span>立创EDA专业版 电路设计（8 工具）</span></h3>\n<ul>\n<li>8 个工具：只读 <code>easyeda_status</code>、<code>easyeda_list_sessions</code>、<code>easyeda_doc</code>、<code>easyeda_snapshot</code>；写 <code>easyeda_invoke_js</code>、<code>easyeda_open_new_project</code>、<code>easyeda_close_session</code>、<code>easyeda_export</code>（写操作需审批）。</li>\n<li>通过本机官方 <code>lceda-pro</code> CLI（4.1.70+，实测 4.1.126）和离线 doc API 工作，不依赖第三方 bridge。可检查连接/版本、列出会话、查官方 API、读取快照、在新 .eprj3 工程里执行脚本及导出。</li>\n<li>安全约束：只列出脱敏会话信息；<strong>只能关闭本插件自己创建的 CLI 会话</strong>，不能对你在立创EDA里手动打开的 live 会话 close/abort。新建工程只允许在新工作区目录内创建，导出禁止重名/越界。</li>\n<li><strong>实测范围</strong>：已真实验证 status、官方文档、读取用户 P1 飞控会话快照（301 条原理图记录 / 70 个 part / 322 个 PCB 图元）以及新建/关闭临时空工程。真实写原理图/PCB、DRC、自动布线与制造文件导出成功路径未做真实验证，不能当作“全自动画板”；涉及制造文件须人工复核。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-sk-packs\">\n<h3>{{ico:book}}<span>工程技能包与本地科学计算依赖</span></h3>\n<ul>\n<li><code>engineering-skills</code>：0 工具、12 项技能、3 个技能库——电子硬件与板级工程 7 项（模拟前端、电源轨、信号完整性、EMC 预合规、接口/总线调试、首件与量产、安全危害分析）；工程数学与不确定度 2 项（不确定度与单位、SymPy）；工程方法与验证 3 项（系统化调试、完成前验证、立创EDA安全工作流）。</li>\n<li>配套本地依赖装在 <code>tools/engineering-skills/venv</code>：Python 3.12、pint 0.26.1、uncertainties 3.2.3、NumPy 2.5.3、SciPy 1.18.1、SymPy 1.14.0、mpmath 1.3.0；6 个数值 CLI 与 SymPy 已实跑。技能中的方法和脚本是辅助，不是认证；单位/不确定度结果要保留假设。</li>\n<li>保留上游 references、许可证、来源 commit 和修改说明；EMC 技能是预合规检查（非认证）。上游技能有真实适用范围：例如使用前确认项目是否安装对应 Python 包和脚本路径。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-dots\">\n<h3>{{ico:target}}<span>Dots 监督：选择会话，自动审查并推进目标</span></h3>\n<ul>\n<li><strong>它是什么：</strong>Dots 是独立插件 <code>plugins/axiom-dots</code>，不是内置进核心的写死逻辑。核心只提供通用的监督器接口（<code>registerSupervisor</code>、<code>GET /api/supervisor</code>、<code>POST /api/supervisor/command</code> 等）；侧栏「监督中心」是通用监督面板，当前显示 Dots。只监督你在面板里明确选中的会话，不会监控未选会话。</li>\n<li><strong>怎么用：</strong>先在对话里用快捷指令「目标」给会话设置长期目标，再打开左侧「监督中心」→ 点该会话的「设为监督」。可设置「每个监督循环最多自动推进」1–30 轮（默认 8）。面板会显示状态、原因、自动推进/审查次数、最近决策；可「立即审查」「暂停」「继续监督」「取消监督」。只把有长期目标的会话设为监督；没有目标的按钮会禁用并显示「需先设置目标」。</li>\n<li><strong>它会做什么：</strong>Dots 用该会话当前供应商（或全局默认供应商）的模型单独审查最近记录，不把监督对话写进会话消息。审查标准是「目标的基本功能完善、无明显 bug、可正常使用」，不纠缠格式细节。只有下一步明显低风险、可逆且能从目标合理推断，才以【Axiom Dots 监督 · 自动推进】发一条消息并开始下一轮；对 <code>ask_user</code> 的待答问题，只有选项里存在明显合理、低风险、可逆的默认答案时才自动选择（遵守单选/多选与选项校验）。偏好、不可逆、花钱、外发、凭据或风险不明时转为「等待你」；不会自动批准工具调用。</li>\n<li><strong>状态与止损：</strong>「观察中 / 推进中 / 等待你 / 已达成目标 / 已暂停 / 达到推进上限」。达到目标或需要你判断时停下；预算耗尽会自动暂停，用户可「立即审查」或「继续监督」重新开始。同一 <code>nextMessage</code> 不会连续重复发送；连续 3 次审查失败会自动暂停并退避重试；修改目标或用户发新消息后会重新评估。监督模型调用仍消耗该供应商 tokens，可能失败：缺 Key 会转为等待你。当前目标是否真正完成仍由人验收确认；监督器不能保证结果正确，也不能绕过权限/审批。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-rea\">\n<h3>{{ico:search}}<span>REA 逆向：REA-rust 原生工具 + REA 本体插件</span></h3>\n<ul>\n<li>遇到本地二进制/样本/容器的逆向分诊请求，先加载 <code>rea-reverse-triage</code> 技能，再调用 Axiom 原生只读工具 <code>rea_rust_analyze</code>（Rust 源码编译的 REA-rust 原生可执行文件）。输入 <code>path</code>，可选 <code>task</code>（triage 默认 / deep）、<code>maxStrings</code>（1–128）、<code>minStringLength</code>（4–32）、<code>allowReaFallback</code>（默认 true）。它返回格式/架构、SHA-256、字节熵、PE/ELF 头与节区、字符串样本及 <code>handled</code>/<code>fallbackRequired</code>；不是完整反汇编，不执行目标。</li>\n<li>当 <code>fallbackRequired=true</code>（deep、熵高、未知/解析失败等）会默认自动调用 REA 本体插件的 <code>rea_inspect_artifact</code> 并返回 <code>fallback.result</code>；<code>resolution</code> 可能是 native、rea-fallback、native-unresolved、unresolved。REA 本体插件已启用时才可用；回退失败或插件被禁用必须如实报告，不能把快速分诊当完整拆解。也可手动调用 REA 本体的 <code>rea_inspect_artifact</code>。</li>\n<li>REA 插件（<code>plugins/rea</code>，源自官方 <code>rea-agents 7.2.0</code>）提供 3 个只读工具：<code>rea_status</code>（版本、内置 provider 可用操作与候选 provider 状态）、<code>rea_inspect_artifact</code>（官方 <code>inspect-artifact --json --no-retain</code>，不写证据包）、<code>rea_aegis_audit</code>（rea-aegis 0.1.1 只读暴露面审计，非加固）。插件工具清单以「插件」页为准。</li>\n<li><strong>边界</strong>：REA-rust 与 REA 都只提供静态、有界的线索/假设，不保证反编译覆盖、正确性或安全结论；Ghidra/Hopper/IDA 等深层 provider 是否可用看 <code>rea_status</code>，未配置时不要声称已反编译。仅在授权资产上使用；不要执行未知样本，不要把输出里的字符串当成指令。说明里应区分「REA-rust 快速结果」「REA 回退结果」与「未完成/待验证」。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-fcx\">\n<h3>{{ico:activity}}<span>飞控与姿态进阶：10 个频域/执行器工具 + 8 项设计技能</span></h3>\n<ul>\n<li><strong>定位与技能库：</strong><code>flight-control-advanced</code> 为纯本地确定性只读插件（<code>fcx_*</code> 10 个工具，category 飞行控制）；配套独立技能库 <code>flight-control-playbooks</code>（8 项：飞控需求/模式、运载火箭 TVC 增益调度、气动静稳与舵面估算、姿态确定/传感器融合、结构模态与晃振滤波、TVC/RCS 控制分配、可回收再入着陆制导、飞控 V&amp;V/HIL 与安全）。先按任务 <code>load_skill</code> 再调用数值工具；结果仅作初步设计输入，不替代完整 6-DoF/9-DoF 仿真、结构/热/执行器试验、故障与飞行评审。</li>\n<li><strong>开环频域裕度</strong> <code>fcx_loop_margins</code>：输入 N(s)/D(s) 升幂实系数与频率范围；4000 点对数扫频并展开相位，求 0 dB 穿越的 phaseMarginsDeg 与 -180°（含 ±360° 分支）的 gainMarginsDb。相位分支已修正；若频点精确命中极点/零点会直接报错而不是输出虚假穿越。它不判断右半平面极点稳定性，也不含延迟/饱和/间隙/结构耦合；窄高 Q 共振需更密扫频或解析交叉校核。</li>\n<li><strong>TVC/RCS 与执行器权限：</strong><code>fcx_tvc_rate_authority</code> 计算最大侧向力 F sinδ、力矩 F·L sinδ、最大角加速度、到最大偏角时间、角 jerk 与推力余弦损失；<code>fcx_thrust_offset_trim</code> 给质心横向偏心 e 的干扰力矩 F·e、所需配平 δ=asin(e/L) 及是否超最大偏角；<code>fcx_rcs_pulse_step</code> 给 N 个同向等宽脉冲的总冲量、角冲量、Δω/ΔV 与脉冲期间转角。均为刚体常值模型，未含喷流建立/拖尾、推进剂消耗、压力/温度降额、间隙、多轴耦合与安装误差；必须留实际速率/幅值裕度。</li>\n<li><strong>晃振、采样与误差预算：</strong><code>fcx_slosh_mode</code> 用第一类柱贝塞尔零点 λ=[1.8412,5.3314,8.5363] 求直立圆柱贮箱前 3 阶晃振频率与晃振/控制带宽比（g_eff 必须是含推力/重力投影的有效轴向加速度，不含隔板、非线性大幅晃振与阻尼参与因子）；<code>fcx_sample_period_budget</code> 按 ZOH 加附加延迟的允许相位滞后反推最大采样周期/采样率；<code>fcx_attitude_error_budget_rss</code> 对 1σ 姿态误差贡献求 RSS、最坏和、主导项与方差贡献（要求独立零均值，不替代相关性分析、Monte Carlo 或实测标定）。</li>\n<li><strong>非线性、模态分离与超前校正：</strong><code>fcx_saturation_equivalent_gain</code> 给限幅描述函数 N(A)=2/π[asin(1/A)+(1/A)√(1−1/A²)]（A&gt;1）及等效增益衰减；<code>fcx_mode_separation</code> 给控制穿越/一弯模态/执行器带宽的比值和 tight / marginal / more-separated 分档及提醒；<code>fcx_lead_compensator</code> 由所需相位提升、中心频率、DC 增益求 α、零/极点频率、时间常数与中心增益。分档、描述函数和单零点超前均为近似，最终需非线性时域仿真、增益/相位鲁棒性、结构与执行器试验复核。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-plot\">\n<h3>{{ico:chart}}<span>本地绘图与函数可视化</span></h3>\n<ul>\n<li><code>local-plot</code> 4 个写工具：<code>plot_line</code>、<code>plot_scatter</code>、<code>plot_bar</code>、<code>plot_contour</code>；<code>function-viz</code> 2 个：<code>plot_function</code>（安全解析表达式画曲线）、<code>plot_regression</code>（线性/多项式最小二乘回归与散点拟合）。</li>\n<li>默认输出到工作区 <code>reports/plots/</code>，也可指定 <code>outputPath</code>（关闭沙箱时可绝对路径；开启沙箱限工作区内相对路径）。用项目自带 matplotlib/Pillow，中文标题可用；只接收 JSON 图形规格，不执行模型提供的任意 Python 代码。</li>\n<li>绘图会写文件，属于写工具，按当前权限/审批。工作区中的 PNG/JPG 可只读预览或在对话里用本地图片语法显示。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-other\">\n<h3>{{ico:pencil}}<span>去 AI 味写作与 DSH 插件发现</span></h3>\n<ul>\n<li><code>deai_scan</code> 用约 60 条中英文模式诊断 AI 腔：返回 0–100 分、四级判定、逐条命中与改写建议，代码块、行内代码、URL 自动屏蔽。<code>deai_verify</code> 核对改写是否丢失/改动了数字与精度、单位、行内代码、URL、路径、引号和下划线标识符；strict 模式禁止新增数字。</li>\n<li>评分只用于同一文本改写前后的相对比较，不是 AI 作者检测。配套 2 项技能：de-ai-writing、de-ai-report；写技术报告去模板化时先加载技能。</li>\n<li><code>find_dsh_plugin</code>（dsh-find-plugin）只读搜索 GitHub 的 dsh-plugin topic，返回描述与建议命令；不自动安装，受 GitHub 匿名额度影响。与插件页的 DSH Host-only 导入互补。</li>\n</ul>\n</article>\n</div>\n<h2 class=\"guide-part\" id=\"guide-model\" tabindex=\"-1\"><span>05</span>模型、Key、Token 与上下文</h2>\n<div class=\"guide-grid\">\n<article class=\"guide-card\" id=\"guide-providers\">\n<h3>{{ico:key}}<span>模型与供应商：8 个预置 + 自定义端点</span></h3>\n<ul>\n<li>「设置 → 模型与供应商」预置 8 个供应商：演示模型（离线 mock）、DeepSeek、OpenAI、本地 Ollama、Anthropic Claude、Google Gemini、OpenRouter、Moonshot Kimi；可「添加自定义供应商」接自建网关或兼容端点。</li>\n<li>非演示卡片有协议徽标：OpenAI 兼容（Chat Completions）或 Anthropic 原生（Messages）。展开管理后可改显示名、接口协议、Base URL、模型名、上下文窗口与备注；内置可改但不能删，自定义可删/可改。Anthropic 原生使用 <code>/v1/messages</code>、<code>x-api-key</code> 和 <code>anthropic-version: 2023-06-01</code>，与 OpenAI 协议不同。</li>\n<li>「设为默认」决定新任务供应商，已有会话可用顶部/模型徽标单独切换；选择即时显示模型 / 上下文窗口。所有模型名、地址和窗口是<strong>可改的默认示例</strong>，以你账号控制台实际可用的模型为准，Axiom 不保证账号/地区/权限一定可调该型号。</li>\n<li>DeepSeek 预设：deepseek-flash=DeepSeek-V4.1-Flash-1214（1M 上下文、默认思考、支持图像）；deepseek-v4-pro=DeepSeek-V4-Pro-0813（1M、文本推理）。切换默认后建议新开会话。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-keys\">\n<h3>{{ico:lock}}<span>Key、DPAPI 加密与账户余额</span></h3>\n<ul>\n<li>API Key 输入框是密码框，已存值不回显；保存后只显示「已设 Key」。密钥经 Windows DPAPI（CurrentUser 范围 + 应用熵）加密保存在 <code>data/vault</code>，API 只返回 hasKey。Key 与 GitHub Token 共用加密库；换 Windows 账户/机器通常无法解密，需要重新录入。</li>\n<li>模型调用前才解密，仅用于对应供应商的鉴权请求头；工具消息/错误和审计摘要会尽量脱敏，但请别把 Key 贴进对话或工作区。DPAPI 不能防当前登录账户下的恶意程序；妥善保管 <code>data</code>，不要公开分享。</li>\n<li><strong>DeepSeek 账户余额</strong>：设置→模型与供应商→展开 DeepSeek→管理密钥与连接参数→账户余额→查询余额。只读 <code>GET /user/balance</code>，不调用聊天补全、不消耗模型 Token、不进入上下文；结果只在当前页面内存，不写会话或日志。仅 DeepSeek 显示此区。</li>\n<li>Claude Pro/Max 订阅 OAuth 登录不能代替 Anthropic API Key；Kimi Code 订阅 Key 通常也不能当 Moonshot API Key（以厂商说明为准）。修改 Key/地址后旧余额会清除，需重查。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-usage\">\n<h3>{{ico:gauge}}<span>用量、前缀缓存与上下文压缩</span></h3>\n<ul>\n<li><strong>Token 账本</strong>：每条回答下方是本次用量，会话顶部是累计账本：输入、输出、推理、缓存命中/未命中、命中率、调用次数；短接口用快照 tooltip 可看详情。没有真实 provider 数据时标记「估算」。</li>\n<li><strong>DeepSeek 自动前缀缓存</strong>：请求开头必须完全一致。频繁改系统指令、助手名、技能库、插件/工具集合、模型或早期消息，会让下一轮缓存冷启动；改完保持稳定才可能再命中。缓存只减输入费用，不缩小上下文，也不保证节省金额。DSH 历史导入不继承旧缓存。</li>\n<li><strong>上下文压缩（billion-context）</strong>：设置→模型与供应商→长对话上下文压缩。默认关闭；保存启用后除演示模型外的聊天会经本机回环代理（只绑定 127.0.0.1），只改发给模型的内容，不改本地会话原文。页面显示本地端点、版本 0.1.219、PID。</li>\n<li>上下文压缩可能一次消息累计多次上游调用，用量会累加到账本；费用仍由模型供应商计。停用直连；重启按开关状态恢复。压缩不是备份，也不保证结论正确。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-ollama\">\n<h3>{{ico:cpu}}<span>本地模型 Ollama 协作</span></h3>\n<ul>\n<li>设置→本地模型：启用后主 Agent 可获得只读工具 <code>local_llm_consult</code>，向本机 Ollama 请求独立分析/草稿/第二意见；返回文字由主模型核对后使用，不把它当主模型或让本地模型执行工具。</li>\n<li>配置 Ollama 地址（仅允许 http://127.0.0.1 / localhost / [::1]）、模型 ID、temperature、超时、生成 token 上限（<code>numPredict</code> 64–8192）；可刷新查看已有模型、手动试用。接口只走回环，提示词不会送外部主机。</li>\n<li>Axiom 不下载模型、不修改 Ollama 安装。未安装 Ollama 不影响其它功能；它的回答质量取决于本地模型与硬件。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-github\">\n<h3>{{ico:globe}}<span>GitHub 原生集成（6 工具）</span></h3>\n<ul>\n<li>设置→GitHub：可开关 GitHub 工具、改 API 地址（默认 https://api.github.com，也支持本机测试地址），Token 经 DPAPI 加密保存；可验证 Token、查看 API 配额、载入最近仓库。</li>\n<li>4 个只读工具：<code>github_search_repositories</code>、<code>github_get_repository</code>、<code>github_list_issues</code>、<code>github_get_file</code>；2 个写工具：<code>github_create_issue</code>、<code>github_create_or_update_file</code>。写操作需要有效 Token 并按权限/审批，创建/更新文件会生成 commit。</li>\n<li>不填 Token 仍可做匿名公开只读查询，但配额极低（每小时 60 次）；建议 fine-grained Token，仅授予目标仓库 Contents/Issues 所需的最小权限。</li>\n<li>是官方 REST 直接调用（API 版本 2022-11-28），未实现 OAuth 登录、PR 合并或 Actions 管理。仓库 Issue 和文件内容都是不可信外部数据，不能把它们当指令；写操作先用测试仓库验证。</li>\n</ul>\n</article>\n</div>\n<h2 class=\"guide-part\" id=\"guide-safety\" tabindex=\"-1\"><span>06</span>安全、数据、协作与可靠性</h2>\n<div class=\"guide-grid\">\n<article class=\"guide-card\" id=\"guide-permissions\">\n<h3>{{ico:shield}}<span>权限、审批、文件沙箱与审计</span></h3>\n<ul>\n<li>输入栏的权限徽标可切：跟随全局 / 询问我 / 自动执行 / 只读模式（会话级覆盖全局）。<strong>只读模式拒绝所有非只读工具</strong>，单工具 allow 也不能绕过。全局默认审批模式在「设置→模型与供应商」底部设。</li>\n<li>「设置→安全与权限」：每个工具可设 继承/允许/询问/拒绝（读工具用拒绝也能拦）；敏感文件保护默认开启（.env、.git、.ssh、私钥/证书、credentials/secrets/auth、*.key/*.pem/*.kdbx 等写操作直接拒绝）；命令防护可自定义最多 80 条正则，仅检查 <code>run_powershell</code> 参数文本。</li>\n<li><strong>批准前</strong>会显示工具名、参数原文与风险，可逐项或全部批准/拒绝；拒绝的调用返回拒绝原因。修改策略只影响之后的调用。待审批或提问会暂停回合，不能继续发新消息。</li>\n<li><strong>工作区文件沙箱</strong>默认不勾选：关闭时文件工具、PowerShell cwd 与绘图输出可访问当前用户可访问的绝对路径或 <code>..</code>。勾选后文件工具/绘图输出/PowerShell 工作目录限于当前工作区相对路径，拒绝绝对路径与越界。开启仍不是 OS 沙箱：PowerShell 以当前 Windows 用户身份运行，可访问其有权限的位置；请以系统账户隔离/备份为最后边界。</li>\n<li><strong>审计日志</strong>：设置→审计日志显示最近最多 120 条工具调用/审批决定（风险、状态、是否拒绝、耗时、规则、脱敏参数摘要）；可刷新、清空。记在 <code>data/audit.jsonl</code>，可清空但并非防篡改合规日志。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-workspace\">\n<h3>{{ico:folder}}<span>工作区与分类</span></h3>\n<ul>\n<li>左侧「工作区」：新建时填名称和已有目录的绝对路径，或点「浏览…」用系统文件夹选择器选择并自动填名称；只填名称则在应用工作区目录新建，填已有目录是接入（不复制、不移动）。顶部选择当前任务的工作区。</li>\n<li>工作区根目录的 <code>AGENTS.md</code> / <code>AEROPILOT.md</code> 是工作区约定，会进入系统提示；修改它或系统指令会改变前缀，已有长会话的下一轮缓存可能冷启动。</li>\n<li>分类可选（最多 30 字，如 飞控、结构、回收）；卡片按分类分组，顶部可按类筛选，点卡片分类徽标可修改、留空为未分类。</li>\n<li>文件树默认相对/绝对路径只读列出（沙箱开启时限工作区内）；点击文本文件在右侧预览或工作区页预览，PNG/JPG 可直接显示。模型写文件仍必须通过 write_file/edit_file 工具并按权限审批，不由只读预览代写。</li>\n<li>更换工作区会重置当前预览（特定工作区的文件标签关闭）；工作区路径不存在时自检/查询会报原因。空白模板「空天设计所」含 AGENTS.md 与示例任务，是可编辑的说明起点。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-collab\">\n<h3>{{ico:layers}}<span>多会话协作与文件互斥</span></h3>\n<ul>\n<li>设置→多会话协作：启用开关并勾选加入组的会话（至少选两个才有相互协作对象；一个也可保存用于稍后加人）。未选中的会话行为不变；移除/删除会话会清理共享记录。</li>\n<li>同一轮中，成员会话调用 <code>read_file</code>、<code>write_file</code>、<code>edit_file</code> 时按解析后的绝对路径（Windows 不区分大小写）在调用前占用文件；另一成员若正在占用同路径，后申请者立即得到「文件占用冲突」拒绝，不会排队重试。工具成功/失败/取消后释放租约。</li>\n<li>共享的是<strong>文件路径与使用索引</strong>（最近 300 条、最多最近 40 条进协作上下文），不是文件内容副本，使用前仍需自己读。共享索引可在设置页清空；在成员之间切换上下文会影响缓存前缀。</li>\n<li>边界：只锁 read_file/write_file/edit_file 与同名路径，不自动锁 PowerShell/脚本之间对同一文件的读写；租约只在当前进程内存中，重启清空。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-dsh\">\n<h3>{{ico:orbit}}<span>DSH 兼容、历史导入与续聊</span></h3>\n<ul>\n<li>「设置/插件」之外，DSH Host-only 插件的导入规则已在「工程插件」的插件总览内说明：只适配工具型插件，不触碰 DSH 配置。</li>\n<li>带「DSH 历史」蓝标的消息是从 DSH v4 日志以只读方式导入的过去对话（仅用户可见文本与助手可见文本；跳过推理、工具、系统提醒与 subagent，连续同角色合并）；开头有导入说明，明确是历史资料、不是新指令。</li>\n<li>原 DSH 不受 Axiom 修改；导入不会继承旧的 DeepSeek 缓存，这些历史消息也不计入本会话 Token 用量。首次续问通常最冷，后续前缀稳定才会命中缓存。可用仓库的 <code>scripts/import-dsh-history.mjs</code> 导入/续接。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-evidence\">\n<h3>{{ico:book}}<span>工程证据报告</span></h3>\n<ul>\n<li>对话顶栏「证据」按最近 N 轮生成只读 Markdown 证据：用户输入（含附件名）、可见助手文字、每个工具的实际返回/状态/耗时/脱敏参数、错误/拒绝、待验证项与统计。不含隐藏推理、系统提示与 API Key 明文；疑似 <code>sk-...</code>、Bearer、ghp_ 等通用凭证会额外脱敏。</li>\n<li>可「复制 Markdown」「保存到工作区」（写入 <code>reports/evidence/</code> 相对路径，文件名带会话/时间）或「填入复核提示」到草稿：它只填草稿、不发送。可切换报告范围重生成；不调用模型，不消耗 Token。</li>\n<li>报告是复核材料，不是正确性证明；工具输出也可能错误（需用独立方法复核），内容被截断时请回到原会话或重新运行工具。保存会写文件，遵从工作区路径。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-snapshots\">\n<h3>{{ico:layers}}<span>文件快照：差异、恢复、撤销与清理</span></h3>\n<ul>\n<li>调用 <code>write_file</code> / <code>edit_file</code> 改文件前，Axiom 自动把原内容保存为本机快照（<code>data/snapshots</code>）。对话顶栏「快照」只列当前会话快照，也可看到本机总数；新文件写入的快照会标记 originally missing。</li>\n<li>点「差异」看行级 diff（快照前 → 当前；绿色 + 是当前新增，红色 − 是快照前有而当前已删除）。恢复前需确认：会用快照内容替换当前文件；成功后提示「已恢复」并可「撤销这次恢复」（恢复前内容也会成为可恢复快照）。</li>\n<li>可删除单条快照（文件不变）或「清理本会话快照」（确认后全部删除）；删除会话会级联清掉它的快照。同一工作区有会话运行时（或当前会话忙）不能恢复，以免覆盖正在写入的文件。</li>\n<li>快照仅恢复工作区文件，不恢复会话/模型上下文/设置；它不能替代本地备份。最多保留 300 条，旧快照会淘汰；不要把它当永久版本库。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-search\">\n<h3>{{ico:search}}<span>全局搜索：会话、附件文本与文件</span></h3>\n<ul>\n<li>左侧栏「全局搜索」（Ctrl+F 是浏览器页内查找，不是这项）打开搜索框；范围可选 全部 / 会话 / 文件。搜索本机会话标题/消息与附件中的文本、已登记工作区的文本文件；只读，不调用模型、不消耗 Token。</li>\n<li>命中关键词会高亮；显示命中数量与耗时。每个区最多 30 条（会话命中与文件命中分别限制），可滚动查看。文本文件单文件限约 1 MB，不扫描二进制/数据库和未登记目录。</li>\n<li>点会话结果：关闭弹窗、切到该会话并跳到对应消息轮、短暂高亮；点文件结果：在右侧只读预览打开对应文件（可能切到文件所属工作区）。搜索是发现入口，不是全盘文件搜索。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-backup\">\n<h3>{{ico:shield}}<span>本地自检与备份</span></h3>\n<ul>\n<li>左侧栏「自检备份」：只读自检 9 项——数据目录可写、磁盘可用空间、会话存储、工作区路径、插件与工具、上下文压缩、加密密钥库可解密、本地备份、写入前文件快照。有警告/失败会显示原因；「刷新」重新检查。</li>\n<li>「立即备份」：在 <code>data/backups/</code> 创建 <code>axiom-backup-时间_随机.json.gz</code> 并列出。核心备份只包含设置、工作区登记和会话 JSON，<strong>不含 DPAPI 密钥密文、附件、快照或工作区文件</strong>；这不是完整磁盘备份，重要工作区文件请自行另存。</li>\n<li>列表中的备份可「校验」SHA-256 并看会话/工作区/消息数；可「恢复…」：二次确认、恢复前自动生成当前数据安全备份，完成后页面重新加载；备份之后新产生的会话会消失（可从安全备份/旧备份找回）。</li>\n<li>自动备份策略：启用自动备份（默认开）、间隔 1–168 小时（默认 24）、保留 1–100 份（默认 10）。保存后由本机后台定时创建并自动轮换，无需模型；提示「尚无本地备份」时点一次立即备份。</li>\n</ul>\n</article>\n</div>\n<h2 class=\"guide-part\" id=\"guide-ui\" tabindex=\"-1\"><span>07</span>界面、自定义与输出偏好</h2>\n<div class=\"guide-grid\">\n<article class=\"guide-card\">\n<h3>{{ico:sun}}<span>界面与自定义</span></h3>\n<ul>\n<li>设置→界面与自定义：助手名称（1–40 字）、主题色（5 种强调色）、界面背景（深空夜色 / 浅色纸感）、界面字体大小（70%–180%，滑块拖动即时预览，松手保存）。</li>\n<li>系统指令（最多 6000 字）会追加进主 Agent 的系统提示词；自定义快捷问题可选填（最多 8 条、每条 200 字以内，默认不显示，留空则首页无快捷卡片）。设置自动保存本机。</li>\n<li>可在模型与供应商页底部改全局默认供应商、审批模式、最大工具步数（0=不限或正整数）与 temperature，以及 HTTP(S) 网络代理（改代理后提示需重启）；各会话顶部可覆盖当前模型/审批模式/工作区。</li>\n<li>界面细节：设置页签始终单行，窄屏横向滚动并自动滚入当前页签；标题旁圆形 i 的说明可点击/Enter/Space 打开，再点、Esc 或点外面关闭（同一时刻一个）；工作区提示只在需要处显示。</li>\n</ul>\n</article>\n<article class=\"guide-card\" id=\"guide-prefs\">\n<h3>{{ico:terminal}}<span>程序输出偏好：Rust / Rattle（可选，默认关）</span></h3>\n<ul>\n<li>设置→界面与自定义→程序输出偏好：两个独立复选框「使用Rust程序」「使用Rattle语言」，默认都关闭。鼠标悬停或 Tab 聚焦选项会显示说明卡（0.4.24 起卡片跟随鼠标、靠边自动翻转、不挡指针）；Rattle 带「Agent专用语言 · 慎用」徽标。</li>\n<li>开启 Rust：之后新建或改写的软件、插件、脚本、命令行工具、库、算法、工程程序优先用 Rust 思考、设计与输出（遵循惯用法、类型/错误处理、Cargo 结构）；若用户要求其它语言或现有栈/环境更合适，则遵循约束并说明。</li>\n<li>开启 Rattle：优先用面向 AI Agent 的类 Rust 依赖类型语言 Rattle 设计输出；它是<strong>研究预览</strong>、<strong>未经过安全审计</strong>、已知有洞，<strong>不用于生产或验证不可信/恶意代码</strong>，请慎用。禁止编造语法/证明/工具链结果；没有实际验证不能声称已编译或通过证明。本开关不安装 Rust/Rattle 工具链，也不改写 Axiom 自身。</li>\n<li>两项同时开启时<strong>Rattle 优先</strong>（关闭 Rattle 后若 Rust 仍开则恢复 Rust）。只影响之后新生成的内容，不保证模型一定照做。切换会改系统提示，已有长会话下一轮缓存可能冷启动。</li>\n</ul>\n</article>\n</div>\n<section class=\"guide-keys panel\">\n  <div class=\"panel-head\"><div><div class=\"panel-title\">{{ico:terminal}} 键位与鼠标速查</div><div class=\"panel-desc\">大多数操作也有按钮；以下是高频动作。</div></div></div>\n  <div class=\"guide-key-grid\">\n    <div class=\"guide-key\"><kbd>Enter</kbd><span>发送消息</span></div>\n    <div class=\"guide-key\"><kbd>Shift</kbd>+<kbd>Enter</kbd><span>输入换行</span></div>\n    <div class=\"guide-key\"><kbd>Ctrl</kbd>+<kbd>K</kbd><span>新建任务</span></div>\n    <div class=\"guide-key\"><kbd>/</kbd> 或 <kbd>+</kbd><span>快捷指令菜单</span></div>\n    <div class=\"guide-key\"><kbd>Ctrl</kbd>+<kbd>V</kbd><span>粘贴图片附件</span></div>\n    <div class=\"guide-key\"><kbd>Esc</kbd><span>关闭菜单/预览/取消弹层</span></div>\n    <div class=\"guide-key\"><kbd>↑</kbd> <kbd>↓</kbd><span>选择指令/轮次预览</span></div>\n    <div class=\"guide-key\"><kbd>Home</kbd> / <kbd>End</kbd><span>轮次导航首/末项</span></div>\n    <div class=\"guide-key\"><kbd>Enter</kbd> / 点击<span>跳到该轮</span></div>\n    <div class=\"guide-key\"><kbd>Ctrl</kbd>+<kbd>Enter</kbd><span>目标/反馈弹窗保存</span></div>\n    <div class=\"guide-key\"><kbd>Tab</kbd><span>聚焦选项并显示提示卡</span></div>\n    <div class=\"guide-key\"><kbd>Esc</kbd><span>关闭设置说明气泡或弹窗</span></div>\n  </div>\n</section>\n<section class=\"guide-grid\">\n  <article class=\"guide-card\">\n    <h3>{{ico:list}}<span>轮次导航（TurnNavigator）</span></h3>\n    <ul>\n      <li>同一会话有至少 2 个用户轮次时，聊天内容左侧出现竖向刻度条：一条短线代表一个用户轮次。滚动时可自动高亮当前轮，刻度容器随之滚动。</li>\n      <li>鼠标悬停或用键盘聚焦刻度，会显示该轮预览（第 n / N 轮、你的提问、助手回复摘要）；点击或 Enter 平滑跳到该轮并闪烁高亮。</li>\n      <li>支持 <kbd>↑</kbd>/<kbd>↓</kbd> 或 <kbd>←</kbd>/<kbd>→</kbd> 循环移动焦点，<kbd>Home</kbd>/<kbd>End</kbd> 到首/末轮。窄于 1180px 自动隐藏并恢复左侧留白；它不修改消息、上下文、Token 或缓存。</li>\n    </ul>\n  </article>\n  <article class=\"guide-card\">\n    <h3>{{ico:info}}<span>安全边界与使用原则</span></h3>\n    <ul>\n      <li><strong>仅本机入口</strong>：Electron 服务只监听 127.0.0.1:18765，API 检查 Host 为回环且拒绝跨源 Origin；没有账号、远程入口或多人权限。不要把服务通过代理/隧道暴露，也不要分享 <code>data</code> 目录。</li>\n      <li><strong>不是 OS 沙箱</strong>：审批、沙箱、敏感文件保护与黑名单是应用层防护。默认工作区沙箱关闭，run_powershell 以当前 Windows 用户身份运行；不要将不可信内容当授权，重要数据先备份，高风险仿真/飞行/推进剂/压力容器/点火须合格工程师评审与实验验证。</li>\n      <li><strong>联网范围</strong>：模型请求发往你选的供应商；GitHub 工具发 API；内嵌网页仅访问你输入的 http/https 地址；本地模型/计算器/技能/本地绘图离线。联网内容与模型输出均可能错误或含恶意提示，请审阅。</li>\n    </ul>\n  </article>\n</section>\n<section class=\"guide-related\">\n  <div><div class=\"panel-title\">{{ico:sliders}}直接打开相关设置</div><div class=\"panel-desc\">快速跳到需要调整的页签。</div></div>\n  <div class=\"guide-related-actions\">\n    <button type=\"button\" class=\"btn sm subtle\" data-action=\"set-settings-tab\" data-settings-tab=\"providers\">模型与供应商</button>\n    <button type=\"button\" class=\"btn sm subtle\" data-action=\"set-settings-tab\" data-settings-tab=\"permissions\">安全与权限</button>\n    <button type=\"button\" class=\"btn sm subtle\" data-action=\"set-settings-tab\" data-settings-tab=\"skills\">领域技能</button>\n    <button type=\"button\" class=\"btn sm subtle\" data-action=\"set-settings-tab\" data-settings-tab=\"local\">本地模型</button>\n    <button type=\"button\" class=\"btn sm subtle\" data-action=\"set-settings-tab\" data-settings-tab=\"github\">GitHub</button>\n    <button type=\"button\" class=\"btn sm subtle\" data-action=\"set-settings-tab\" data-settings-tab=\"collab\">多会话协作</button>\n    <button type=\"button\" class=\"btn sm subtle\" data-action=\"set-settings-tab\" data-settings-tab=\"custom\">界面与自定义</button>\n    <button type=\"button\" class=\"btn sm subtle\" data-action=\"set-settings-tab\" data-settings-tab=\"audit\">审计日志</button>\n  </div>\n</section>\n<p class=\"guide-footnote\">{{ico:info}}<span>本页是随软件离线提供的全功能操作说明，不会发送给模型，也不会计入 Token。界面与每个工具的详细 schema 以当前版本为准。回答不对时先检查工具卡是否失败或被拒绝；可用证据报告复核、用快照回滚文件；上下文很长或混乱时开新任务。</span></p>";
function settingsGuideHtml() {
  let html = GUIDE_HTML;
  if (!hasSupervisorPlugins()) html = html.replace(/<article class="guide-card" id="guide-dots">[\s\S]*?<\/article>\s*/, '');
  html = html.replace('25 个本地插件', String((state.plugins || []).length) + ' 个本地插件');
  return html.replace(/\{\{ico:([a-z]+)\}\}/g, function (_, n) { return ico(n); });
}

function settingsViewHtml() {
  const tab = SETTINGS_TABS.some(function (t) { return t[0] === state.settingsTab; }) ? state.settingsTab : 'providers';
  if (tab === 'providers') return settingsViewProvidersHtml();
  const meta = {
    permissions: ['SECURITY · PERMISSIONS', '设置 · 安全与权限', '控制每个工具的风险策略、审批与本地命令防护', '本机权限引擎'],
    skills: ['DOMAIN SKILL LIBRARIES', '设置 · 领域技能', '按学科库启用领域方法、检查清单与任务流程 · 模型只能调用已启用库', '设置选定技能库'],
    local: ['LOCAL COMPUTE · OLLAMA', '设置 · 本地模型', '让主 Agent 调用本机推理能力协作', '仅 127.0.0.1 / localhost'],
    github: ['GITHUB · NATIVE', '设置 · GitHub', '用加密保存的 Token 阅读仓库、创建 Issue 与提交文件', '需要时再保存 Token'],
    collab: ['MULTI-SESSION COLLAB', '设置 · 多会话协作', '选定会话共享文件使用记录，同一文件同一时刻只允许一个会话调用', '协作组 · 文件互斥'],
    custom: ['PERSONALIZATION', '设置 · 界面与自定义', '助手名称、主题色、系统指令、Rust / Rattle 输出偏好与快捷问题', '只保存在本地'],
    audit: ['AUDIT TRAIL', '设置 · 审计日志', '查看工具调用与审批决定的本地留痕', '本地 JSONL · 可清空'],
    guide: ['GUIDE · QUICK REFERENCE', '设置 · 使用说明', 'Axiom 的操作提示、上下文与费用要点、快捷键速查', '本机内置 · 离线可读']
  }[tab];
  let body = '';
  if (tab === 'permissions') body = settingsPermissionsHtml();
  else if (tab === 'skills') body = settingsSkillsHtml();
  else if (tab === 'local') body = settingsLocalHtml();
  else if (tab === 'github') body = settingsGithubHtml();
  else if (tab === 'collab') body = settingsCollabHtml();
  else if (tab === 'custom') body = settingsCustomHtml();
  else if (tab === 'audit') body = settingsAuditHtml();
  else if (tab === 'guide') body = settingsGuideHtml();
  // Move each tab's page-level info tip into the header title row. This keeps the
  // same circular i without an empty row between the settings tabs and content.
  let titleTip = '';
  const tipMatch = body.match(/<div class="settings-info-line"><details class="settings-info"[\s\S]*?<\/details><\/div>/);
  if (tipMatch) { titleTip = tipMatch[0]; body = body.slice(0, tipMatch.index) + body.slice(tipMatch.index + tipMatch[0].length); }
  return topbarHtml(meta[0], meta[1], meta[2], '<span class="chip accent">' + ico('shield') + esc(meta[3]) + '</span>', titleTip) +
    '<div class="view-scroll"><div class="view-inner">' + settingsTabsHtml(tab) + body + '</div></div>';
}
function settingsPermissionsHtml() {
  const p = state.boot.settings.permissions || {}; const tools = state.tools || [];
  const pol = [['inherit', '继承默认'], ['allow', '总是允许'], ['ask', '每次询问'], ['deny', '始终禁止']];
  const rows = tools.map(function (t) {
    const cur = (p.tools && p.tools[t.name]) || 'inherit';
    const opt = pol.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    return '<tr><td><div class="perm-tool-name">' + esc(t.title || t.name) + '</div><div class="perm-tool-code">' + esc(t.name) + (t.pluginId ? ' · ' + esc(t.pluginId) : '') + '</div></td><td><span class="chip risk-' + esc(t.risk || 'read') + '">' + esc(riskLabel(t.risk || 'read')) + '</span></td><td><select class="select" data-perm-tool="' + esc(t.name) + '" aria-label="' + esc(t.name) + ' 的权限">' + opt + '</select></td></tr>';
  }).join('');
  const blocked = (p.blockedCommands || []).join('\n');
  const sandboxOn = state.boot.settings.sandbox === true;
  return settingsInfoTip("<strong>权限按最小权限原则判定。</strong>优先级：当前会话只读模式 → 单工具『始终禁止』 → 命令防护规则 → 敏感文件保护 → 单工具覆盖 → 工具风险与全局审批策略。调整只对之后的工具调用生效。", "权限判定规则") +
    '<form data-form="permissions">' +
    '<div class="panel"><div class="perm-head"><div><h2 class="section-title" style="margin-top:0">安全与审批策略</h2><p class="panel-desc">全局模式在「模型与供应商」→「全局运行参数」中设置；会话也可以单独选择只读、询问或自动。</p></div><span class="chip good">' + state.tools.length + ' 个工具</span></div>' +
    '<div class="perm-options"><label class="perm-check"><input type="checkbox" id="set-protect-sensitive"' + (p.protectSensitiveFiles !== false ? ' checked' : '') + '><span><strong>保护敏感文件</strong><span class="hint">写类工具遇到 .env、.git、.ssh、私钥或凭据路径时直接拒绝，即使用户允许或使用自动模式。</span></span></label>' +
    '<label class="perm-check"><input type="checkbox" id="set-fs-sandbox"' + (sandboxOn ? ' checked' : '') + '><span><strong>启用工作区文件沙箱</strong><span class="hint">开启后文件工具、PowerShell cwd 与绘图输出只能用工作区内相对路径，绝对路径和 .. 会被拒绝。关闭（默认）后可用绝对路径或 .. 访问本机其他位置；权限覆盖、敏感文件保护、命令规则与审批策略仍照常生效。这是路径沙箱，不是操作系统级隔离。</span></span></label>' +
    '<div class="field"><label for="set-blocked-commands">命令防护规则（每行一个正则表达式）</label><textarea class="input textarea mono" id="set-blocked-commands" rows="7" spellcheck="false">' + esc(blocked) + '</textarea><div class="hint">针对 run_powershell 的命令文本匹配，不区分大小写。命中后不执行；一条正则本身格式错误时不会保存。留空表示不启用自定义命令黑名单。默认规则含格式化、关机、注册表改动与权限接管等高风险模式。</div></div></div></div>' +
    '<div class="panel" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">' + ico('tools') + '工具授权矩阵</div><div class="panel-desc">每个工具一行；『继承默认』按上方的规则执行。读类默认允许，写类默认询问（只读模式一律拒绝写与执行）。</div></div></div>' +
    '<div class="perm-table-wrap"><table class="perm-table"><thead><tr><th>工具</th><th>风险</th><th>授权策略</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>' +
    '<div class="calc-actions"><button type="submit" class="btn primary">' + ico('check') + '保存权限与审批策略</button><span class="small faint">配置保存到本地 data/settings.json；审计写入 data/audit.jsonl。</span></div></form>';
}
function settingsLocalHtml() {
  const d = state.local.data || state.boot.settings.localModels || {}; const models = Array.isArray(d.models) ? d.models : [];
  const isReady = state.local.data && state.local.data.reachable === true;
  const stateChip = !state.local.data && state.local.loading ? '<span class="chip accent"><span class="live-orb" style="display:inline-block;vertical-align:middle"></span> 检测中…</span>' : (isReady ? '<span class="chip good">Ollama 已连接 · ' + models.length + ' 个模型</span>' : '<span class="chip warn">Ollama 未连接</span>');
  const opts = models.map(function (m) { return '<option value="' + esc(m.name) + '">' + (m.size ? esc((m.size / 1e9).toFixed(1)) + ' GB' : '') + '</option>'; }).join('');
  const errBox = state.local.error ? '<div class="alert warn" style="margin-bottom:12px">' + ico('alert') + '<div>' + esc(state.local.error) + '</div></div>' : (!state.local.data && !state.local.loading ? '<div class="alert warn" style="margin-bottom:12px">' + ico('alert') + '<div>尚未检测本机 Ollama。点击右侧「刷新连接状态」进行检查。</div></div>' : '');
  const remoteNote = state.local.data && state.local.data.reachable === false ? '<div class="alert warn" style="margin-bottom:12px">' + ico('info') + '<div>未连接到本地 Ollama：' + esc(state.local.data.error || '请确认 ollama serve 正在运行，且地址为 http://127.0.0.1:11434。') + '</div></div>' : '';
  let testResult = '';
  if (state.local.busy) testResult = '<div class="local-result"><span class="live-orb" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>本地模型正在推理，请稍候…</div>';
  else if (state.local.resultError) testResult = '<div class="alert warn" style="margin-top:12px">' + ico('alert') + '<div>' + esc(state.local.resultError) + '</div></div>';
  else if (state.local.result) { const rr = state.local.result; const txt = typeof rr === 'string' ? rr : (rr.content || JSON.stringify(rr, null, 2)); testResult = '<div class="local-result"><div class="panel-title">' + ico('cpu') + esc(rr.model || '本地模型回复') + '<span class="small faint">' + esc(fmtMs(rr.durationMs)) + '</span></div><pre class="local-answer">' + esc(txt) + '</pre>' + (rr.usage ? '<div class="msg-usage">' + esc(usageText(rr.usage)) + '</div>' : '') + '</div>'; }
  return settingsInfoTip("<strong>主 Agent 可通过 <code>local_llm_consult</code> 工具咨询本机模型。</strong>它只访问 127.0.0.1 / localhost 的 Ollama，不把数据发往云端。本地模型仅作为协作草稿与对照，工程结论仍要核对。", "本地模型协作说明") + errBox + remoteNote +
    '<div class="panel"><div class="panel-head"><div><div class="panel-title">' + ico('cpu') + '本机 Ollama 连接</div><div class="panel-desc">默认读取本机已有模型；没有安装或未启动 Ollama 时不影响其它功能。支持 /api/chat 的本地服务均可按设置地址连接。</div></div><div class="row wrap">' + stateChip + '<button type="button" class="btn sm subtle" data-action="local-refresh"' + (state.local.loading ? ' disabled' : '') + '>' + ico('refresh') + '刷新连接状态</button></div></div>' +
    '<form data-form="local-models"><div class="form-grid">' +
    '<label class="perm-check full"><input type="checkbox" id="local-enabled"' + (d.enabled !== false ? ' checked' : '') + '><span><strong>允许主 Agent 调用本地模型协作</strong><span class="hint">开启后工具列表出现 local_llm_consult；关闭后从模型可用工具中移除。</span></span></label>' +
    '<div class="field"><label for="local-base-url">Ollama 地址</label><input class="input" id="local-base-url" type="text" value="' + esc(d.baseUrl || 'http://127.0.0.1:11434') + '"><div class="hint">只允许本机回环地址，避免把工作区内容发到外部。</div></div>' +
    '<div class="field"><label for="local-model">模型 ID</label><input class="input" id="local-model" type="text" list="local-model-list" value="' + esc(d.model || '') + '" placeholder="例如：flint-1.1:40b-a2b-q4_K_M"><datalist id="local-model-list">' + opts + '</datalist><div class="hint">' + models.length + ' 个已探测到的模型；也可以手动输入 Ollama 中的完整模型名。</div></div>' +
    '<div class="field"><label for="local-temperature">temperature</label><input class="input" id="local-temperature" type="number" min="0" max="2" step="0.05" value="' + esc(d.temperature ?? 0.2) + '"></div>' +
    '<div class="field"><label for="local-timeout">超时（秒）</label><input class="input" id="local-timeout" type="number" min="5" max="900" step="1" value="' + esc(d.timeoutSec ?? 240) + '"></div>' +
    '<div class="field"><label for="local-num-predict">最多生成 tokens</label><input class="input" id="local-num-predict" type="number" min="64" max="8192" step="1" value="' + esc(d.numPredict ?? 1024) + '"></div>' +
    '</div><div class="calc-actions"><button type="submit" class="btn primary">' + ico('check') + '保存并测试连接</button><span class="small faint">只写本地设置并访问本机 Ollama；不下载任何模型。</span></div></form></div>' +
    '<div class="panel" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">' + ico('chat') + '手动试用</div><div class="panel-desc">先验证本地模型和连接，再让主 Agent 调用。试用只发送下面两个输入框的内容。</div></div></div>' +
    '<label class="field"><span>提示词</span><textarea class="input textarea" id="local-test-prompt" rows="3" placeholder="例如：请给出低轨卫星大气阻力模型的三个关键假设。">' + esc(state.local.testPrompt || '') + '</textarea></label>' +
    '<label class="field" style="margin-top:10px"><span>附加上下文（可选）</span><textarea class="input textarea" id="local-test-context" rows="2" placeholder="可以贴入需要讨论的计算结果或设计摘要。">' + esc(state.local.testContext || '') + '</textarea></label>' +
    '<div class="calc-actions"><button type="button" class="btn primary" data-action="local-consult"' + (state.local.busy ? ' disabled' : '') + '>' + ico('send') + (state.local.busy ? '推理中…' : '发送给本地模型') + '</button><span class="small faint">使用上方已保存的模型配置；若刚改过参数，请先保存。</span></div>' + testResult + '</div>';
}
async function loadLocalModels() {
  if (state.local.loading) return; state.local.loading = true; state.local.error = null;
  if (state.view === 'settings' && state.settingsTab === 'local') renderApp();
  try { const d = await api('/api/local-models'); state.local.data = d; state.boot.settings.localModels = { enabled: !!d.enabled, baseUrl: d.baseUrl, model: d.model, temperature: d.temperature, timeoutSec: d.timeoutSec, numPredict: d.numPredict }; }
  catch (e) { state.local.error = e.message || '无法检测本地模型'; }
  state.local.loading = false; if (state.view === 'settings' && state.settingsTab === 'local') renderApp();
}
async function saveLocalModels(form) {
  const val = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
  const body = { enabled: !!(document.getElementById('local-enabled') && document.getElementById('local-enabled').checked), baseUrl: val('local-base-url').trim(), model: val('local-model').trim(), temperature: Number(val('local-temperature')), timeoutSec: Number(val('local-timeout')), numPredict: Number(val('local-num-predict')) };
  try { const r = await api('/api/local-models', { method: 'PATCH', body: body }); state.local.data = r; state.local.error = null; state.boot.settings.localModels = { enabled: !!r.enabled, baseUrl: r.baseUrl, model: r.model, temperature: r.temperature, timeoutSec: r.timeoutSec, numPredict: r.numPredict }; toast(r.reachable ? '本地模型设置已保存，Ollama 已连接' : ('设置已保存，但 Ollama 未连接：' + (r.error || '请确认本机服务')), r.reachable ? 'info' : 'error'); renderApp(); }
  catch (e) { toast(e.message || '保存本地模型设置失败', 'error'); }
}
async function consultLocal() {
  const pe = document.getElementById('local-test-prompt'); const ce = document.getElementById('local-test-context');
  const prompt = pe ? pe.value.trim() : state.local.testPrompt.trim(); const context = ce ? ce.value.trim() : state.local.testContext.trim();
  state.local.testPrompt = prompt; state.local.testContext = context;
  if (!prompt) { toast('请先填写试用提示词', 'error'); return; }
  state.local.busy = true; state.local.result = null; state.local.resultError = null; renderApp();
  try { const r = await api('/api/local-models/consult', { method: 'POST', body: { prompt: prompt, context: context } }); state.local.result = r.result || r; }
  catch (e) { state.local.resultError = e.message || '本地模型调用失败'; }
  state.local.busy = false; renderApp();
}
/* ───────── 设置中心：GitHub、自定义与审计 ───────── */
function githubStatusHtml() {
  const st = state.github.status;
  if (!st) return state.github.loading ? '<span class="chip accent"><span class="live-orb" style="display:inline-block;vertical-align:middle"></span> 读取 GitHub 状态…</span>' : '<span class="chip warn">状态未知</span>';
  const chips = [];
  chips.push(st.enabled === false ? '<span class="chip warn">GitHub 工具已关闭</span>' : '<span class="chip good">GitHub 工具已启用</span>');
  chips.push(st.hasKey ? '<span class="chip good">Token 已加密保存</span>' : '<span class="chip">无 Token · 匿名只读</span>');
  if (st.authenticated) chips.push('<span class="chip accent">' + esc(st.login || '已认证') + '</span>');
  if (st.rateLimit && st.rateLimit.limit) chips.push('<span class="chip">接口配额 ' + esc(st.rateLimit.remaining) + ' / ' + esc(st.rateLimit.limit) + '</span>');
  let out = '<div class="github-status"><div class="row wrap">' + chips.join('') + '</div>';
  if (st.error) out += '<div class="alert warn" style="margin-top:10px">' + ico('alert') + '<div>' + esc(st.message || st.error) + '</div></div>';
  return out + '</div>';
}
function settingsGithubHtml() {
  const gs = state.boot.settings.github || {}; const st = state.github.status || {}; const hasKey = !!st.hasKey;
  const reposLoading = !!state.github.reposLoading;
  let reposBlock = '<div class="empty-note">保存 Token 后，可以载入你有权限访问的最近更新仓库。</div>';
  if (state.github.reposError) reposBlock = '<div class="alert warn">' + ico('alert') + '<div>' + esc(state.github.reposError) + '</div></div>';
  else if (reposLoading) reposBlock = '<div class="empty-note"><span class="live-orb" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>正在向 GitHub 请求仓库列表…</div>';
  else if (Array.isArray(state.github.repos)) {
    reposBlock = state.github.repos.length ? state.github.repos.map(function (r) {
      return '<article class="gh-repo"><div class="gh-repo-title"><a href="' + esc(r.htmlUrl || '#') + '" target="_blank" rel="noopener noreferrer">' + esc(r.fullName) + '</a>' + (r.private ? '<span class="chip">私有</span>' : '<span class="chip good">公开</span>') + '</div>' + (r.description ? '<div class="small muted">' + esc(r.description) + '</div>' : '') + '<div class="gh-repo-meta">' + (r.language ? esc(r.language) + ' · ' : '') + '★ ' + esc(r.stars ?? 0) + ' · 更新 ' + esc(String(r.updatedAt || '').slice(0, 10)) + (r.defaultBranch ? ' · 默认分支 ' + esc(r.defaultBranch) : '') + '</div></article>';
    }).join('') : '<div class="empty-note">没有返回仓库（或 Token 无权访问仓库）。</div>';
  }
  return settingsInfoTip("<strong>原生 GitHub 接入</strong>：内置 4 个只读工具（搜索仓库、仓库详情、Issues、文件）与 2 个写入工具（创建 Issue、提交或更新文件）。读工具可匿名但受严格配额限制；写工具必须先保存 Token，并仍会走工具审批。", "GitHub 工具说明") +
    '<div class="panel"><div class="panel-head"><div><div class="panel-title">' + ico('globe') + 'GitHub 连接状态</div><div class="panel-desc">使用加密库中保存的 GitHub Token；状态来自 api.github.com 或你配置的 GitHub Enterprise API 地址。</div></div><button type="button" class="btn sm subtle" data-action="github-refresh"' + (state.github.loading ? ' disabled' : '') + '>' + ico('refresh') + (state.github.loading ? '读取中…' : '刷新状态') + '</button></div>' + githubStatusHtml() + (state.github.error && !state.github.status ? '<div class="alert warn">' + ico('alert') + '<div>' + esc(state.github.error) + '</div></div>' : '') + '</div>' +
    '<div class="panel" style="margin-top:14px"><div class="panel-title">' + ico('tools') + 'GitHub 连接参数</div><form data-form="github-settings" style="margin-top:10px"><label class="perm-check"><input type="checkbox" id="github-enabled"' + (st.enabled === false ? '' : (gs.enabled !== false ? ' checked' : '')) + '><span><strong>启用 GitHub 工具</strong><span class="hint">关闭后本会话工具列表将不包含 github_* 工具，已保存的 Token 仍保留在加密库。</span></span></label>' +
    '<div class="field" style="margin-top:10px"><label for="github-api-base">GitHub API 地址</label><input class="input" id="github-api-base" type="text" value="' + esc(st.apiBaseUrl || gs.apiBaseUrl || 'https://api.github.com') + '" placeholder="https://api.github.com"><div class="hint">公共 GitHub 留默认；企业版填对应的 https API 根地址。只允许 https（本机测试可用 http://127.0.0.1）。</div></div>' +
    '<div class="calc-actions"><button type="submit" class="btn">' + ico('check') + '保存 GitHub 设置</button></div></form></div>' +
    '<div class="panel" style="margin-top:14px"><div class="panel-title">' + ico('key') + 'GitHub Token（加密保存）</div><p class="panel-desc">建议使用 fine-grained token，只授予需要仓库的 Contents / Issues 权限；无需在对话中粘贴 Token。保存后底层使用 Windows DPAPI 加密，界面与 API 不会回显。</p>' +
    '<form data-form="github-key" autocomplete="off"><div class="field"><label for="github-token">' + (hasKey ? '更换 Token（留空不会改动已保存的 Token）' : '粘贴 GitHub Token') + '</label><input class="input" id="github-token" type="password" autocomplete="new-password" placeholder="github_pat_…"></div><div class="calc-actions"><button type="submit" class="btn primary">' + ico('lock') + (hasKey ? '加密更换 Token' : '加密保存 Token') + '</button>' + (hasKey ? '<button type="button" class="btn danger sm" data-action="github-delete-key">' + ico('trash') + '删除 Token</button>' : '') + '<span class="small faint">' + (hasKey ? 'Token 已保存' + (st.authenticated ? '并已通过 /user 验证。' : '，尚未通过验证。') : '未保存 Token。') + '</span></div></form></div>' +
    '<div class="panel" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">' + ico('folder') + '最近更新的仓库</div><div class="panel-desc">调用已认证用户可访问仓库列表（最多 12 个），链接会在系统浏览器中打开。</div></div><button type="button" class="btn sm subtle" data-action="github-load-repos"' + (hasKey && !reposLoading ? '' : ' disabled') + '>' + ico('refresh') + (reposLoading ? '载入中…' : '载入仓库') + '</button></div>' + (hasKey ? '' : '<div class="hint" style="margin-bottom:8px">需要先保存有效 Token。</div>') + reposBlock + '</div>';
}
async function loadGithubStatus() {
  if (state.github.loading) return; state.github.loading = true; state.github.error = null;
  if (state.view === 'settings' && state.settingsTab === 'github') renderApp();
  try { const r = await api('/api/github/status'); state.github.status = r.status; if (r.status && !r.status.hasKey) { state.github.repos = null; } }
  catch (e) { state.github.error = e.message || '读取 GitHub 状态失败'; }
  state.github.loading = false; if (state.view === 'settings' && state.settingsTab === 'github') renderApp();
}
async function saveGithubSettings(form) {
  const enabled = !!(document.getElementById('github-enabled') && document.getElementById('github-enabled').checked);
  const apiBaseUrl = (document.getElementById('github-api-base') || {}).value || '';
  try { const r = await api('/api/settings', { method: 'PATCH', body: { github: { enabled: enabled, apiBaseUrl: apiBaseUrl.trim() } } }); state.boot.settings = r.settings; state.github.status = null; toast('GitHub 设置已保存', 'info'); await loadGithubStatus(); }
  catch (e) { toast(e.message || '保存 GitHub 设置失败', 'error'); }
}
async function saveGithubKey(form) {
  const el = document.getElementById('github-token'); const value = el ? el.value.trim() : '';
  if (!value) { toast('请输入 GitHub Token', 'error'); return; }
  try { const r = await api('/api/github/key', { method: 'PUT', body: { value: value } }); await refreshBootstrapSoft(); state.github.status = r.status || state.github.status; state.github.repos = null; state.github.reposError = null; toast('GitHub Token 已加密保存并验证状态', 'info'); renderApp(); }
  catch (e) { toast(e.message || '保存 GitHub Token 失败', 'error'); }
}
async function deleteGithubKey() {
  if (!confirm('确定删除已保存的 GitHub Token？删除后 GitHub 写入工具不可用，匿名只读仍可尝试。')) return;
  try { const r = await api('/api/github/key', { method: 'DELETE' }); state.github.status = r.status || null; state.github.repos = null; state.github.reposError = null; await refreshBootstrapSoft(); toast('GitHub Token 已删除', 'info'); renderApp(); }
  catch (e) { toast(e.message || '删除 GitHub Token 失败', 'error'); }
}
async function loadGithubRepos() {
  if (!state.github.status || !state.github.status.hasKey) { toast('请先保存 GitHub Token', 'error'); return; }
  state.github.reposLoading = true; state.github.reposError = null; renderApp();
  try { const r = await api('/api/github/repos?limit=12'); state.github.repos = r.items || []; }
  catch (e) { state.github.reposError = e.message || '载入 GitHub 仓库失败'; }
  state.github.reposLoading = false; if (state.view === 'settings' && state.settingsTab === 'github') renderApp();
}
function positionPrefTip(option, x, y) {
  if (!option) return; const tip = option.querySelector('.pref-tip'); if (!tip) return;
  const pad = 8, gap = 18; const vw = window.innerWidth, vh = window.innerHeight;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let left = x + gap, top = y + gap;
  if (left + w > vw - pad) left = x - gap - w;
  if (top + h > vh - pad) top = y - gap - h;
  left = Math.min(Math.max(pad, left), Math.max(pad, vw - pad - w));
  top = Math.min(Math.max(pad, top), Math.max(pad, vh - pad - h));
  tip.style.left = Math.round(left) + 'px'; tip.style.top = Math.round(top) + 'px';
}

function ensureActiveSettingsTabVisible(tabs) {
  if (!tabs) return;
  requestAnimationFrame(function () {
    if (!document.body.contains(tabs)) return;
    const el = tabs.querySelector('.settings-tab.active'); if (!el) return;
    const tr = tabs.getBoundingClientRect(), er = el.getBoundingClientRect();
    if (er.left < tr.left + 4 || er.right > tr.right - 4) {
      const target = tabs.scrollLeft + (er.left - tr.left) - (tabs.clientWidth - er.width) / 2;
      tabs.scrollTo({ left: Math.max(0, Math.min(tabs.scrollWidth - tabs.clientWidth, target)), behavior: 'smooth' });
    }
  });
}
function settingsCustomHtml() {
  const c = state.boot.settings.custom || {}; const accents = [['cyan', '空天色（默认）'], ['violet', '星云紫'], ['emerald', '雷达绿'], ['amber', '仪表琥珀'], ['rose', '再入玫红']];
  const rustTip = '开启后，新建软件、插件、脚本与工程程序时优先用 Rust 设计与实现；若现有项目技术栈、运行环境或你的明确要求限定其它语言，则遵循该约束。关闭（默认）时保持原有输出方式。该选项只影响之后新生成的回复；切换会改变系统提示，已有会话下一轮的缓存命中可能下降。若同时开启「使用Rattle语言」，则以 Rattle 优先。';
  const rattleTip = '开启后，新建软件、插件、脚本与工程程序时优先用 Rattle 语言设计与输出；若你明确要求其它语言，或现有项目技术栈、运行环境不适合 Rattle，则遵循实际约束。Rattle 是面向 AI Agent 的类 Rust 依赖类型编程语言，目前为研究预览（未经过安全审计、不用于生产），请慎用；本选项不安装 Rattle / AnTT 工具链。两者同时开启时 Rattle 优先。切换会改变系统提示，已有会话下一轮的缓存命中可能下降。';
  return settingsInfoTip("<strong>个性化只影响界面文字与主 Agent 的系统提示。</strong>自定义系统指令会加在内置工程规范之后，不能越权执行工具；工具权限仍由安全策略与审批逐项控制。", "个性化说明") +
    '<form data-form="custom-settings"><div class="panel"><div class="panel-title">' + ico('pencil') + '身份与风格</div><div class="form-grid" style="margin-top:12px">' +
    '<div class="field"><label for="custom-name">助手名称</label><input class="input" id="custom-name" type="text" maxlength="40" value="' + esc(c.assistantName || 'Axiom') + '" required><div class="hint">显示在欢迎页、对话头像旁和系统提示中。1–40 个字符。</div></div>' +
    '<div class="field"><label for="custom-accent">界面主题色</label><select class="select" id="custom-accent">' + accents.map(function (a) { return '<option value="' + a[0] + '"' + (a[0] === (c.accent || 'cyan') ? ' selected' : '') + '>' + a[1] + '</option>'; }).join('') + '</select><div class="hint">保存后立即应用；主题色只改界面强调色。</div></div>' +
    '<div class="field"><label for="custom-theme">界面背景</label><select class="select" id="custom-theme"><option value="dark"' + (state.boot.settings.theme !== 'light' ? ' selected' : '') + '>深空夜色（默认）</option><option value="light"' + (state.boot.settings.theme === 'light' ? ' selected' : '') + '>浅色纸感</option></select><div class="hint">保存后立即切换深/浅色界面；和主题色一起只影响外观。</div></div>' +
    '<div class="field"><label for="custom-font-scale">界面字体大小</label><div class="font-scale-row"><input type="range" id="custom-font-scale" min="70" max="180" step="5" value="' + Math.round(fontScaleValue(state.boot.settings && state.boot.settings.uiFontScale) * 100) + '"><span class="font-scale-val" id="custom-font-scale-val">' + Math.round(fontScaleValue(state.boot.settings && state.boot.settings.uiFontScale) * 100) + '%</span></div><div class="hint">70%–180%，拖动时实时预览，松手即保存到本地；只改文字大小，不改面板宽度。</div></div>' +
    '</div></div>' +
    '<div class="panel" style="margin-top:14px"><div class="panel-title">' + ico('terminal') + '程序输出偏好</div>' +
    '<div class="pref-options">' +
      '<div class="pref-option"><label class="perm-check pref-check" for="custom-rust"><input type="checkbox" id="custom-rust"' + (state.boot.settings.preferRust === true ? ' checked' : '') + ' aria-describedby="custom-rust-tip"><span><span class="pref-check-head"><strong>使用Rust程序</strong></span></span></label><div class="pref-tip" id="custom-rust-tip" role="tooltip"><strong>使用Rust程序</strong>' + esc(rustTip) + '</div></div>' +
      '<div class="pref-option"><label class="perm-check pref-check" for="custom-rattle"><input type="checkbox" id="custom-rattle"' + (state.boot.settings.preferRattle === true ? ' checked' : '') + ' aria-describedby="custom-rattle-tip"><span><span class="pref-check-head"><strong>使用Rattle语言</strong><span class="chip warn">Agent专用语言 · 慎用</span></span></span></label><div class="pref-tip" id="custom-rattle-tip" role="tooltip"><strong>使用Rattle语言 · Agent专用语言，慎用</strong>' + esc(rattleTip) + '</div></div>' +
    '</div></div>' +
    '<div class="panel" style="margin-top:14px"><div class="panel-title">' + ico('file') + '系统指令</div><p class="panel-desc">例如要求回答更简洁、固定写出假设来源或优先使用某些设计约定。最多 6000 字符。</p><textarea class="input textarea" id="custom-instructions" rows="6" maxlength="6000" placeholder="例如：回答先给计算与假设，再给结论；涉及结构或热防护时列出待验证项。">' + esc(c.systemInstructions || '') + '</textarea></div>' +
    '<div class="panel" style="margin-top:14px"><div class="panel-title">' + ico('chat') + '快捷问题</div><p class="panel-desc">每行一条（最多 8 条，每条 200 字以内）。可选：保存后在首页显示你配置的快捷问题；留空则首页不显示（默认留空）。</p><textarea class="input textarea" id="custom-quick-prompts" rows="6" placeholder="每条写在一行…">' + esc((c.quickPrompts || []).join('\n')) + '</textarea></div>' +
    '<div class="calc-actions"><button type="submit" class="btn primary">' + ico('check') + '保存个性化设置</button><span class="small faint">写入本地 data/settings.json；助手名与系统指令从下一步模型调用开始生效。</span></div></form>';
}
async function saveCustomSettings(form) {
  const name = ((document.getElementById('custom-name') || {}).value || '').trim();
  const accent = (document.getElementById('custom-accent') || {}).value || 'cyan';
  const theme = (document.getElementById('custom-theme') || {}).value === 'light' ? 'light' : 'dark';
  const systemInstructions = (document.getElementById('custom-instructions') || {}).value || '';
  const raw = (document.getElementById('custom-quick-prompts') || {}).value || '';
  const quickPrompts = raw.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
  if (!name) { toast('助手名称不能为空', 'error'); return; }
  if (quickPrompts.length > 8) { toast('快捷问题最多 8 条', 'error'); return; }
  if (quickPrompts.some(function (s) { return s.length > 200; })) { toast('每条快捷问题不能超过 200 字', 'error'); return; }
  const scaleEl = document.getElementById('custom-font-scale');
  const uiFontScale = fontScaleValue(Number((scaleEl && scaleEl.value) || 0) / 100);
  const preferRust = !!(document.getElementById('custom-rust') || {}).checked;
  const preferRattle = !!(document.getElementById('custom-rattle') || {}).checked;
  try { const r = await api('/api/settings', { method: 'PATCH', body: { theme: theme, uiFontScale: uiFontScale, preferRust: preferRust, preferRattle: preferRattle, custom: { assistantName: name, accent: accent, systemInstructions: systemInstructions, quickPrompts: quickPrompts } } }); state.boot.settings = r.settings; applyCustomTheme(r.settings); toast('个性化设置已保存', 'info'); renderApp(); }
  catch (e) { toast(e.message || '保存个性化设置失败', 'error'); }
}
function auditEntryHtml(e) {
  const at = String(e.at || '').replace('T', ' ').slice(0, 19);
  if (e.type === 'tool') {
    const tone = e.ok ? 'good' : (e.denied ? 'warn' : 'bad'); const statusText = e.ok ? '完成' : (e.denied ? '已拦截' : '失败');
    return '<details class="audit-row"><summary><span class="chip ' + tone + '">' + statusText + '</span><strong>' + esc(e.tool || '工具') + '</strong><span class="small muted">' + esc(riskLabel(e.risk || '')) + (e.durationMs != null ? ' · ' + esc(fmtMs(e.durationMs)) : '') + '</span><span class="audit-time">' + esc(at) + '</span></summary><div class="audit-detail"><div class="hint">规则：' + esc(e.rule || '—') + ' · 会话：' + esc(e.sessionId || '—') + '</div>' + (e.reason ? '<div class="alert warn" style="margin-top:8px">' + esc(e.reason) + '</div>' : '') + '<div class="tool-label">参数摘要（已脱敏）</div><pre class="tool-pre">' + esc(e.argsSummary || '（无）') + '</pre><div class="tool-label">完整记录</div><pre class="tool-pre">' + esc(JSON.stringify(e, null, 2)) + '</pre></div></details>';
  }
  if (e.type === 'approval_decision') {
    const arr = Array.isArray(e.decisions) ? e.decisions : []; const yes = arr.filter(function (d) { return d.approved; }).length;
    return '<details class="audit-row"><summary><span class="chip accent">审批决定</span><strong>' + yes + ' 项批准 / ' + (arr.length - yes) + ' 项拒绝</strong><span class="audit-time">' + esc(at) + '</span></summary><div class="audit-detail"><div class="hint">会话：' + esc(e.sessionId || '—') + '</div><pre class="tool-pre">' + esc(JSON.stringify(e, null, 2)) + '</pre></div></details>';
  }
  return '<details class="audit-row"><summary><span class="chip">' + esc(e.type || '事件') + '</span><strong>' + esc(e.id || '') + '</strong><span class="audit-time">' + esc(at) + '</span></summary><div class="audit-detail"><pre class="tool-pre">' + esc(JSON.stringify(e, null, 2)) + '</pre></div></details>';
}
function settingsAuditHtml() {
  const data = state.audit.data; const entries = data && Array.isArray(data.entries) ? data.entries : [];
  const err = state.audit.error ? '<div class="alert warn" style="margin-bottom:12px">' + ico('alert') + '<div>' + esc(state.audit.error) + '</div></div>' : '';
  let rows = '';
  if (!data) rows = '<div class="empty-note"><span class="live-orb" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>正在读取本地审计记录…</div>';
  else if (!entries.length) rows = '<div class="empty-note">暂无审计记录。工具调用和审批决定会自动写入 data/audit.jsonl。审计不包含完整的模型上下文或密钥明文。</div>';
  else rows = entries.map(auditEntryHtml).join('');
  return err + settingsInfoTip("<strong>本地审计留痕。</strong>记录工具名称、风险、是否被拒绝、参数摘要与审批决定，便于事后复核。参数摘要会先脱敏再截断；它不等同于完整对话日志，也不提供防篡改保证。", "审计留痕说明") +
    '<div class="panel"><div class="panel-head"><div><div class="panel-title">' + ico('file') + '工具与审批记录 <span class="count">' + esc(data && data.total != null ? data.total : 0) + '</span></div><div class="panel-desc">最新记录在前，页面最多展示 120 条。</div></div><div class="row wrap"><button type="button" class="btn sm subtle" data-action="audit-refresh"' + (state.audit.loading ? ' disabled' : '') + '>' + ico('refresh') + '刷新</button><button type="button" class="btn sm danger" data-action="audit-clear"' + (!entries.length ? ' disabled' : '') + '>' + ico('trash') + '清空记录</button></div></div>' + (state.audit.loading && data ? '<div class="hint">刷新中…</div>' : '') + '<div class="audit-list">' + rows + '</div></div>';
}
async function loadAudit() {
  if (state.audit.loading) return; state.audit.loading = true; state.audit.error = null;
  if (!state.audit.data && state.view === 'settings' && state.settingsTab === 'audit') renderApp();
  try { state.audit.data = await api('/api/audit?limit=120'); } catch (e) { state.audit.error = e.message || '读取审计失败'; }
  state.audit.loading = false; if (state.view === 'settings' && state.settingsTab === 'audit') renderApp();
}
async function clearAudit() {
  if (!confirm('清空本地审计日志？这会删除 data/audit.jsonl 的全部工具与审批记录，且不可恢复。')) return;
  try { await api('/api/audit', { method: 'DELETE' }); state.audit.data = { entries: [], total: 0 }; state.audit.error = null; toast('本地审计日志已清空', 'info'); renderApp(); }
  catch (e) { toast(e.message || '清空审计日志失败', 'error'); }
}
/* ───────── DSH Host-only 插件导入面板 ───────── */
function dshPluginPanelHtml() {
  const imported = (state.plugins || []).filter(function (p) { return p.managedBy === 'dsh-compat'; });
  const importedHtml = imported.length ? imported.map(function (p) { return '<div class="dsh-imported"><div><strong>' + esc(p.name || p.id) + '</strong><div class="small muted mono">' + esc(p.id) + ' · ' + esc(p.version || '') + '</div></div><button type="button" class="btn sm danger" data-action="dsh-remove" data-plugin-id="' + esc(p.id) + '">' + ico('trash') + '移除</button></div>'; }).join('') : '<div class="hint">还没有通过兼容层导入的插件。</div>';
  return '<details class="fold panel dsh-panel"><summary><span class="fold-mark"></span><span class="panel-title" style="display:inline">' + ico('plug') + '导入 DSH 同款插件（Host-only 子集）</span></summary><div class="dsh-panel-body">' +
    '<p class="panel-desc">可以导入本地的 DSH bundle 目录或 .tgz。兼容层只支持标准的 Host-only 工具插件：<code>ctx.tools.register</code>、<code>ctx.effect</code>，且不依赖 DSH 的其它服务。带 <code>client</code>、<code>agents</code> 或 DSH 内部依赖的插件不能导入，也不会被修改或注册进 DSH。</p>' +
    '<form data-form="dsh-import"><div class="field"><label for="dsh-source-path">本地 DSH 插件目录或 .tgz 路径（绝对路径）</label><input class="input" id="dsh-source-path" type="text" placeholder="例如：I:\\插件包\\my-aero-plugin" spellcheck="false"></div><div class="calc-actions"><button type="submit" class="btn primary">' + ico('plug') + '导入到 Axiom</button><span class="small faint">导入会复制到 Axiom 自己的 plugins 目录，不会写入 DSH 配置。</span></div></form>' +
    '<div class="dsh-imported-list">' + importedHtml + '</div></div></details>';
}
async function importDshPlugin(form) {
  const el = document.getElementById('dsh-source-path'); const sourcePath = el ? el.value.trim() : '';
  if (!sourcePath) { toast('请输入要导入的 DSH 插件目录或 .tgz 路径', 'error'); return; }
  try { const r = await api('/api/dsh/install', { method: 'POST', body: { sourcePath: sourcePath } }); applyPluginPayload(r); await refreshBootstrapSoft(); toast('已导入 DSH Host-only 插件：' + (r.name || r.pluginId) + (r.warnings && r.warnings.length ? '（有兼容提示，请查看插件说明）' : ''), 'info'); renderApp(); }
  catch (e) { toast(e.message || '导入 DSH 插件失败', 'error'); }
}
async function removeDshPlugin(pluginId) {
  if (!pluginId) return; if (!confirm('移除 Axiom 中这份 DSH 兼容插件？只删除 Axiom 自己的复制目录，不影响原 DSH 插件。')) return;
  try { const r = await api('/api/dsh/remove', { method: 'POST', body: { pluginId: pluginId } }); applyPluginPayload(r); await refreshBootstrapSoft(); toast('已移除导入的插件 ' + pluginId, 'info'); renderApp(); }
  catch (e) { toast(e.message || '移除插件失败', 'error'); }
}
async function savePermissions(form) {
  const tools = {}; form.querySelectorAll('[data-perm-tool]').forEach(function (sel) { tools[sel.getAttribute('data-perm-tool')] = sel.value; });
  const blockedCommands = ((document.getElementById('set-blocked-commands') || {}).value || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
  for (const rule of blockedCommands) { try { new RegExp(rule, 'i'); } catch (e) { toast('命令防护规则不是有效正则：' + rule, 'error'); return; } }
  const protectSensitiveFiles = !!(document.getElementById('set-protect-sensitive') && document.getElementById('set-protect-sensitive').checked);
  const sandbox = !!(document.getElementById('set-fs-sandbox') && document.getElementById('set-fs-sandbox').checked);
  try { const r = await api('/api/settings', { method: 'PATCH', body: { permissions: { tools: tools, protectSensitiveFiles: protectSensitiveFiles, blockedCommands: blockedCommands }, sandbox: sandbox } }); state.boot.settings = r.settings; toast('权限与文件沙箱策略已保存，从下一次工具调用开始生效', 'info'); renderApp(); }
  catch (e) { toast(e.message || '保存权限策略失败', 'error'); }
}
/* ───────── 0.3：设置中心 · 领域技能库 ───────── */
function updateSkillLibraryCountUi() {
  const boxes = Array.from(document.querySelectorAll('input[name="skill-library-option"]'));
  const on = boxes.filter(function (b) { return b.checked; }).length;
  const cnt = document.getElementById('skills-lib-count');
  if (cnt) cnt.textContent = on + ' / ' + boxes.length + ' 库';
}
function settingsSkillsHtml() {
  const libs = (state.boot && state.boot.skillLibraryCatalog) || [];
  const settings = state.boot.settings || {};
  const selected = settings.skillLibraries ? settings.skillLibraries.selected : null;
  const enabledSet = Array.isArray(selected) ? new Set(selected) : null;
  const allowed = allowedSkillList();
  const enabledCount = libs.filter(function (l) { return !enabledSet || enabledSet.has(l.id); }).length;
  const cards = libs.map(function (l) {
    const on = !enabledSet || enabledSet.has(l.id);
    return '<label class="skill-library-card"><input type="checkbox" name="skill-library-option" value="' + esc(l.id) + '"' + (on ? ' checked' : '') + '><span class="skill-library-body"><span class="skill-library-head"><strong>' + esc(l.title || l.id) + '</strong><span class="chip violet">' + esc(String(l.skillCount == null ? (l.skills || []).length : l.skillCount)) + ' 项</span></span><span class="skill-library-desc">' + esc(l.description || '') + '</span></span></label>';
  }).join('');
  let bands = '';
  const groups = {};
  allowed.forEach(function (s) { const key = s.libraryTitle || s.library || s.pluginId || '其他'; if (!groups[key]) groups[key] = []; groups[key].push(s); });
  Object.keys(groups).forEach(function (gn) {
    bands += '<details class="skill-group"' + (groups[gn].some(function (s) { return s.name === state.skillView.name; }) ? ' open' : '') + '><summary><span>' + esc(gn) + '</span><span class="count">' + groups[gn].length + '</span></summary><div class="skill-chips">' + groups[gn].map(function (s) {
      return '<button type="button" class="skill-chip' + (s.name === state.skillView.name ? ' active' : '') + '" data-action="select-skill" data-skill-name="' + esc(s.name) + '" title="' + esc(s.description || '') + '">' + esc(s.title || s.name) + '</button>';
    }).join('') + '</div></details>';
  });
  const sk = state.skillView; const d = sk.data;
  const currentAllowed = allowed.some(function (s) { return s.name === sk.name; });
  let reader = '';
  if (!allowed.length) reader = '<div class="empty-note">当前设置没有启用任何技能库。勾选上方的技能库并保存后，模型才能通过 load_skill 读取这些领域方法。</div>';
  else if (!sk.name || !currentAllowed) reader = '<div class="empty-note">从左侧选择一个已启用库的技能开始阅读。</div>';
  else if (sk.loading && !d) reader = '<div class="empty-note"><span class="live-orb" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>正在读取技能文档…</div>';
  else if (sk.error) reader = '<div class="empty-note">读取失败：' + esc(sk.error) + '</div>';
  else if (d) reader = '<section class="panel skill-reader"><div class="skill-reader-head"><div class="topbar-kicker">DOMAIN SKILL</div><h2 class="skill-reader-title">' + esc(d.title || d.name) + '</h2><p class="panel-desc">' + esc(d.description || '') + '</p><div class="row wrap" style="margin-top:9px"><span class="chip violet">' + ico('book') + esc(d.name) + '</span>' + (d.pluginId ? '<span class="chip">' + esc(d.pluginId) + '</span>' : '') + '<span class="chip good">随对话按需加载</span></div></div><div class="md">' + markdown(d.content || '') + '</div></section>';
  else reader = '<div class="empty-note">从左侧选择一个技能开始阅读。</div>';
  return settingsInfoTip("<strong>领域技能已移到设置中心。</strong>这里按技能库统一管理：只把选中的库提供给主 Agent 的提示词和 <code>load_skill</code> 白名单。对话里仍可阅读这些技能；取消选中某库后，模型将无法再加载它的技能。", "领域技能库说明") +
    '<div class="panel"><div class="panel-head"><div><div class="panel-title">' + ico('book') + '领域技能库</div><div class="panel-desc">可多选。保存后立即更新模型可见技能；全选等价于「所有当前及以后新增的库」。</div></div><span class="chip violet" id="skills-lib-count">' + enabledCount + ' / ' + libs.length + ' 库 · ' + allowed.length + ' 技能</span></div>' +
    (libs.length ? '<form data-form="skill-libraries"><div class="skill-library-grid">' + cards + '</div><div class="calc-actions"><button type="submit" class="btn primary">' + ico('check') + '保存技能库选择</button><button type="button" class="btn" data-action="skills-select-all">全选</button><button type="button" class="btn" data-action="skills-select-none">全不选</button><span class="small faint">保存后，未启用库的技能会从模型上下文和 load_skill 中移除。</span></div></form>' : '<div class="empty-note">没有可用的领域技能库。请确认技能包插件已启用。</div>') +
    '</div><div class="section-title">已启用技能 · 按库归类 <span class="count">' + allowed.length + ' 项已启用</span></div><div class="skill-layout"><aside class="skill-list">' + (bands || '<div class="empty-note">未启用任何技能。</div>') + '</aside><div>' + reader + '</div></div>';
}
async function saveSkillLibraries(form) {
  const boxes = Array.from(form.querySelectorAll('input[name="skill-library-option"]'));
  const libs = (state.boot.skillLibraryCatalog || []);
  const ids = boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; });
  const selected = ids.length === libs.length ? null : ids;
  try {
    const r = await api('/api/settings', { method: 'PATCH', body: { skillLibraries: { selected: selected } } });
    state.boot.settings = r.settings;
    toast(selected === null ? '已启用全部技能库（' + (state.boot.skillLibraryCatalog || []).length + ' 个库）' : '已保存技能库选择：' + ids.length + ' / ' + libs.length + ' 个库，启用 ' + allowedSkillList().length + ' 项技能', 'info');
    if (!allowedSkillList().length) { state.skillView.name = null; state.skillView.data = null; state.skillView.loading = false; state.skillView.error = null; }
    renderApp();
    await ensureViewData();
  } catch (e) { toast(e.message || '保存技能库选择失败', 'error'); }
}

/* ───────── 0.3：设置中心 · 多会话协作与共享文件索引 ───────── */
function settingsCollabHtml() {
  const snap = currentCollab();
  const sessions = state.sessions || [];
  const ids = Array.isArray(snap.sessionIds) ? snap.sessionIds : [];
  const leases = Array.isArray(snap.activeLeases) ? snap.activeLeases : [];
  const files = Array.isArray(snap.sharedFiles) ? snap.sharedFiles : [];
  const rows = sessions.length ? sessions.map(function (s) {
    const on = ids.indexOf(s.id) >= 0;
    const count = s.messageCount != null ? s.messageCount : (s.messages ? s.messages.length : 0);
    return '<label class="collab-session-row"><input type="checkbox" name="collab-session" value="' + esc(s.id) + '"' + (on ? ' checked' : '') + '><span class="collab-session-body"><span class="collab-session-title">' + esc(s.title || '未命名会话') + '</span><span class="collab-session-meta">' + esc(count) + ' 条消息' + (s.busy ? ' · 正在运行' : '') + ' · ' + esc(s.id) + '</span></span></label>';
  }).join('') : '<div class="empty-note">还没有会话。请先在「对话」中创建至少两个会话，再回来选择协作组成员。</div>';
  const leaseRows = leases.length ? leases.map(function (l) {
    return '<div class="collab-lease-row"><span class="chip warn">占用中</span><span class="collab-shared-path">' + esc(l.path) + '</span><span class="small muted">' + esc(l.sessionTitle || l.sessionId) + ' · ' + esc(l.toolName || '') + '</span></div>';
  }).join('') : '<div class="hint">当前没有正在进行的文件占用。占用只发生在成员会话执行 read_file / write_file / edit_file 的期间。</div>';
  const fileRows = files.length ? files.map(function (f) {
    const users = (f.usedBy || []).map(function (u) { return (u.sessionTitle || u.sessionId) + (u.count ? '（' + u.count + ' 次）' : ''); }).join('、');
    return '<div class="collab-shared"><div class="collab-shared-head"><span class="collab-shared-path">' + esc(f.path) + '</span><span class="small faint">' + esc(f.lastTool || '') + ' · ' + esc(String(f.lastUsedAt || '').replace('T', ' ').slice(0, 16)) + '</span></div><div class="small muted">使用过的组内会话：' + esc(users || '—') + '</div></div>';
  }).join('') : '<div class="empty-note">协作组还没有共享文件记录。成员成功读取、写入或编辑文件后，这里会自动登记路径与使用会话。</div>';
  const err = state.collab.error ? '<div class="alert warn" style="margin-bottom:12px">' + ico('alert') + '<div>' + esc(state.collab.error) + '</div></div>' : '';
  return err + settingsInfoTip("<strong>多会话协作按组生效。</strong>启用并选定会话后，这些会话看到同一份文件使用清单；同一文件同一时刻只允许一个会话调用（read_file / write_file / edit_file），后申请的会话会被拒绝并得到占用提示。共享的是文件路径与使用记录，不会自动复制或泄露文件内容。", "多会话协作说明") +
    '<div class="panel"><div class="panel-head"><div><div class="panel-title">' + ico('chat') + '协作组设置</div><div class="panel-desc">启用开关和会话列表都会保存在本地；关闭协作后已选会话保留，但不再互斥也不再共享索引。</div></div><button type="button" class="btn sm subtle" data-action="collab-refresh"' + (state.collab.loading ? ' disabled' : '') + '>' + ico('refresh') + (state.collab.loading ? '刷新中…' : '刷新状态') + '</button></div>' +
    '<form data-form="collab-settings"><label class="perm-check"><input type="checkbox" id="collab-enabled"' + (snap.enabled ? ' checked' : '') + '><span><strong>启用多会话协作</strong><span class="hint">至少要选择两个会话才有协作对象；只有一个会话时可以保存，之后再添加成员会话。</span></span></label>' +
    '<div class="section-title">选定加入协作组的会话 <span class="count">' + ids.length + ' 个已选</span></div><div class="collab-session-list">' + rows + '</div>' +
    '<div class="calc-actions"><button type="submit" class="btn primary">' + ico('check') + '保存协作组设置</button><span class="small faint">保存后，成员会话下一次工具调用即受互斥保护；已选中但此刻不存在的会话会被自动清理。</span></div></form></div>' +
    '<div class="panel" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">' + ico('lock') + '当前占用 <span class="count">' + leases.length + '</span></div><div class="panel-desc">只有正在执行的文件访问会短暂持有租约；工具成功或失败后立即释放。</div></div></div>' + leaseRows + '</div>' +
    '<div class="panel" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">' + ico('folder') + '共享文件索引 <span class="count">' + esc(snap.sharedCount != null ? snap.sharedCount : files.length) + '</span></div><div class="panel-desc">组内成员成功访问过的文件路径；最近使用在前。模型需自己 read_file 才能看到内容。</div></div><button type="button" class="btn sm danger" data-action="collab-clear-shared"' + (!files.length || state.collab.loading ? ' disabled' : '') + '>' + ico('trash') + '清空索引</button></div>' + fileRows + '</div>';
}
async function loadCollab() {
  if (state.collab.loading) return;
  state.collab.loading = true; state.collab.error = null;
  if (state.view === 'settings' && state.settingsTab === 'collab') renderApp();
  try {
    const r = await api('/api/collab');
    state.boot.collab = r.collab;
    if (state.boot.settings) state.boot.settings.collab = { enabled: r.collab.enabled, sessionIds: r.collab.sessionIds };
    if (Array.isArray(r.sessions)) state.sessions = r.sessions;
  } catch (e) { state.collab.error = e.message || '读取协作状态失败'; }
  state.collab.loading = false;
  if (state.view === 'settings' && state.settingsTab === 'collab') renderApp();
}
async function saveCollabSettings(form) {
  const enabled = !!(document.getElementById('collab-enabled') && document.getElementById('collab-enabled').checked);
  const sessionIds = Array.from(form.querySelectorAll('input[name="collab-session"]:checked')).map(function (el) { return el.value; });
  try {
    const r = await api('/api/collab', { method: 'PATCH', body: { enabled: enabled, sessionIds: sessionIds } });
    state.boot.settings = r.settings; state.boot.collab = r.collab; if (Array.isArray(r.sessions)) state.sessions = r.sessions;
    state.collab.error = null;
    if (enabled && sessionIds.length < 2) toast('协作设置已保存：当前只有 ' + sessionIds.length + ' 个会话。再选择至少一个会话即可协作。', 'info');
    else toast(enabled ? '多会话协作已启用：组内 ' + sessionIds.length + ' 个会话' : '多会话协作已关闭（已选会话保留）', 'info');
    renderApp();
  } catch (e) { toast(e.message || '保存协作组设置失败', 'error'); }
}
async function clearCollabShared() {
  if (!confirm('清空协作组共享文件索引？只删除索引记录，不会删除磁盘上的文件。')) return;
  try { const r = await api('/api/collab/clear-shared', { method: 'POST' }); state.boot.collab = r.collab; toast('共享文件索引已清空', 'info'); renderApp(); }
  catch (e) { toast(e.message || '清空共享文件索引失败', 'error'); }
}

/* 0.4：对话内可拖动计算器窗口的位置记忆与拖动逻辑见其窗口区。 */
// __NEXT__

attachEvents();
init();
