// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test'; import assert from 'node:assert/strict';
import { normalizeBrowserAddress, BROWSER_SEARCH_URL } from '../browser-address.mjs';

test('browser address: explicit http(s) URLs stay on their site and normalize via URL', () => {
  assert.equal(normalizeBrowserAddress('  https://example.com/a?b=1#c  '), 'https://example.com/a?b=1#c');
  assert.equal(normalizeBrowserAddress('http://example.com'), 'http://example.com/');
});
test('browser address: bare hosts default https, loopback defaults http', () => {
  assert.equal(normalizeBrowserAddress('example.com'), 'https://example.com/');
  assert.equal(normalizeBrowserAddress('www.google.com/search?q=test'), 'https://www.google.com/search?q=test');
  assert.equal(normalizeBrowserAddress('localhost:3000'), 'http://localhost:3000/');
  assert.equal(normalizeBrowserAddress('127.0.0.1:8123/path?q=1'), 'http://127.0.0.1:8123/path?q=1');
});
test('browser address: words and numeric fragments become encoded Bing search URLs', () => {
  assert.equal(normalizeBrowserAddress('火箭发动机 原理'), BROWSER_SEARCH_URL + encodeURIComponent('火箭发动机 原理'));
  assert.equal(normalizeBrowserAddress('3.14'), BROWSER_SEARCH_URL + '3.14');
  assert.ok(normalizeBrowserAddress('openai').startsWith(BROWSER_SEARCH_URL));
});
test('browser address: rejects javascript/file/data/mailto/ftp schemes, empty input and credentials or overlong URLs', () => {
  for (const bad of ['', '   ', 'javascript:alert(1)', 'file:///C:/Windows/win.ini', 'data:text/html,<h1>x</h1>', 'mailto:a@example.com', 'ftp://example.com/a']) {
    assert.throws(() => normalizeBrowserAddress(bad), /请输入|只支持/);
  }
  assert.throws(() => normalizeBrowserAddress('https://'), /有效的网址/);
  assert.throws(() => normalizeBrowserAddress('https://user:pass@example.com/'), /用户名或密码/);
  assert.throws(() => normalizeBrowserAddress('https://example.com/' + 'a'.repeat(4097)), /过长/);
});
