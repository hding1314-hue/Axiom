// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKER = path.join(HERE, 'viz_worker.py');

/* ───────── 安全表达式求值（递归下降，不使用 eval） ───────── */
const FUNCS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  exp: Math.exp, log: Math.log, ln: Math.log, log10: Math.log10,
  sqrt: Math.sqrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil,
  round: Math.round, sign: Math.sign
};

function compileExpr(src) {
  const s = String(src == null ? '' : src).replace(/\*\*/g, '^');
  if (!s.trim()) throw new Error('表达式不能为空');
  if (s.length > 300) throw new Error('表达式过长（最多 300 字符）');
  let i = 0;
  const skip = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const peek = () => { skip(); return s[i]; };

  function parseExpr() {
    let v = parseTerm();
    for (;;) {
      const c = peek();
      if (c === '+') { i++; const l = v; const r = parseTerm(); v = (x) => l(x) + r(x); }
      else if (c === '-') { i++; const l = v; const r = parseTerm(); v = (x) => l(x) - r(x); }
      else return v;
    }
  }
  function parseTerm() {
    let v = parseUnary();
    for (;;) {
      const c = peek();
      if (c === '*') { i++; const l = v; const r = parseUnary(); v = (x) => l(x) * r(x); }
      else if (c === '/') { i++; const l = v; const r = parseUnary(); v = (x) => l(x) / r(x); }
      else return v;
    }
  }
  function parseUnary() {
    const c = peek();
    if (c === '-') { i++; const r = parseUnary(); return (x) => -r(x); }
    if (c === '+') { i++; return parseUnary(); }
    return parsePower();
  }
  function parsePower() {
    const base = parsePrimary();
    if (peek() === '^') { i++; const ex = parseUnary(); return (x) => Math.pow(base(x), ex(x)); }
    return base;
  }
  function parsePrimary() {
    skip();
    const ch = s[i];
    if (ch === '(') { i++; const v = parseExpr(); if (peek() !== ')') throw new Error('表达式缺少右括号 )'); i++; return v; }
    if (ch !== undefined && /[0-9.]/.test(ch)) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(s.slice(i));
      if (!m) throw new Error('数字格式错误（位置 ' + i + '）');
      i += m[0].length; const num = Number(m[0]);
      return () => num;
    }
    if (ch !== undefined && /[a-zA-Z_]/.test(ch)) {
      const m = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(s.slice(i));
      const name = m[0]; i += name.length;
      if (name === 'x') return (x) => x;
      if (name === 'pi' || name === 'PI') return () => Math.PI;
      if (name === 'e') return () => Math.E;
      if (Object.prototype.hasOwnProperty.call(FUNCS, name)) {
        if (peek() !== '(') throw new Error('函数 ' + name + ' 后面需要括号，例如 ' + name + '(x)');
        i++; const arg = parseExpr();
        if (peek() !== ')') throw new Error('函数 ' + name + ' 缺少右括号 )');
        i++;
        const f = FUNCS[name];
        return (x) => f(arg(x));
      }
      throw new Error('未知标识符: ' + name + '（只允许变量 x、常量 pi/e 与常见函数）');
    }
    throw new Error('表达式语法错误（位置 ' + i + '）: ' + s);
  }

  const fn = parseExpr();
  skip();
  if (i < s.length) throw new Error('表达式末尾有多余内容: ' + s.slice(i));
  return fn;
}

function sampleCurve(fn, xMin, xMax, samples) {
  const xs = [], ys = [];
  for (let k = 0; k < samples; k++) {
    const x = xMin + (xMax - xMin) * k / (samples - 1);
    xs.push(x);
    let y; try { y = fn(x); } catch { y = NaN; }
    ys.push(Number.isFinite(y) ? y : null);
  }
  return { x: xs, y: ys };
}

/* ───────── 最小二乘多项式拟合（中心化法方程 + 主元高斯消元） ───────── */
function solveLinear(A, b) {
  const n = A.length;
  const M = A.map((row, i) => row.concat([b[i]]));
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-13) return null;
    if (piv !== col) { const tmp = M[col]; M[col] = M[piv]; M[piv] = tmp; }
    const pv = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= pv;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      if (!f) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map(row => row[n]);
}

