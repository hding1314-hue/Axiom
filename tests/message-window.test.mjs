// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'web', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'web', 'styles.css'), 'utf8');

// Load just the window resolver so the boundary arithmetic stays testable without a browser.
function loadWindow(initial = { sessionId: null, start: null, end: null, tail: true, total: 0 }) {
  const from = APP.indexOf('const MESSAGE_WINDOW_SIZE = 120;');
  const to = APP.indexOf('function messageIndexForTurn', from);
  assert.ok(from > 0 && to > from, 'messageWindowFor must stay in the marked block');
  const state = { activeSessionId: null, messageWindow: initial };
  const fn = vm.runInNewContext(APP.slice(from, to) + '\n;messageWindowFor;', { state });
  return { fn, state };
}
function list(n, lastUser = -1) {
  const out = Array.from({ length: n }, (_, i) => ({ id: 'm' + i, role: 'assistant', content: 'r' + i }));
  if (lastUser >= 0) out[lastUser] = { id: 'u' + lastUser, role: 'user', content: 'q' + lastUser };
  return out;
}
const plain = (value) => JSON.parse(JSON.stringify(value));

test('message window starts with a bounded tail that includes the latest user prompt', () => {
  const s = list(5365, 5235); const { fn } = loadWindow();
  const mw = plain(fn({ id: 's1', messages: s }));
  assert.deepEqual(mw, { sessionId: 's1', start: 5235, end: 5365, tail: true, total: 5365 });
  assert.equal(mw.end - mw.start, 130, 'window is 120 tail messages plus the recent user turn start');
  assert.equal(plain(fn({ id: 's1', messages: s })).start, 5235, 'idempotent while messages do not change');
});

test('a window that already contains the latest user keeps the normal 120-message tail', () => {
  const s = list(500, 455); const { fn } = loadWindow();
  const mw = plain(fn({ id: 's2', messages: s }));
  assert.equal(mw.start, 380); assert.equal(mw.end, 500); assert.equal(mw.end - mw.start, 120);
});

test('a bounded history window is stable across re-renders and can grow forward', () => {
  const s = list(750, 598); const { fn, state } = loadWindow();
  state.messageWindow = { sessionId: 's3', start: 0, end: 120, tail: false, total: 750 };
  let mw = plain(fn({ id: 's3', messages: s }));
  assert.deepEqual(mw, { sessionId: 's3', start: 0, end: 120, tail: false, total: 750 });
  assert.equal(plain(fn({ id: 's3', messages: s })).end, 120, 'ordinary re-render must not reset to the tail');
  state.messageWindow.end = 240; // what load-later-messages does after preserving scrollTop
  mw = plain(fn({ id: 's3', messages: s }));
  assert.equal(mw.start, 0); assert.equal(mw.end, 240); assert.equal(mw.tail, false);
});

test('new messages while browsing an old window switch back to the live tail', () => {
  const s = list(750, 598); const { fn, state } = loadWindow();
  state.messageWindow = { sessionId: 's4', start: 0, end: 120, tail: false, total: 750 };
  s.push({ id: 'new-u', role: 'user', content: 'new prompt' });
  const mw = plain(fn({ id: 's4', messages: s }));
  assert.equal(mw.tail, true); assert.equal(mw.end, 751); assert.equal(mw.total, 751);
  assert.ok(751 - mw.start <= 120, 'the fresh tail stays bounded');
  assert.ok(mw.start <= 750 && mw.end > 750, 'the new user message is inside the live window');
});

test('an empty loading placeholder must not poison the later real message list', () => {
  const { fn, state } = loadWindow();
  let mw = plain(fn({ id: 's5', messages: [] }));
  assert.equal(mw.start, null); assert.equal(mw.end, 0); assert.equal(mw.tail, true);
  mw = plain(fn({ id: 's5', messages: list(500, 455) }));
  assert.equal(mw.start, 380); assert.equal(mw.end, 500);
});

test('window controls and async turn navigation stay wired in the browser bundle', () => {
  for (const marker of ['id="load-earlier-messages" data-action="load-earlier-messages"', 'id="load-later-messages" data-action="load-later-messages"', 'id="show-latest-messages" data-action="show-latest-messages"']) assert.ok(APP.includes(marker), marker);
  assert.ok(APP.includes('for (let i = winStart; i < winEnd; i++)'));
  assert.ok(APP.includes('const winStart = mk.winStart; const winEnd = mk.winEnd;'));
  assert.ok(APP.includes('if (raw < mw.start || raw >= mw.end)'));
  assert.ok(APP.includes('raw - 24'));
  for (const cls of ['.msg-window-gate', '.msg-earlier-btn', '.msg-window-meta']) assert.ok(CSS.includes(cls), cls);
  assert.ok(APP.includes('msg-window-later-gate'), 'later-message gate marker is present');
  assert.ok(!/^\s*export\s*\{[^}]*messageWindowFor/m.test(APP), 'temporary debug export must not ship');
  for (const match of APP.matchAll(/messageWindow\s*=\s*\{([^}\n]+)\}/g)) assert.match(match[1], /\btail\s*:/, 'every reset must carry the full window state');
});

test('load-earlier anchors the first visible raw message and opts out of content-visibility while measuring', () => {
  assert.equal(APP.split("data-message-index=\"' + i + '\"").length - 1, 2, 'user + assistant articles carry raw message index');
  assert.ok(APP.includes("sc0.querySelectorAll('.msg')"));
  assert.ok(APP.includes("sc1.querySelector('.msg[data-message-index="));
  assert.ok(APP.includes("sc1.scrollTop = Math.max(0, anchor1.getBoundingClientRect().top - sr1.top + sc1.scrollTop - anchorInset)"));
  assert.ok(APP.includes("inner1.classList.add('cv-off')") && APP.includes("inner1.classList.remove('cv-off')"));
  assert.ok(APP.includes("inner1.isConnected"));
});
