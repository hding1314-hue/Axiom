// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKER = path.join(HERE, 'rf_worker.py');
const CATEGORY = 'RF 电路仿真';
const READ_TOOLS = new Set(['rf_engine_probe', 'rf_sparam_analyze', 'rf_smith_eval', 'rf_matching', 'rf_microstrip_calc', 'rf_sim_guide']);
const WRITE_TOOLS = new Set(['rf_sparam_simulate', 'rf_circuit_ac']);
const RF_TOOL_NAMES = [...READ_TOOLS, ...WRITE_TOOLS];

const PAIR = { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number' }, description: '[实部, 虚部]；例如 [0.5, -0.25]' };
const COMPLEX_SERIES = { type: 'array', items: PAIR, description: '与 frequenciesHz 等长的复数数组 [[实部,虚部], ...]' };
const NODE_LIST = { type: 'array', items: { type: 'string' }, description: "SPICE 节点名：小写字母/数字/下划线，以字母或下划线开头，最多 32 字符；地节点统一写字符串 '0'。不要使用 gnd 别名。" };
const ELEMENT_LIST = {
  type: 'array', minItems: 1, maxItems: 80,
  description: '受限的集总 R/L/C 或理想无损传输线段。每一项只接受 type + nodes + 对应数值字段；不是自由 SPICE 文本。TLINE 的 nodes 顺序为 [端口1+, 端口1-, 端口2+, 端口2-]；delaySec = 物理长度 / 传播速度 = 长度 * sqrt(εr_eff) / 299792458 秒。',
  items: {
    type: 'object',
    properties: {
      type: { type: 'string', enum: ['R', 'L', 'C', 'TLINE'], description: 'R=串联电阻，L=电感，C=电容，TLINE=四节点理想延迟线（Z0 + 延迟）' },
      nodes: NODE_LIST,
      resistanceOhm: { type: 'number', exclusiveMinimum: 0, description: 'type=R 时必填，电阻 Ω' },
      inductanceH: { type: 'number', exclusiveMinimum: 0, description: 'type=L 时必填，电感 H' },
      capacitanceF: { type: 'number', exclusiveMinimum: 0, description: 'type=C 时必填，电容 F' },
      z0Ohm: { type: 'number', exclusiveMinimum: 0, description: 'type=TLINE 时必填，特征阻抗 Ω' },
      delaySec: { type: 'number', exclusiveMinimum: 0, description: 'type=TLINE 时必填，传播延迟秒；delaySec = 长度√εeff / c' },
    },
    required: ['type', 'nodes'],
  },
};
const SWEEP = {
  type: 'object',
  description: '频率扫描。scale=lin 时 points 是总点数；scale=dec 时 points 是每十倍频点数。startHz==stopHz 时只能 1 点。总点数上限约 2001。',
  properties: {
    scale: { type: 'string', enum: ['lin', 'dec'], description: 'lin 线性或 dec 对数' },
    points: { type: 'integer', minimum: 1, maximum: 1000, description: 'lin=总点数；dec=每十倍频点数（默认 lin 101 / dec 20）' },
    startHz: { type: 'number', exclusiveMinimum: 0, description: '起始频率 Hz' },
    stopHz: { type: 'number', exclusiveMinimum: 0, description: '终止频率 Hz，>= startHz' },
  },
  required: ['scale', 'points', 'startHz', 'stopHz'],
};
const PORTS = {
  type: 'array', minItems: 2, maxItems: 2,
  description: '恰好两个射频口：[{node,z0Ohm},{node,z0Ohm}]，默认 in/out 各 50 Ω。node 不能是 0，两端口节点必须不同。',
  items: { type: 'object', properties: { node: { type: 'string' }, z0Ohm: { type: 'number', exclusiveMinimum: 0 } }, required: ['node', 'z0Ohm'] },
};
const OUTPUT_DIR = { type: 'string', description: '可选：工作区内的相对输出目录，默认 reports/rf-sim。不得为绝对路径或含 ..。实际报告写到该目录下新建的 run-时间-随机/。' };
const BASE_PROPS = { outputDir: OUTPUT_DIR };

function cl(req) { return JSON.parse(JSON.stringify(req)); }

function resolveOutputDir(raw, ctx = {}) {
  if (!ctx.workspacePath) throw new Error('当前会话没有可用的工作区路径，无法保存 RF 仿真结果');
  const workspace = path.resolve(String(ctx.workspacePath));
  let rel = (raw === undefined || raw === null ? 'reports/rf-sim' : String(raw)).trim().replace(/\\/g, '/');
  if (!rel) rel = 'reports/rf-sim';
  rel = rel.replace(/\/+$/, '');
  if (rel.length > 220 || rel.includes('\0')) throw new Error('outputDir 不合法（最多 220 字符、不能含空字符）');
  if (/^[a-zA-Z]:/.test(rel) || rel.startsWith('/')) throw new Error('outputDir 必须是工作区内的相对目录（例如 reports/rf-sim）');
  const segs = rel.split('/');
  if (!segs.length || segs.some(s => !s || s === '.' || s === '..')) throw new Error('outputDir 不能包含空段、. 或 ..');
  const abs = path.resolve(workspace, ...segs);
  if (abs === workspace || !abs.startsWith(workspace + path.sep)) throw new Error('outputDir 必须位于当前工作区内部');
  if (!fs.existsSync(workspace) || !fs.statSync(workspace).isDirectory()) throw new Error('当前工作区路径不存在');
  const wsReal = fs.realpathSync(workspace);
  // Check the nearest existing ancestor BEFORE mkdir so a junction/symlink cannot make us create directories outside.
  let probe = abs;
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) throw new Error('outputDir 无法解析到有效工作区目录');
    probe = parent;
  }
  const probeReal = fs.realpathSync(probe);
  const relProbe = path.relative(wsReal, probeReal);
  if (relProbe.startsWith('..') || path.isAbsolute(relProbe)) throw new Error('outputDir 的符号链接/junction 指向工作区之外，已拒绝');
  fs.mkdirSync(abs, { recursive: true });
  if (!fs.statSync(abs).isDirectory()) throw new Error('outputDir 路径已存在但不是目录');
  const absReal = fs.realpathSync(abs);
  const relAbs = path.relative(wsReal, absReal);
  if (relAbs.startsWith('..') || path.isAbsolute(relAbs)) throw new Error('outputDir 解析后越出工作区（符号链接），已拒绝');
  return { abs: absReal, rel: rel.replace(/\\/g, '/') };
}

