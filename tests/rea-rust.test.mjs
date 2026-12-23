// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startTestServer, ROOT } from './helpers.mjs';
import { createRuntime } from '../server/app.mjs';

const TARGET = 'vendor/sculta-rattle/build/sculta-rattle.exe';
const EXPECTED_PLUGINS = 24 + (fs.existsSync(path.join(import.meta.dirname, '..', 'plugins', 'axiom-dots', 'plugin.json')) ? 1 : 0);
const EXPECTED_SHA = '08ba67d8f0f8188a6d1d7a5650ef7828933c0601fee1e4d4f3d47965d1afac3c';

async function isolateRoot() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiom-rea-test-'));
  const runtime = await createRuntime({ appRoot: ROOT, dataDir });
  return { runtime, dataDir, async close() { try { await runtime.contextCompression?.stop?.(); } catch {} fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 }); } };
}
function rootCtx(runtime, extra = {}) {
  return { appRoot: ROOT, workspacePath: ROOT, plugins: runtime.pluginManager, sandbox: false, ...extra };
}

test(`REA 插件注册：${EXPECTED_PLUGINS}插件/194工具/70技能/17库，REA 三工具只读 + 独立技能`, async () => {
  const t = await startTestServer();
  try {
    const boot = (await t.call('/api/bootstrap')).data;
    assert.equal(boot.plugins.length, EXPECTED_PLUGINS);
    assert.equal(boot.tools.length, 194);
    assert.equal(boot.skills.length, 70);
    assert.equal(boot.skillLibraryCatalog.length, 17);
    const p = boot.plugins.find(x => x.id === 'rea');
    assert.ok(p && p.enabled === true, 'rea 插件应已加载并启用');
    const names = boot.tools.filter(x => x.pluginId === 'rea').map(x => x.name).sort();
    assert.deepEqual(names, ['rea_aegis_audit', 'rea_inspect_artifact', 'rea_status']);
    for (const n of names) { const def = boot.tools.find(x => x.name === n); assert.equal(def.risk, 'read', n); assert.equal(def.category, 'REA 逆向', n); }
    const builtin = boot.tools.find(x => x.name === 'rea_rust_analyze');
    assert.ok(builtin, 'REA-rust 应为 builtin 原生工具');
    assert.equal(builtin.pluginId, 'builtin');
    assert.equal(builtin.risk, 'read');
    assert.equal(builtin.category, '逆向分诊');
    assert.deepEqual(builtin.parameters.required, ['path']);
    assert.deepEqual(builtin.parameters.properties.task.enum, ['triage', 'deep']);
    const lib = boot.skillLibraryCatalog.find(x => x.id === 'rea');
    assert.ok(lib, 'REA 插件应带独立技能库');
    assert.equal(lib.skillCount, 1);
    const skill = boot.skills.find(x => x.name === 'rea-reverse-triage');
    assert.ok(skill); assert.equal(skill.library, 'rea');
    const md = t.runtime.pluginManager.getSkillContent('rea-reverse-triage');
    assert.match(md, /rea_rust_analyze/); assert.match(md, /rea_inspect_artifact/); assert.match(md, /fallbackRequired/);
  } finally { await t.close(); }
});

