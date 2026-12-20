// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKER = path.join(HERE, 'plot_worker.py');

const common = {
  title: { type: 'string', description: '图表标题，可中文（≤120 字符）' },
  xLabel: { type: 'string', description: '横轴名称与单位' },
  yLabel: { type: 'string', description: '纵轴名称与单位' },
  theme: { type: 'string', enum: ['light', 'dark'], description: 'light 白底适合报告；dark 深色适合界面展示' },
  width: { type: 'integer', minimum: 500, maximum: 3000, description: '图像宽度（px），默认 1400' },
  height: { type: 'integer', minimum: 360, maximum: 2000, description: '图像高度（px），默认 800' },
  grid: { type: 'boolean', description: '是否显示网格，默认 true' },
  outputPath: { type: 'string', description: '可选，PNG 输出路径，默认 reports/plots/<kind>-<时间>.png。路径默认不限于工作区，可写绝对路径或含 ..；开启工作区沙箱时仅限工作区内相对路径。' }
};
const xySeries = {
  type: 'object', additionalProperties: false, required: ['name', 'x', 'y'],
  properties: {
    name: { type: 'string', description: '图例名称' },
    x: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'number' }, description: 'x 数值数组（最多 500 点）' },
    y: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'number' }, description: 'y 数值数组，长度必须与 x 一致' },
    size: { type: 'array', maxItems: 500, items: { type: 'number', minimum: 0 }, description: '散点大小（可选，与 x 等长）' }
  }
};
const barSeries = {
  type: 'object', additionalProperties: false, required: ['name', 'values'],
  properties: { name: { type: 'string', description: '图例名称' }, values: { type: 'array', minItems: 1, maxItems: 30, items: { type: 'number' }, description: '各柱高度，长度等于 categories' } }
};

function makeSchema(kind) {
  if (kind === 'bar') return {
    type: 'object', additionalProperties: false, required: ['categories', 'series'],
    properties: { ...common, categories: { type: 'array', minItems: 1, maxItems: 30, items: { type: 'string' }, description: '类别标签数组（最多 30 类）' },
      series: { type: 'array', minItems: 1, maxItems: 12, items: barSeries, description: '一个或多个柱状系列' }, horizontal: { type: 'boolean', description: 'true 为横向条形图' } }
  };
  if (kind === 'contour') return {
    type: 'object', additionalProperties: false, required: ['x', 'y', 'z'],
    properties: { ...common,
      x: { type: 'array', minItems: 2, maxItems: 200, items: { type: 'number', minimum: 0.000000001 }, description: 'x 网格坐标数组（升序，正数）' },
      y: { type: 'array', minItems: 2, maxItems: 200, items: { type: 'number' }, description: 'y 网格坐标数组' },
      z: { type: 'array', minItems: 2, maxItems: 200, items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 200 }, description: '二维场：外层按 y 行，内层按 x 列，z[y行][x列]' },
      levels: { type: 'integer', minimum: 4, maximum: 60, description: '等值线级数，默认 16' },
      filled: { type: 'boolean', description: 'true 填充色块；false 仅等值线，默认 true' },
      logX: { type: 'boolean', description: 'true 横轴用对数坐标' }, logY: { type: 'boolean', description: 'true 纵轴用对数坐标' },
      colorbarLabel: { type: 'string', description: '色条名称（如 压力 MPa）' } }
  };
  return {
    type: 'object', additionalProperties: false, required: ['series'],
    properties: { ...common, series: { type: 'array', minItems: 1, maxItems: 12, items: xySeries, description: '一个或多个数据系列' }, logY: { type: 'boolean', description: 'true 时纵轴用对数坐标（值必须为正）' } }
  };
}

function defaultName(kind) {
  const d = new Date(); const pad = n => String(n).padStart(2, '0');
  return 'reports/plots/' + kind + '-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '-' + crypto.randomBytes(2).toString('hex') + '.png';
}

function resolveOutput(outputPath, workspacePath, kind, ctx) {
  let rel = String(outputPath || '').trim() || defaultName(kind);
  if (rel.includes('\0')) throw new Error('outputPath 含非法空字符');
  if (rel.length > 500) throw new Error('outputPath 过长（最多 500 字符）');
  const root = path.resolve(workspacePath);
  if (ctx?.sandbox !== false) {
    if (path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) throw new Error('outputPath 必须是工作区相对的相对路径');
    rel = rel.replace(/\\/g, '/');
    const sandboxAbs = path.resolve(root, ...rel.split('/'));
    if (sandboxAbs === root || !sandboxAbs.startsWith(root + path.sep)) throw new Error('outputPath 不能越出工作区');
    if (path.extname(sandboxAbs).toLowerCase() !== '.png') throw new Error('outputPath 必须以 .png 结尾');
    return { abs: sandboxAbs, rel: path.relative(root, sandboxAbs).replace(/\\/g, '/') };
  }
  const abs = path.resolve(root, rel);
  if (path.extname(abs).toLowerCase() !== '.png') throw new Error('outputPath 必须以 .png 结尾');
  const inside = path.relative(root, abs);
  const isInside = inside !== '' && !inside.startsWith('..' + path.sep) && inside !== '..' && !path.isAbsolute(inside);
  return { abs, rel: isInside ? inside.replace(/\\/g, '/') : abs.replace(/\\/g, '/') };
}