function mapPaths(value, abs, rel) {
  if (typeof value === 'string') {
    const norm = value.replace(/\\/g, '/');
    const absNorm = abs.replace(/\\/g, '/');
    if (value === abs) return rel;
    if (norm.startsWith(absNorm + '/') || value.startsWith(abs + path.sep)) return rel + '/' + norm.slice(absNorm.length).replace(/^\/+/, '');
    return value;
  }
  if (Array.isArray(value)) return value.map(v => mapPaths(v, abs, rel));
  if (value && typeof value === 'object') {
    const o = {};
    for (const [k, v] of Object.entries(value)) o[k] = mapPaths(v, abs, rel);
    return o;
  }
  return value;
}

function runWorker(req, appRoot) {
  return new Promise((resolve, reject) => {
    const python = path.join(appRoot, 'tools', 'rf-sim', 'venv', 'Scripts', 'python.exe');
    if (!fs.existsSync(python)) return reject(new Error('RF 仿真 Python 环境不存在：' + python + '。请先运行 tools/rf-sim/install-rf-sim.ps1。'));
    if (!fs.existsSync(WORKER)) return reject(new Error('RF worker 不存在：' + WORKER));
    const child = spawn(python, [WORKER, appRoot], {
      cwd: HERE, windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' },
    });
    let stdout = '', stderr = '', settled = false;
    const timer = setTimeout(() => {
      if (settled) return; settled = true;
      try { child.kill(); } catch {}
      reject(new Error('RF 仿真超时（45 秒），worker 已终止'));
    }, 45000);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => { stdout += d; if (stdout.length > 8000000) stdout = stdout.slice(-8000000); });
    child.stderr.on('data', d => { stderr += d; if (stderr.length > 200000) stderr = stderr.slice(-200000); });
    child.on('error', e => { if (settled) return; settled = true; clearTimeout(timer); reject(new Error('无法启动 RF worker：' + e.message)); });
    child.on('close', code => {
      if (settled) return; settled = true; clearTimeout(timer);
      let last = null;
      try { last = JSON.parse(stdout.trim().split(/\r?\n/).filter(Boolean).pop() || ''); } catch {}
      if (last && last.ok === false) return reject(new Error(last.error || 'RF 工具返回错误'));
      if (!last) return reject(new Error('RF worker 没有返回可解析的 JSON：' + ((stderr.trim().split(/\r?\n/).pop() || stdout.trim()).slice(0, 600) || ('退出码 ' + code))));
      if (code !== 0) return reject(new Error('RF worker 异常退出（' + code + '）：' + (last.error || stderr.slice(-300))));
      resolve(last);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(req));
  });
}

