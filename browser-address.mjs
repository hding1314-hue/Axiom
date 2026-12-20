// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// 仅将用户输入规范为 http(s) 网页地址；无协议且不像网址时回退为本机浏览器搜索。
export const BROWSER_SEARCH_URL = 'https://www.bing.com/search?q=';

function checkedWebUrl(value) {
  let u;
  try { u = new URL(value); } catch { throw new Error('请输入有效的网址，例如 example.com 或 https://example.com'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('只支持 http:// 或 https:// 网页地址');
  if (!u.hostname) throw new Error('网址缺少主机名');
  if (u.username || u.password) throw new Error('网址不能包含用户名或密码');
  if (u.href.length > 4096) throw new Error('网址过长（最多 4096 字符）');
  return u.href;
}

export function normalizeBrowserAddress(input) {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw) throw new Error('请输入网址或搜索词');
  if (raw.length > 4096) throw new Error('网址或搜索词过长（最多 4096 字符）');
  if (/[\u0000-\u001f\u007f]/.test(raw)) throw new Error('地址包含无效控制字符');
  if (/^https?:\/\//i.test(raw)) return checkedWebUrl(raw);
  // localhost:3000 / 127.0.0.1:8080 这类“主机:端口”不是 URL scheme。只有显式 scheme 就拒绝非网页协议。
  const localWithPort = /^(?:localhost|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:.]+\]):\d+(?:[/?#]|$)/i.test(raw);
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !localWithPort) throw new Error('只支持 http:// 或 https:// 网页地址');
  if (/\s/.test(raw)) return BROWSER_SEARCH_URL + encodeURIComponent(raw);
  const isLocal = /^(?:localhost|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:.]+\])(?::\d+)?(?:[/?#]|$)/i.test(raw);
  if (!isLocal && (/^[\d.]+$/.test(raw) || (!raw.includes('.') && !raw.startsWith('//')))) return BROWSER_SEARCH_URL + encodeURIComponent(raw);
  const candidate = (isLocal ? 'http://' : 'https://') + (raw.startsWith('//') ? raw.slice(2) : raw);
  try { return checkedWebUrl(candidate); } catch { return BROWSER_SEARCH_URL + encodeURIComponent(raw); }
}
