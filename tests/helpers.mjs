// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRuntime, createHttpServer } from '../server/app.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..');

export function makeTempDir(prefix = 'aeropilot-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function makeSandbox() {
  const tmp = makeTempDir();
  const appRoot = path.join(tmp, 'app');
  const dataDir = path.join(tmp, 'data');
  fs.mkdirSync(appRoot, { recursive: true });
  for (const name of ['templates', 'plugins', 'web', 'server']) {
    fs.cpSync(path.join(ROOT, name), path.join(appRoot, name), { recursive: true });
  }
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(appRoot, 'package.json'));
  return { tmp, appRoot, dataDir, cleanup() { fs.rmSync(tmp, { recursive: true, force: true }); } };
}

export async function startTestServer() {
  const sandbox = makeSandbox();
  const runtime = await createRuntime({ appRoot: sandbox.appRoot, dataDir: sandbox.dataDir });
  const server = createHttpServer(runtime);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  runtime.port = server.address().port;
  const base = 'http://127.0.0.1:' + runtime.port;
  async function call(p, opts = {}) {
    const init = { method: opts.method || 'GET', headers: { ...(opts.headers || {}) } };
    if (opts.body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    const res = await fetch(base + p, init);
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, text, headers: res.headers };
  }
  let closed = false;
  async function close() {
    if (closed) return; closed = true;
    for (const id of [...runtime.agent.busy]) runtime.agent.cancel(id);
    try { await runtime.supervisorHost?.dispose?.(); } catch {}
    try { await runtime.contextCompression?.stop?.(); } catch {}
    await new Promise(resolve => { server.close(resolve); if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); });
    sandbox.cleanup();
  }
  return { sandbox, runtime, server, base, call, close };
}

export async function waitFor(fn, label = 'condition', timeoutMs = 10000) {
  const start = Date.now(); let last = null;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = e; }
    if (Date.now() - start > timeoutMs) throw new Error('等待超时: ' + label + (last ? '；' + last.message : ''));
    await new Promise(r => setTimeout(r, 40));
  }
}