test('REA-rust 原生快速分诊与回退闭环：PE→native、deep→REA 插件、关闭回退保留 native-unresolved、失败标记 ok=false', async () => {
  const env = await isolateRoot();
  try {
    const tool = env.runtime.agent.getTool('rea_rust_analyze');
    const ctx = rootCtx(env.runtime);
    const tri = await tool.handler({ path: TARGET }, ctx);
    assert.equal(tri.ok, true); assert.equal(tri.engine, 'rea-rust'); assert.equal(tri.resolution, 'native');
    assert.equal(tri.handled, true); assert.equal(tri.fallbackRequired, false); assert.equal(tri.fallback, null);
    assert.equal(tri.native.sha256, EXPECTED_SHA); assert.equal(tri.native.format, 'pe'); assert.equal(tri.native.architecture, 'x86_64');
    assert.ok(tri.native.entropy.bitsPerByte > 0 && tri.native.strings.totalFound > 100);
    const text = path.join(env.dataDir, 'rea-simple.txt');
    fs.writeFileSync(text, 'AXIOM_REA_TEXT_SAMPLE\nflag{SIMPLE_REVERSAL_DEMO}\n', 'utf8');
    const tx = await tool.handler({ path: text }, ctx);
    assert.equal(tx.ok, true); assert.equal(tx.resolution, 'native'); assert.equal(tx.native.format, 'text');
    assert.ok(JSON.stringify(tx.native.strings).includes('SIMPLE_REVERSAL_DEMO'));
    const noFb = await tool.handler({ path: TARGET, task: 'deep', allowReaFallback: false }, ctx);
    assert.equal(noFb.ok, true); assert.equal(noFb.handled, false); assert.equal(noFb.fallbackRequired, true);
    assert.equal(noFb.resolution, 'native-unresolved'); assert.equal(noFb.fallback, null); assert.match(noFb.message, /未调用 REA 本体/);
    const deep = await tool.handler({ path: TARGET, task: 'deep' }, ctx);
    assert.equal(deep.ok, true); assert.equal(deep.resolution, 'rea-fallback'); assert.equal(deep.handled, false);
    assert.equal(deep.fallback.attempted, true); assert.equal(deep.fallback.ok, true); assert.equal(deep.fallback.tool, 'rea_inspect_artifact');
    assert.match(deep.fallback.result.evidenceId, /^ev_/);
    assert.equal(deep.fallback.result.result.operation, 'inspect_artifact');
    assert.ok(deep.fallback.result.result.normalized_result, '回退应返回 REA 的 normalized_result');
    const missingPlugin = await tool.handler({ path: TARGET, task: 'deep' }, { ...ctx, plugins: null });
    assert.equal(missingPlugin.ok, false); assert.equal(missingPlugin.resolution, 'unresolved');
    assert.equal(missingPlugin.fallback.attempted, false); assert.equal(missingPlugin.fallback.ok, false); assert.match(missingPlugin.error, /REA 本体插件未启用/);
    const throwing = { getTool: () => ({ handler: async () => { throw new Error('injected fallback failure'); } }) };
    const failed = await tool.handler({ path: TARGET, task: 'deep' }, { ...ctx, plugins: throwing });
    assert.equal(failed.ok, false); assert.equal(failed.resolution, 'unresolved'); assert.equal(failed.fallback.attempted, true);
    assert.equal(failed.fallback.ok, false); assert.match(failed.error, /REA 本体回退失败：injected fallback failure/);
    await assert.rejects(() => tool.handler({ path: 'definitely-missing-rea-target.bin' }, ctx), /无法访问目标文件|无法访问文件/);
    await assert.rejects(() => tool.handler({ path: '../Windows/win.ini' }, { ...ctx, sandbox: true }), /工作区|越界|路径|sandbox|Sandbox/i);
  } finally { await env.close(); }
});

test('REA 本体插件真实只读调用：rea_status、rea_inspect_artifact、rea_aegis_audit', async () => {
  const env = await isolateRoot();
  try {
    const ctx = rootCtx(env.runtime);
    const status = await env.runtime.agent.getTool('rea_status').handler({}, ctx);
    assert.equal(status.ok, true); assert.equal(status.engine, 'REA'); assert.equal(status.version, '7.2.0');
    assert.equal(status.capabilitiesError, null);
    assert.equal(status.capabilities.providers.length, 6);
    assert.ok(status.capabilities.providers.some(p => p.id === 'native-windows'));
    assert.ok(status.capabilities.candidates.some(c => c.id === 'ghidra' && c.status === 'unavailable'));
    assert.equal(status.aegis.installed, true);
    const direct = await env.runtime.agent.getTool('rea_inspect_artifact').handler({ path: TARGET }, ctx);
    assert.equal(direct.ok, true); assert.equal(direct.engine, 'REA'); assert.equal(direct.operation, 'inspect-artifact');
    assert.match(direct.evidenceId, /^ev_/); assert.ok(direct.result.normalized_result);
    const audit = await env.runtime.agent.getTool('rea_aegis_audit').handler({ path: 'tools/rea-rust/rea-rust.exe' }, ctx);
    assert.equal(audit.ok, true); assert.equal(audit.engine, 'rea-aegis'); assert.equal(audit.version, '0.1.1');
    assert.equal(audit.result.coverage, 'complete'); assert.equal(audit.result.members, 1); assert.equal(audit.result.errors.length, 0);
    await assert.rejects(() => env.runtime.agent.getTool('rea_inspect_artifact').handler({ path: '../Windows/win.ini' }, { ...ctx, sandbox: true }), /工作区|越界|路径|sandbox|Sandbox/i);
  } finally { await env.close(); }
});
