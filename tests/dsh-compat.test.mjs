// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { startTestServer, makeTempDir } from './helpers.mjs';

const FIXTURE = path.join(import.meta.dirname, 'fixtures', 'dsh-host-echo');
// Dots is optional (distributed separately); the Axiom-only checkout has one fewer plugin.
const BASE_PLUGINS = 23 + (fs.existsSync(path.join(import.meta.dirname, '..', 'plugins', 'axiom-dots', 'plugin.json')) ? 1 : 0);
const assertBase = (b) => { assert.equal(b.plugins.length, BASE_PLUGINS); assert.equal(b.tools.length, 184); };

function variant(temp, name, mutate) {
  const dir = path.join(temp, name); fs.cpSync(FIXTURE, dir, { recursive: true });
  mutate(dir); return dir;
}

test('DSH Host-only 兼容层：目录/tgz 导入、参数 DSL 转换、工具可调用、可移除，并拒绝 client 与外部服务依赖', async () => {
  const t = await startTestServer();
  const temp = makeTempDir('aeropilot-dsh-fixture-');
  try {
    const dshDirsBefore = fs.readdirSync(path.join(t.sandbox.appRoot, 'plugins')).filter(x => x.startsWith('dsh-')).sort();
    const before = await t.call('/api/bootstrap');
    assert.equal(before.status, 200); assertBase(before.data);

    const install = await t.call('/api/dsh/install', { method: 'POST', body: { sourcePath: FIXTURE } });
    assert.equal(install.status, 201, install.text); assert.equal(install.data.ok, true);
    assert.equal(install.data.pluginId, 'dsh-aero-dsh-echo');
    assert.ok(install.data.warnings.length >= 2);
    const added = install.data.tools.find(x => x.name === 'dsh_echo_probe');
    assert.ok(added, '导入的 DSH 工具应出现在可用工具中');
    assert.equal(added.pluginId, install.data.pluginId); assert.equal(added.risk, 'write');
    assert.deepEqual(added.parameters.required, ['text']);
    assert.equal(added.parameters.properties.text.type, 'string'); assert.equal(added.parameters.properties.text.required, undefined);
    assert.deepEqual(added.parameters.properties.repeat, { type: 'integer', description: '重复次数（1-3）', minimum: 1, maximum: 3 });
    const bootAfter = await t.call('/api/bootstrap');
    const p = bootAfter.data.plugins.find(x => x.id === install.data.pluginId);
    assert.ok(p); assert.equal(p.managedBy, 'dsh-compat'); assert.equal(p.enabled, true);
    assert.equal(p.dshCompat.packageName, '@local/aero-dsh-echo');
    assert.equal(bootAfter.data.skills.length, 62); assert.equal(bootAfter.data.tools.length, 185);
    const tool = t.runtime.agent.getTool('dsh_echo_probe'); assert.ok(tool);
    const value = await tool.handler({ text: 'Aero', repeat: 2 }, { appRoot: t.sandbox.appRoot, workspacePath: t.sandbox.tmp, plugins: t.runtime.pluginManager });
    assert.deepEqual(value, { echo: 'Aero | Aero', via: 'dsh-host-fixture' });

    // Installing a second bundle that registers a conflicting tool name must fail cleanly and roll back.
    const dup = await t.call('/api/dsh/install', { method: 'POST', body: { sourcePath: FIXTURE } });
    assert.equal(dup.status, 400, dup.text); assert.equal(dup.data.code, 'dsh_compat_load_failed');
    assert.match(dup.data.error, /工具名与其他插件冲突/);
    let afterDup = await t.call('/api/bootstrap'); assert.equal(afterDup.data.plugins.length, BASE_PLUGINS + 1); assert.equal(afterDup.data.tools.length, 185);
    assert.equal(fs.existsSync(path.join(t.sandbox.appRoot, 'plugins', 'dsh-aero-dsh-echo-2')), false, '失败导入的目录应被清理');

    const removed = await t.call('/api/dsh/remove', { method: 'POST', body: { pluginId: 'dsh-aero-dsh-echo' } });
    assert.equal(removed.status, 200, removed.text);
    const b2 = await t.call('/api/bootstrap'); assertBase(b2.data);
    assert.equal(fs.existsSync(path.join(t.sandbox.appRoot, 'plugins', 'dsh-aero-dsh-echo')), false);

    // .tgz source path uses the system tar.exe and installs through the same adapter.
    const tgz = path.join(temp, 'aero-dsh-echo.tgz');
    const tf = spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-czf', tgz, '-C', FIXTURE, '.'], { encoding: 'utf8' });
    assert.equal(tf.status, 0, tf.stderr);
    const installTgz = await t.call('/api/dsh/install', { method: 'POST', body: { sourcePath: tgz } });
    assert.equal(installTgz.status, 201, installTgz.text); assert.equal(installTgz.data.pluginId, 'dsh-aero-dsh-echo');
    assert.equal(installTgz.data.tools.length, 185); assert.equal(installTgz.data.tools.filter(x => x.name === 'dsh_echo_probe').length, 1);
    const remove2 = await t.call('/api/dsh/remove', { method: 'POST', body: { pluginId: 'dsh-aero-dsh-echo' } });
    assert.equal(remove2.status, 200); assertBase((await t.call('/api/bootstrap')).data);

    // Reject a bundle with a DSH client half (cannot run in Axiom).
    const clientDir = variant(temp, 'client-variant', dir => {
      const f = path.join(dir, 'package.json'); const pkg = JSON.parse(fs.readFileSync(f, 'utf8')); pkg.dsh.client = './client.js'; fs.writeFileSync(f, JSON.stringify(pkg));
    });
    const clientRes = await t.call('/api/dsh/install', { method: 'POST', body: { sourcePath: clientDir } });
    assert.equal(clientRes.status, 400); assert.equal(clientRes.data.code, 'dsh_compat_unsupported'); assert.match(clientRes.data.error, /client/);
    assertBase((await t.call('/api/bootstrap')).data);

    const agentsDir = variant(temp, 'agents-variant', dir => {
      const f = path.join(dir, 'host.js'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace("export const inject = ['tools'];", "export const inject = ['tools', 'agents'];"));
    });
    const agentsRes = await t.call('/api/dsh/install', { method: 'POST', body: { sourcePath: agentsDir } });
    assert.equal(agentsRes.status, 400, agentsRes.text); assert.equal(agentsRes.data.code, 'dsh_compat_load_failed');
    assert.match(agentsRes.data.error, /agents/);
    assertBase((await t.call('/api/bootstrap')).data);

    const plainDir = variant(temp, 'plain-variant', dir => {
      const f = path.join(dir, 'package.json'); const pkg = JSON.parse(fs.readFileSync(f, 'utf8')); delete pkg.dsh; fs.writeFileSync(f, JSON.stringify(pkg));
    });
    const plainRes = await t.call('/api/dsh/install', { method: 'POST', body: { sourcePath: plainDir } });
    assert.equal(plainRes.status, 400); assert.match(plainRes.data.error, /dsh\.bundle/);
    const forbid = await t.call('/api/dsh/remove', { method: 'POST', body: { pluginId: 'physics-suite' } });
    assert.equal(forbid.status, 400); assert.equal(forbid.data.code, 'forbidden');
    assert.ok(fs.existsSync(path.join(t.sandbox.appRoot, 'plugins', 'physics-suite')));
    const leftovers = fs.readdirSync(path.join(t.sandbox.appRoot, 'plugins')).filter(x => x.startsWith('dsh-'));
    assert.deepEqual(leftovers.sort(), dshDirsBefore);
  } finally { await t.close(); fs.rmSync(temp, { recursive: true, force: true }); }
});