function binom(n, k) {
  let r = 1;
  for (let i = 1; i <= k; i++) r = r * (n - i + 1) / i;
  return r;
}

function polyFit(xs, ys, degree) {
  const n = xs.length;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const ts = xs.map(x => x - mean);
  const m = degree + 1;
  const A = Array.from({ length: m }, () => new Array(m).fill(0));
  const b = new Array(m).fill(0);
  for (let i = 0; i < n; i++) {
    const p = [1];
    for (let k = 1; k <= 2 * degree; k++) p.push(p[k - 1] * ts[i]);
    for (let j = 0; j < m; j++) {
      b[j] += ys[i] * p[j];
      for (let k = 0; k < m; k++) A[j][k] += p[j + k];
    }
  }
  const c = solveLinear(A, b);
  if (!c) throw new Error('拟合失败：法方程退化（例如所有 x 相同）');
  // 换回原始 x 的系数：c[j]*(x-mean)^j 展开
  const coef = new Array(m).fill(0);
  for (let j = 0; j < m; j++) {
    for (let k = 0; k <= j; k++) coef[k] += c[j] * binom(j, k) * Math.pow(-mean, j - k);
  }
  const evalY = (x) => { let s = 0; for (let k = m - 1; k >= 0; k--) s = s * x + coef[k]; return s; };
  let ssres = 0, sstot = 0;
  const ybar = ys.reduce((a, b) => a + b, 0) / n;
  for (let i = 0; i < n; i++) { const r = ys[i] - evalY(xs[i]); ssres += r * r; sstot += (ys[i] - ybar) * (ys[i] - ybar); }
  const r2 = sstot === 0 ? 1 : 1 - ssres / sstot;
  const rmse = Math.sqrt(ssres / n);
  return { coef, evalY, r2, rmse };
}

function fmtNum(v) {
  if (!Number.isFinite(v)) return String(v);
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e-4 && a < 1e5) return String(Number(v.toPrecision(6)));
  return v.toExponential(4).replace('e', 'E');
}

function polyEquation(coef) {
  const parts = [];
  for (let k = coef.length - 1; k >= 0; k--) {
    const v = coef[k];
    if (Math.abs(v) < 1e-12) continue;
    const sign = parts.length === 0 ? (v < 0 ? '-' : '') : (v < 0 ? ' - ' : ' + ');
    const av = Math.abs(v);
    if (k === 0) parts.push(sign + fmtNum(av));
    else if (k === 1) parts.push(sign + fmtNum(av) + '·x');
    else parts.push(sign + fmtNum(av) + '·x^' + k);
  }
  return parts.length ? 'y = ' + parts.join('') : 'y = 0';
}

/* ───────── 输出路径与 Python worker ───────── */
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
    const timer = setTimeout(() => { if (done) return; done = true; try { child.kill(); } catch {} reject(new Error('函数可视化渲染超时（60 秒）')); }, 60000);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => { stdout += d; if (stdout.length > 100000) stdout = stdout.slice(-100000); });
    child.stderr.on('data', d => { stderr += d; if (stderr.length > 200000) stderr = stderr.slice(-200000); });
    child.on('error', e => { if (done) return; done = true; clearTimeout(timer); reject(new Error('无法启动本地绘图运行时：' + e.message)); });
    child.on('close', code => {
      if (done) return; done = true; clearTimeout(timer);
      let last = null; try { last = JSON.parse(stdout.trim().split(/\r?\n/).filter(Boolean).pop() || ''); } catch {}
      if (code === 0 && last?.ok) return resolve(last);
      let err = last?.error || '';
      if (!err) { try { const l = JSON.parse(stderr.trim().split(/\r?\n/).filter(Boolean).pop() || ''); err = l?.error || ''; } catch {} }
      if (!err) err = (stderr.trim().split(/\r?\n/).pop() || '').slice(0, 600) || ('退出码 ' + code);
      reject(new Error('函数可视化失败：' + err));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(spec));
  });
}

