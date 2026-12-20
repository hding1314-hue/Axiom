// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.mjs';

const EXPANDED = ['aero-compressible', 'structural-mechanics', 'mechanical-control', 'flight-control', 'telemetry-systems', 'rf-telecom', 'rocket-attitude-control'];

test('domain skills 0.4.17: Axiom engineering playbooks cover all 70 extended tools and can be selected separately', async () => {
  const t = await startTestServer();
  try {
    const boot = (await t.call('/api/bootstrap')).data;
    assert.equal(boot.skills.length, 62);
    assert.equal(boot.skillLibraryCatalog.length, 16);
    const lib = boot.skillLibraryCatalog.find(x => x.id === 'aero-engineering-playbooks');
    assert.ok(lib); assert.equal(lib.title, 'Axiom 航天工程计算与设计'); assert.equal(lib.skillCount, 7);
    assert.deepEqual(lib.skills.map(s => s.name).sort(), ['compressible-aerodynamics-heat', 'flight-control-actuator-sizing', 'mechanical-drive-dynamics', 'rf-link-antenna-engineering', 'rocket-attitude-tvc-rcs', 'structural-strength-stability', 'telemetry-data-integrity']);
    const expandedTools = boot.tools.filter(tool => EXPANDED.includes(tool.pluginId)).map(tool => tool.name);
    assert.equal(expandedTools.length, 70);
    const corpus = lib.skills.map(s => t.runtime.pluginManager.getSkillContent(s.name)).join('\n');
    for (const name of expandedTools) assert.ok(corpus.includes(name), 'missing tool reference: ' + name);
    for (const s of lib.skills) { const content = t.runtime.pluginManager.getSkillContent(s.name); assert.ok(content.length > 500, s.name); assert.ok(!content.includes('AeroPilot'), s.name + ' still has old brand'); }
    assert.match(corpus, /待.*验证|试验|HIL|风洞|CFD/);
    const pick = await t.call('/api/settings', { method: 'PATCH', body: { skillLibraries: { selected: ['aero-engineering-playbooks'] } } });
    assert.equal(pick.status, 200);
    const b2 = (await t.call('/api/bootstrap')).data;
    const lib2 = b2.skillLibraryCatalog.find(x => x.id === 'aero-engineering-playbooks');
    assert.equal(lib2.skillCount, 7);
    assert.equal(t.runtime.pluginManager.listSkills().length, 62);
    assert.equal(b2.skills.filter(s => s.library === 'aero-engineering-playbooks').length, 7);
  } finally { await t.close(); }
});
