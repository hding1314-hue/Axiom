#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRuntime, createHttpServer, applyProxyFromSettings, APP_VERSION } from './app.mjs';
import { startBackupScheduler } from './selfcheck.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.AEROPILOT_DATA_DIR ? path.resolve(process.env.AEROPILOT_DATA_DIR) : path.join(appRoot, 'data');
const host = '127.0.0.1'; // 固定仅本机回环，不监听局域网地址
const envPort = Number(process.env.AEROPILOT_PORT);
const preferredPort = Number.isInteger(envPort) && envPort >= 0 && envPort < 65536 ? envPort : 18765;

function listenOnce(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (e) => { server.off('listening', onListening); reject(e); };
    const onListening = () => { server.off('error', onError); resolve(); };
    server.once('error', onError); server.once('listening', onListening);
    server.listen(port, host);
  });
}

async function main() {
  fs.mkdirSync(dataDir, { recursive: true });
  const runtime = await createRuntime({ appRoot, dataDir });
  if (applyProxyFromSettings(runtime.settingsStore.get())) console.log('[Axiom] 已在当前进程启用出站代理设置（需重启后才会对 Node 全局生效）');
  const server = createHttpServer(runtime);
  let boundPort = null;
  if (preferredPort === 0) { await listenOnce(server, 0); boundPort = server.address().port; }
  else {
    let lastErr = null;
    for (let i = 0; i < 20; i++) {
      try { await listenOnce(server, preferredPort + i); boundPort = preferredPort + i; break; }
      catch (e) { lastErr = e; if (e.code === 'EADDRINUSE') continue; throw e; }
    }
    if (boundPort === null) throw lastErr || new Error('没有可用端口');
  }
  runtime.port = boundPort;
  const url = 'http://' + host + ':' + boundPort;
  let stopBackupScheduler = null;
  try { stopBackupScheduler = startBackupScheduler(runtime); } catch (e) { console.error('[Axiom] 自动备份调度启动失败：' + (e?.message || e)); }
  try { runtime.supervisorHost?.start?.(); } catch { }
  const runtimeFile = path.join(dataDir, 'runtime.json');
  try { fs.writeFileSync(runtimeFile, JSON.stringify({ pid: process.pid, host, port: boundPort, url, version: APP_VERSION, startedAt: runtime.startedAt }, null, 2)); } catch {}
  server.on('error', (e) => console.error('[Axiom] 服务器错误：', e?.message || e));
  console.log('');
  console.log('  Axiom ' + APP_VERSION + ' · Aerospace Special Edition — 航空航天特化本地 AI 运行平台');
  console.log('  ──────────────────────────────────────────────');
  console.log('  本地地址: ' + url + '   （仅 127.0.0.1，可复制到浏览器）');
  console.log('  数据目录: ' + dataDir);
  console.log('  工作区:   ' + runtime.workspaceStore.list().map(w => w.name + ' → ' + w.path).join(' | '));
  console.log('  插件:     ' + runtime.pluginManager.list().length + ' 个 / 技能 ' + runtime.pluginManager.listSkills().length + ' 个 / 工具 ' + runtime.agent.toolList().length + ' 个');
  console.log('  按 Ctrl+C 可停止服务。');
  console.log('');

  let closing = false;
  const shutdown = (signal) => {
    if (closing) return; closing = true;
    console.log('\n[Axiom] 收到 ' + signal + '，正在停止…');
    try { stopBackupScheduler?.(); } catch {}
    try { runtime.supervisorHost?.stop?.(); } catch {}
    try { void runtime.supervisorHost?.dispose?.(); } catch {}
    try { for (const id of [...runtime.agent.busy]) runtime.agent.cancel(id); } catch {}
    try { void runtime.contextCompression?.stop?.(); } catch {}
    try { if (fs.existsSync(runtimeFile) && JSON.parse(fs.readFileSync(runtimeFile, 'utf8')).pid === process.pid) fs.rmSync(runtimeFile, { force: true }); } catch {}
    server.close(() => process.exit(0));
    try { if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); } catch {}
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch(err => { console.error('[Axiom] 启动失败：' + (err?.stack || err?.message || err)); process.exitCode = 1; });
