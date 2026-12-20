// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom-managed billion-context proxy. Runs only on 127.0.0.1 with an isolated state
// directory so it can never touch DeepSeek Harness' own ~/.local billion-context data.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

export class ContextCompressionError extends Error {
  constructor(message, code = 'context_compression_error') { super(message); this.name = 'ContextCompressionError'; this.code = code; }
}

function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
async function freeLoopbackPort() {
  return await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const port = s.address().port; s.close(err => err ? reject(err) : resolve(port)); });
  });
}

export class ContextCompressionManager {
  constructor({ appRoot, dataDir, enabled = false, entryPath = null, startupTimeoutMs = 25000 }) {
    this.appRoot = appRoot; this.dataDir = dataDir;
    this.entryPath = entryPath || path.join(appRoot, 'vendor', 'billion-context', 'dist', 'index.js');
    this.stateDir = path.join(dataDir, 'billion-context');
    this.enabled = enabled === true; this.child = null; this.running = false;
    this.port = null; this.version = null; this.error = null; this.startedAt = null;
    this.startupTimeoutMs = startupTimeoutMs; this.logTail = ''; this._starting = null;
  }

  get endpoint() { return this.running && this.port ? 'http://127.0.0.1:' + this.port + '/bili/' : null; }
  status() {
    return { enabled: this.enabled, running: this.running, port: this.running ? this.port : null, endpoint: this.endpoint,
      pid: this.child?.pid || null, version: this.version, startedAt: this.startedAt, error: this.error };
  }

  proxyUrl(originalUrl) {
    if (!this.running || !this.endpoint) throw new ContextCompressionError('billion-context 本地代理未运行', 'context_compression_unavailable');
    const raw = String(originalUrl || '');
    if (!/^https?:\/\//i.test(raw)) throw new ContextCompressionError('billion-context 代理只转发 http/https 模型地址', 'context_compression_unavailable');
    return this.endpoint + raw;
  }

  _env() {
    const s = this.stateDir;
    return { ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      XDG_CONFIG_HOME: path.join(s, 'xdg-config'), XDG_DATA_HOME: path.join(s, 'xdg-data'),
      XDG_STATE_HOME: path.join(s, 'xdg-state'), XDG_CACHE_HOME: path.join(s, 'xdg-cache'),
      BILI_SESSIONS_DIR: path.join(s, 'sessions'), BILI_AUTO_UPDATE: '0', ACP_AUTO_UPDATE: '0', BILI_ADVISORY_CHECK: '0'
    };
  }
  _keepLog(chunk) { this.logTail = (this.logTail + String(chunk || '')).slice(-12000); }

  async start() {
    if (this.running && this.child) return this.status();
    if (this._starting) return this._starting;
    this._starting = this._start().catch(err => {
      this.error = err?.message || String(err); this.running = false; throw err;
    }).finally(() => { this._starting = null; });
    return this._starting;
  }

  async _start() {
    this.error = null;
    if (!fs.existsSync(this.entryPath)) throw new ContextCompressionError('未找到 billion-context 代理入口：' + this.entryPath, 'context_compression_missing_plugin');
    fs.mkdirSync(path.join(this.stateDir, 'sessions'), { recursive: true });
    const port = await freeLoopbackPort();
    this.logTail = '';
    const child = spawn(process.execPath, [this.entryPath, 'start', '--port', String(port), '--host', '127.0.0.1', '--no-auto-update'], {
      cwd: this.appRoot, env: this._env(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
    });
    this.child = child; this.port = port; this.running = false; this.startedAt = null; this.version = null;
    let spawnError = null;
    child.stdout?.on('data', chunk => this._keepLog(chunk));
    child.stderr?.on('data', chunk => this._keepLog(chunk));
    child.once('error', err => { spawnError = err; if (this.child === child) this.error = 'billion-context 进程错误：' + (err?.message || err); });
    child.once('exit', (code, signal) => {
      if (this.child !== child) return;
      this.child = null; this.running = false; this.port = null; this.startedAt = null;
      if (!this.error) this.error = 'billion-context 代理已退出（退出码 ' + code + (signal ? '，信号 ' + signal : '') + '）';
    });
    const deadline = Date.now() + this.startupTimeoutMs;
    while (Date.now() < deadline) {
      if (spawnError) throw new ContextCompressionError('无法启动 billion-context 代理：' + spawnError.message, 'context_compression_start_failed');
      if (this.child !== child) throw new ContextCompressionError(this.error || 'billion-context 代理启动期间退出', 'context_compression_start_failed');
      try {
        const res = await fetch('http://127.0.0.1:' + port + '/__bili/health', { signal: AbortSignal.timeout(1200) });
        if (res.ok) {
          const info = await res.json().catch(() => ({}));
          if (this.child !== child) throw new ContextCompressionError(this.error || 'billion-context 代理已退出', 'context_compression_start_failed');
          this.running = true; this.startedAt = new Date().toISOString(); this.version = info.version || null; this.error = null;
          return this.status();
        }
      } catch (err) { if (err instanceof ContextCompressionError) throw err; /* health not ready yet */ }
      await delay(180);
    }
    if (this.child === child) { this.child = null; try { child.kill('SIGTERM'); } catch {} }
    this.running = false; this.port = null;
    throw new ContextCompressionError('billion-context 代理在 ' + Math.round(this.startupTimeoutMs / 1000) + ' 秒内未就绪', 'context_compression_start_timeout');
  }

  async stop() {
    const child = this.child;
    this.child = null; this.running = false; this.port = null; this.startedAt = null;
    if (child && child.exitCode === null) { try { child.kill('SIGTERM'); } catch {} }
    if (this._starting) { try { await this._starting; } catch {} }
    if (child && child.exitCode === null) {
      await Promise.race([new Promise(resolve => child.once('exit', resolve)), delay(3000)]);
      if (child.exitCode === null) { try { child.kill('SIGKILL'); } catch {} }
    }
    return this.status();
  }

  async setEnabled(enabled) {
    enabled = enabled === true;
    if (enabled) {
      if (!(this.running && this.child)) await this.start();
      this.enabled = true; return this.status();
    }
    this.enabled = false; await this.stop(); return this.status();
  }

  async startIfEnabled() {
    if (!this.enabled) return this.status();
    try { await this.start(); } catch (err) { console.warn('[Axiom] billion-context 自动启动失败：' + (err?.message || err)); }
    return this.status();
  }
}