const GUIDE = [
  'Axiom 射频电路仿真 v0.1.0 — 本地 ngspice-47 + scikit-rf 2.3.0（完全离线、无需 GUI）。',
  '先 rf_engine_probe 检查状态；ready=true 且 smokeTest.passed=true 才可声称引擎可用。',
  '数据文件：rf_sparam_analyze 读取当前工作区的 .s1p/.s2p Touchstone，或接收内联 frequenciesHz 与 s11（二端口还须 s21/s12/s22；每个值是 [实部,虚部]）。输出回损/VSWR/插损/相位/Rollett K/Δ/μ1/μ2/稳定判据/MSG/MAG/无源性与互易性。',
  '电路仿真：rf_sparam_simulate（二端口 .sp 线性小信号）和 rf_circuit_ac（单源 .ac）。不要自己拼 SPICE 文本；elements 只接受受限的 R/L/C/TLINE 对象，节点名不能注入命令。结果写入工作区相对 reports/rf-sim/run-*/（circuit.cir、run.log、rfsim.raw、report.json），并映射为相对路径。',
  'rf_sparam_simulate 的 ports 恰好 2 个（默认 in/out，z0=50Ω），sweep={scale:"lin"|"dec",points,startHz,stopHz}；加 noise:true 可得线性二端口 ngspice 噪声结果（nf/nfmin/rn/sopt，不是晶体管大信号噪声模型）。',
  'TLINE 是四节点理想延迟线：nodes 顺序 [端口1+, 端口1-, 端口2+, 端口2-]，需要 z0Ohm 与 delaySec（delaySec=物理长度×sqrt(εr_eff)/299792458）。',
  'rf_smith_eval：传 reflectionCoefficient 或 impedanceOhm 之一（[实,虚]），可选 z0Ohm；返回 Γ、Z、驻波比、回损、失配损耗与电抗性质。rf_matching：理想低通 L 匹配，给定 frequencyHz、loadResistanceOhm、sourceResistanceOhm，实阻负载；验证输入阻抗应回到源阻。',
  'rf_microstrip_calc：微带 Z0/εeff/损耗/导波波长/四分之一波长，可给 widthM，或给 targetZ0Ohm 让它搜索宽度。该模型忽略有限地、过孔、不连续与耦合。',
  '边界：只做线性小信号；没有谐波平衡、大信号 P1dB、晶体管偏置、非线性瞬态或全波 EM。不要称其为完整 RF 设计签核。数值结果必须如实报告；用 1 pF 串联 C @ 1 GHz 等解析结果可交叉验证。',
  '典型顺序：rf_engine_probe → (读 .s2p 分析) → rf_microstrip_calc 算线 → rf_sparam_simulate/rf_circuit_ac 扫频 → rf_smith_eval/rf_matching。'
].join('\n');

