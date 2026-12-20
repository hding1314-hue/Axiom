// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './helpers.mjs';

const VENV_PY = path.join(ROOT, 'tools', 'engineering-skills', 'venv', 'Scripts', 'python.exe');
const SCRIPTS = path.join(ROOT, 'plugins', 'engineering-skills', 'references', 'uncertainty-and-units', 'scripts');
const script = (name) => path.join(SCRIPTS, name);
function py(args, timeout = 120000) {
  return spawnSync(VENV_PY, args, { cwd: ROOT, encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
}
function near(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) <= tolerance, label + ': ' + actual + ' vs ' + expected);
}

test('engineering-skills runtime：项目 venv 的六个数值 CLI 与 SymPy 真实可执行', { timeout: 180000 }, () => {
  assert.ok(fs.existsSync(VENV_PY), '项目内 venv 解释器存在');
  assert.ok(fs.existsSync(path.join(ROOT, 'tools', 'engineering-skills', 'requirements.lock.txt')));
  const versions = py(['-c', "import pint, uncertainties, numpy, scipy, sympy, mpmath; print('|'.join([pint.__version__, uncertainties.__version__, numpy.__version__, scipy.__version__, sympy.__version__, mpmath.__version__]))"]);
  assert.equal(versions.status, 0, versions.stderr);
  assert.deepEqual(versions.stdout.trim().split('|'), ['0.26.1', '3.2.3', '2.5.3', '1.18.1', '1.14.0', '1.3.0']);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'axiom-engskills-'));
  try {
    // 1) propagate_uncertainty：线性 x+y，GUM 标准不确定度可闭式核对。
    let r = py([script('propagate_uncertainty.py'), '--expression', 'x + y', '--variable', 'x=1.0,0.1', '--variable', 'y=2.0,0.05', '--measurand', 'voltage', '--unit', 'V', '--trials', '20000', '--seed', '1', '--format', 'json']);
    assert.equal(r.status, 0, r.stderr); const p = JSON.parse(r.stdout);
    near(p.gum_framework.value, 3, 1e-12, 'propagate value');
    near(p.gum_framework.combined_standard_uncertainty, Math.hypot(0.1, 0.05), 1e-12, 'propagate uc');
    assert.equal(p.monte_carlo.trials, 20000);
    // 2) uncertainty_budget：真实 JSON 预算文件（不含 BOM）。
    const spec = { measurand: 'voltage', unit: 'V', value: 10.0, coverage_probability: 0.95, components: [ { label: 'repeatability', type: 'A', distribution: 'normal', value: 0.04, dof: 9 }, { label: 'calibration', type: 'B', distribution: 'expanded', value: 0.1, coverage_factor: 2 } ] };
    const specPath = path.join(temp, 'budget.json'); fs.writeFileSync(specPath, JSON.stringify(spec), 'utf8');
    r = py([script('uncertainty_budget.py'), '--spec', specPath, '--format', 'json']);
    assert.equal(r.status, 0, r.stderr); const b = JSON.parse(r.stdout);
    near(b.combined_standard_uncertainty, Math.hypot(0.04, 0.05), 1e-12, 'budget uc');
    assert.ok(b.coverage_factor > 1.9 && b.expanded_uncertainty > 0.1);
    // 3) format_result：± 的 Unicode 输出和半偶舍入。
    r = py([script('format_result.py'), '--value', '12.34567', '--uncertainty', '0.02345', '--unit', 'mm', '--coverage-factor', '2.26', '--coverage-probability', '0.95', '--format', 'json']);
    assert.equal(r.status, 0, r.stderr); const f = JSON.parse(r.stdout);
    assert.equal(f.renderings.plusminus, '12.346 ± 0.023 mm'); assert.equal(f.rounded_value, 12.346); assert.equal(f.rounded_uncertainty, 0.023);
    // 4) convert_units：波长→光子能量（spectroscopy 上下文，带一阶不确定度）。
    r = py([script('convert_units.py'), '--value', '532', '--unit', 'nm', '--to', 'eV', '--context', 'spectroscopy', '--uncertainty', '0.5']);
    assert.equal(r.status, 0, r.stderr); const c = JSON.parse(r.stdout);
    near(c.value, 2.3305300457368467, 1e-12, 'convert value'); near(c.uncertainty, 0.0021903477873615237, 1e-12, 'convert unc');
    // 5) check_plausibility：Reynolds 数组（量纲检查后返回层流）。
    r = py([script('check_plausibility.py'), '--quantity', 'density=1060 kg/m**3', '--quantity', 'velocity=0.5 mm/s', '--quantity', 'length=8 um', '--quantity', 'viscosity=3.5 mPa*s', '--group', 'reynolds', '--format', 'json']);
    assert.equal(r.status, 0, r.stderr); const q = JSON.parse(r.stdout);
    near(q.groups[0].value, 0.0012114285714285712, 1e-15, 'reynolds'); assert.match(q.groups[0].regime, /laminar/);
    // 6) audit_units：故意含 UNIT003（裸 .magnitude）的文件必须在 --fail-on high 下 exit 1 并报出规则。
    const bad = path.join(temp, 'bad-units.py'); fs.writeFileSync(bad, ['from pint import UnitRegistry', 'ureg = UnitRegistry()', 'length = 2.0 * ureg.meter', 'value = length.magnitude', 'print(value)'].join('\n'), 'utf8');
    r = py([script('audit_units.py'), '--input', bad, '--format', 'json', '--fail-on', 'high']);
    assert.equal(r.status, 1, 'audit should fail closed on high finding'); const a = JSON.parse(r.stdout);
    assert.equal(a.counts.high, 1); assert.equal(a.results[0].findings[0].rule, 'UNIT003');
    // 7) SymPy：实际符号求解/积分/化简。
    r = py(['-c', "import sympy as s; x=s.symbols('x'); print(s.solve(x**2-5*x+6,x)); print(s.integrate(x**2,x)); print(s.simplify(s.sin(x)**2+s.cos(x)**2))"]);
    assert.equal(r.status, 0, r.stderr); const z = r.stdout.trim().split(/\r?\n/);
    assert.equal(z[0], '[2, 3]'); assert.equal(z[1], 'x**3/3'); assert.equal(z[2], '1');
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});
