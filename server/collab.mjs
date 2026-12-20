// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import { resolveToolPath } from './tools.mjs';

// 协作组内的文件级占用：同一文件同一时刻只允许一个会话操作，后来者立即被拒绝。
// 锁只存在于当前进程内（不持久化）；共享文件索引写入 data/collab-state.json。
const LOCKABLE = new Set(['read_file', 'write_file', 'edit_file']);
const MAX_SHARED = 300;

function norm(p) { return path.resolve(String(p)); }
function keyOf(p) { const a = norm(p); return process.platform === 'win32' ? a.toLowerCase() : a; }
function overlap(base, test) {
  const b = base.replace(/[\\/]+$/, '').toLowerCase(); const t = test.replace(/[\\/]+$/, '').toLowerCase();
  return b === t || t.startsWith(b + path.sep) || b.startsWith(t + path.sep);
}

export class CollabManager {
  constructor({ dataDir, sessionStore, settingsStore }) {
    this.file = path.join(dataDir, 'collab-state.json');
    this.sessionStore = sessionStore;
    this.settingsStore = settingsStore;
    this.leases = new Map();
    this.state = this.load();
  }
  load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(parsed.sharedFiles)) return { version: 1, sharedFiles: parsed.sharedFiles.filter(f => f && typeof f.path === 'string' && Array.isArray(f.usedBy)).slice(0, MAX_SHARED) };
    } catch {}
    return { version: 1, sharedFiles: [] };
  }
  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp-' + process.pid + '-' + Date.now();
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, this.file);
    } catch (e) { console.error('[Axiom collab] 保存共享文件索引失败：' + (e?.message || e)); }
  }
  group(settings) {
    const c = settings?.collab || {};
    const ids = Array.isArray(c.sessionIds) ? c.sessionIds.filter(x => typeof x === 'string') : [];
    return { enabled: c.enabled === true, sessionIds: [...new Set(ids)] };
  }
  isMember(settings, sessionId) {
    const g = this.group(settings);
    return g.enabled && g.sessionIds.includes(sessionId);
  }
  fileTargets(toolName, args, ctx) {
    if (!LOCKABLE.has(toolName) || !args || typeof args.path !== 'string' || !args.path.trim()) return [];
    try { return [resolveToolPath(ctx.workspacePath || '', args.path.trim(), ctx)]; } catch { return []; }
  }
  acquire(settings, { sessionId, sessionTitle, toolName, toolCallId, paths }) {
    if (!this.isMember(settings, sessionId) || !paths.length) return { ok: true, lease: null };
    const conflicts = [];
    for (const p of paths) {
      const k = keyOf(p);
      for (const h of (this.leases.get(k) || [])) {
        if (h.sessionId !== sessionId) conflicts.push(h);
      }
    }
    if (conflicts.length) {
      const c = conflicts[0];
      return { ok: false, conflict: { path: c.path, sessionId: c.sessionId, sessionTitle: c.sessionTitle || c.sessionId, toolName: c.toolName, since: c.acquiredAt } };
    }
    const lease = { id: 'lease_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8), paths: [...new Set(paths.map(norm))] };
    const at = new Date().toISOString();
    for (const p of lease.paths) {
      const k = keyOf(p);
      const list = this.leases.get(k) || [];
      list.push({ path: p, sessionId, sessionTitle: sessionTitle || sessionId, toolName, toolCallId, acquiredAt: at, leaseId: lease.id });
      this.leases.set(k, list);
    }
    return { ok: true, lease };
  }
  release(lease) {
    if (!lease) return;
    for (const [k, list] of [...this.leases]) {
      const left = list.filter(v => v.leaseId !== lease.id);
      if (!left.length) this.leases.delete(k); else if (left.length !== list.length) this.leases.set(k, left);
    }
  }
  recordAccess(session, workspacePath, paths, toolName) {
    const settings = this.settingsStore.get();
    if (!session || !this.isMember(settings, session.id)) return;
    const at = new Date().toISOString(); let changed = false;
    const id = session.id; const title = String(session.title || '未命名会话').slice(0, 120);
    for (const raw of paths || []) {
      let p; try { p = norm(raw); } catch { continue; }
      let st = null; try { st = fs.statSync(p); } catch {}
      if (st && st.isDirectory()) continue;
      let entry = this.state.sharedFiles.find(f => keyOf(f.path) === keyOf(p));
      if (!entry) { entry = { path: p, name: path.basename(p), size: st?.size || 0, firstUsedAt: at, lastUsedAt: at, lastTool: toolName, usedBy: [] }; this.state.sharedFiles.push(entry); }
      entry.lastUsedAt = at; entry.lastTool = toolName; if (st) entry.size = st.size;
      let u = entry.usedBy.find(x => x.sessionId === id);
      if (!u) { u = { sessionId: id, sessionTitle: title, count: 0, lastUsedAt: at }; entry.usedBy.push(u); }
      u.sessionTitle = title; u.count = (Number(u.count) || 0) + 1; u.lastUsedAt = at; changed = true;
    }
    if (changed) {
      this.state.sharedFiles.sort((a, b) => String(b.lastUsedAt).localeCompare(String(a.lastUsedAt)));
      if (this.state.sharedFiles.length > MAX_SHARED) this.state.sharedFiles.length = MAX_SHARED;
      this.save();
    }
  }
  recordPlotOutput(session, workspacePath, outputPath, toolName) {
    if (!session || !outputPath) return;
    const abs = path.resolve(workspacePath || '.', String(outputPath));
    this.recordAccess(session, workspacePath, [abs], toolName);
  }
  prune(settings) {
    const ids = new Set(this.group(settings).sessionIds);
    let changed = false;
    for (const f of this.state.sharedFiles) {
      const before = f.usedBy.length; f.usedBy = f.usedBy.filter(u => ids.has(u.sessionId)); if (f.usedBy.length !== before) changed = true;
    }
    const n = this.state.sharedFiles.length; this.state.sharedFiles = this.state.sharedFiles.filter(f => f.usedBy.length > 0);
    if (changed || n !== this.state.sharedFiles.length) this.save();
  }
  removeSession(sessionId) {
    let changed = false;
    for (const f of this.state.sharedFiles) { const n = f.usedBy.length; f.usedBy = f.usedBy.filter(u => u.sessionId !== sessionId); if (f.usedBy.length !== n) changed = true; }
    const n = this.state.sharedFiles.length; this.state.sharedFiles = this.state.sharedFiles.filter(f => f.usedBy.length > 0);
    if (changed || n !== this.state.sharedFiles.length) this.save();
  }
  clearShared() { this.state.sharedFiles = []; this.save(); return { ok: true }; }
  snapshot(settings) {
    const g = this.group(settings); const ids = new Set(g.sessionIds);
    const active = [...this.leases.values()].flat().filter(x => ids.has(x.sessionId));
    const files = this.state.sharedFiles.filter(f => f.usedBy.some(u => ids.has(u.sessionId))).map(f => ({ ...f, usedBy: f.usedBy.filter(u => ids.has(u.sessionId)) }));
    return { enabled: g.enabled, sessionIds: g.sessionIds, activeLeases: active, sharedFiles: files, sharedCount: files.length };
  }
  promptContext(sessionId, settings) {
    if (!this.isMember(settings, sessionId)) return '';
    const snap = this.snapshot(settings); const lines = [];
    lines.push('## 多会话协作组（已启用）');
    lines.push('- 你与其它已选会话组成协作组。组内可以借助「共享文件」彼此对齐：成员通过 read_file / write_file / edit_file 使用过的文件会自动列入下面的共享清单；它只是文件索引，不会替你读取文件内容，引用前请自行 read_file 确认。');
    lines.push('- 同一文件同一时刻只允许一个会话调用。若工具返回「文件占用冲突」或「文件正被另一会话使用，已拒绝」，说明你的申请已被拒绝：不要立即重复同一调用或绕过；先说明谁占用了该文件，完成不依赖该文件的步骤，或等待用户安排。');
    lines.push('- 共享文件清单只对协作组成员生效；不要假设未加入协作组的会话能看到你的上下文。');
    lines.push('### 协作组共享文件（最近使用）');
    if (!snap.sharedFiles.length) lines.push('- 暂无。你或组员第一次成功使用文件后会自动登记。');
    else for (const f of snap.sharedFiles.slice(0, 40)) {
      const who = f.usedBy.map(u => '《' + (u.sessionTitle || u.sessionId).slice(0, 40) + '》' + (u.count > 1 ? '×' + u.count : '')).join('、');
      lines.push('- ' + f.path.replace(/\\/g, '/') + ' — 最近使用：' + (f.lastTool || '文件工具') + '；涉及会话：' + who);
    }
    if (snap.sharedFiles.length > 40) lines.push('- 仅列出最近 40 个，共 ' + snap.sharedFiles.length + ' 个。');
    return lines.join('\n');
  }
}
