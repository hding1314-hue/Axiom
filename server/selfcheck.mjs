// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { nowISO } from './util.mjs';

const BACKUP_PREFIX = 'axiom-backup-';
const BACKUP_SUFFIX = '.json.gz';
const BACKUP_NAME = /^axiom-backup-[0-9A-Za-z_.-]+\.json\.gz$/;
const SAFE_ID = /^[a-z0-9_-]{2,80}$/i;

function backupDir(runtime) { return path.join(runtime.dataDir, 'backups'); }
function backupError(message, status = 400, code = 'backup_invalid') { const e = new Error(message); e.status = status; e.code = code; return e; }
function backupPath(runtime, name) { if (typeof name !== 'string' || !BACKUP_NAME.test(name)) throw backupError('备份名称无效'); const dir = path.resolve(backupDir(runtime)); const full = path.resolve(dir, name); if (path.dirname(full) !== dir) throw backupError('备份名称无效'); return full; }
export function getBackupPolicy(runtime) { const b = runtime.settingsStore?.get?.().backups || {}; const ih = Number(b.intervalHours); const kk = Number(b.keep); return { autoEnabled: b.autoEnabled !== false, intervalHours: (Number.isFinite(ih) && ih >= 1 && ih <= 168) ? ih : 24, keep: (Number.isFinite(kk) && kk >= 1 && kk <= 100) ? Math.floor(kk) : 10 }; }