function runtimeOf(ctx = {}) {
  const workspacePath = ctx.workspacePath ? path.resolve(String(ctx.workspacePath)) : '';
  if (!workspacePath) throw new Error('当前会话没有可用的工作区路径');
  const appRoot = ctx.appRoot || path.resolve(HERE, '..', '..');
  const python = path.join(appRoot, '.runtime', 'venv', 'Scripts', 'python.exe');
  if (!fs.existsSync(python)) throw new Error('本地绘图运行时未安装：缺少 ' + python);
  if (!fs.existsSync(WORKER)) throw new Error('函数可视化 worker 不存在：' + WORKER);
  return { workspacePath, python };
}

/* ───────── 工具 1：函数曲线 ───────── */
async function functionHandler(args, ctx = {}) {
  const { workspacePath, python } = runtimeOf(ctx);
  const defs = Array.isArray(args.functions) ? args.functions : [];
  if (!defs.length) throw new Error('functions 至少需要一个函数');
  if (defs.length > 8) throw new Error('最多 8 个函数');
  const xMin = Number.isFinite(args.xMin) ? Number(args.xMin) : -10;
  const xMax = Number.isFinite(args.xMax) ? Number(args.xMax) : 10;
  if (!(xMax > xMin)) throw new Error('xMax 必须大于 xMin');
  const samples = Math.max(2, Math.min(2000, Math.trunc(Number(args.samples) || 400)));
  const curves = defs.map((d, i) => {
    const item = typeof d === 'string' ? { expr: d } : (d || {});
    const expr = String(item.expr || '').trim();
    if (!expr) throw new Error('functions[' + i + '].expr 不能为空');
    const fn = compileExpr(expr);
    const cur = sampleCurve(fn, xMin, xMax, samples);
    return { name: String(item.label || expr).slice(0, 80), ...cur };
  });
  const out = resolveOutput(args.outputPath, workspacePath, 'function', ctx);
  fs.mkdirSync(path.dirname(out.abs), { recursive: true });
  const tmp = out.abs + '.part-' + process.pid + '-' + Date.now() + '.png';
  const spec = {
    kind: 'function', curves,
    title: String(args.title || '函数曲线').slice(0, 120),
    xLabel: String(args.xLabel || 'x').slice(0, 80), yLabel: String(args.yLabel || 'y').slice(0, 80),
    theme: args.theme === 'dark' ? 'dark' : 'light', width: args.width || 1400, height: args.height || 800,
    grid: args.grid !== false, logX: args.logX === true, logY: args.logY === true
  };
  try {
    const res = await runWorker(python, tmp, spec);
    fs.renameSync(tmp, out.abs);
    const names = curves.map(c => c.name).join('、');
    return { ok: true, kind: 'function', title: spec.title, path: out.rel, bytes: res.bytes, widthPx: res.widthPx, heightPx: res.heightPx,
      curves: curves.map(c => c.name), xMin, xMax, samples, message: '已绘制函数曲线：' + names + '（x ∈ [' + fmtNum(xMin) + ', ' + fmtNum(xMax) + ']，' + samples + ' 点）。输出 ' + out.rel + '。' };
  } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch {} throw e; }
}

