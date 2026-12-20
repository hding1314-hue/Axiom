// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, makeTempDir, ROOT } from './helpers.mjs';

const READ_TOOLS = ['rf_engine_probe', 'rf_sparam_analyze', 'rf_smith_eval', 'rf_matching', 'rf_microstrip_calc', 'rf_sim_guide'];
const WRITE_TOOLS = ['rf_sparam_simulate', 'rf_circuit_ac'];
const ALL_TOOLS = [...READ_TOOLS, ...WRITE_TOOLS];

function near(actual, expected, tol = 1e-8, label = 'value') {
  assert.equal(typeof actual, 'number', label + ' 不是数字');
  assert.ok(Number.isFinite(actual), label + ' 非有限值');
  assert.ok(Math.abs(actual - expected) <= tol, label + ': ' + actual + ' 不等于 ' + expected + ' (tol ' + tol + ')');
}

test('RF 电路仿真插件：注册 8 个工具、读写风险与独立技能', async () => {
  const t = await startTestServer();
  try {
    const boot = (await t.call('/api/bootstrap')).data;
    const p = boot.plugins.find(x => x.id === 'rf-circuit-sim');
    assert.ok(p, 'rf-circuit-sim 插件应已加载');
    assert.equal(p.enabled, true);
    const tools = boot.tools.filter(x => x.pluginId === 'rf-circuit-sim');
    assert.equal(tools.length, 8);
    assert.deepEqual(tools.map(x => x.name).sort(), [...ALL_TOOLS].sort());
    for (const name of ALL_TOOLS) assert.ok(t.runtime.agent.getTool(name), name);
    for (const name of READ_TOOLS) assert.equal(tools.find(x => x.name === name).risk, 'read', name);
    for (const name of WRITE_TOOLS) assert.equal(tools.find(x => x.name === name).risk, 'write', name);
    for (const tool of tools) {
      assert.equal(tool.category, 'RF 电路仿真');
      assert.ok(tool.description && tool.description.length > 10, tool.name);
    }
    const lib = boot.skillLibraryCatalog.find(x => x.id === 'rf-circuit-sim');
    assert.ok(lib, 'RF 插件应有独立技能库');
    assert.equal(lib.skillCount, 1);
    const skill = boot.skills.find(x => x.name === 'rf-circuit-simulation');
    assert.ok(skill, '应加载 rf-circuit-simulation 技能');
    assert.equal(skill.library, 'rf-circuit-sim');
    const md = t.runtime.pluginManager.getSkillContent('rf-circuit-simulation');
    assert.match(md, /ngspice-47/);
    assert.match(md, /rf_sparam_simulate/);
    assert.match(md, /谐波平衡/);
    const guide = await t.runtime.agent.getTool('rf_sim_guide').handler({}, { appRoot: ROOT });
    assert.match(guide, /1 pF/);
    assert.match(guide, /rf_engine_probe/);
    const probe = await t.runtime.agent.getTool('rf_engine_probe').handler({}, { appRoot: ROOT });
    assert.equal(probe.ready, true);
  } finally {
    await t.close();
  }
});

