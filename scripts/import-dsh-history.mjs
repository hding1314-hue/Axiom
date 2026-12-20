#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import path from 'node:path';
import { readDshDirectory, importDshHistory } from '../server/dsh-import.mjs';

const argv = process.argv.slice(2);
function arg(name) {
  const i = argv.indexOf('--' + name);
  if (i < 0) return '';
  const v = argv[i + 1];
  if (!v || v.startsWith('--')) { console.error('参数 --' + name + ' 缺少值'); process.exit(2); }
  return v;
}
if (argv.includes('--help') || argv.includes('-h')) {
  console.log('用法: node scripts/import-dsh-history.mjs --source <DSH项目会话目录> [--workspace-dir 工作区目录] [--title 标题] [--workspace-name 名称] [--provider deepseek] [--dry-run]');
  process.exit(0);
}
const source = arg('source');
if (!source) { console.error('缺少 --source（DSH 会话目录，只读）'); process.exit(2); }
const appRoot = path.resolve(arg('app-root') || path.join(import.meta.dirname, '..'));
if (argv.includes('--dry-run')) {
  const scan = readDshDirectory(source);
  console.log(JSON.stringify({ fileCount: scan.fileCount, skippedSubagents: scan.skippedSubagents, mainSessions: scan.dialogues.length, sessions: scan.dialogues.map(function (d) { return { id: d.id, title: d.title, createdAt: d.createdAt, blocks: d.blocks.length, chars: d.blocks.reduce(function (n, b) { return n + b.content.length; }, 0) }; }) }, null, 2));
} else {
  const res = importDshHistory({ dshDir: source, appRoot, workspaceDir: arg('workspace-dir') || undefined, title: arg('title') || undefined, workspaceName: arg('workspace-name') || undefined, providerId: arg('provider') || undefined });
  const s = res.session;
  console.log(JSON.stringify({ created: !res.skipped, skippedExisting: res.skipped, sessionId: s.id, title: s.title, workspaceId: s.workspaceId, workspacePath: res.workspace?.path, providerId: s.providerId, messageCount: s.messages.length, stats: res.stats }, null, 2));
}
