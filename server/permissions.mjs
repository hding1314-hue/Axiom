// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// 工具执行前的权限判定。它是应用层防护，不替代操作系统账户隔离或沙箱。
export const TOOL_POLICIES = ['inherit', 'allow', 'ask', 'deny'];
export const DEFAULT_BLOCKED_COMMANDS = [
  '\\b(?:diskpart|clear-disk|initialize-disk|format-volume)\\b',
  '\\bformat\\s+[a-z]:',
  '\\b(?:shutdown|restart-computer|stop-computer)\\b',
  '\\bbcdedit\\b',
  '\\breg(?:\\.exe)?\\s+(?:add|delete|import)\\b',
  '\\b(?:takeown|icacls\\s+[^\\n]*(?:grant|deny))\\b',
  '\\b(?:wevtutil\\s+cl|vssadmin\\s+delete)\\b',
  '\\b(?:disable-netfirewallrule|set-mppreference\\s+[^\\n]*disable)\\b'
];
export function defaultPermissions() {
  return { tools: {}, protectSensitiveFiles: true, blockedCommands: [...DEFAULT_BLOCKED_COMMANDS] };
}
export function compileBlockedRules(list) {
  const out = [], errors = [];
  const arr = Array.isArray(list) ? list.slice(0, 80) : DEFAULT_BLOCKED_COMMANDS;
  for (let i = 0; i < arr.length; i++) {
    const src = String(arr[i] ?? '').trim();
    if (!src) continue;
    if (src.length > 300) { errors.push('第 ' + (i + 1) + ' 条规则过长（最多 300 字符）'); continue; }
    try { out.push({ index: i + 1, source: src, re: new RegExp(src, 'i') }); }
    catch (e) { errors.push('第 ' + (i + 1) + ' 条不是合法正则：' + String(e.message || e)); }
  }
  return { rules: out, errors };
}
export function sensitivePathReason(p) {
  const s = String(p || '').replace(/\\/g, '/').toLowerCase();
  if (!s) return '';
  if (/(^|\/)\.git(\/|$)/.test(s)) return '受保护目录 .git';
  if (/(^|\/)\.ssh(\/|$)/.test(s)) return '受保护目录 .ssh';
  if (/(^|\/)\.env\.(example|sample|template)$/.test(s)) return '';
  if (/(^|\/)\.env($|\.)/.test(s)) return '可能含密钥的 .env 文件';
  if (/(^|\/)(id_rsa|id_ed25519|credentials\.json|secrets?\.json|auth\.json)$/.test(s)) return '凭据文件';
  if (/\.(pem|key|pfx|p12|kdbx)$/.test(s)) return '私钥或凭证文件';
  return '';
}
export function evaluatePermission({ name, tool, args, mode, settings }) {
  const risk = tool?.risk || 'read';
  const p = settings?.permissions || {};
  const map = p.tools && typeof p.tools === 'object' ? p.tools : {};
  const rawOverride = Object.prototype.hasOwnProperty.call(map, name) ? map[name] : 'inherit';
  const override = TOOL_POLICIES.includes(rawOverride) ? rawOverride : 'inherit';
  if (mode === 'readonly' && risk !== 'read') return { decision: 'deny', reason: '⛔ 当前会话为只读模式，未执行风险等级为 ' + risk + ' 的工具「' + name + '」。', rule: 'readonly' };
  if (override === 'deny') return { decision: 'deny', reason: '⛔ 工具「' + name + '」的权限策略为拒绝（deny），未执行。可在「设置 → 权限」中修改。', rule: 'tool:deny' };
  if (risk === 'exec' && args && typeof args.command === 'string' && args.command.trim()) {
    const compiled = compileBlockedRules(p.blockedCommands);
    for (const r of compiled.rules) if (r.re.test(args.command)) return { decision: 'deny', reason: '⛔ 这条命令命中了高风险防护规则 #' + r.index + '，未执行。请缩小操作范围，或到「设置 → 权限」审阅该规则。', rule: 'blocked_command:' + r.index };
  }
  if (risk === 'write' && p.protectSensitiveFiles !== false) {
    const why = sensitivePathReason(args?.path);
    if (why) return { decision: 'deny', reason: '⛔ 已保护敏感文件（' + why + '），拒绝写入「' + String(args.path) + '」。如确需修改，请先在「设置 → 权限」中关闭敏感文件保护并自行评估风险。', rule: 'sensitive_path' };
  }
  if (override === 'allow') return { decision: 'allow', rule: 'tool:allow' };
  if (override === 'ask') return { decision: 'ask', rule: 'tool:ask' };
  if (risk === 'read' || mode === 'auto') return { decision: 'allow', rule: 'default' };
  return { decision: 'ask', rule: 'default' };
}
