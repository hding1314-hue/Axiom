// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// DeepSeek account balance query (read-only, server-side only).
// Official API: GET /user/balance with Authorization: Bearer <API key>.
// https://api-docs.deepseek.com/zh-cn/api/get-user-balance/
import { isDeepSeekProvider } from './deepseek.mjs';

export class BalanceError extends Error {
  constructor(message, code = 'balance_error', httpStatus = 502) {
    super(message); this.name = 'BalanceError'; this.code = code; this.httpStatus = httpStatus;
  }
}

export function supportsBalanceQuery(provider) {
  return Boolean(provider && provider.kind !== 'mock' && isDeepSeekProvider(provider));
}

// Official balance API lives at the provider root, not under /v1/chat/completions.
export function deepSeekBalanceEndpoint(baseUrl) {
  let url;
  try { url = new URL(String(baseUrl || '').trim()); }
  catch { throw new BalanceError('供应商接口地址不是合法 URL', 'balance_config', 400); }
  if (!/^https?:$/.test(url.protocol)) throw new BalanceError('供应商接口地址必须是 http 或 https URL', 'balance_config', 400);
  let pathname = url.pathname.replace(/\/+$/, '');
  pathname = pathname.replace(/\/chat\/completions$/i, '').replace(/\/v1$/i, '');
  pathname = pathname.replace(/\/+$/, '');
  url.pathname = pathname + '/user/balance';
  url.search = ''; url.hash = '';
  return url.toString();
}

function amountText(value) {
  if (value == null) return '';
  return String(value).trim().slice(0, 100);
}

export function normalizeDeepSeekBalance(payload) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.balance_infos)) {
    throw new BalanceError('DeepSeek 余额接口返回了无法识别的数据', 'balance_invalid_response', 502);
  }
  const balances = payload.balance_infos.filter(x => x && typeof x === 'object').map(x => ({
    currency: String(x.currency || '').trim().toUpperCase().slice(0, 12),
    totalBalance: amountText(x.total_balance),
    grantedBalance: amountText(x.granted_balance),
    toppedUpBalance: amountText(x.topped_up_balance)
  }));
  return { isAvailable: payload.is_available === true, balances, fetchedAt: new Date().toISOString() };
}

function errorDetail(resText, data) {
  const raw = data && data.error && data.error.message ? data.error.message : (resText || '');
  const clean = String(raw).replace(/\s+/g, ' ').trim();
  return clean.length > 260 ? clean.slice(0, 260) + '…' : clean;
}

export async function queryDeepSeekBalance({ provider, apiKey, fetchImpl = fetch, timeoutMs = 15000 }) {
  if (!supportsBalanceQuery(provider)) throw new BalanceError('余额查询目前仅支持 DeepSeek 接口。', 'balance_unsupported', 400);
  if (!apiKey) throw new BalanceError('请先保存 DeepSeek API Key，再查询余额。', 'missing_key', 400);
  const endpoint = deepSeekBalanceEndpoint(provider.baseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();
  let res;
  try {
    res = await fetchImpl(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + apiKey },
      signal: controller.signal
    });
  } catch (err) {
    if (controller.signal.aborted) throw new BalanceError('余额查询超时，请检查网络或代理后重试。', 'balance_timeout', 504);
    throw new BalanceError('无法连接余额接口：' + (err?.message || err), 'balance_network', 502);
  } finally { clearTimeout(timer); }
  let resText = ''; try { resText = await res.text(); } catch {}
  let data = null; try { data = JSON.parse(resText); } catch {}
  if (!res.ok) {
    const detail = errorDetail(resText, data);
    let hint = '';
    if (res.status === 401) hint = 'API Key 无效或已过期，请检查或重新保存。';
    else if (res.status === 403) hint = '当前 API Key 没有查询余额的权限。';
    else if (res.status === 404) hint = '余额接口地址不可用，请检查供应商的接口地址。';
    else if (res.status === 429) hint = '请求过于频繁，请稍后重试。';
    const msg = hint || ('DeepSeek 余额接口返回 ' + res.status + (detail ? '：' + detail : ''));
    throw new BalanceError(msg + (hint && detail ? '（' + detail + '）' : ''), 'balance_http_' + res.status, 502);
  }
  if (data && data.error) {
    const detail = errorDetail(resText, data);
    throw new BalanceError('DeepSeek 余额接口返回错误：' + (detail || '未知错误'), 'balance_api_error', 502);
  }
  return normalizeDeepSeekBalance(data);
}
