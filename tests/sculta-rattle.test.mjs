// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, makeTempDir, ROOT } from './helpers.mjs';

const GEOMETRY_TOOLS = ['sculta_box','sculta_frustum','sculta_cylinder','sculta_cone','sculta_pipe','sculta_sphere','sculta_torus','sculta_revolve','sculta_compose','sculta_parametric','sculta_section','sculta_inspect','sculta_repair','sculta_simplify','sculta_render','sculta_assemble','sculta_gear','sculta_fastener','sculta_flange','sculta_coupling','sculta_spring','sculta_bearing','sculta_planetary'];

test('Sculta-Rattle 插件：加载 24 个工具与独立技能库（无需联网）', async () => {
  const t = await startTestServer();
  try {
    const boot = (await t.call('/api/bootstrap')).data;
    const p = boot.plugins.find(x => x.id === 'sculta-rattle');
    assert.ok(p); assert.equal(p.enabled, true);
    const sc = boot.tools.filter(x => x.pluginId === 'sculta-rattle');
    assert.equal(sc.length, 24);
    for (const name of [...GEOMETRY_TOOLS, 'sculta_guide']) assert.ok(t.runtime.agent.getTool(name), name);
    assert.equal(sc.find(x => x.name === 'sculta_inspect').risk, 'read');
    assert.equal(sc.find(x => x.name === 'sculta_guide').risk, 'read');
    assert.equal(sc.find(x => x.name === 'sculta_box').risk, 'write');
    for (const x of sc) assert.ok(x.description.includes('Sculta-Rattle'), x.name);
    assert.equal(boot.tools.length, 194);
    const lib = boot.skillLibraryCatalog.find(x => x.id === 'sculta-rattle');
    assert.ok(lib); assert.equal(lib.skillCount, 1);
    const skill = boot.skills.find(x => x.name === 'sculta-rattle-3d-modeling');
    assert.ok(skill); assert.equal(skill.library, 'sculta-rattle');
    const md = t.runtime.pluginManager.getSkillContent('sculta-rattle-3d-modeling');
    assert.match(md, /Rust 兼容构建/); assert.match(md, /solid_check_passed/);
    const guide = await t.runtime.agent.getTool('sculta_guide').handler({}, { appRoot: ROOT });
    assert.match(guide, /solid_check_passed/); assert.match(guide, /sculta_inspect/);
  } finally { await t.close(); }
});

test('Sculta-Rattle 真实 worker：盒体 → 体检 → 截面 → 渲染；齿轮减面守住体积差保护；路径不可越界', async () => {
  const t = await startTestServer(); const ws = makeTempDir('aeropilot-sculta-ws-');
  const ctx = { appRoot: ROOT, workspacePath: ws, plugins: t.runtime.pluginManager };
  const call = (name, args) => t.runtime.agent.getTool(name).handler(args, ctx);
  try {
    const box = await call('sculta_box', { width: 40, depth: 24, height: 12, format: 'obj' });
    assert.equal(box.ok, true); assert.match(box.result.path, /^reports\/sculta\/box-[a-z0-9_]+\.obj$/);
    assert.equal(box.result.filename, box.result.path.split('/').pop()); assert.ok(fs.existsSync(path.join(ws, ...box.result.path.split('/'))));
    const ins = await call('sculta_inspect', { filename: box.result.filename });
    assert.equal(ins.ok, true); assert.equal(ins.result.solid_check_passed, true);
    assert.equal(ins.result.boundary_edges, 0); assert.equal(ins.result.nonmanifold_edges, 0); assert.equal(ins.result.volume, 11520);
    const sec = await call('sculta_section', { filename: box.result.filename, axis: 'z', offset: 0, format: 'svg' });
    assert.equal(sec.ok, true); assert.ok(Math.abs(sec.result.area - 960) < 1e-6); assert.ok(Math.abs(sec.result.perimeter - 128) < 1e-6);
    assert.match(sec.result.path, /\.svg$/); assert.ok(fs.existsSync(path.join(ws, ...sec.result.path.split('/'))));
    const render = await call('sculta_render', { filename: box.result.filename, view_size: 128, inspect: true });
    assert.equal(render.ok, true); assert.equal(render.kind, 'content'); assert.equal(render.imageBlocks, 1);
    assert.match(render.messages[0], /^reports\/sculta\/views-[a-z0-9_]+\.png$/); assert.ok(fs.existsSync(path.join(ws, ...render.messages[0].split('/'))));
    assert.equal(render.messages[1].solid_check_passed, true);
    const gear = await call('sculta_gear', { teeth: 24, module: 2, width: 8, bore: 8, format: 'obj' });
    assert.equal(gear.ok, true); assert.equal(gear.result.triangles, 3264);
    await assert.rejects(() => call('sculta_simplify', { filename: gear.result.filename, target_triangles: 8 }), /closed and consistently oriented|Volume change .* exceeds/);
    const simplified = await call('sculta_simplify', { filename: gear.result.filename, target_triangles: 3000 });
    assert.equal(simplified.ok, true); assert.equal(simplified.result.triangles, 3000); assert.ok(simplified.result.relative_volume_change < 0.02);
    await assert.rejects(() => call('sculta_box', { width: 1, depth: 1, height: 1, outputDir: '../escape' }), /outputDir/);
    await assert.rejects(() => call('sculta_box', { width: 1, depth: 1, height: 1, outputDir: 'C:/Windows' }), /outputDir/);
  } finally { await t.close(); fs.rmSync(ws, { recursive: true, force: true }); }
});

test('Sculta-Rattle 组合建模：布尔组合、参数化与两件装配检查', async () => {
  const t = await startTestServer(); const ws = makeTempDir('aeropilot-sculta-shape-');
  const ctx = { appRoot: ROOT, workspacePath: ws, plugins: t.runtime.pluginManager };
  const call = (name, args) => t.runtime.agent.getTool(name).handler(args, ctx);
  try {
    const composed = await call('sculta_compose', { steps: [{ op: 'base', shape: 'box', dimensions: [20, 20, 10] }, { op: 'union', shape: 'cylinder', dimensions: [4, 20], translate: [6, 0, 0] }, { op: 'difference', shape: 'hole', dimensions: [2, 12], translate: [0, 0, 10] }] });
    assert.equal(composed.ok, true); assert.equal(composed.result.volume.toFixed(2), '4414.02');
    const design = { steps: [{ op: 'base', shape: 'box', dimensions: [10, 20, 30] }], bindings: [{ step: 0, field: 'dimensions', index: 0, parameter: 'length', factor: 1, offset: 0 }], values: { length: 25 } };
    const para = await call('sculta_parametric', { design, changes: { length: 36 } });
    assert.equal(para.ok, true); assert.match(JSON.stringify(para), /36/);
    const one = await call('sculta_box', { width: 10, depth: 10, height: 10 });
    const asm = await call('sculta_assemble', { parts: [{ name: 'a', filename: one.result.filename, placement: 'center' }, { name: 'b', filename: one.result.filename, placement: '+z', mate_to: 'a' }] });
    assert.equal(asm.ok, true); assert.equal(asm.kind, 'content'); assert.equal(asm.imageBlocks, 1);
    assert.match(JSON.stringify(asm), /"overlap_volume":0/); assert.match(JSON.stringify(asm), /"interferences":0/);
  } finally { await t.close(); fs.rmSync(ws, { recursive: true, force: true }); }
});