test('RF 真实数值：引擎探针、1 pF S 参数、TLINE、RC AC 与噪声', async () => {
  const t = await startTestServer();
  const ws = makeTempDir('aeropilot-rf-ws-');
  const ctx = { appRoot: ROOT, workspacePath: ws, plugins: t.runtime.pluginManager };
  const call = (name, args) => t.runtime.agent.getTool(name).handler(args, ctx);
  try {
    const probe = await call('rf_engine_probe', {});
    assert.equal(probe.ready, true);
    assert.equal(probe.smokeTest.passed, true);
    assert.ok(probe.smokeTest.maxAbsErrorVsClosedForm < 1e-8);
    assert.match(probe.engine.ngspice.versionLine, /ngspice-47/);
    assert.equal(probe.engine.packages['scikit-rf'], '2.3.0');
    assert.equal(probe.capabilities.twoPortSParameter, true);
    assert.equal(probe.capabilities.harmonicBalance, false);

    const sim = await call('rf_sparam_simulate', {
      elements: [{ type: 'C', nodes: ['in', 'out'], capacitanceF: 1e-12 }],
      sweep: { scale: 'lin', points: 1, startHz: 1e9, stopHz: 1e9 }
    });
    assert.equal(sim.ok, true);
    near(sim.series.s11.real[0], 0.7169568003248977, 1e-9, 'S11 real');
    near(sim.series.s11.imag[0], -0.4504772433683887, 1e-9, 'S11 imag');
    near(sim.series.s21.real[0], 0.2830431996751023, 1e-9, 'S21 real');
    near(sim.series.s21.imag[0], 0.4504772433683888, 1e-9, 'S21 imag');
    near(sim.series.s21.magnitude[0], 0.5320180445, 1e-7, '|S21|');
    near(sim.summary.insertionLossDb.min.value, 5.481472749042984, 1e-7, 'insertion loss');
    near(sim.summary.inputVswr.min.value, 12.049124784376703, 1e-7, 'input VSWR');
    assert.equal(sim.summary.passivity.passiveAtAllPoints, true);
    assert.equal(sim.summary.reciprocity.isReciprocal, true);
    assert.ok(sim.summary.reciprocity.maxAbsS21MinusS12 < 1e-9);
    assert.equal(sim.outputDir, 'reports/rf-sim');
    assert.ok(sim.files.netlist.startsWith('reports/rf-sim/run-'));
    assert.ok(sim.files.netlist.endsWith('/circuit.cir'));
    assert.ok(fs.existsSync(path.join(ws, ...sim.files.report.split('/'))));
    const simReport = JSON.parse(fs.readFileSync(path.join(ws, ...sim.files.report.split('/')), 'utf8'));
    assert.match(simReport.netlistText, /\.sp lin 1 1000000000 1000000000/);
    const capLine = simReport.netlistText.split(/\r?\n/).find(l => l.startsWith('C1 in out '));
    assert.ok(capLine, 'netlist 应含自动生成的 C1 行');
    near(Number(capLine.trim().split(/\s+/).pop()), 1e-12, 1e-27, 'netlist C1 value');

    const tl = await call('rf_sparam_simulate', {
      elements: [{ type: 'TLINE', nodes: ['in', '0', 'out', '0'], z0Ohm: 50, delaySec: 2.5e-10 }],
      sweep: { scale: 'lin', points: 1, startHz: 1e9, stopHz: 1e9 },
      outputDir: 'reports/rf-tline'
    });
    near(tl.series.s21.real[0], 0, 1e-8, 'quarter-wave S21 real');
    near(tl.series.s21.imag[0], -1, 1e-8, 'quarter-wave S21 imag');
    near(tl.series.s11.magnitude[0], 0, 1e-8, 'quarter-wave S11 magnitude');
    assert.ok(tl.files.report.startsWith('reports/rf-tline/run-'));

    const ac = await call('rf_circuit_ac', {
      elements: [
        { type: 'R', nodes: ['in', 'out'], resistanceOhm: 50 },
        { type: 'C', nodes: ['out', '0'], capacitanceF: 1e-12 }
      ],
      sweep: { scale: 'lin', points: 1, startHz: 1e9, stopHz: 1e9 }
    });
    assert.equal(ac.ok, true);
    near(ac.series.output.real[0], 0.9101698376462755, 1e-9, 'AC real');
    near(ac.series.output.imag[0], -0.2859382875468554, 1e-9, 'AC imag');
    near(ac.series.output.magnitudeDb[0], -0.40877560788352035, 1e-9, 'AC dB');
    near(ac.series.output.phaseDeg[0], -17.440594490511874, 1e-8, 'AC phase');
    near(ac.series.inputImpedanceOhm.real[0], 50, 1e-8, 'Zin real');
    near(ac.series.inputImpedanceOhm.imag[0], -159.15494309189535, 1e-7, 'Zin imag');
    assert.ok(ac.files.netlist.startsWith('reports/rf-sim/run-'));

    const noise = await call('rf_sparam_simulate', {
      elements: [{ type: 'R', nodes: ['in', 'out'], resistanceOhm: 50 }],
      sweep: { scale: 'lin', points: 1, startHz: 1e9, stopHz: 1e9 }, noise: true
    });
    assert.ok(noise.noise);
    near(noise.noise.series.noiseFigureDb[0], 3.010299956639812, 1e-8, 'NF');
    near(noise.noise.series.minimumNoiseFigureDb[0], 0, 1e-8, 'NFmin');
    near(noise.noise.series.equivalentNoiseResistanceOhm[0], 50, 1e-7, 'Rn');
    near(noise.series.s11.real[0], 1 / 3, 1e-8, 'S11');
    near(noise.series.s21.real[0], 2 / 3, 1e-8, 'S21');
  } finally {
    await t.close();
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('RF S 参数读取：Touchstone、内联、史密斯换算、L 匹配与微带线', async () => {
  const t = await startTestServer();
  const ws = makeTempDir('aeropilot-rf-ws-');
  const ctx = { appRoot: ROOT, workspacePath: ws, plugins: t.runtime.pluginManager };
  const call = (name, args) => t.runtime.agent.getTool(name).handler(args, ctx);
  try {
    fs.mkdirSync(path.join(ws, 'data'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'data', 'amp.s2p'), '! Axiom test\n# GHz S MA R 50\n1.0 0.5 -10 0.5 20 0.5 30 0.5 40\n2.0 0.6 -20 0.6 30 0.6 40 0.6 50\n');
    const an = await call('rf_sparam_analyze', { touchstonePath: 'data/amp.s2p' });
    assert.equal(an.input.kind, 'touchstone');
    assert.equal(an.input.portCount, 2);
    assert.equal(an.input.pointCount, 2);
    assert.deepEqual(an.input.referenceImpedanceOhmByPort, [[50, 0], [50, 0]]);
    assert.deepEqual(an.series.frequencyHz, [1e9, 2e9]);
    near(an.series.s21.magnitude[1], 0.6, 1e-8, 'Touchstone |S21|');
    near(an.series.s21.phaseDeg[0], 20, 1e-8, 'Touchstone S21 phase');
    assert.equal(an.summary.pointCount, 2);
    assert.equal(an.summary.stability.stablePointCount, 1);
    near(an.summary.stability.minRollettK.value, 0.47311288936605667, 1e-8, 'min K');
    assert.equal(an.summary.reciprocity.isReciprocal, false);
    near(an.summary.reciprocity.maxAbsS21MinusS12, 0.10458689129718987, 1e-8, 'reciprocity diff');

    const one = await call('rf_sparam_analyze', { frequenciesHz: [1e9], s11: [[0.5, 0]] });
    assert.equal(one.input.portCount, 1);
    near(one.summary.inputReturnLossDb.min.value, 6.020599913279624, 1e-8, 'return loss');
    near(one.series.inputVswr[0], 3, 1e-8, 'VSWR');
    assert.equal(one.summary.passivity.passiveAtAllPoints, true);

    const sm = await call('rf_smith_eval', { impedanceOhm: [100, 0], z0Ohm: 50 });
    near(sm.reflectionCoefficient.real, 1 / 3, 1e-12, 'Gamma real');
    near(sm.reflectionCoefficient.imag, 0, 1e-12, 'Gamma imag');
    near(sm.vswr, 2, 1e-12, 'VSWR');
    near(sm.returnLossDb, 9.542425094393248, 1e-12, 'return loss');
    near(sm.mismatchLossDb, 0.5115252244738131, 1e-12, 'mismatch loss');
    assert.equal(sm.passive, true);
    assert.equal(sm.impedanceType, 'resistive');
    const sm2 = await call('rf_smith_eval', { reflectionCoefficient: [0.5, 0] });
    near(sm2.impedanceOhm.real, 150, 1e-8, 'Z from Gamma');
    near(sm2.impedanceOhm.imag, 0, 1e-8, 'Z imag from Gamma');

    const mt = await call('rf_matching', { frequencyHz: 1e9, loadResistanceOhm: 100, sourceResistanceOhm: 50 });
    assert.equal(mt.orientation, 'load_higher_than_source');
    near(mt.seriesInductanceH, 7.957747154594767e-9, 1e-16, 'series L');
    near(mt.shuntCapacitanceF, 1.5915494309189534e-12, 1e-20, 'shunt C');
    near(mt.verification.inputImpedanceOhm.real, 50, 1e-8, 'Zin real');
    near(mt.verification.inputImpedanceOhm.imag, 0, 1e-8, 'Zin imag');
    assert.ok(mt.verification.absoluteErrorOhm < 1e-8);
    const mt25 = await call('rf_matching', { frequencyHz: 1e9, loadResistanceOhm: 25, sourceResistanceOhm: 50 });
    assert.equal(mt25.orientation, 'load_lower_than_source');
    near(mt25.seriesInductanceH, 3.9788735772973836e-9, 1e-16, 'series L low load');
    near(mt25.shuntCapacitanceF, 3.1830988618379067e-12, 1e-20, 'shunt C low load');
    near(mt25.verification.inputImpedanceOhm.real, 50, 1e-8, 'Zin low-load real');
    assert.equal(mt25.placement.shuntSide, 'source');

    const ms = await call('rf_microstrip_calc', { frequencyHz: 1e9, widthM: 0.003, substrateHeightM: 0.0016, substrateEr: 4.4, substrateLossTangent: 0.02 });
    near(ms.z0RealOhm, 50.13888260157989, 1e-6, 'microstrip Z0 real');
    near(ms.z0ImagOhm, 0.4486751106903813, 1e-6, 'microstrip Z0 imag');
    near(ms.microstrip.effectivePermittivity.real, 3.316389798036064, 1e-8, 'effective Er');
    near(ms.microstrip.attenuation.totalDbPerM, 3.3521849002359527, 1e-7, 'total attenuation');
    assert.ok(ms.microstrip.wavelengthGuidedM > 0);
    assert.equal(ms.synthesis, null);
    const mst = await call('rf_microstrip_calc', { frequencyHz: 1e9, targetZ0Ohm: 50, substrateHeightM: 0.0016, substrateEr: 4.4, substrateLossTangent: 0.02 });
    assert.equal(mst.input.widthSource, 'synthesized');
    near(mst.input.widthM, 0.003014107148058906, 1e-8, 'synthesized width');
    near(mst.z0RealOhm, 50, 1e-6, 'synthesized Z0');
  } finally {
    await t.close();
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test('RF 安全边界：输出目录越界、SPICE 注入、非法扫频与 Touchstone 路径拒绝', async () => {
  const t = await startTestServer();
  const ws = makeTempDir('aeropilot-rf-ws-');
  const ctx = { appRoot: ROOT, workspacePath: ws, plugins: t.runtime.pluginManager };
  const call = (name, args) => t.runtime.agent.getTool(name).handler(args, ctx);
  const base = { elements: [{ type: 'C', nodes: ['in', 'out'], capacitanceF: 1e-12 }], sweep: { scale: 'lin', points: 1, startHz: 1e9, stopHz: 1e9 } };
  try {
    await assert.rejects(() => call('rf_sparam_simulate', { ...base, outputDir: '../escape' }), /outputDir/);
    await assert.rejects(() => call('rf_sparam_simulate', { ...base, outputDir: 'C:/Windows' }), /outputDir/);
    await assert.rejects(() => call('rf_circuit_ac', { ...base, outputDir: '/tmp' }), /outputDir/);
    await assert.rejects(() => call('rf_sparam_simulate', { ...base, elements: [{ type: 'C', nodes: ['in V1 0 AC 1', 'out'], capacitanceF: 1e-12 }] }), /节点名/);
    await assert.rejects(() => call('rf_sparam_simulate', { ...base, elements: [{ type: 'X', nodes: ['in', 'out'] }] }), /只支持 R/);
    await assert.rejects(() => call('rf_sparam_simulate', { ...base, elements: [{ type: 'TLINE', nodes: ['in', '0', 'out'], z0Ohm: 50, delaySec: 1e-9 }] }), /TLINE/);
    await assert.rejects(() => call('rf_sparam_simulate', { ...base, sweep: { ...base.sweep, points: 2 } }), /单点扫频/);
    await assert.rejects(() => call('rf_sparam_simulate', { ...base, sweep: { scale: 'dec', points: 1000, startHz: 1, stopHz: 1e6 } }), /扫频点过多/);
    await assert.rejects(() => call('rf_circuit_ac', { ...base, outputNode: 'missing' }), /outputNode/);
    await assert.rejects(() => call('rf_microstrip_calc', { frequencyHz: 1e9, widthM: 0.003, targetZ0Ohm: 50, substrateHeightM: 0.0016, substrateEr: 4.4 }), /只能提供一项/);
    await assert.rejects(() => call('rf_smith_eval', {}), /只能提供/);
    await assert.rejects(() => call('rf_sparam_analyze', { touchstonePath: '../outside.s2p' }), /不能包含空段|相对路径/);
    await assert.rejects(() => call('rf_sparam_analyze', { touchstonePath: 'C:/Windows/win.ini' }), /相对路径/);
    await assert.rejects(() => call('rf_sparam_analyze', { touchstonePath: 'data/x.s2p', frequenciesHz: [1e9], s11: [[0, 0]] }), /二选一/);

    const links = [];
    try {
      const outside = makeTempDir('aeropilot-rf-outside-'); links.push(outside);
      const link = path.join(ws, 'escape-link');
      fs.symlinkSync(outside, link, 'junction');
      await assert.rejects(() => call('rf_sparam_simulate', { ...base, outputDir: 'escape-link/new' }), /符号链接|越出工作区|outputDir/);
      assert.equal(fs.existsSync(path.join(outside, 'new')), false);
    } catch (err) {
      if (err && (err.code === 'EPERM' || err.code === 'EACCES' || err.code === 'ENOTSUP')) {
        // 某些 Windows 配置不允许创建 junction；上面的越界字符串用例仍是硬性门槛。
      } else throw err;
    } finally {
      for (const d of links) fs.rmSync(d, { recursive: true, force: true });
    }
    // resolveOutputDir 会在校验失败前创建基础输出目录；不得生成任何 run-* 报告。
    const rfOut = path.join(ws, 'reports', 'rf-sim');
    if (fs.existsSync(rfOut)) assert.deepEqual(fs.readdirSync(rfOut).filter(n => n.startsWith('run-')), []);
    assert.deepEqual(fs.readdirSync(ws).filter(n => !['reports', 'escape-link'].includes(n)), []);
  } finally {
    await t.close();
    fs.rmSync(ws, { recursive: true, force: true });
  }
});
