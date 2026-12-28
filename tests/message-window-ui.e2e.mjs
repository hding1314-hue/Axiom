// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Optional browser E2E for the long-conversation message window (not part of npm test).
// Usage: node tests/message-window-ui.e2e.mjs [screenshot-output-dir]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { startTestServer, ROOT } from './helpers.mjs';

const OUT = path.resolve(process.argv[2] || path.join(ROOT, '.runtime', 'message-window-check'));
const EDGE = process.env.MSEDGE_PATH || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/microsoft-edge', '/usr/bin/google-chrome',
].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let passed = 0; const failed = [];
function check(ok, name) { if (ok) { passed++; console.log('PASS ' + name); } else { failed.push(name); console.log('FAIL ' + name); } }

let srv, edge, ws;
let errs = [];
try {
  if (!EDGE) { console.log('SKIP: Microsoft Edge/Chromium not installed at the expected path; set MSEDGE_PATH'); process.exit(0); }
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  srv = await startTestServer();
  const wsRow = srv.runtime.workspaceStore.list()[0];
  const big = srv.runtime.sessionStore.create({ title: '窗口化 E2E · 超长合成会话', workspaceId: wsRow.id, providerId: 'mock' });
  const small = srv.runtime.sessionStore.create({ title: '窗口化 E2E · 短会话', workspaceId: wsRow.id, providerId: 'mock' });
  const messages = []; const t0 = Date.now() - 600000;
  for (let i = 0; i < 300; i++) {
    messages.push({ id: 'u' + i, role: 'user', content: i === 0 ? '第 1 轮：早期唯一标记 WINDOW_EARLY_UNIQUE_TOKEN_42。' : '第 ' + (i + 1) + ' 轮：请说明这个合成测试场景。', createdAt: new Date(t0 + messages.length * 1000).toISOString() });
    messages.push({ id: 'a' + i, role: 'assistant', content: '第 ' + (i + 1) + ' 轮合成答复。', providerId: 'mock', model: 'axiom-demo', createdAt: new Date(t0 + messages.length * 1000).toISOString(), usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120, calls: 1 } });
  }
  for (let i = 0; i < 150; i++) messages.push({ id: 'tail' + i, role: 'assistant', content: '尾段合成记录 ' + i, providerId: 'mock', model: 'axiom-demo', createdAt: new Date(t0 + messages.length * 1000).toISOString() });
  big.messages = messages; srv.runtime.sessionStore.save(big);
  small.messages = Array.from({ length: 8 }, (_, i) => ({ id: 'small' + i, role: i % 2 ? 'assistant' : 'user', content: '短会话消息 ' + i, createdAt: new Date(t0 + i * 1000).toISOString() })); srv.runtime.sessionStore.save(small);
  const probe = net.createServer(); await new Promise((r) => probe.listen(0, '127.0.0.1', r)); const dbg = probe.address().port; await new Promise((r) => probe.close(r));
  const profile = path.join(OUT, 'browser-profile');
  edge = spawn(EDGE, ['--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check','--window-size=1440,1000','--remote-debugging-port=' + dbg,'--remote-allow-origins=*','--user-data-dir=' + profile,'about:blank'], { stdio: 'ignore', windowsHide: true });
  async function until(fn, timeout = 20000, label = '') { const end = Date.now() + timeout; let last; while (Date.now() < end) { try { if (await fn()) return true; } catch (e) { last = e; } await sleep(80); } throw new Error('timeout ' + label + (last ? ': ' + last.message : '')); }
  await until(async () => { const r = await fetch('http://127.0.0.1:' + dbg + '/json/list'); return r.ok && (await r.json()).some((t) => t.type === 'page'); }, 20000, 'debug port');
  const pages = await (await fetch('http://127.0.0.1:' + dbg + '/json/list')).json(); ws = new WebSocket(pages.find((t) => t.type === 'page').webSocketDebuggerUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0; const pending = new Map();
  ws.onmessage = (event) => { const m = JSON.parse(String(event.data)); if (m.id) { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } } else if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errs.push(m.params.entry.text); };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const snap = async (name) => { const s = await cdp('Page.captureScreenshot', { format: 'png' }); const f = path.join(OUT, name); fs.writeFileSync(f, Buffer.from(s.data, 'base64')); console.log('SHOT', name, fs.statSync(f).size); };
  await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable'); await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'try{localStorage.setItem("aeropilot.activeSession",' + JSON.stringify(big.id) + ')}catch(e){}; window.__mwPerf={readyAt:null}; new MutationObserver(function(){if(window.__mwPerf.readyAt==null && document.querySelector("#chat-scroll .msg"))window.__mwPerf.readyAt=Math.round(performance.now());}).observe(document,{childList:true,subtree:true});' });
  const t0nav = Date.now(); await cdp('Page.navigate', { url: srv.base + '/#/chat' });
  await until(() => ev('document.querySelectorAll("#chat-scroll .msg").length > 0'), 30000, 'initial window'); await sleep(1000);
  const initial = JSON.parse(await ev('JSON.stringify({msgs:document.querySelectorAll(".msg").length,users:document.querySelectorAll(".msg.user").length,marks:document.querySelectorAll(".turn-rail-mark").length,dom:document.getElementsByTagName("*").length,gate:document.querySelector("#load-earlier-messages")?.textContent||null,meta:document.querySelector(".msg-window-gate .msg-window-meta")?.textContent||null,gateLater:!!document.querySelector("#load-later-messages"),active:document.querySelector(".turn-rail-mark[aria-current=true]")?.getAttribute("data-turn-index"),title:document.querySelector(".topbar-title")?.textContent,wall:Date.now()-' + t0nav + ',readyAt:window.__mwPerf.readyAt,scrollTop:document.querySelector("#chat-scroll").scrollTop,scrollHeight:document.querySelector("#chat-scroll").scrollHeight})'));
  console.log('INITIAL', JSON.stringify(initial));
  check(initial.msgs === 152 && initial.users === 1 && initial.marks === 300, 'initial tail: 152 raw messages incl. latest user (300 turns exist in rail)');
  check(initial.gate && initial.gate.includes('还有 598 条') && initial.gateLater === false, 'initial top gate offers 598 earlier messages and no later gate');
  check(initial.active === '299', 'initial active rail mark is the last turn');
  check(initial.dom < 10000, 'initial DOM stays small: ' + initial.dom);
  await snap('message-window-tail.png');
  await ev('document.querySelector("#chat-scroll").scrollTop=0'); await sleep(250); await snap('message-window-gate.png');

  await ev('(()=>{const sc=document.querySelector("#chat-scroll"); const sr=sc.getBoundingClientRect(); const first=Array.from(sc.querySelectorAll(".msg")).find(m=>m.getBoundingClientRect().bottom>sr.top+2); window.__mwBefore={index:Number(first.getAttribute("data-message-index")),top:Math.round(first.getBoundingClientRect().top-sr.top),text:first.innerText.slice(0,80)}; const t=performance.now(); document.querySelector("#load-earlier-messages").click(); window.__mwLoadMs=Math.round(performance.now()-t);})()'); await sleep(250);
  const grew = JSON.parse(await ev('JSON.stringify((()=>{const sc=document.querySelector("#chat-scroll"); const sr=sc.getBoundingClientRect(); const a=sc.querySelector(\'.msg[data-message-index="\'+window.__mwBefore.index+\'"]\'); return {msgs:document.querySelectorAll(".msg").length,top:Math.round(sc.scrollTop),h:Math.round(sc.scrollHeight),gate:document.querySelector("#load-earlier-messages")?.textContent||null,before:window.__mwBefore,after:a?{index:Number(a.getAttribute("data-message-index")),top:Math.round(a.getBoundingClientRect().top-sr.top),text:a.innerText.slice(0,80)}:null,ms:window.__mwLoadMs};})())')); console.log('LOAD_EARLIER', JSON.stringify(grew));
  check(grew.msgs === 272 && grew.gate.includes('还有 478 条') && grew.after && grew.after.index === grew.before.index && Math.abs(grew.after.top - grew.before.top) <= 1 && grew.after.text === grew.before.text, 'load-earlier adds 120 messages, keeps the first visible raw message at its viewport offset, updates gate to 478');
  await sleep(850);
  const settled = JSON.parse(await ev('JSON.stringify((()=>{const sc=document.querySelector("#chat-scroll"); const sr=sc.getBoundingClientRect(); const a=sc.querySelector(\'.msg[data-message-index="\'+window.__mwBefore.index+\'"]\'); return {msgs:document.querySelectorAll(".msg").length,cvOff:!!sc.querySelector(".chat-inner.cv-off"),after:a?{index:Number(a.getAttribute("data-message-index")),top:Math.round(a.getBoundingClientRect().top-sr.top),text:a.innerText.slice(0,80)}:null,st:Math.round(sc.scrollTop),h:Math.round(sc.scrollHeight)};})())')); console.log('LOAD_EARLIER_SETTLED', JSON.stringify(settled));
  check(settled.msgs === 272 && settled.cvOff === false && settled.after && settled.after.index === grew.before.index && Math.abs(settled.after.top - grew.before.top) <= 1, 'load-earlier anchor stays put after content-visibility resumes (no late layout drift)');

  const jumpMs = await ev('(()=>{const t=performance.now(); document.querySelector(\'.turn-rail-mark[data-turn-index="0"]\').click(); return Math.round(performance.now()-t);})()'); console.log('JUMP0_MS', jumpMs);
  await until(() => ev('document.querySelector(".turn-rail-mark[aria-current=true]")?.getAttribute("data-turn-index")==="0" && !!document.querySelector("#load-later-messages")'), 15000, 'jump to first turn'); await sleep(100);
  const old = JSON.parse(await ev('JSON.stringify({msgs:document.querySelectorAll(".msg").length,users:document.querySelectorAll(".msg.user").length,dom:document.getElementsByTagName("*").length,gateTop:!!document.querySelector("#load-earlier-messages"),gateLater:document.querySelector("#load-later-messages")?.textContent||null,active:document.querySelector(".turn-rail-mark[aria-current=true]")?.getAttribute("data-turn-index"),scrollTop:document.querySelector("#chat-scroll").scrollTop,anchorTop:document.querySelector(\'.msg.user[data-turn-index="0"]\').getBoundingClientRect().top,scTop:document.querySelector("#chat-scroll").getBoundingClientRect().top,url:location.href})')); console.log('JUMP0', JSON.stringify(old));
  check(jumpMs < 800, 'jump to turn 0 is bounded-fast: ' + jumpMs + 'ms (pre-fix full render measured ~1300ms)');
  check(old.msgs === 120 && old.users === 60 && old.gateTop === false && old.gateLater.includes('还有 630 条'), 'turn 0 opens a bounded 120-message window (no full 750-message render)');
  check(old.active === '0' && Math.abs(old.anchorTop - old.scTop - 16) < 3, 'first turn is active and anchor lands at the normal 16px inset');
  await snap('message-window-bounded.png');

  const laterMs = await ev('(()=>{const t=performance.now(); document.querySelector("#load-later-messages").click(); return Math.round(performance.now()-t);})()'); await sleep(200);
  const later = JSON.parse(await ev('JSON.stringify({msgs:document.querySelectorAll(".msg").length,users:document.querySelectorAll(".msg.user").length,top:document.querySelector("#chat-scroll").scrollTop,gateLater:document.querySelector("#load-later-messages")?.textContent||null,active:document.querySelector(".turn-rail-mark[aria-current=true]")?.getAttribute("data-turn-index")})')); console.log('LOAD_LATER',laterMs,JSON.stringify(later));
  check(later.msgs === 240 && later.gateLater && later.gateLater.includes('还有 510 条'), 'load-later grows bounded window to 240 and leaves 510 later messages');
  await ev('document.querySelector("#show-latest-messages").click()'); await until(() => ev('document.querySelectorAll(".msg").length === 152 && !!document.querySelector("#load-earlier-messages") && !document.querySelector("#load-later-messages")'), 10000, 'show latest'); await sleep(400);
  const latest = JSON.parse(await ev('JSON.stringify({msgs:document.querySelectorAll(".msg").length,users:document.querySelectorAll(".msg.user").length,active:document.querySelector(".turn-rail-mark[aria-current=true]")?.getAttribute("data-turn-index"),gate:document.querySelector("#load-earlier-messages")?.textContent})'));
  check(latest.msgs === 152 && latest.users === 1 && latest.active === '299' && latest.gate.includes('还有 598 条'), 'show-latest returns to same bounded tail (152 messages, latest turn active)');

  await ev('document.querySelector(\'[data-action="select-session"][data-session-id="' + small.id + '"]\').click()'); await until(() => ev('document.querySelectorAll(".msg").length === 8 && document.body.innerText.includes("窗口化 E2E · 短会话")'), 10000, 'small session'); await sleep(250);
  const smallView = JSON.parse(await ev('JSON.stringify({msgs:document.querySelectorAll(".msg").length,gate:!!document.querySelector(".msg-window-gate")})')); check(smallView.msgs === 8 && smallView.gate === false, 'short session does not show a gate');
  await ev('document.querySelector(\'[data-action="select-session"][data-session-id="' + big.id + '"]\').click()'); await until(() => ev('document.querySelectorAll(".msg").length === 152 && !!document.querySelector("#load-earlier-messages")'), 20000, 'switch back to big');
  check(true, 'switching sessions and back reopens the bounded tail, not all 750 messages');

  await ev('document.querySelector(\'[data-action="open-global-search"]\').click()'); await until(() => ev('!!document.querySelector("#global-search-input")'), 5000, 'search dialog');
  await ev('(()=>{const i=document.querySelector("#global-search-input"); i.value="WINDOW_EARLY_UNIQUE_TOKEN_42"; i.dispatchEvent(new Event("input",{bubbles:true})); document.querySelector(\'form[data-form="global-search"]\').requestSubmit();})()');
  await until(() => ev('!!document.querySelector(\'.search-hit[data-action="search-open-session"]\')'), 10000, 'search hit');
  const hits = JSON.parse(await ev('JSON.stringify({n:document.querySelectorAll(\'.search-hit[data-action="search-open-session"]\').length,text:document.querySelector(\'.search-hit[data-action="search-open-session"]\').innerText.slice(0,220)})')); console.log('SEARCH_HITS',JSON.stringify(hits));
  await ev('document.querySelector(\'.search-hit[data-action="search-open-session"]\').click()');
  await until(() => ev('!document.querySelector("#global-search-input") && document.querySelector(".turn-rail-mark[aria-current=true]")?.getAttribute("data-turn-index")==="0" && !!document.querySelector("#load-later-messages")'), 20000, 'search jump old turn'); await sleep(200);
  const sj = JSON.parse(await ev('JSON.stringify({msgs:document.querySelectorAll(".msg").length,users:document.querySelectorAll(".msg.user").length,active:document.querySelector(".turn-rail-mark[aria-current=true]")?.getAttribute("data-turn-index"),gateLater:document.querySelector("#load-later-messages")?.textContent})')); console.log('SEARCH_JUMP',JSON.stringify(sj));
  check(hits.n >= 1 && hits.text.includes('WINDOW_EARLY_UNIQUE_TOKEN_42'), 'global search finds the early user token');
  check(sj.msgs === 120 && sj.active === '0' && sj.gateLater.includes('还有 630 条'), 'search hit opens a bounded window around turn 0 and jumps there');
  await snap('message-window-search-jump.png');

  const sent = await srv.call('/api/sessions/' + big.id + '/messages', { method: 'POST', body: { content: '窗口化 E2E 新消息到达' } }); check(sent.status === 202, 'mock new user message accepted (202)');
  await until(() => ev('Array.from(document.querySelectorAll(".msg.user")).some((x)=>x.textContent.includes("窗口化 E2E 新消息到达")) && !document.querySelector("#load-later-messages")'), 20000, 'new message switches old window to tail'); await sleep(300);
  const fresh = JSON.parse(await ev('JSON.stringify({msgs:document.querySelectorAll(".msg").length,users:document.querySelectorAll(".msg.user").length,gate:document.querySelector("#load-earlier-messages")?.textContent||null,gateLater:!!document.querySelector("#load-later-messages"),sh:document.querySelector("#chat-scroll").scrollHeight,st:document.querySelector("#chat-scroll").scrollTop})')); console.log('NEW_MESSAGE',JSON.stringify(fresh));
  check(fresh.msg !== 750 && fresh.gateLater === false && fresh.gate && Number((fresh.gate.match(/[\d,]+/) || ['0'])[0].replace(/,/g,'')) >= 631 && fresh.sh - fresh.st < 1500, 'new message while in old window switches to the live bounded tail and stays at bottom');
  await snap('message-window-new-tail.png');

  await sleep(700); check(errs.length === 0, 'no browser runtime/console errors: ' + JSON.stringify(errs.slice(0,3)));
} catch (e) { failed.push('E2E threw: ' + (e.stack || e.message)); console.error(e.stack || e); }
finally { try { ws?.close(); } catch {} try { edge?.kill(); } catch {} await sleep(400); try { await srv?.close?.(); } catch (e) { console.error('close:', e.message); } }
console.log('TOTAL_PASS', passed, 'FAIL', failed.length);
if (failed.length) { console.log('FAILURES', JSON.stringify(failed)); process.exitCode = 1; }
process.exit(process.exitCode || 0);