export function listBackups(runtime) {
  const dir = backupDir(runtime); let names = []; try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter(n => n.startsWith(BACKUP_PREFIX) && n.endsWith(BACKUP_SUFFIX)).map(n => {
    try { const st = fs.statSync(path.join(dir, n)); return { name: n, bytes: st.size, modifiedAt: st.mtime.toISOString() }; } catch { return null; }
  }).filter(Boolean).sort((a,b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

function validateBackupPayload(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw backupError('备份不是有效的 Axiom 备份（缺少 JSON 对象）');
  if (p.format !== 'axiom-backup' || p.formatVersion !== 1) throw backupError('备份格式或版本不受支持（需要 axiom-backup v1）');
  if (!p.settings || typeof p.settings !== 'object' || Array.isArray(p.settings)) throw backupError('备份缺少有效的 settings');
  if (!Array.isArray(p.settings.providers) || !p.settings.providers.every(x => x && typeof x === 'object' && typeof x.id === 'string' && x.id)) throw backupError('备份的供应商设置无效');
  if (!p.settings.providers.some(x => x.id === p.settings.defaultProviderId)) throw backupError('备份的默认供应商不存在');
  if (!Array.isArray(p.workspaces) || !Array.isArray(p.sessions)) throw backupError('备份缺少 workspaces 或 sessions 数组');
  const wsIds = new Set();
  for (const w of p.workspaces) { if (!w || typeof w !== 'object' || !SAFE_ID.test(String(w.id || '')) || typeof w.path !== 'string' || !w.path) throw backupError('备份的工作区条目无效'); if (wsIds.has(w.id)) throw backupError('备份的工作区 ID 重复'); wsIds.add(w.id); }
  const sesIds = new Set(); let messages = 0;
  for (const s of p.sessions) { if (!s || typeof s !== 'object' || !SAFE_ID.test(String(s.id || '')) || !Array.isArray(s.messages)) throw backupError('备份的会话条目无效'); if (sesIds.has(s.id)) throw backupError('备份的会话 ID 重复'); sesIds.add(s.id); messages += s.messages.length; }
  return { workspaces: p.workspaces.length, sessions: p.sessions.length, messages };
}

export function readBackup(runtime, name) {
  const full = backupPath(runtime, name); let st; try { st = fs.statSync(full); } catch { throw backupError('备份文件不存在', 404, 'not_found'); }
  let gz; try { gz = fs.readFileSync(full); } catch { throw backupError('无法读取备份文件'); }
  let buf; try { buf = zlib.gunzipSync(gz); } catch { throw backupError('备份 gzip 解压失败或文件已损坏'); }
  let payload; try { payload = JSON.parse(buf.toString('utf8')); } catch { throw backupError('备份 JSON 解析失败或文件已损坏'); }
  const counts = validateBackupPayload(payload);
  const sha256 = crypto.createHash('sha256').update(gz).digest('hex');
  return { name, bytes: st.size, modifiedAt: st.mtime.toISOString(), createdAt: String(payload.createdAt || st.mtime.toISOString()), appVersion: String(payload.appVersion || ''), counts, sha256, payload };
}

export function verifyBackup(runtime, name) {
  const b = readBackup(runtime, name);
  return { ok: true, valid: true, name: b.name, bytes: b.bytes, modifiedAt: b.modifiedAt, createdAt: b.createdAt, appVersion: b.appVersion, counts: b.counts, sha256: b.sha256, sessions: b.payload.sessions.slice(0, 20).map(s => ({ id: s.id, title: s.title || '', messageCount: (s.messages || []).length })), workspaces: b.payload.workspaces.map(w => ({ id: w.id, name: w.name || '', path: w.path || '' })) };
}

export function rotateBackups(runtime, keep = null) {
  const max = Math.max(1, Math.min(100, Number(keep) || 10)); const all = listBackups(runtime); const removed = [];
  for (const b of all.slice(max)) { try { fs.rmSync(backupPath(runtime, b.name), { force: true }); removed.push(b.name); } catch {} }
  return removed;
}

export function runAutoBackup(runtime, { force = false, now = Date.now() } = {}) {
  const policy = getBackupPolicy(runtime); if (!policy.autoEnabled && !force) return { created: false, skipped: true, reason: 'disabled' };
  const existing = listBackups(runtime);
  if (!force && existing.length) { const newest = Date.parse(existing[0].modifiedAt || ''); if (Number.isFinite(newest) && now - newest < policy.intervalHours * 3600000) return { created: false, skipped: true, reason: 'recent', nextAt: new Date(newest + policy.intervalHours * 3600000).toISOString() }; }
  const backup = createBackup(runtime); const removed = rotateBackups(runtime, policy.keep);
  return { created: true, skipped: false, backup, removed, policy };
}

export function startBackupScheduler(runtime, { tickMs = 30 * 60 * 1000, initialDelayMs = 2500 } = {}) {
  const run = () => { try { return runAutoBackup(runtime); } catch (e) { console.error('[Axiom] 自动备份失败：' + (e?.message || e)); return null; } };
  const first = setTimeout(run, initialDelayMs); first.unref?.();
  const timer = setInterval(run, Math.max(60000, tickMs)); timer.unref?.();
  return () => { clearTimeout(first); clearInterval(timer); };
}

export async function restoreBackup(runtime, name) {
  const backup = readBackup(runtime, name); const p = backup.payload;
  if (runtime.agent?.busy?.size) throw backupError('有会话正在运行，等当前回合结束后再恢复备份。', 409, 'busy');
  const safety = createBackup(runtime, { kind: 'pre-restore' });
  try {
    runtime.settingsStore.settings = JSON.parse(JSON.stringify(p.settings)); runtime.settingsStore.save();
    runtime.workspaceStore.items = JSON.parse(JSON.stringify(p.workspaces)); runtime.workspaceStore._save();
    for (const sm of runtime.sessionStore.list()) { runtime.sessionStore.delete(sm.id); try { runtime.bus?.close?.(sm.id); } catch {} }
    for (const s of p.sessions) runtime.sessionStore.save(JSON.parse(JSON.stringify(s)));
    if (runtime.contextCompression?.setEnabled) { try { await runtime.contextCompression.setEnabled(p.settings?.contextCompression?.enabled === true); } catch {} }
    rotateBackups(runtime, getBackupPolicy(runtime).keep);
    return { ok: true, name, restored: { sessions: p.sessions.length, workspaces: p.workspaces.length, messages: backup.counts.messages }, safetyBackup: safety.name, sha256: backup.sha256 };
  } catch (e) { const err = backupError('恢复过程中失败：' + (e?.message || e) + '；恢复前的安全备份为 ' + safety.name, 500, 'restore_failed'); throw err; }
}

export function runSelfCheck(runtime) {
  const checks = []; const add = (id, label, status, detail) => checks.push({ id, label, status, detail: String(detail || '') });
  try { fs.accessSync(runtime.dataDir, fs.constants.W_OK); add('data_dir', '数据目录可写', 'ok', runtime.dataDir); } catch (e) { add('data_dir', '数据目录可写', 'fail', '无法写入数据目录：' + (e?.message || e)); }
  try { const st = fs.statfsSync(runtime.dataDir); const free = Number(st.bavail) * Number(st.bsize); add('disk_space', '磁盘可用空间', free < 200 * 1024 * 1024 ? 'warn' : 'ok', (Math.round(free / 1024 / 1024) + ' MB 可用（' + path.parse(runtime.dataDir).root + '）。')); } catch (e) { add('disk_space', '磁盘可用空间', 'warn', '无法读取磁盘空间：' + (e?.message || e)); }
  let sessions = []; try { sessions = runtime.sessionStore.list(); add('sessions', '会话存储', 'ok', sessions.length + ' 条会话，共 ' + sessions.reduce((n,s) => n + Number(s.messageCount || 0), 0) + ' 条消息。'); } catch (e) { add('sessions', '会话存储', 'fail', '会话读取失败：' + (e?.message || e)); }
  try {
    const ws = runtime.workspaceStore.list(); const missing = ws.filter(w => !w.path || !fs.existsSync(w.path));
    add('workspaces', '工作区路径', missing.length ? 'warn' : 'ok', ws.length + ' 个工作区' + (missing.length ? '，' + missing.length + ' 个路径不可访问：' + missing.map(w => w.name || w.id).join('、') : '，路径均可访问。'));
  } catch (e) { add('workspaces', '工作区路径', 'fail', '工作区读取失败：' + (e?.message || e)); }
  try {
    const sum = runtime.pluginManager.summary(); const errs = Array.isArray(sum.errors) ? sum.errors : [];
    add('plugins', '插件与工具', errs.length ? 'fail' : 'ok', errs.length ? (errs.length + ' 个插件错误：' + errs.slice(0,3).map(e => e?.pluginId || e?.message || String(e)).join('；')) : (Number(sum.enabled ?? sum.total ?? 0) + ' 个插件已启用；工具 ' + runtime.agent.toolList().length + ' 个、技能 ' + runtime.pluginManager.listSkills().length + ' 项。'));
  } catch (e) { add('plugins', '插件与工具', 'fail', '插件状态读取失败：' + (e?.message || e)); }
  try {
    const cc = runtime.contextCompression.status ? runtime.contextCompression.status() : {};
    if (cc.enabled && !cc.running) add('context_compression', '上下文压缩', 'fail', '已启用但本地代理未运行：' + (cc.error || '未知原因'));
    else add('context_compression', '上下文压缩', 'ok', cc.enabled ? ('本地代理运行中，端口 ' + cc.port + '，版本 ' + cc.version + '。') : '未启用（可选）。');
  } catch (e) { add('context_compression', '上下文压缩', 'fail', '状态读取失败：' + (e?.message || e)); }
  try {
    const entries = runtime.vault.list(); let bad = 0; for (const e of entries) { try { const v = runtime.vault.getSecret(e.id); if (!v) bad++; } catch { bad++; } }
    add('vault', '加密密钥库', bad ? 'fail' : 'ok', entries.length ? (bad ? (bad + ' / ' + entries.length + ' 项无法解密，请检查 Windows 账户或重新保存 Key。') : (entries.length + ' 项 DPAPI 凭据可解密（不显示明文）。')) : '密钥库为空。');
  } catch (e) { add('vault', '加密密钥库', 'fail', '密钥库检查失败：' + (e?.message || e)); }
  const policy = getBackupPolicy(runtime);
  try { const b = listBackups(runtime); if (!b.length) add('backup', '本地备份', 'warn', '尚无本地备份。可点击「立即备份核心数据」。'); else { try { const v = verifyBackup(runtime, b[0].name); const ageH = Math.max(0, Math.round((Date.now() - Date.parse(v.modifiedAt)) / 360000) / 10); add('backup', '本地备份', 'ok', '最近备份 ' + v.name + '（' + v.bytes + ' 字节，SHA-256 ' + v.sha256.slice(0, 16) + '…，' + v.counts.sessions + ' 个会话，' + ageH + ' 小时前，完整性校验通过）。'); } catch (e) { add('backup', '本地备份', 'fail', '最近备份无法通过校验：' + (e?.message || e)); } } } catch (e) { add('backup', '本地备份', 'warn', '备份状态不可读：' + (e?.message || e)); }
  try { const n = runtime.snapshots ? runtime.snapshots.count() : 0; add('snapshots', '写入前文件快照', 'ok', n + ' 条快照记录。'); } catch (e) { add('snapshots', '写入前文件快照', 'warn', '快照状态不可读：' + (e?.message || e)); }
  const warns = checks.filter(c => c.status === 'warn').length, fails = checks.filter(c => c.status === 'fail').length;
  return { ok: fails === 0, at: nowISO(), appVersion: runtime.version || '', checks, warnings: warns, failures: fails, backups: listBackups(runtime).slice(0, 10), backupPolicy: policy };
}

export function createBackup(runtime, { kind = 'manual' } = {}) {
  const dir = backupDir(runtime); fs.mkdirSync(dir, { recursive: true });
  const createdAt = nowISO(); const stamp = createdAt.replace(/[:.]/g, '-').replace('T', '_').slice(0, 19); const nonce = crypto.randomBytes(3).toString('hex');
  const name = BACKUP_PREFIX + stamp + '_' + nonce + BACKUP_SUFFIX;
  const sessions = runtime.sessionStore.list().map(s => runtime.sessionStore.get(s.id)).filter(Boolean);
  const payload = { format: 'axiom-backup', formatVersion: 1, appVersion: runtime.version || '', createdAt, kind, includes: ['settings', 'workspaces', 'sessions'], note: '核心 JSON 数据的本机备份；不包含 DPAPI 密钥密文、会话快照二进制、工作区文件或附件。', settings: runtime.settingsStore.get(), workspaces: runtime.workspaceStore.list(), sessions };
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'), { level: 9 }); const full = path.join(dir, name); const tmp = full + '.tmp-' + process.pid; fs.writeFileSync(tmp, gz); fs.renameSync(tmp, full);
  return { ok: true, name, path: path.join('data', 'backups', name).replace(/\\/g, '/'), bytes: gz.length, createdAt, sessions: sessions.length, workspaces: payload.workspaces.length, sha256: crypto.createHash('sha256').update(gz).digest('hex'), kind };
}