const SCHEMAS = {
  rf_engine_probe: { type: 'object', properties: {} },
  rf_sim_guide: { type: 'object', properties: {} },
  rf_sparam_analyze: {
    type: 'object',
    properties: {
      touchstonePath: { type: 'string', description: '工作区相对路径 .s1p 或 .s2p（例如 data/amp.s2p）；与内联参数二选一。' },
      frequenciesHz: { type: 'array', items: { type: 'number' }, description: '内联模式：严格递增正频率数组 Hz；与 s11 等长。' },
      s11: COMPLEX_SERIES, s21: COMPLEX_SERIES, s12: COMPLEX_SERIES, s22: COMPLEX_SERIES,
      referenceImpedanceOhm: { type: 'number', default: 50, description: '内联模式的参考阻抗，默认 50 Ω；Touchstone 模式只报告文件内的参考阻抗。' },
      maxPoints: { type: 'integer', minimum: 1, maximum: 2001, description: '数组返回点数上限（默认 101）；摘要始终用全部点。' },
    },
  },
  rf_sparam_simulate: {
    type: 'object',
    properties: {
      title: { type: 'string', description: '网表标题，最多 120 字符（不能注入控制命令）。' },
      elements: ELEMENT_LIST, ports: PORTS, sweep: SWEEP,
      noise: { type: 'boolean', default: false, description: 'true 则用 ngspice .sp donoise=1 计算线性二端口噪声：nf/nfmin/rn/sopt。' },
      maxPoints: { type: 'integer', minimum: 1, maximum: 2001, description: '返回 series 的采样点数上限（默认 101）。' },
    },
    required: ['elements', 'sweep'],
  },
  rf_circuit_ac: {
    type: 'object',
    properties: {
      title: { type: 'string' }, elements: ELEMENT_LIST, sweep: SWEEP,
      inputNode: { type: 'string', default: 'in', description: 'AC 电压源 V1 接到的输入节点（默认 in）' },
      outputNode: { type: 'string', default: 'out', description: '观察输出电压的节点（默认 out；必须出现在 elements 中）' },
      maxPoints: { type: 'integer', minimum: 1, maximum: 2001, description: '返回 series 的采样点数上限（默认 101）。' },
    },
    required: ['elements', 'sweep'],
  },
  rf_smith_eval: {
    type: 'object',
    properties: {
      z0Ohm: { type: 'number', default: 50, description: '参考特性阻抗 Ω（默认 50）' },
      reflectionCoefficient: PAIR, impedanceOhm: { ...PAIR, description: '[电阻, 电抗] Ω，例如 [50, -20]' },
    },
  },
  rf_matching: {
    type: 'object',
    properties: {
      frequencyHz: { type: 'number', exclusiveMinimum: 0 },
      loadResistanceOhm: { type: 'number', exclusiveMinimum: 0, description: '纯电阻负载（欧姆）' },
      sourceResistanceOhm: { type: 'number', exclusiveMinimum: 0, default: 50, description: '源电阻（欧姆），默认 50' },
    },
    required: ['frequencyHz', 'loadResistanceOhm'],
  },
  rf_microstrip_calc: {
    type: 'object',
    properties: {
      frequencyHz: { type: 'number', exclusiveMinimum: 0 },
      substrateHeightM: { type: 'number', exclusiveMinimum: 0, description: '介质厚度 h（米）' },
      substrateEr: { type: 'number', minimum: 1, description: '相对介电常数 εr' },
      substrateLossTangent: { type: 'number', minimum: 0, maximum: 1, default: 0, description: '损耗角正切 tanδ，默认 0' },
      conductorThicknessM: { type: 'number', minimum: 0, default: 0.000035, description: '导体厚度（米），默认 35e-6' },
      conductorConductivitySm: { type: 'number', exclusiveMinimum: 0, default: 58000000, description: '电导率 S/m，默认 5.8e7（铜）' },
      surfaceRoughnessM: { type: 'number', minimum: 0, default: 0, description: '导体均方根粗糙度（米），默认 0（不建模）' },
      widthM: { type: 'number', exclusiveMinimum: 0, description: '微带宽度（米）。与 targetZ0Ohm 只能提供一个。' },
      targetZ0Ohm: { type: 'number', exclusiveMinimum: 0, description: '目标 Z0 实部 Ω（5–300）；若给此项则不作宽度输入并搜索 microstrip 宽度。' },
    },
    required: ['frequencyHz', 'substrateHeightM', 'substrateEr'],
  },
};

