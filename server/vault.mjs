// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { uid, nowISO } from './util.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const DPAPI_SCRIPT = path.join(HERE, 'dpapi.ps1');

export class VaultError extends Error {}

export class Vault {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.vaultDir = path.join(dataDir, 'vault');
    this.metaPath = path.join(this.vaultDir, 'vault.json');
    this.knownSecrets = new Set();
    fs.mkdirSync(this.vaultDir, { recursive: true });
    this.meta = this._readMeta();
  }
  _readMeta() {
    try {
      const m = JSON.parse(fs.readFileSync(this.metaPath, 'utf8'));
      if (m && m.version === 1 && m.entries && typeof m.entries === 'object') return m;
    } catch {}
    return { version: 1, scheme: 'windows-dpapi-currentuser', entries: {} };
  }
  _saveMeta() {
    fs.writeFileSync(this.metaPath, JSON.stringify(this.meta, null, 2), 'utf8');
  }
  _dpapi(action, inputBuffer) {
    if (process.platform !== 'win32') throw new VaultError('密钥库使用 Windows DPAPI，当前系统不受支持');
    const r = spawnSync(PS, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', DPAPI_SCRIPT, action], {
      input: inputBuffer.toString('base64'),
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
      maxBuffer: 2 * 1024 * 1024
    });
    if (r.error) throw new VaultError('DPAPI 调用失败: ' + r.error.message);
    if (r.status !== 0) throw new VaultError('DPAPI ' + action + ' 失败: ' + String(r.stderr || r.stdout || '').trim().slice(0, 500));
    const out = String(r.stdout || '').trim();
    if (!out) throw new VaultError('DPAPI 返回空结果');
    return Buffer.from(out, 'base64');
  }
  list() {
    return Object.values(this.meta.entries).map(e => ({ id: e.id, providerId: e.providerId, label: e.label, createdAt: e.createdAt, updatedAt: e.updatedAt, algo: e.algo }));
  }
  setSecret(secret, info = {}) {
    if (typeof secret !== 'string' || secret.trim().length === 0) throw new VaultError('密钥不能为空');
    const cleaned = secret.trim();
    const cipher = this._dpapi('protect', Buffer.from(cleaned, 'utf8'));
    const id = info.id || ('key_' + uid('x').slice(2));
    const blobName = id + '.bin';
    fs.writeFileSync(path.join(this.vaultDir, blobName), cipher, { mode: 0o600 });
    const prev = this.meta.entries[id];
    this.meta.entries[id] = {
      id, providerId: info.providerId || null, label: info.label || '', blob: blobName,
      algo: 'Windows DPAPI CurrentUser + app entropy', createdAt: prev?.createdAt || nowISO(), updatedAt: nowISO()
    };
    this._saveMeta();
    this.knownSecrets.add(cleaned);
    return { id, createdAt: this.meta.entries[id].createdAt, updatedAt: this.meta.entries[id].updatedAt };
  }
  getSecret(id) {
    const e = this.meta.entries[id];
    if (!e) throw new VaultError('找不到密钥记录');
    const blob = fs.readFileSync(path.join(this.vaultDir, e.blob));
    const plain = this._dpapi('unprotect', blob).toString('utf8');
    this.knownSecrets.add(plain);
    return plain;
  }
  deleteSecret(id) {
    const e = this.meta.entries[id];
    if (!e) return false;
    try { fs.rmSync(path.join(this.vaultDir, e.blob), { force: true }); } catch {}
    delete this.meta.entries[id];
    this._saveMeta();
    return true;
  }
  redact(text) {
    let out = String(text ?? '');
    for (const s of this.knownSecrets) {
      if (s && s.length >= 4) out = out.split(s).join('[已脱敏密钥]');
    }
    // 只匹配真正的 sk- 凭据前缀；没有左边界会把 risk-analysis-001 误当 Key 打码。
    return out.replace(/(?<![A-Za-z0-9_-])(sk-[A-Za-z0-9_-]{6})[A-Za-z0-9_-]+/g, '$1…[已脱敏]');
  }
  stats() {
    return { count: Object.keys(this.meta.entries).length, scheme: 'Windows DPAPI (CurrentUser)', path: this.vaultDir, entries: this.list().map(e => ({ id: e.id, providerId: e.providerId, updatedAt: e.updatedAt })) };
  }
}
