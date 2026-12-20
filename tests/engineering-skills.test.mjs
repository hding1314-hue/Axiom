// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, ROOT } from './helpers.mjs';

const PLUGIN_ID = 'engineering-skills';
const pluginDir = path.join(ROOT, 'plugins', PLUGIN_ID);
const LIBRARIES = {
  'eng-hardware': { title: '电子硬件与板级工程', count: 7 },
  'eng-computation': { title: '工程数学与不确定度', count: 2 },
  'eng-methods': { title: '工程方法与验证', count: 3 },
};
const COMMITS = {
  embedded: '02744ef4682b97ec3d2f55c6d91d744b3563e08a',
  kdense: '157fc7be3a4b6784821be0b58fa19d69b26990e0',
  superpowers: '522986dabe61efd8bee711a6ffe30df679cf6195',
  easyeda: 'add9e801a3351d8d56f85c3bb6a3749bca8f22c3',
};
const SKILLS = {
  'analog-front-end-design': ['eng-hardware', '模拟前端设计', 'embedded'],
  'power-rail-design': ['eng-hardware', '电源轨设计', 'embedded'],
  'signal-integrity-review': ['eng-hardware', '信号完整性审查', 'embedded'],
  'emc-precompliance': ['eng-hardware', 'EMC 预合规规划', 'embedded'],
  'interface-and-bus-debugging': ['eng-hardware', '接口与总线调试', 'embedded'],
  'board-bringup-and-production-test': ['eng-hardware', '板级首件与量产测试', 'embedded'],
  'safety-hazard-analysis': ['eng-hardware', '安全危害分析', 'embedded'],
  'uncertainty-and-units': ['eng-computation', '不确定度与单位', 'kdense'],
  'sympy': ['eng-computation', 'SymPy 符号计算', 'kdense'],
  'systematic-debugging': ['eng-methods', '系统化调试', 'superpowers'],
  'verification-before-completion': ['eng-methods', '完成前验证', 'superpowers'],
  'easyeda-pro-hardware-workflow': ['eng-methods', '立创EDA专业版硬件工作流', 'easyeda'],
};
const LICENSE_FILES = [
  'embedded-engineering-skills-LICENSE.txt', 'K-Dense-AI-scientific-agent-skills-LICENSE.md',
  'sympy-LICENSE.txt', 'superpowers-LICENSE.txt', 'easyeda-agent-ROOT-LICENSE.txt',
  'easyeda-agent-SKILL-LICENSE.txt', 'easyeda-agent-NOTICE.txt',
];

async function withServer(fn) {
  const server = await startTestServer();
  try { return await fn(server); } finally { await server.close(); }
}

function walkFiles(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full)); else if (ent.isFile()) out.push(full);
  }
  return out;
}

test('engineering-skills：真实 Axiom 加载 12 技能 / 3 库 / 0 工具，未报加载错误', async (t) => {
  await withServer(async (server) => {
    const pm = server.runtime.pluginManager;
    assert.deepEqual(pm.errors.filter((e) => e.pluginDir === PLUGIN_ID), []);
    const plugin = pm.plugins.get(PLUGIN_ID);
    assert.ok(plugin, 'engineering-skills 插件已装入');
    assert.equal(plugin.id, PLUGIN_ID);
    assert.equal(plugin.version, '1.0.0');
    assert.equal(plugin.builtin, true);
    assert.equal(plugin.order, 103);
    assert.equal(plugin.enabled, undefined);
    assert.equal(pm.isEnabled(PLUGIN_ID), true);
    assert.equal(pm.list().find((p) => p.id === PLUGIN_ID).enabled, true);
    assert.equal(plugin.tools.length, 0);
    assert.equal(pm.enabledTools().filter((x) => x.pluginId === PLUGIN_ID).length, 0);
    assert.deepEqual(plugin.skills.map((s) => s.name).sort(), Object.keys(SKILLS).sort());
    for (const skill of plugin.skills) {
      assert.equal(skill.library, SKILLS[skill.name][0]);
      assert.equal(skill.title, SKILLS[skill.name][1]);
      assert.equal(skill.libraryTitle, LIBRARIES[skill.library].title);
      assert.ok(skill.description && !skill.description.includes('\n'));
      assert.ok(pm.getSkill(skill.name));
      const body = pm.getSkillContent(skill.name);
      assert.ok(body && body.length > 500 && !body.startsWith('---'));
      assert.ok(!body.includes('undefined'), skill.name + ' 正文无坏 footer');
      assert.ok(body.includes('commit ' + COMMITS[SKILLS[skill.name][2]]), skill.name + ' 保留完整上游 commit');
    }
    const libs = pm.listSkillLibraries().filter((l) => Object.hasOwn(LIBRARIES, l.id));
    assert.deepEqual(libs.map((l) => l.id).sort(), Object.keys(LIBRARIES).sort());
    for (const lib of libs) {
      assert.equal(lib.title, LIBRARIES[lib.id].title);
      assert.equal(lib.skillCount, LIBRARIES[lib.id].count);
      assert.equal(lib.skills.length, LIBRARIES[lib.id].count);
      for (const s of lib.skills) assert.equal(SKILLS[s.name][0], lib.id);
    }

    const bootRes = await server.call('/api/bootstrap');
    assert.equal(bootRes.status, 200);
    const boot = bootRes.data;
    const bp = boot.plugins.find((p) => p.id === PLUGIN_ID);
    assert.ok(bp); assert.equal(bp.enabled, true);
    assert.equal(bp.skills.length, 12); assert.equal(bp.tools.length, 0);
    assert.equal(boot.skills.filter((s) => s.pluginId === PLUGIN_ID).length, 12);
    assert.equal(boot.tools.filter((s) => s.pluginId === PLUGIN_ID).length, 0);
    assert.deepEqual(bp.skills.map((s) => s.name).sort(), Object.keys(SKILLS).sort());
    assert.ok(boot.skills.some((s) => s.name === 'uncertainty-and-units' && s.library === 'eng-computation'));

    const summary = pm.summary();
    const allLibs = pm.listSkillLibraries();
    assert.equal(summary.skillCount, pm.listSkills().length);
    assert.equal(summary.skillCount - 12, pm.listSkills().filter((s) => s.pluginId !== PLUGIN_ID).length);
    assert.equal(summary.total - 1, pm.list().filter((p) => p.id !== PLUGIN_ID).length);
    assert.equal(allLibs.length - 3, allLibs.filter((l) => !Object.hasOwn(LIBRARIES, l.id)).length);
    assert.ok(summary.enabled >= 1);
    t.diagnostic('LOAD_COUNTS ' + JSON.stringify({
      totals: summary,
      baselineWithoutEngineeringSkills: {
        plugins: summary.total - 1, enabledPlugins: summary.enabled - 1,
        skills: summary.skillCount - 12, tools: summary.toolCount, libraries: allLibs.length - 3,
      },
      engineeringLibraries: libs.map((l) => ({ id: l.id, title: l.title, count: l.skillCount })),
    }));
  });
});