/* ───────── 工具 2：回归 / 多项式拟合 ───────── */
async function regressionHandler(args, ctx = {}) {
  const { workspacePath, python } = runtimeOf(ctx);
  const xs = (args.x || []).map(Number), ys = (args.y || []).map(Number);
  if (xs.length !== ys.length) throw new Error('x 与 y 长度必须一致');
  if (xs.length < 2) throw new Error('至少需要 2 个数据点');
  if (xs.length > 500) throw new Error('最多 500 个数据点');
  if (xs.some(v => !Number.isFinite(v)) || ys.some(v => !Number.isFinite(v))) throw new Error('x/y 含非法数值');
  const degree = Math.max(1, Math.min(5, Math.trunc(Number(args.degree) || 1)));
  if (degree >= xs.length) throw new Error('degree 必须小于数据点数');
  const fit = polyFit(xs, ys, degree);
  const xmin = Math.min(...xs), xmax = Math.max(...xs);
  const nFit = 240; const fx = [], fy = [];
  for (let i = 0; i < nFit; i++) { const xx = xmin + (xmax - xmin) * i / (nFit - 1); fx.push(xx); fy.push(fit.evalY(xx)); }
  const equation = polyEquation(fit.coef);
  const out = resolveOutput(args.outputPath, workspacePath, 'regression', ctx);
  fs.mkdirSync(path.dirname(out.abs), { recursive: true });
  const tmp = out.abs + '.part-' + process.pid + '-' + Date.now() + '.png';
  const spec = {
    kind: 'regression', degree,
    points: { x: xs, y: ys }, fit: { x: fx, y: fy },
    equation, r2: fit.r2, rmse: fit.rmse,
    title: String(args.title || (degree === 1 ? '线性回归' : degree + ' 次多项式拟合')).slice(0, 120),
    xLabel: String(args.xLabel || 'x').slice(0, 80), yLabel: String(args.yLabel || 'y').slice(0, 80),
    theme: args.theme === 'dark' ? 'dark' : 'light', width: args.width || 1400, height: args.height || 800,
    grid: args.grid !== false
  };
  try {
    const res = await runWorker(python, tmp, spec);
    fs.renameSync(tmp, out.abs);
    const kindWord = degree === 1 ? '线性回归' : (degree + ' 次多项式拟合');
    return { ok: true, kind: 'regression', title: spec.title, path: out.rel, bytes: res.bytes, widthPx: res.widthPx, heightPx: res.heightPx,
      degree, n: xs.length, coefficients: fit.coef, equation, r2: fit.r2, rmse: fit.rmse,
      message: kindWord + '：' + equation + '；R² = ' + fit.r2.toFixed(6) + '；RMSE = ' + fmtNum(fit.rmse) + '；n = ' + xs.length + '。输出 ' + out.rel + '。' };
  } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch {} throw e; }
}

const PLOT_FUNCTION_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['functions'],
  properties: {
    ...common,
    functions: { type: 'array', minItems: 1, maxItems: 8, description: '一个或多个函数定义',
      items: { type: 'object', additionalProperties: false, required: ['expr'], properties: {
        expr: { type: 'string', description: '关于 x 的表达式，如 "sin(x)"、"x^2 - 3*x + 1"、"exp(-x^2)"' },
        label: { type: 'string', description: '图例名称，默认用表达式' }
      } } },
    xMin: { type: 'number', description: 'x 下限，默认 -10' },
    xMax: { type: 'number', description: 'x 上限，默认 10' },
    samples: { type: 'integer', minimum: 2, maximum: 2000, description: '采样点数，默认 400' },
    logX: { type: 'boolean', description: 'true 时横轴用对数坐标' },
    logY: { type: 'boolean', description: 'true 时纵轴用对数坐标' }
  }
};

const PLOT_REGRESSION_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['x', 'y'],
  properties: {
    ...common,
    x: { type: 'array', minItems: 2, maxItems: 500, items: { type: 'number' }, description: '自变量数组' },
    y: { type: 'array', minItems: 2, maxItems: 500, items: { type: 'number' }, description: '因变量数组，长度必须与 x 一致' },
    degree: { type: 'integer', minimum: 1, maximum: 5, description: '多项式阶数：1=线性回归（默认），2–5=多项式曲线拟合' }
  }
};

export default function register(api) {
  api.registerTool({
    name: 'plot_function', title: '函数曲线可视化', category: '函数可视化', risk: 'write',
    description: '把一个或多个数学函数 y=f(x) 画成曲线图（PNG 写入工作区，自动在对话中显示）。表达式支持 x、+ - * / ^、括号，常量 pi、e，函数 sin/cos/tan/asin/acos/atan/sinh/cosh/tanh/exp/log/ln/log10/sqrt/abs/floor/ceil/round/sign。例："sin(x)"、"x^2 - 3*x + 1"、"exp(-x^2/2)"。',
    parameters: PLOT_FUNCTION_SCHEMA, handler: functionHandler
  });
  api.registerTool({
    name: 'plot_regression', title: '回归拟合可视化', category: '函数可视化', risk: 'write',
    description: '对一组 (x,y) 数据做最小二乘回归：degree=1 为线性回归（默认），2–5 为多项式曲线拟合。返回拟合方程、R²、RMSE 与系数，并画散点+拟合曲线 PNG（写入工作区，自动在对话中显示）。',
    parameters: PLOT_REGRESSION_SCHEMA, handler: regressionHandler
  });
}
