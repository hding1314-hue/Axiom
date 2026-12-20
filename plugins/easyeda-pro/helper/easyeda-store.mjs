// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Workspace-bounded new-project creation and the owned-session ledger for easyeda-pro.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DEFAULT_PROJECT_CONFIG = {
  defaultSheet: '',
  settings: {
    UNIVERSAL: {
      dataType: 'UNIVERSAL',
      data: {
        allowLibRename: true, defaultNetName: true, wireMultipleNet: true,
        netFlagCrossLayerConnection: true, netLabelCrossPageConnection: true,
        busGenerateNetClass: true, relevanceDisplayRow: 'SINGLE',
        relevanceBelongSchPage: 'NAME', relevanceLocation: 'ZONE',
        multipartCrossLayer: true, nonElectronicAddIntoBom: false, nonElectronicUpdatePcb: false
      }
    }
  }
};

function pad2(n) { return String(n).padStart(2, '0'); }
function localDateText(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}
function localStamp(d) {
  return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
}

// Skeleton accepted by JLCEDA Pro 4.1.126: opening it materialises Board1 -> Schematic1(P1) + PCB1 + Panel1.
// Fields follow an actual local .eprj3 sample; config is the default editor settings.
export function newProjectJson(name, now = new Date()) {
  const owner = crypto.randomBytes(16).toString('hex');
  const stamp = localDateText(now);
  return {
    name, owner_uuid: owner, creator_uuid: owner, created_at: stamp, updated_at: stamp, modifier_uuid: owner,
    content: '', archive: false, cbb_project: 0, thumb: '', ticket: 1, g_ticket: 1, boards: [],
    block_symbol_attrs_groups: {}, default_sheet: '', branch_uuid: '', pcb_count: 0, format: 'folder',
    profile: {
      boards: {}, schematics: {}, sheets: {}, pcbs: {}, panels: {}, blockSymbols: { owner: undefined },
      owner: { uuid: owner }, simSchematics: {}, simulations: {}
    },
    config: JSON.parse(JSON.stringify(DEFAULT_PROJECT_CONFIG))
  };
}

// Remove the accidental placeholder in the profile while keeping the skeleton literal easy to audit.
export function buildProjectJson(name, now = new Date()) {
  const obj = newProjectJson(name, now);
  delete obj.profile.blockSymbols.owner;
  return obj;
}