function runWorker(python, outPath, spec) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [WORKER, outPath], { windowsHide: true, env: { ...process.env, MPLBACKEND: 'Agg', PYTHONIOENCODING: 'utf-8' } });
    let stdout = ''; let stderr = ''; let done = false;
    const timer = setTimeout(() => { if (done) return; done = true; try { child.kill(); } catch {} reject(new Error('本地绘图超时（60 秒）')); }, 60000);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => { stdout += d; if (stdout.length > 100000) stdout = stdout.slice(-100000); });
    child.stderr.on('data', d => { stderr += d; if (stderr.length > 200000) stderr = stderr.slice(-200000); });
    child.on('error', e => { if (done) return; done = true; clearTimeout(timer); reject(new Error('无法启动本地绘图运行时：' + e.message)); });
    child.on('close', code => {
      if (done) return; done = true; clearTimeout(timer);
      let last = null; try { last = JSON.parse(stdout.trim().split(/\r?\n/).filter(Boolean).pop() || ''); } catch {}
      if (code === 0 && last?.ok) return resolve(last);
      const err = last?.error || (stderr.trim().split(/\r?\n/).pop() || '').slice(0, 600) || ('退出码 ' + code);
      reject(new Error('本地绘图失败：' + err));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(spec));
  });
}

function makeHandler(kind) {
  return async function plotHandler(args, ctx = {}) {
    const workspacePath = ctx.workspacePath ? path.resolve(String(ctx.workspacePath)) : '';
    if (!workspacePath) throw new Error('当前会话没有可用的工作区路径');
    const appRoot = ctx.appRoot || path.resolve(HERE, '..', '..');
    const python = path.join(appRoot, '.runtime', 'venv', 'Scripts', 'python.exe');
    if (!fs.existsSync(python)) throw new Error('本地绘图运行时未安装：缺少 ' + python + '（应位于程序目录的 .runtime\\venv\\Scripts）');
    if (!fs.existsSync(WORKER)) throw new Error('本地绘图 worker 不存在：' + WORKER);
    if (typeof args?.series !== 'undefined' && !Array.isArray(args.series)) throw new Error('series 必须是数组');
    const { abs, rel } = resolveOutput(args.outputPath, workspacePath, kind, ctx);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const tmp = abs + '.part-' + process.pid + '-' + Date.now() + '.png';
    const spec = { kind, title: String(args.title || '').slice(0, 120), xLabel: String(args.xLabel || '').slice(0, 80), yLabel: String(args.yLabel || '').slice(0, 80), theme: args.theme === 'dark' ? 'dark' : 'light', width: args.width || 1400, height: args.height || 800, grid: args.grid !== false };
    if (kind === 'bar') { spec.categories = (args.categories || []).map(x => String(x).slice(0, 40)); spec.horizontal = args.horizontal === true; spec.series = (args.series || []).map(s => ({ name: String(s.name || '').slice(0, 80), values: s.values })); }
    else if (kind === 'contour') { spec.x = args.x; spec.y = args.y; spec.z = args.z; spec.levels = args.levels || 16; spec.filled = args.filled !== false; spec.logX = args.logX === true; spec.logY = args.logY === true; spec.colorbarLabel = String(args.colorbarLabel || 'Z').slice(0, 80); }
    else { spec.series = (args.series || []).map(s => kind === 'scatter' ? ({ name: String(s.name || '').slice(0, 80), x: s.x, y: s.y, size: s.size }) : ({ name: String(s.name || '').slice(0, 80), x: s.x, y: s.y })); spec.logY = args.logY === true; }
    try {
      const res = await runWorker(python, tmp, spec);
      fs.renameSync(tmp, abs);
      return { ok: true, kind, title: spec.title, path: rel, bytes: res.bytes, widthPx: res.widthPx, heightPx: res.heightPx, message: '已在本地生成 PNG 图表。输出路径：' + rel + '。' };
    } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch {} throw e; }
  };
}

const META = {
  line: ['plot_line', '本地折线图', '用本地 matplotlib 绘制折线图并写入工作区 PNG。适合随时间变化、推力曲线、对比多方案。series 每项含 name/x/y；最多 12 系列、每系列 500 点。输出保存到 reports/plots/，需要写文件审批。'],
  scatter: ['plot_scatter', '本地散点图', '用本地 matplotlib 绘制散点图并写入工作区 PNG。适合试验数据相关性、残差、压心/阻力分布。series 每项含 name/x/y，可选 size。输出需要写文件审批。'],
  bar: ['plot_bar', '本地柱状图', '用本地 matplotlib 绘制分组柱状图/条形图并写入工作区 PNG。输入 categories 与 series[{name,values}]；最多 30 类、12 系列。输出需要写文件审批。'],
  contour: ['plot_contour', '本地等值线图', '用本地 matplotlib 绘制二维等值线/填充等值线图并写入工作区 PNG。输入 x(升序、正值)、y 与 z[y行][x列]。适合喷流场、温度/压力分布。输出需要写文件审批。']
};

export default function register(api) {
  for (const kind of ['line', 'scatter', 'bar', 'contour']) {
    const [name, title, description] = META[kind];
    api.registerTool({ name, title, category: '本地绘图', risk: 'write', description, parameters: makeSchema(kind), handler: makeHandler(kind) });
  }
}
