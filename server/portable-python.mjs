// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Keep bundled Python venvs relocatable. Windows venv launchers read `home` from pyvenv.cfg;
// point at the portable base beside .runtime instead of the build machine's Python install.
import fs from 'node:fs';
import path from 'node:path';

export const PORTABLE_PYTHON_VENV_DIRS = [
  '.runtime/venv',
  'tools/rf-sim/venv',
  'tools/engineering-skills/venv',
  'vendor/sculta-rattle/.venv',
  'tools/rea-aegis/.venv',
];

export function ensurePortablePythonConfigs(appRoot) {
  const pythonDir = path.join(appRoot, '.runtime', 'python');
  const pythonExe = path.join(pythonDir, 'python.exe');
  if (!fs.existsSync(pythonExe)) return { python: null, patched: [] };
  const patched = [];
  for (const rel of PORTABLE_PYTHON_VENV_DIRS) {
    const cfg = path.join(appRoot, rel, 'pyvenv.cfg');
    if (!fs.existsSync(cfg)) continue;
    const text = fs.readFileSync(cfg, 'utf8');
    const next = text
      .replace(/^home\s*=.*$/m, 'home = ' + pythonDir)
      .replace(/^executable\s*=.*$/m, 'executable = ' + pythonExe);
    if (next !== text) fs.writeFileSync(cfg, next, 'utf8');
    patched.push(rel);
  }
  return { python: pythonDir, patched };
}