// Accept only a relative path below the workspace: no drive letters, UNC/root paths, .. or Windows-forbidden chars.
export function normalizeRelativeSubdir(raw, label = '目录') {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error(label + ' 必须是非空字符串');
  const s = raw.trim().replace(/\\/g, '/');
  if (s.startsWith('/') || /^[a-zA-Z]:/.test(s) || s.includes('\0')) throw new Error(label + ' 必须是工作区内的相对目录，不能是绝对路径：' + raw);
  const parts = s.split('/').filter(p => p !== '' && p !== '.');
  if (!parts.length) throw new Error(label + ' 不能是工作区根目录');
  if (parts.some(p => p === '..')) throw new Error(label + ' 不能包含 ..：' + raw);
  if (parts.some(p => /[<>:"|?*\u0000-\u001f]/.test(p))) throw new Error(label + ' 含有 Windows 文件名不支持字符：' + raw);
  return parts.join('/');
}

export function resolveWorkspaceSubdir(workspace, rel) {
  if (typeof workspace !== 'string' || !workspace.trim()) throw new Error('当前会话没有工作区路径，无法创建或导出文件');
  const ws = path.resolve(workspace);
  const normalized = normalizeRelativeSubdir(rel, '目录');
  const abs = path.resolve(ws, ...normalized.split('/'));
  const relBack = path.relative(ws, abs);
  if (!relBack || relBack === '..' || relBack.startsWith('..' + path.sep) || path.isAbsolute(relBack)) throw new Error('目录越出当前工作区：' + rel);
  return { workspace: ws, absolute: abs, relative: normalized };
}

function slugForDir(name) {
  const s = String(name || '').normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '').toLowerCase().slice(0, 40);
  return s || 'easyeda-project';
}

function cleanDisplayName(raw) {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') throw new Error('name 必须是字符串');
  const s = raw.trim();
  if (s.length > 80) throw new Error('name 最多 80 个字符');
  if (/[\u0000-\u001f\u007f]/.test(s)) throw new Error('name 不能包含控制字符');
  return s;
}

// Create a brand-new folder and skeleton .eprj3. Never overwrites: an explicitly supplied directory must not exist.
export function createProjectFolder({ workspace, name, directory, now = new Date() }) {
  if (typeof workspace !== 'string' || !workspace.trim()) throw new Error('当前会话没有工作区路径，无法新建工程');
  const ws = path.resolve(workspace);
  const wantedName = cleanDisplayName(name);
  let relDir;
  const explicit = directory !== undefined && directory !== null && String(directory).trim() !== '';
  if (explicit) {
    relDir = normalizeRelativeSubdir(directory, 'directory');
    const target = resolveWorkspaceSubdir(ws, relDir).absolute;
    if (fs.existsSync(target)) throw new Error('指定的项目目录已存在，拒绝覆盖：' + relDir);
  } else {
    const base = 'easyeda-projects/' + slugForDir(wantedName) + '-' + localStamp(now);
    relDir = base;
    for (let n = 2; fs.existsSync(resolveWorkspaceSubdir(ws, relDir).absolute); n++) relDir = base + '-' + n;
  }
  const info = resolveWorkspaceSubdir(ws, relDir);
  const dirAbs = info.absolute;
  const baseName = path.posix.basename(relDir).replace(/\.eprj3$/i, '') || 'easyeda-project';
  const fname = baseName + '.eprj3';
  const fileAbs = path.join(dirAbs, fname);
  const displayName = wantedName || baseName;
  let made = false;
  try {
    const parent = path.dirname(dirAbs);
    if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
    fs.mkdirSync(dirAbs); made = true;
    fs.writeFileSync(fileAbs, JSON.stringify(buildProjectJson(displayName, now), null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  } catch (e) {
    if (made) { try { fs.rmSync(dirAbs, { recursive: true, force: true }); } catch {} }
    throw new Error('无法创建 EasyEDA Pro 工程目录：' + (e?.message || e));
  }
  return {
    workspace: ws, dirAbs, fileAbs,
    dirRel: path.relative(ws, dirAbs).split(path.sep).join('/'),
    fileRel: path.relative(ws, fileAbs).split(path.sep).join('/'),
    name: displayName
  };
}

// Only removes a directory known to have been created by this plugin inside the same workspace.
export function deleteCreatedProject(workspace, dirAbs) {
  const ws = path.resolve(workspace);
  const abs = path.resolve(dirAbs);
  const rel = path.relative(ws, abs);
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) throw new Error('拒绝移出工作区的清理路径');
  fs.rmSync(abs, { recursive: true, force: true });
}

export function ledgerFilePath(ctx) {
  const dataDir = ctx && ctx.plugins && ctx.plugins.dataDir;
  if (!dataDir) throw new Error('EasyEDA Pro 插件账本不可用：缺少 ctx.plugins.dataDir');
  return path.join(dataDir, 'easyeda-pro-owned-sessions.json');
}

export function readLedger(ctx) {
  const file = ledgerFilePath(ctx);
  if (!fs.existsSync(file)) return { version: 1, sessions: {} };
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { throw new Error('读取 EasyEDA Pro 会话账本失败（文件损坏？）：' + e.message); }
  if (!parsed || typeof parsed !== 'object' || !parsed.sessions || typeof parsed.sessions !== 'object' || Array.isArray(parsed.sessions)) throw new Error('EasyEDA Pro 会话账本格式无效');
  return { version: 1, sessions: parsed.sessions };
}

export function writeLedger(ctx, ledger) {
  const file = ledgerFilePath(ctx);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, sessions: ledger.sessions || {} }, null, 2) + '\n', 'utf8');
  try { fs.renameSync(tmp, file); }
  catch (e) { try { fs.rmSync(tmp, { force: true }); } catch {} throw e; }
}
