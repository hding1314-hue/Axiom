// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';

const SKIP_DIRS = new Set(['.git','.svn','node_modules','.venv','venv','__pycache__','.pytest_cache','.mypy_cache','.next','.nuxt','dist','build','out','target','.runtime','.idea','.vscode']);
const TEXT_EXT = new Set(['.md','.markdown','.txt','.json','.jsonl','.js','.mjs','.cjs','.ts','.tsx','.jsx','.css','.html','.htm','.xml','.svg','.yaml','.yml','.toml','.ini','.cfg','.conf','.csv','.tsv','.log','.ps1','.psm1','.bat','.cmd','.sh','.c','.h','.cc','.cpp','.hpp','.rs','.py','.rt','.go','.java','.sp','.cir','.net','.s2p','.s1p']);
const MAX_FILES = 3000;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_SCAN_BYTES = 96 * 1024 * 1024;
const MAX_HITS = 100;

export function squashText(s) { return String(s ?? '').replace(/\s+/g, ' ').trim(); }
function countOccurrences(hay, needle) { let n = 0, p = 0; while (n < 1000) { const i = hay.indexOf(needle, p); if (i < 0) break; n++; p = i + Math.max(1, needle.length); } return n; }
export function snippetAround(text, query, radius = 110) {
  const flat = squashText(text); const qi = flat.toLowerCase().indexOf(String(query).toLowerCase());
  if (qi < 0) return flat.slice(0, radius * 2) + (flat.length > radius * 2 ? '…' : '');
  const from = Math.max(0, qi - radius); const to = Math.min(flat.length, qi + String(query).length + radius);
  return (from > 0 ? '…' : '') + flat.slice(from, to) + (to < flat.length ? '…' : '');
}

export function searchAxiom(runtime, { query, scope = 'all', limit = 20 } = {}) {
  const q = String(query ?? '').trim(); if (!q) { const e = new Error('请先输入搜索词'); e.status = 400; e.code = 'bad_request'; throw e; }
  if (q.length > 200) { const e = new Error('搜索词最多 200 个字符'); e.status = 400; e.code = 'bad_request'; throw e; }
  if (!['all','sessions','files'].includes(scope)) { const e = new Error('scope 只能是 all、sessions 或 files'); e.status = 400; e.code = 'bad_request'; throw e; }
  const nLimit = Math.max(1, Math.min(100, Number(limit) || 20)); const needle = q.toLowerCase(); const started = Date.now();
  const sessionHits = [], fileHits = []; let sessionCount = 0, fileCount = 0;
  if (scope !== 'files') {
    let list = []; try { list = runtime.sessionStore.list(); } catch {}
    for (const sum of list) {
      let s; try { s = runtime.sessionStore.get(sum.id); } catch { s = null; } if (!s) continue;
      for (let i = 0; i < (s.messages || []).length; i++) {
        const m = s.messages[i]; const baseText = typeof m.content === 'string' ? m.content : '';
        const attachmentText = (Array.isArray(m.attachments) ? m.attachments : []).map(a => [a && a.name ? String(a.name) : '', a && typeof a.text === 'string' ? a.text : ''].filter(Boolean).join('\n')).filter(Boolean).join('\n');
        const text = [baseText, attachmentText].filter(Boolean).join('\n'); if (!text || !text.toLowerCase().includes(needle)) continue;
        const hitCount = countOccurrences(text.toLowerCase(), needle); sessionCount += hitCount;
        if (sessionHits.length < nLimit) sessionHits.push({ type: 'session', sessionId: s.id, title: s.title || '', role: m.role || '', messageIndex: i, name: m.name || '', hitCount, inAttachment: !baseText.toLowerCase().includes(needle), snippet: snippetAround(text, q), updatedAt: s.updatedAt || m.createdAt || '' });
      }
    }
  }
  if (scope !== 'sessions') {
    const seen = new Set(); let filesSeen = 0, bytesSeen = 0; let lists = []; try { lists = runtime.workspaceStore.list(); } catch {}
    outer: for (const w of lists) {
      if (!w?.path) continue; let st; try { st = fs.statSync(w.path); } catch { continue; } if (!st.isDirectory()) continue;
      const stack = [w.path];
      while (stack.length) {
        const dir = stack.pop(); let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
        for (const ent of entries) {
          if (ent.isSymbolicLink()) continue; const full = path.join(dir, ent.name);
          if (ent.isDirectory()) { if (!SKIP_DIRS.has(ent.name)) stack.push(full); continue; }
          if (!ent.isFile()) continue;
          const ext = path.extname(ent.name).toLowerCase(); if (ext && !TEXT_EXT.has(ext)) continue;
          if (filesSeen >= MAX_FILES || bytesSeen >= MAX_SCAN_BYTES) break outer;
          let st2; try { st2 = fs.statSync(full); } catch { continue; } if (st2.size > MAX_FILE_BYTES) continue;
          const key = (process.platform === 'win32' ? path.resolve(full).toLowerCase() : path.resolve(full)); if (seen.has(key)) continue; seen.add(key); filesSeen++;
          let buf; try { buf = fs.readFileSync(full); } catch { continue; } bytesSeen += buf.length; if (buf.includes(0)) continue; const text = buf.toString('utf8'); if (!text.toLowerCase().includes(needle)) continue;
          const hitCount = countOccurrences(text.toLowerCase(), needle); fileCount += hitCount;
          if (fileHits.length < nLimit) { const flat = text.replace(/\r/g, ''); const lines = flat.split('\n'); let lineNo = 1; for (let li = 0; li < lines.length; li++) { if (lines[li].toLowerCase().includes(needle)) { lineNo = li + 1; break; } } fileHits.push({ type: 'file', workspaceId: w.id, workspaceName: w.name || '', path: path.relative(w.path, full).replace(/\\/g, '/'), name: ent.name, line: lineNo, hitCount, snippet: snippetAround(text, q) }); }
        }
      }
    }
  }
  return { query: q, scope, sessions: sessionHits, files: fileHits, counts: { sessions: sessionCount, files: fileCount }, truncated: sessionCount > sessionHits.length || fileCount > fileHits.length, tookMs: Date.now() - started };
}
