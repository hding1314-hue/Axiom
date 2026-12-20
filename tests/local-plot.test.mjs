// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, makeTempDir, ROOT } from './helpers.mjs';

function pngDims(file) {
  const b = fs.readFileSync(file); assert.equal(b.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

test('本地绘图插件（显式沙箱）：matplotlib 生成中文折线/散点/柱状/等值线 PNG，限制在工作区内', async () => {
  const t = await startTestServer(); const ws = makeTempDir('aeropilot-plot-ws-');
  try {
    const boot = await t.call('/api/bootstrap');
    assert.ok(boot.data.plugins.some(p => p.id === 'local-plot' && p.enabled));
    assert.ok(boot.data.tools.some(p => p.name === 'plot_line' && p.pluginId === 'local-plot' && p.risk === 'write'));
    const ctx = { appRoot: ROOT, workspacePath: ws, plugins: t.runtime.pluginManager };
    const plot = t.runtime.agent.getTool('plot_line'); assert.ok(plot);
    const r = await plot.handler({ title: '比冲与总速度增量', xLabel: '比冲 / s', yLabel: 'Δv / m·s⁻¹', width: 1000, height: 600,
      series: [{ name: '一级', x: [200, 235, 280], y: [3800, 4400, 5200] }, { name: '二级', x: [200, 235, 280], y: [4500, 5100, 6000] }] }, ctx);
    assert.equal(r.ok, true); assert.equal(r.kind, 'line'); assert.equal(r.path, r.path.replace(/\\/g, '/'));
    assert.match(r.path, /^reports\/plots\/line-/);
    const f = path.join(ws, ...r.path.split('/')); assert.ok(fs.existsSync(f));
    const d = pngDims(f); assert.equal(d.w, 1000); assert.equal(d.h, 600); assert.equal(r.widthPx, 1000);
    assert.equal(r.bytes, fs.statSync(f).size);

    const scatter = await t.runtime.agent.getTool('plot_scatter').handler({ title: '残差', series: [{ name: '试验', x: [1, 2, 3, 4], y: [0.1, -0.2, 0.05, 0.3], size: [20, 50, 80, 110] }], outputPath: 'analysis/residual.png', theme: 'dark' }, ctx);
    assert.equal(scatter.path, 'analysis/residual.png'); assert.equal(pngDims(path.join(ws, 'analysis', 'residual.png')).w, 1400);

    const bar = await t.runtime.agent.getTool('plot_bar').handler({ title: '质量预算', categories: ['结构', '推进剂', '航电'], series: [{ name: '干重', values: [6, 0, 1.2] }, { name: '湿重', values: [6, 38, 1.2] }], yLabel: 'kg', horizontal: true, outputPath: 'analysis/mass.png' }, ctx);
    assert.equal(bar.kind, 'bar'); assert.ok(fs.statSync(path.join(ws, 'analysis', 'mass.png')).size > 10000);

    const contour = await t.runtime.agent.getTool('plot_contour').handler({ title: '喷流马赫数', x: [0.1, 0.2, 0.3, 0.4], y: [0, 1, 2, 3], z: [[1, 1.2, 1.5, 1.9], [1.1, 1.5, 2.1, 2.8], [1.2, 1.9, 2.8, 3.7], [1.3, 2.2, 3.2, 4.1]], xLabel: '轴向距离 / m', yLabel: '径向距离 / m', colorbarLabel: '马赫数', outputPath: 'analysis/contour.png' }, ctx);
    assert.equal(contour.kind, 'contour'); assert.ok(fs.statSync(path.join(ws, 'analysis', 'contour.png')).size > 10000);

    await assert.rejects(() => plot.handler({ series: [{ name: 'a', x: [1], y: [2] }], outputPath: '../escape.png' }, ctx), /越出工作区|相对路径/);
    await assert.rejects(() => plot.handler({ series: [{ name: 'a', x: [1], y: [2] }], outputPath: 'C:\\temp\\escape.png' }, ctx), /相对路径/);
    await assert.rejects(() => plot.handler({ series: [{ name: 'a', x: [1, 2], y: [2] }] }, ctx), /长度/);
    assert.equal(fs.existsSync(path.join(ws, 'escape.png')), false);
    // Only files from inside this temp workspace were created.
  } finally { await t.close(); fs.rmSync(ws, { recursive: true, force: true }); }
});
