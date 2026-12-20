// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestServer, makeTempDir, ROOT } from './helpers.mjs';

const norm = p => p.replace(/\\/g, '/');

test('取消工作区沙箱：默认允许工作区外绝对路径读写、搜索、PowerShell 与绘图，显式沙箱仍会拒绝', async () => {
  const t = await startTestServer();
  const outside = makeTempDir('aeropilot-outside-');
  try {
    fs.mkdirSync(path.join(outside, 'nested'), { recursive: true });
    const external = path.join(outside, '外部 数据.txt');
    fs.writeFileSync(external, '第一行：航天 αβγ\n第二行 marker=ok\n', 'utf8');
    const boot = await t.call('/api/bootstrap');
    assert.equal(boot.data.settings.sandbox, false, '沙箱默认应已取消');
    const tools = Object.fromEntries(t.runtime.builtins.map(x => [x.name, x.handler]));
    const ws = t.runtime.workspaceStore.list()[0].path;
    const ctx = { workspacePath: ws, appRoot: ROOT, plugins: t.runtime.pluginManager, sandbox: false };

    const read = await tools.read_file({ path: external }, ctx);
    assert.ok(read.includes(norm(external)), '读取结果应显示规范化绝对路径');
    assert.match(read, /航天 αβγ/);
    const tree = await tools.list_directory({ path: outside, depth: 2 }, ctx);
    assert.ok(tree.startsWith('工作区: ' + norm(outside) + '\n'));
    assert.ok(tree.includes(norm(external)));
    assert.ok(tree.includes(norm(path.join(outside, 'nested')) + '/'));

    const outfile = path.join(outside, 'nested', '生成.txt');
    const wrote = await tools.write_file({ path: outfile, content: '跨工作区写入内容\n' }, ctx);
    assert.ok(wrote.startsWith('已写入 ' + norm(outfile)));
    assert.equal(fs.readFileSync(outfile, 'utf8'), '跨工作区写入内容\n');
    await tools.edit_file({ path: outfile, oldText: '写入', newText: '编辑' }, ctx);
    assert.equal(fs.readFileSync(outfile, 'utf8'), '跨工作区编辑内容\n');
    await tools.write_file({ path: outfile, content: '追加\n', append: true }, ctx);
    assert.equal(fs.readFileSync(outfile, 'utf8'), '跨工作区编辑内容\n追加\n');

    const found = await tools.search_files({ query: '跨工作区编辑', path: outside }, ctx);
    assert.ok(found.startsWith('找到 '));
    assert.ok(found.includes(norm(outfile) + ':1:'));

    const sh = await tools.run_powershell({ command: "Write-Output 'AeroSandbox-航天'; (Get-Location).Path", cwd: outside, timeoutSec: 20 }, ctx);
    assert.equal(sh.ok, true, sh.stderr || 'PowerShell 应执行成功');
    assert.equal(sh.cwd, norm(outside));
    assert.ok(sh.stdout.includes('AeroSandbox-航天'));
    assert.ok(sh.stdout.toLowerCase().includes(outside.toLowerCase()));

    const plot = t.runtime.agent.getTool('plot_line');
    const plotted = await plot.handler({ title: '外部输出图', series: [{ name: 'A', x: [1, 2], y: [2, 3] }], outputPath: path.join(outside, 'nested', 'engine-plot.png') }, ctx);
    assert.equal(plotted.ok, true);
    assert.equal(plotted.path, norm(path.join(outside, 'nested', 'engine-plot.png')));
    assert.ok(fs.statSync(plotted.path).size > 1000);

    const blocked = { ...ctx, sandbox: true };
    assert.throws(() => tools.read_file({ path: external }, blocked), /绝对路径|越出工作区/);
    assert.throws(() => tools.list_directory({ path: outside }, blocked), /绝对路径|越出工作区/);
    assert.throws(() => tools.write_file({ path: outfile, content: '不应写入' }, blocked), /绝对路径|越出工作区/);
    assert.throws(() => tools.edit_file({ path: outfile, oldText: '不', newText: '也' }, blocked), /绝对路径|越出工作区/);
    assert.throws(() => tools.search_files({ query: 'content', path: outside }, blocked), /绝对路径|越出工作区/);
    await assert.rejects(async () => tools.run_powershell({ command: 'Write-Output no', cwd: outside }, blocked), /绝对路径|越出工作区/);
    await assert.rejects(() => plot.handler({ series: [{ name: 'A', x: [1, 2], y: [2, 3] }], outputPath: path.join(outside, 'blocked.png') }, blocked), /绝对路径|相对路径/);
    // 不显式给 sandbox:false 的旧调用保持受限，避免内部预览接口被顺带放开。
    assert.throws(() => tools.read_file({ path: external }, { workspacePath: ws }), /绝对路径|越出工作区/);
    assert.throws(() => tools.read_file({ path: external }, { workspacePath: ws, sandbox: 'no' }), /绝对路径|越出工作区/);
    // 显式沙箱开启时，相对工作区内的正常读取不受影响。
    assert.ok((await tools.list_directory({ path: '.' }, blocked)).includes('README.md'));
  } finally {
    await t.close();
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('工作区预览 API 跟随 sandbox 开关：默认可读绝对路径，开启后拒绝，再关闭恢复', async () => {
  const t = await startTestServer();
  const outside = makeTempDir('aeropilot-outside-api-');
  try {
    const external = path.join(outside, '外部记录.txt');
    fs.writeFileSync(external, 'API 外部预览航天内容\n', 'utf8');
    const png = path.join(outside, '外部图.png');
    const shot = path.join(ROOT, 'docs', 'screenshots', 'overview', 'home.png');
    fs.copyFileSync(fs.existsSync(shot) ? shot : path.join(ROOT, 'assets', 'aeropilot-256.png'), png);
    const wid = 'aero-lab';
    const get = p => t.call('/api/workspaces/' + wid + '/' + p);
    const treeQ = 'tree?path=' + encodeURIComponent(outside) + '&depth=2';
    const fileQ = 'file?path=' + encodeURIComponent(external);
    const rawQ = 'raw?path=' + encodeURIComponent(png);

    let r = await t.call('/api/settings'); assert.equal(r.data.settings.sandbox, false);
    r = await get(treeQ); assert.equal(r.status, 200); assert.ok(r.data.text.includes(norm(external)));
    r = await get(fileQ); assert.equal(r.status, 200); assert.match(r.data.text, /API 外部预览航天内容/);
    r = await get(rawQ); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.ok(Number(r.headers.get('content-length')) > 1000);

    r = await t.call('/api/settings', { method: 'PATCH', body: { sandbox: true } });
    assert.equal(r.status, 200); assert.equal(r.data.settings.sandbox, true);
    r = await get(treeQ); assert.equal(r.status, 400); assert.match(r.data.error, /绝对路径/);
    r = await get(fileQ); assert.equal(r.status, 400); assert.match(r.data.error, /绝对路径/);
    r = await get(rawQ); assert.equal(r.status, 400); assert.match(r.data.error, /相对路径/);
    r = await get('tree?path=.&depth=1'); assert.equal(r.status, 200); assert.match(r.data.text, /README\.md/);
    r = await get('file?path=README.md'); assert.equal(r.status, 200); assert.match(r.data.text, /Axiom/);

    r = await t.call('/api/settings', { method: 'PATCH', body: { sandbox: false } });
    assert.equal(r.status, 200); assert.equal(r.data.settings.sandbox, false);
    r = await get(fileQ); assert.equal(r.status, 200); assert.match(r.data.text, /API 外部预览航天内容/);
  } finally {
    await t.close();
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('Agent 工具上下文遵循 sandbox 设置：默认取消可读外部文件，开启后下一次执行被拒绝', async () => {
  const t = await startTestServer();
  const outside = makeTempDir('aeropilot-outside-agent-');
  try {
    const external = path.join(outside, '外部上下文.txt');
    fs.writeFileSync(external, 'Agent 外部读取内容\n', 'utf8');
    const sresp = await t.call('/api/sessions', { method: 'POST', body: {} });
    assert.equal(sresp.status, 201); const sid = sresp.data.session.id;
    const tool = t.runtime.builtins.find(x => x.name === 'read_file');
    const args = { path: external };
    const mk = id => ({ tc: { id, name: 'read_file', arguments: JSON.stringify(args) }, name: 'read_file', title: '读取文本文件', risk: 'read', status: 'run', args, tool });
    let r = await t.runtime.agent._execute(sid, mk('call_sandbox_default'));
    assert.equal(r.ok, true); assert.match(r.content, /Agent 外部读取内容/);
    let patched = await t.call('/api/settings', { method: 'PATCH', body: { sandbox: true } });
    assert.equal(patched.status, 200); assert.equal(patched.data.settings.sandbox, true);
    r = await t.runtime.agent._execute(sid, mk('call_sandbox_blocked'));
    assert.equal(r.ok, false); assert.match(r.content, /绝对路径|越出工作区/);
    const sess = (await t.call('/api/sessions/' + sid)).data.session;
    assert.ok(sess.messages.some(m => m.toolCallId === 'call_sandbox_default' && m.ok === true));
    assert.ok(sess.messages.some(m => m.toolCallId === 'call_sandbox_blocked' && m.ok === false));
    assert.ok((await t.call('/api/audit')).data.entries.some(e => e.type === 'tool' && e.tool === 'read_file' && e.ok === false));
    // 重新取消沙箱后同一条路径又可通过。
    await t.call('/api/settings', { method: 'PATCH', body: { sandbox: false } });
    r = await t.runtime.agent._execute(sid, mk('call_sandbox_off_again'));
    assert.equal(r.ok, true);
  } finally {
    await t.close();
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('设置与供应商 PATCH 原子提交：中间字段校验失败不留下半更新或落盘', async () => {
  const t = await startTestServer();
  try {
    const file = t.runtime.settingsStore.file;
    const before = (await t.call('/api/settings')).data.settings;
    const diskBefore = fs.readFileSync(file, 'utf8');
    let r = await t.call('/api/settings', { method: 'PATCH', body: { sandbox: true, maxSteps: -1 } });
    assert.equal(r.status, 400);
    let now = (await t.call('/api/settings')).data.settings;
    assert.equal(now.sandbox, before.sandbox); assert.equal(now.maxSteps, before.maxSteps);
    assert.equal(fs.readFileSync(file, 'utf8'), diskBefore);

    r = await t.call('/api/settings', { method: 'PATCH', body: { approvalMode: 'auto', temperature: 5 } });
    assert.equal(r.status, 400);
    now = (await t.call('/api/settings')).data.settings;
    assert.equal(now.approvalMode, before.approvalMode); assert.equal(now.temperature, before.temperature);
    assert.equal(fs.readFileSync(file, 'utf8'), diskBefore);

    r = await t.call('/api/settings', { method: 'PATCH', body: { custom: { assistantName: '不应生效', accent: 'neon' } } });
    assert.equal(r.status, 400);
    now = (await t.call('/api/settings')).data.settings;
    assert.equal(now.custom.assistantName, before.custom.assistantName);
    assert.equal(t.runtime.settingsStore.get().custom.assistantName, before.custom.assistantName);

    r = await t.call('/api/settings', { method: 'PATCH', body: { sandbox: 'yes' } });
    assert.equal(r.status, 400); assert.match(r.data.error, /sandbox.*布尔/);
    r = await t.call('/api/settings', { method: 'PATCH', body: { sandbox: true } });
    assert.equal(r.status, 200); assert.equal(r.data.settings.sandbox, true);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).sandbox, true);

    const beforeDs = now.providers.find(p => p.id === 'deepseek');
    r = await t.call('/api/providers/deepseek', { method: 'PATCH', body: { name: '不应生效的名称', contextWindow: 1 } });
    assert.equal(r.status, 400);
    now = (await t.call('/api/settings')).data.settings;
    const afterDs = now.providers.find(p => p.id === 'deepseek');
    assert.equal(afterDs.name, beforeDs.name);
    assert.equal(afterDs.contextWindow, beforeDs.contextWindow);
    assert.equal(t.runtime.settingsStore.getProvider('deepseek').name, beforeDs.name);

    r = await t.call('/api/providers/deepseek', { method: 'PATCH', body: { name: '不应生效2', baseUrl: 'ftp://bad.example' } });
    assert.equal(r.status, 400);
    assert.equal(t.runtime.settingsStore.getProvider('deepseek').name, beforeDs.name);
  } finally { await t.close(); }
});
