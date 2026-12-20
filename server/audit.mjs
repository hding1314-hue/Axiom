// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import { uid, nowISO } from './util.mjs';

export function maskSensitiveText(text) {
  let s = String(text ?? '');
  s = s.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi, 'Bearer …');
  s = s.replace(/\b(?:sk|ghp|gho|ghu|ghs|github_pat)[_-][A-Za-z0-9_-]{10,}/g, '…redacted…');
  s = s.replace(/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, '…redacted…');
  return s;
}
export function summarizeAuditArgs(args) {
  try { const s = JSON.stringify(args ?? {}); return maskSensitiveText(s.length > 600 ? s.slice(0, 600) + '…' : s); } catch { return ''; }
}

export class AuditLog {
  constructor(dataDir) { this.file = path.join(dataDir, 'audit.jsonl'); this.dataDir = dataDir; }
  append(entry) {
    const row = { id: uid('aud'), at: nowISO(), ...entry };
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      try { if (fs.statSync(this.file).size > 2 * 1024 * 1024) fs.renameSync(this.file, this.file.replace(/\.jsonl$/, '') + '.1.jsonl'); } catch {}
      fs.appendFileSync(this.file, JSON.stringify(row) + '\n', 'utf8');
    } catch (e) { console.error('[aeropilot audit]', e.message); }
    return row;
  }
  list(limit = 100) {
    const n = Math.max(1, Math.min(500, Number(limit) || 100));
    try {
      const lines = fs.readFileSync(this.file, 'utf8').split(/\r?\n/).filter(Boolean);
      const rows = lines.slice(-n).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      return { entries: rows.reverse(), total: lines.length };
    } catch { return { entries: [], total: 0 }; }
  }
  clear() {
    for (const f of [this.file, this.file.replace(/\.jsonl$/, '.1.jsonl')]) { try { fs.unlinkSync(f); } catch {} }
    return { ok: true };
  }
}