function register(api) {
  for (const name of ['rf_engine_probe', 'rf_sim_guide']) {
    api.registerTool({
      name, title: name === 'rf_engine_probe' ? 'RF · 引擎探针' : 'RF · 仿真指南',
      description: name === 'rf_engine_probe'
        ? '只读：检查 Axiom RF 后端是否就绪（ngspice 47 + scikit-rf 2.3.0），运行 1 pF 串联电容 1 GHz 真实快速验证并报告能力/许可证。'
        : '只读：Axiom 射频电路仿真的确定性工具流程、参数单位、边界与限制。开始 RF 任务前可先读。',
      category: CATEGORY, risk: 'read', parameters: cl(SCHEMAS[name]),
      handler: async (args, ctx = {}) => name === 'rf_sim_guide'
        ? GUIDE
        : runWorker({ tool: name, args: args || {}, workspacePath: ctx.workspacePath || '' }, ctx.appRoot || path.resolve(HERE, '..', '..')),
    });
  }

  for (const name of RF_TOOL_NAMES.filter(n => n !== 'rf_engine_probe' && n !== 'rf_sim_guide')) {
    const isWrite = WRITE_TOOLS.has(name);
    api.registerTool({
      name,
      title: ({
        rf_sparam_analyze: 'RF · S 参数分析', rf_sparam_simulate: 'RF · S 参数电路仿真', rf_circuit_ac: 'RF · 交流小信号仿真',
        rf_smith_eval: 'RF · 史密斯圆图换算', rf_matching: 'RF · L 形阻抗匹配', rf_microstrip_calc: 'RF · 微带线计算',
      })[name],
      description: ({
        rf_sparam_analyze: '只读：读取工作区 .s1p/.s2p Touchstone 或内联 S 参数，计算回损、插损、VSWR、相位、Rollett K、Δ、μ1/μ2、稳定性、MSG/MAG、无源性与互易性。',
        rf_sparam_simulate: '用 ngspice-47 运行受限模板的线性二端口 .sp 小信号 S 参数扫描（可选噪声）。写网表/报告到工作区 reports/rf-sim/run-*。',
        rf_circuit_ac: '用 ngspice-47 运行单 AC 源的小信号 .ac 分析（R/L/C/TLINE），返回 H(f)=V(out)/V(in)、dB/相位与输入阻抗。写工作区报告。',
        rf_smith_eval: '只读：由复反射系数 Γ 计算阻抗/导纳/VSWR/回损/失配损耗，或由复阻抗反算 Γ 与史密斯圆图坐标。',
        rf_matching: '只读：给定频率、实阻负载与源阻，综合理想无损低通 L 匹配网络（串联 L + 并联 C）并验证输入阻抗。',
        rf_microstrip_calc: '只读：scikit-rf 微带线模型计算 Z0、有效介电常数、导体/介质损耗、导波波长与四分之一波长，也可按 targetZ0Ohm 搜索微带宽度。',
      })[name],
      category: CATEGORY, risk: isWrite ? 'write' : 'read', parameters: cl(SCHEMAS[name]),
      handler: async (args, ctx = {}) => {
        const appRoot = ctx.appRoot || path.resolve(HERE, '..', '..');
        const input = { ...(args || {}) };
        if (isWrite) {
          const out = resolveOutputDir(input.outputDir, ctx);
          delete input.outputDir;
          const res = await runWorker({ tool: name, args: input, workspacePath: ctx.workspacePath || '', outputDir: out.abs }, appRoot);
          const mapped = mapPaths(res, out.abs, out.rel);
          mapped.outputDir = out.rel;
          return mapped;
        }
        return runWorker({ tool: name, args: input, workspacePath: ctx.workspacePath || '' }, appRoot);
      },
    });
  }
}

export default register;