test('engineering-skills：清单/单行 frontmatter/支持文件/许可 provenance 完整，所有引用存在', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
  assert.equal(manifest.id, PLUGIN_ID);
  assert.deepEqual(manifest.skillLibraries.map((l) => l.id).sort(), Object.keys(LIBRARIES).sort());
  for (const lib of manifest.skillLibraries) assert.equal(lib.title, LIBRARIES[lib.id].title);

  const skillDir = path.join(pluginDir, 'skills');
  const files = fs.readdirSync(skillDir).sort();
  assert.deepEqual(files, Object.keys(SKILLS).map((n) => n + '.md').sort());
  assert.equal(walkFiles(skillDir).length, 12, '支持材料不能放在 Axiom 递归扫描的 skills/ 下');
  for (const file of files) {
    const name = file.replace(/\.md$/, '');
    const text = fs.readFileSync(path.join(skillDir, file), 'utf8');
    const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
    assert.ok(m, file + ' frontmatter');
    const meta = {};
    for (const line of m[1].split(/\r?\n/)) {
      assert.match(line, /^[a-z][a-z0-9-]*: .+$/, file + ': 仅单行 key: value');
      const i = line.indexOf(':');
      meta[line.slice(0, i)] = line.slice(i + 1).trim();
    }
    for (const key of ['name', 'title', 'description', 'library', 'license']) assert.ok(meta[key], file + ' 缺少 ' + key);
    assert.equal(meta.name, name);
    assert.equal(meta.library, SKILLS[name][0]);
    assert.equal(meta.title, SKILLS[name][1]);
    assert.ok(meta.description.length >= 30 && meta.description.length < 500);
    assert.ok(/MIT|BSD|SymPy/.test(meta.license), file + ' 许可标注');
    assert.ok(text.includes(COMMITS[SKILLS[name][2]]), file + ' 完整 commit');
  }

  const missing = [];
  let refs = 0;
  for (const file of files) {
    const text = fs.readFileSync(path.join(skillDir, file), 'utf8');
    for (const hit of text.matchAll(/references\/[A-Za-z0-9_.\-/]+\.(?:md|py|ts|sh|json)\b/g)) {
      refs++;
      if (!fs.existsSync(path.join(pluginDir, hit[0]))) missing.push(file + ': ' + hit[0]);
    }
  }
  assert.ok(refs >= 50, '检查到的 references 引用数量: ' + refs);
  assert.deepEqual(missing, []);

  assert.ok(fs.statSync(path.join(pluginDir, 'README.md')).size > 1000);
  assert.ok(fs.statSync(path.join(pluginDir, 'THIRD_PARTY_NOTICES.md')).size > 4000);
  assert.deepEqual(fs.readdirSync(path.join(pluginDir, 'licenses')).sort(), LICENSE_FILES.slice().sort());
  for (const file of LICENSE_FILES) assert.ok(fs.statSync(path.join(pluginDir, 'licenses', file)).size > 800, file);
  assert.ok(walkFiles(path.join(pluginDir, 'references')).length >= 55);
  assert.ok(fs.existsSync(path.join(pluginDir, 'references/uncertainty-and-units/scripts/uncertainty_budget.py')));
  assert.ok(fs.existsSync(path.join(pluginDir, 'references/sympy/references/core_capabilities.md')));
  assert.ok(fs.existsSync(path.join(pluginDir, 'references/superpowers/systematic-debugging/root-cause-tracing.md')));
  assert.ok(fs.existsSync(path.join(pluginDir, 'references/embedded/emc-precompliance/scripts/prescan_plan.py')));
});
