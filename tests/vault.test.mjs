// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Vault } from '../server/vault.mjs';
import { makeTempDir } from './helpers.mjs';

test('DPAPI 密钥库：密文落盘、解密往返、脱敏、轮换与删除', () => {
  const dir = makeTempDir();
  try {
    const v = new Vault(dir);
    const secret = 'sk-aeropilot-vault-test-' + crypto.randomBytes(16).toString('hex');
    const info = v.setSecret(secret, { providerId: 'unit-test', label: '单元测试密钥' });
    assert.ok(info.id.startsWith('key_'));
    assert.equal(v.stats().count, 1);
    assert.equal(v.list()[0].providerId, 'unit-test');
    assert.equal(v.list()[0].algo, 'Windows DPAPI CurrentUser + app entropy');
    const blobPath = path.join(dir, 'vault', info.id + '.bin');
    const blob = fs.readFileSync(blobPath);
    assert.ok(blob.length > 100, 'DPAPI 密文不应过短');
    assert.equal(blob.includes(Buffer.from(secret, 'utf8')), false, '密文不应包含明文');
    assert.equal(fs.readFileSync(path.join(dir, 'vault', 'vault.json'), 'utf8').includes(secret), false, '元数据不应包含明文');
    assert.equal(JSON.stringify(v.list()).includes(secret), false);
    assert.equal(JSON.stringify(v.stats()).includes(secret), false);
    assert.equal(v.getSecret(info.id), secret);
    assert.equal(v.redact('Authorization: Bearer ' + secret), 'Authorization: Bearer [已脱敏密钥]');
    const replaced = v.redact('sk-1234567890abcdef');
    assert.equal(replaced.includes('1234567890abcdef'), false);
    assert.ok(replaced.includes('已脱敏'));
    const secret2 = 'sk-aeropilot-vault-rotated-' + crypto.randomBytes(8).toString('hex');
    v.setSecret(secret2, { id: info.id, providerId: 'unit-test', label: '轮换后' });
    assert.equal(v.getSecret(info.id), secret2);
    assert.equal(v.stats().count, 1);
    v.deleteSecret(info.id);
    assert.equal(v.stats().count, 0);
    assert.equal(fs.existsSync(blobPath), false);
    assert.equal(v.deleteSecret(info.id), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('DPAPI 密文载荷被篡改后无法解密', () => {
  const dir = makeTempDir();
  try {
    const v = new Vault(dir);
    const info = v.setSecret('sk-tamper-test-abcdef0123456789', { label: 'tamper' });
    const blobPath = path.join(dir, 'vault', info.id + '.bin');
    const b = fs.readFileSync(blobPath); b[Math.floor(b.length / 2)] ^= 0xff; fs.writeFileSync(blobPath, b);
    assert.throws(() => v.getSecret(info.id));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('DPAPI entropy 兼容旧密文：历史 AeroPilot.Vault.v1 字面量不可随品牌改名', () => {
  const script = fs.readFileSync(path.join(import.meta.dirname, '..', 'server', 'dpapi.ps1'), 'utf8');
  assert.match(script, /GetBytes\('AeroPilot\.Vault\.v1'\)/);
  assert.equal(script.includes("'Axiom.Vault.v1'"), false);
});
