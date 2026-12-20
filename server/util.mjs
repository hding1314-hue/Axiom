// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import crypto from 'node:crypto';

export function uid(prefix = 'id') {
  return prefix + '_' + crypto.randomBytes(6).toString('hex');
}
export function nowISO() { return new Date().toISOString(); }

export function asString(v, fallback = '') {
  return typeof v === 'string' ? v : fallback;
}

export function truncate(s, max = 2000) {
  s = String(s ?? '');
  return s.length > max ? s.slice(0, max) + '\n…[已截断，原长 ' + s.length + ' 字符]' : s;
}

export function safeFilePart(s) {
  return String(s).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
}

export function parseArgs(json, fallback = {}) {
  if (json == null || json === '') return fallback;
  if (typeof json === 'object') return json;
  try { const v = JSON.parse(json); return v && typeof v === 'object' ? v : fallback; } catch { return fallback; }
}

export function simpleSlug(name) {
  const s = String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s || 'workspace';
}

export function formatBytes(n) {
  if (!Number.isFinite(n)) return '';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}

export function makeTitle(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '新任务';
  const max = 28;
  return clean.length > max ? clean.slice(0, max) + '…' : clean;
}
