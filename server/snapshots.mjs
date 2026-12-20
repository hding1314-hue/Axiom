// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { uid, nowISO } from './util.mjs';
import { resolveToolPath } from './tools.mjs';

export const SNAPSHOT_MAX_BYTES = 2 * 1024 * 1024;
const SNAPSHOT_ID = /^snap_[0-9a-f]+$/;
const WRITE_TOOLS = new Set(['write_file', 'edit_file']);

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function snapshotError(message, code = 'bad_request', status = 400) { const e = new Error(message); e.code = code; e.status = status; return e; }
function atomicWrite(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.tmp-' + process.pid + '-' + Date.now(); fs.writeFileSync(tmp, text, 'utf8'); fs.renameSync(tmp, file); }
function relDisplay(root, target) { try { const r = path.relative(path.resolve(root), target); if (r && r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r)) return r.replace(/\\/g, '/'); } catch {} return String(target).replace(/\\/g, '/'); }

export class SnapshotStore {
  constructor(dataDir, { maxItems = 300 } = {}) {
    this.dir = path.join(dataDir, 'snapshots');
    this.blobDir = path.join(this.dir, 'blobs');
    this.indexFile = path.join(this.dir, 'index.json');
    this.maxItems = Math.max(20, Number(maxItems) || 300);
    fs.mkdirSync(this.blobDir, { recursive: true });
    this.items = this._load();
  }
  _load() {
    try { const raw = JSON.parse(fs.readFileSync(this.indexFile, 'utf8')); if (Array.isArray(raw?.items)) return raw.items.filter(x => x && SNAPSHOT_ID.test(String(x.id || ''))); } catch {}
    return [];
  }
  _persist() { atomicWrite(this.indexFile, JSON.stringify({ version: 1, items: this.items }, null, 2)); }
  _blob(id) { if (!SNAPSHOT_ID.test(String(id || ''))) throw snapshotError('快照 ID 无效'); return path.join(this.blobDir, id + '.bin'); }
  list({ sessionId = null, limit = 100 } = {}) {
    let items = this.items; if (sessionId) items = items.filter(x => x.sessionId === sessionId);
    const n = Math.max(1, Math.min(200, Number(limit) || 100));
    return items.slice(0, n).map(x => ({ ...x }));
  }
  get(id) { return this.items.find(x => x.id === id) || null; }
  count() { return this.items.length; }
  remove(id) {
    if (!SNAPSHOT_ID.test(String(id || ''))) throw snapshotError('快照 ID 无效');
    const idx = this.items.findIndex(x => x.id === id); if (idx < 0) return false;
    const old = this.items.splice(idx, 1)[0];
    if (old?.hasBlob) { try { fs.rmSync(this._blob(old.id), { force: true }); } catch {} }
    this._persist();
    return true;
  }
  deleteBySession(sessionId) {
    const sid = String(sessionId || ''); let removed = 0; const kept = [];
    for (const it of this.items) {
      if (sid && it.sessionId === sid) {
        removed++;
        if (it.hasBlob) { try { fs.rmSync(this._blob(it.id), { force: true }); } catch {} }
      } else kept.push(it);
    }
    if (removed) { this.items = kept; this._persist(); }
    return removed;
  }
  diff(id, { maxLines = 240 } = {}) {
    const snap = this.get(id); if (!snap) throw snapshotError('快照不存在或已被清理', 'not_found', 404);
    if (snap.restorable === false) return { available: false, reason: '这个快照没有保存可比较的原内容：' + (snap.skipReason || '不可用') };
    let beforeBuf = null;
    if (snap.existed) { if (!snap.hasBlob) return { available: false, reason: '快照内容文件缺失，无法显示差异。' }; try { beforeBuf = fs.readFileSync(this._blob(id)); } catch { return { available: false, reason: '快照内容文件缺失，无法显示差异。' }; } }
    let afterBuf = null, st = null; try { st = fs.statSync(snap.targetPath); } catch {}
    if (st && st.isDirectory()) return { available: false, reason: '当前路径是文件夹，不能比较文件内容。' };
    if (st && st.isFile()) { if (st.size > SNAPSHOT_MAX_BYTES) return { available: false, reason: '当前文件超过 2 MB，未生成差异预览。' }; try { afterBuf = fs.readFileSync(snap.targetPath); } catch { return { available: false, reason: '无法读取当前文件，未生成差异预览。' }; } }
    const split = (buf) => buf == null ? [] : buf.toString('utf8').split(/\r\n|\r|\n/);
    const a = split(beforeBuf), b = afterBuf == null ? [] : split(afterBuf);
    let pre = 0; while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
    let suf = 0; while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
    const del = a.slice(pre, a.length - suf), add = b.slice(pre, b.length - suf);
    const cap = Math.max(10, Math.floor((Math.max(20, Math.min(800, Number(maxLines) || 240)) - 4) / 2));
    const lines = []; let truncated = false;
    const contextBefore = a.slice(Math.max(0, pre - 2), pre); for (const text of contextBefore) lines.push({ t: 'same', text });
    for (const text of del.slice(0, cap)) lines.push({ t: 'del', text });
    for (const text of add.slice(0, cap)) lines.push({ t: 'add', text });
    if (del.length > cap || add.length > cap) { truncated = true; lines.push({ t: 'note', text: '（差异较长：仅显示前 ' + cap + ' 行已删 / 已增内容；完整内容请打开文件对照）' }); }
    const contextAfter = a.slice(a.length - suf, a.length - suf + Math.min(2, suf)); for (const text of contextAfter) lines.push({ t: 'same', text });
    return { available: true, changed: del.length > 0 || add.length > 0, beforeExists: snap.existed !== false, afterExists: afterBuf != null, beforeLines: a.length, afterLines: b.length, added: add.length, removed: del.length, truncated, lines };
  }
  prepare({ session, ctx, toolName, args, toolCallId }) {
    if (!WRITE_TOOLS.has(toolName) || !ctx || !ctx.workspacePath) return null;
    const rel = String(args?.path || '').trim(); if (!rel) return null;
    let target; try { target = resolveToolPath(ctx.workspacePath, rel, ctx); } catch { return null; }
    let st = null; try { st = fs.statSync(target); } catch {}
    if (st && !st.isFile()) return null; // 目录或设备不是文件快照目标；让实际工具报错
    let beforeBuffer = null; let restorable = true; let skipReason = null;
    if (st) {
      if (st.size > SNAPSHOT_MAX_BYTES) { restorable = false; skipReason = '原文件超过 2 MB，未保存可恢复的原内容。'; }
      else { try { beforeBuffer = fs.readFileSync(target); } catch (e) { restorable = false; skipReason = '无法读取原文件：' + (e?.message || e); } }
    }
    const action = toolName === 'edit_file' ? 'edit' : (args?.append ? 'append' : 'write');
    return { toolName, toolCallId: toolCallId || null, action, sessionId: session?.id || null, sessionTitle: session?.title || '', workspaceId: session?.workspaceId || null, workspacePath: ctx.workspacePath, targetPath: target, displayPath: relDisplay(ctx.workspacePath, target), existed: !!st, beforeBuffer, restorable, skipReason };
  }
  commit(draft, { protectId = null } = {}) {
    if (!draft) return null;
    const { beforeBuffer = null, ...meta } = draft;
    let afterBuffer = null; let afterStat = null;
    try { afterStat = fs.statSync(meta.targetPath); if (afterStat.isFile() && afterStat.size <= SNAPSHOT_MAX_BYTES) afterBuffer = fs.readFileSync(meta.targetPath); } catch {}
    const id = uid('snap'); const createdAt = nowISO();
    const rec = {
      id, createdAt, kind: meta.kind || 'tool', ...meta,
      beforeSha256: beforeBuffer ? sha256(beforeBuffer) : null,
      beforeSize: beforeBuffer ? beforeBuffer.length : null,
      afterSha256: afterBuffer ? sha256(afterBuffer) : null,
      afterSize: afterStat && afterStat.isFile() ? afterStat.size : null,
      hasBlob: false, restoreCount: 0, restoredAt: null
    };
    if (rec.restorable && beforeBuffer != null) { fs.writeFileSync(this._blob(id), beforeBuffer); rec.hasBlob = true; }
    this.items.unshift(rec);
    while (this.items.length > this.maxItems) { let idx = this.items.length - 1; if (this.items[idx]?.id === protectId) idx--; if (idx < 0) break; const old = this.items.splice(idx, 1)[0]; if (old?.hasBlob) { try { fs.rmSync(this._blob(old.id), { force: true }); } catch {} } }
    this._persist();
    return rec;
  }
  restore(id) {
    if (!SNAPSHOT_ID.test(String(id || ''))) throw snapshotError('快照 ID 无效');
    const snap = this.get(id); if (!snap) throw snapshotError('快照不存在或已被清理', 'not_found', 404);
    if (snap.restorable === false) throw snapshotError('这个快照不可恢复：' + (snap.skipReason || '当时没有保存原内容'), 'not_restorable', 409);
    if (snap.existed && !snap.hasBlob) throw snapshotError('快照内容文件缺失，无法恢复', 'blob_missing', 409);
    const target = path.resolve(String(snap.targetPath || ''));
    let original = null;
    if (snap.existed) { try { original = fs.readFileSync(this._blob(snap.id)); } catch { throw snapshotError('快照内容文件缺失，无法恢复', 'blob_missing', 409); } }
    let st = null; try { st = fs.statSync(target); } catch {}
    if (st && st.isDirectory()) throw snapshotError('目标路径现在是文件夹，不能覆盖回文件：' + snap.displayPath, 'target_is_directory', 409);
    let currentBuf = null; let currentRestorable = true; let currentSkip = null;
    if (st) { if (st.size > SNAPSHOT_MAX_BYTES) { currentRestorable = false; currentSkip = '当前文件超过 2 MB，恢复前状态未能保存为可撤销快照。'; } else { try { currentBuf = fs.readFileSync(target); } catch (e) { currentRestorable = false; currentSkip = '无法读取当前文件，恢复前状态未保存：' + (e?.message || e); } } }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const undo = this.commit({ kind: 'restore', toolName: 'snapshot_restore', toolCallId: null, action: 'restore', sessionId: snap.sessionId, sessionTitle: snap.sessionTitle, workspaceId: snap.workspaceId, workspacePath: snap.workspacePath, targetPath: target, displayPath: snap.displayPath, existed: !!st, beforeBuffer: currentBuf, restorable: currentRestorable, skipReason: currentSkip, restoredFromId: snap.id, reason: '恢复前自动留档 · ' + stamp }, { protectId: snap.id });
    if (snap.existed) { fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, original); } else if (st) fs.rmSync(target, { force: true });
    snap.restoreCount = (snap.restoreCount || 0) + 1; snap.restoredAt = nowISO(); this._persist();
    return { restored: { ...snap }, undoSnapshot: undo ? { ...undo } : null };
  }
}
