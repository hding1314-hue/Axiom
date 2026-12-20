// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensurePortablePythonConfigs, PORTABLE_PYTHON_VENV_DIRS } from '../server/portable-python.mjs';

test('portable Python: rewrites all five venv homes to the bundled base and is idempotent', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'axiom-portable-python-'));
  try {
    const pyDir = path.join(temp, '.runtime', 'python');
    fs.mkdirSync(pyDir, { recursive: true });
    fs.writeFileSync(path.join(pyDir, 'python.exe'), 'portable python stub');
    assert.equal(PORTABLE_PYTHON_VENV_DIRS.length, 5);
    for (const rel of PORTABLE_PYTHON_VENV_DIRS) {
      fs.mkdirSync(path.join(temp, rel), { recursive: true });
      fs.writeFileSync(path.join(temp, rel, 'pyvenv.cfg'), 'home = C:\\Old\\Python312\ninclude-system-site-packages = false\nversion = 3.12.10\nexecutable = C:\\Old\\Python312\\python.exe\n');
    }
    const result = ensurePortablePythonConfigs(temp);
    assert.deepEqual(result.patched, PORTABLE_PYTHON_VENV_DIRS);
    assert.equal(result.python, pyDir);
    for (const rel of PORTABLE_PYTHON_VENV_DIRS) {
      const cfg = fs.readFileSync(path.join(temp, rel, 'pyvenv.cfg'), 'utf8');
      assert.match(cfg, new RegExp('^home = ' + pyDir.replace(/\\/g, '\\\\') + '$', 'm'));
      assert.match(cfg, new RegExp('^executable = ' + path.join(pyDir, 'python.exe').replace(/\\/g, '\\\\') + '$', 'm'));
      assert.match(cfg, /include-system-site-packages = false/);
      assert.match(cfg, /version = 3\.12\.10/);
    }
    const again = ensurePortablePythonConfigs(temp);
    assert.deepEqual(again.patched, PORTABLE_PYTHON_VENV_DIRS);
    const unchanged = fs.readFileSync(path.join(temp, '.runtime', 'venv', 'pyvenv.cfg'), 'utf8');
    assert.ok(unchanged.includes('home = ' + pyDir));
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});

test('portable Python: missing bundled base leaves source-machine venv configs untouched', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'axiom-portable-python-'));
  try {
    const cfgPath = path.join(temp, '.runtime', 'venv', 'pyvenv.cfg');
    fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
    const before = 'home = C:\\System\\Python312\nversion = 3.12.10\n';
    fs.writeFileSync(cfgPath, before);
    assert.deepEqual(ensurePortablePythonConfigs(temp), { python: null, patched: [] });
    assert.equal(fs.readFileSync(cfgPath, 'utf8'), before);
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});
