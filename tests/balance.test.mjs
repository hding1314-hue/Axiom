// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startTestServer } from './helpers.mjs';
import { BalanceError, supportsBalanceQuery, deepSeekBalanceEndpoint, normalizeDeepSeekBalance, queryDeepSeekBalance } from '../server/balance.mjs';

const provider = { id: 'deepseek', name: 'DeepSeek', kind: 'openai-compatible', apiDialect: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash' };
const payload = { is_available: true, balance_infos: [
  { currency: 'cny', total_balance: '12.34', granted_balance: '2.00', topped_up_balance: '10.34' },
  { currency: 'USD', total_balance: '0.50', granted_balance: '0', topped_up_balance: '0.50' }
] };

test('DeepSeek 余额地址：根路径 /user/balance、字段归一化与支持范围', () => {
  assert.equal(deepSeekBalanceEndpoint('https://api.deepseek.com/v1'), 'https://api.deepseek.com/user/balance');
  assert.equal(deepSeekBalanceEndpoint('https://api.deepseek.com/v1/'), 'https://api.deepseek.com/user/balance');
  assert.equal(deepSeekBalanceEndpoint('https://api.deepseek.com/'), 'https://api.deepseek.com/user/balance');
  assert.equal(deepSeekBalanceEndpoint('https://api.deepseek.com/v1/chat/completions/?x=1#h'), 'https://api.deepseek.com/user/balance');
  assert.throws(() => deepSeekBalanceEndpoint('ftp://api.deepseek.com/v1'), e => e instanceof BalanceError && e.code === 'balance_config');
  const n = normalizeDeepSeekBalance(payload);
  assert.equal(n.isAvailable, true);
  assert.equal(n.balances.length, 2);
  assert.deepEqual(n.balances[0], { currency: 'CNY', totalBalance: '12.34', grantedBalance: '2.00', toppedUpBalance: '10.34' });
  assert.equal(n.balances[1].currency, 'USD');
  assert.ok(!Number.isNaN(Date.parse(n.fetchedAt)));
  assert.throws(() => normalizeDeepSeekBalance({}), e => e instanceof BalanceError && e.code === 'balance_invalid_response');
  assert.equal(supportsBalanceQuery(provider), true);
  assert.equal(supportsBalanceQuery({ kind: 'mock', id: 'mock' }), false);
  assert.equal(supportsBalanceQuery({ kind: 'openai-compatible', id: 'o', baseUrl: 'https://api.openai.com/v1' }), false);
});

test('queryDeepSeekBalance：用 Bearer 访问余额接口，401/超时转为不泄漏 Key 的 BalanceError', async () => {
  let seen = null;
  const okFetch = async (url, init) => { seen = { url, init }; return { ok: true, status: 200, text: async () => JSON.stringify(payload) }; };
  const out = await queryDeepSeekBalance({ provider, apiKey: 'sk-unit-secret', fetchImpl: okFetch, timeoutMs: 1000 });
  assert.equal(seen.url, 'https://api.deepseek.com/user/balance');
  assert.equal(seen.init.method, 'GET');
  assert.equal(seen.init.headers.Authorization, 'Bearer sk-unit-secret');
  assert.equal(seen.init.headers.Accept, 'application/json');
  assert.ok(seen.init.signal);
  assert.equal(out.balances[0].totalBalance, '12.34');
  const denied = async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ error: { message: 'Authentication Fails' } }) });
  await assert.rejects(() => queryDeepSeekBalance({ provider, apiKey: 'sk-unit-secret', fetchImpl: denied, timeoutMs: 1000 }), e => {
    assert.ok(e instanceof BalanceError); assert.equal(e.code, 'balance_http_401'); assert.equal(e.httpStatus, 502);
    assert.match(e.message, /API Key 无效或已过期/); assert.equal(e.message.includes('sk-unit-secret'), false); return true;
  });
  const hanging = (url, init) => new Promise((resolve, reject) => { init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }); });
  await assert.rejects(() => queryDeepSeekBalance({ provider, apiKey: 'sk-unit-secret', fetchImpl: hanging, timeoutMs: 25 }), e => e instanceof BalanceError && e.code === 'balance_timeout' && e.httpStatus === 504 && !e.message.includes('sk-unit-secret'));
});

test('余额 API：无 Key/演示模型拒绝，用已存 Key 经本机假上游查询且响应脱敏', async () => {
  let mode = 'ok'; let hits = 0; let lastAuth = ''; let lastUrl = '';
  const fake = http.createServer((req, res) => {
    hits++; lastAuth = String(req.headers.authorization || ''); lastUrl = req.url || '';
    res.setHeader('content-type', 'application/json');
    if (req.method === 'GET' && req.url === '/user/balance' && lastAuth === 'Bearer sk-balance-integration') {
      if (mode === '401') { res.statusCode = 401; res.end(JSON.stringify({ error: { message: 'Authentication Fails' } })); return; }
      if (mode === 'empty') { res.end(JSON.stringify({ is_available: false, balance_infos: [] })); return; }
      res.end(JSON.stringify(payload)); return;
    }
    res.statusCode = 404; res.end(JSON.stringify({ error: { message: 'unexpected path or auth' } }));
  });
  await new Promise(resolve => fake.listen(0, '127.0.0.1', resolve));
  const s = await startTestServer();
  try {
    let r = await s.call('/api/providers/deepseek/balance');
    assert.equal(r.status, 400); assert.equal(r.data.code, 'missing_key');
    r = await s.call('/api/providers/mock/balance');
    assert.equal(r.status, 400); assert.equal(r.data.code, 'balance_unsupported');
    r = await s.call('/api/providers/does-not-exist/balance');
    assert.equal(r.status, 404);
    r = await s.call('/api/providers/deepseek/key', { method: 'PUT', body: { value: 'sk-balance-integration' } });
    assert.equal(r.status, 200);
    r = await s.call('/api/providers/deepseek', { method: 'PATCH', body: { baseUrl: 'http://127.0.0.1:' + fake.address().port + '/v1' } });
    assert.equal(r.status, 200);
    r = await s.call('/api/providers/deepseek/balance');
    assert.equal(r.status, 200); assert.equal(r.data.isAvailable, true); assert.equal(r.data.balances[0].currency, 'CNY');
    assert.equal(lastUrl, '/user/balance'); assert.equal(lastAuth, 'Bearer sk-balance-integration'); assert.equal(hits, 1);
    assert.equal(r.text.includes('sk-balance-integration'), false); assert.equal(JSON.stringify(r.data).includes('sk-balance-integration'), false);
    mode = '401'; r = await s.call('/api/providers/deepseek/balance');
    assert.equal(r.status, 502); assert.equal(r.data.code, 'balance_http_401'); assert.match(r.data.error, /API Key 无效或已过期/);
    assert.equal(r.text.includes('sk-balance-integration'), false);
    mode = 'empty'; r = await s.call('/api/providers/deepseek/balance');
    assert.equal(r.status, 200); assert.equal(r.data.isAvailable, false); assert.deepEqual(r.data.balances, []);
    assert.equal(hits, 3);
  } finally {
    await s.close();
    await new Promise(resolve => fake.close(resolve));
  }
});
