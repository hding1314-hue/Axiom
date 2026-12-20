// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOLS = JSON.parse(fs.readFileSync(path.join(HERE, 'sculta-tools.json'), 'utf8'));
const WORKER = path.join(HERE, 'sculta_worker.py');
const TITLES = {
  sculta_box: 'Sculta · 盒体', sculta_frustum: 'Sculta · 方台/棱台', sculta_cylinder: 'Sculta · 圆柱',
  sculta_cone: 'Sculta · 圆锥/圆台', sculta_pipe: 'Sculta · 空心管', sculta_sphere: 'Sculta · 球体',
  sculta_torus: 'Sculta · 圆环', sculta_revolve: 'Sculta · 旋转体', sculta_inspect: 'Sculta · 网格体检',
  sculta_compose: 'Sculta · 布尔组合', sculta_parametric: 'Sculta · 参数化模型', sculta_section: 'Sculta · 截面导出',
  sculta_repair: 'Sculta · 修复网格', sculta_simplify: 'Sculta · 简化网格', sculta_render: 'Sculta · 四视图渲染',
  sculta_assemble: 'Sculta · 多零件装配检查', sculta_gear: 'Sculta · 渐开线直齿轮', sculta_fastener: 'Sculta · 紧固件',
  sculta_flange: 'Sculta · 法兰', sculta_coupling: 'Sculta · 联轴器', sculta_spring: 'Sculta · 螺旋弹簧',
  sculta_bearing: 'Sculta · 滚珠轴承示意', sculta_planetary: 'Sculta · 行星齿轮组'
};

function resolveOutputDir(raw, ctx = {}) {
  const workspace = ctx.workspacePath ? path.resolve(String(ctx.workspacePath)) : '';
  if (!workspace) throw new Error('当前会话没有可用的工作区路径，无法保存 Sculta 模型');
  let rel = String(raw || 'reports/sculta').trim().replace(/\\/g, '/');
  if (rel.length > 220) throw new Error('outputDir 最多 220 个字符');
  if (!rel || rel.includes('\0') || /^[a-zA-Z]:/.test(rel) || rel.startsWith('/')) throw new Error('outputDir 必须是工作区内的相对目录（例如 reports/sculta）');
  if (rel.split('/').some(seg => seg === '..')) throw new Error('outputDir 不能包含 ..');
  const abs = path.resolve(workspace, ...rel.split('/'));
  if (abs === workspace || !abs.startsWith(workspace + path.sep)) throw new Error('outputDir 必须位于当前工作区内部');
  return { abs, rel: rel.replace(/^\/+|\/+$/g, '') };
}

function mapPaths(value, abs, rel) {
  if (typeof value === 'string') {
    const absS = abs.replace(/\\/g, '/');
    if (value === abs) return rel;
    if (value.startsWith(abs + '\\') || value.startsWith(abs + '/')) return rel + '/' + value.slice(abs.length).replace(/\\/g, '/').replace(/^\/+/, '');
    if (value.startsWith(absS + '/')) return rel + '/' + value.slice(absS.length).replace(/^\/+/, '');
    return value;
  }
  if (Array.isArray(value)) return value.map(v => mapPaths(v, abs, rel));
  if (value && typeof value === 'object') { const o = {}; for (const [k, v] of Object.entries(value)) o[k] = mapPaths(v, abs, rel); return o; }
  return value;
}

function addFilenames(value) {
  if (Array.isArray(value)) return value.map(addFilenames);
  if (value && typeof value === 'object') {
    const o = value;
    if (typeof o.path === 'string' && o.filename === undefined) {
      const base = o.path.replace(/\\/g, '/').split('/').pop();
      if (/\.(obj|stl|svg|png|json|csv|dxf|step)$/i.test(base)) o.filename = base;
    }
    for (const k of Object.keys(o)) o[k] = addFilenames(o[k]);
    return o;
  }
  return value;
}

function runWorker(req, appRoot) {
  return new Promise((resolve, reject) => {
    const python = path.join(appRoot, 'vendor', 'sculta-rattle', '.venv', 'Scripts', 'python.exe');
    if (!fs.existsSync(python)) return reject(new Error('Sculta 的 Python 环境不存在：' + python + '。请先安装 vendor/sculta-rattle 的依赖。'));
    if (!fs.existsSync(WORKER)) return reject(new Error('Sculta worker 不存在：' + WORKER));
    const child = spawn(python, [WORKER, appRoot], { cwd: HERE, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' } });
    let stdout = '', stderr = '', settled = false;
    const timer = setTimeout(() => { if (settled) return; settled = true; try { child.kill(); } catch {} reject(new Error('Sculta 建模超时（120 秒）')); }, 120000);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => { stdout += d; if (stdout.length > 2000000) stdout = stdout.slice(-2000000); });
    child.stderr.on('data', d => { stderr += d; if (stderr.length > 100000) stderr = stderr.slice(-100000); });
    child.on('error', e => { if (settled) return; settled = true; clearTimeout(timer); reject(new Error('无法启动 Sculta worker：' + e.message)); });
    child.on('close', code => {
      if (settled) return; settled = true; clearTimeout(timer);
      let last = null; try { last = JSON.parse(stdout.trim().split(/\r?\n/).filter(Boolean).pop() || ''); } catch {}
      if (last && last.ok === false) return reject(new Error(last.error || 'Sculta 工具返回错误'));
      if (!last) return reject(new Error('Sculta 没有返回可解析的 JSON：' + ((stderr.trim().split(/\r?\n/).pop() || stdout.trim()).slice(0, 600) || ('退出码 ' + code))));
      if (code !== 0) return reject(new Error('Sculta worker 异常退出（' + code + '）：' + (last.error || stderr.slice(-300))));
      resolve(last);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(req));
  });
}

const GUIDE = [
  'Sculta-Rattle v0.1.0 本地三维建模引擎（Rust 兼容构建）。所有长度使用同一自选单位，Z 轴向上。',
  '流程：基础实体（sculta_box/cyl/...）→ 布尔组合 sculta_compose / 参数化 sculta_parametric → sculta_inspect 检查闭合性 → sculta_render 四视图 → sculta_section 出截面 → sculta_simplify/repair。',
  '先用 sculta_inspect 或 sculta_render(inspect=true) 确认 solid_check_passed 与体积；不要声称未经检查的模型可用于生产。',
  '结果 JSON 中的 path 是工作区相对路径，默认 reports/sculta/（可用 outputDir 指定工作区内的其他相对目录）。',
  'sculta_gear 是 20° 渐开线直齿轮，齿数 18–120；sculta_planetary 返回可交给 sculta_assemble 的 parts。装配检查完成前不能把它当成已做运动学/强度验证。',
  '三维模型只做几何检查；结构强度、热、运动、制造公差需另做工程验证。'
].join('\n');

function register(api) {
  for (const [name, def] of Object.entries(TOOLS)) {
    const parameters = JSON.parse(JSON.stringify(def.parameters || { type: 'object', properties: {} }));
    parameters.properties = parameters.properties || {};
    parameters.properties.outputDir = { type: 'string', description: '可选：工作区内相对输出目录，默认 reports/sculta' };
    api.registerTool({
      name, title: TITLES[name] || name,
      description: 'Sculta-Rattle 本地几何建模：' + (def.description || name),
      category: 'Sculta 三维建模', risk: name === 'sculta_inspect' ? 'read' : 'write',
      parameters,
      handler: async (args, ctx = {}) => {
        const appRoot = ctx.appRoot || path.resolve(HERE, '..', '..');
        const out = resolveOutputDir(args.outputDir, ctx);
        fs.mkdirSync(out.abs, { recursive: true });
        const cleanArgs = { ...args }; delete cleanArgs.outputDir;
        const res = await runWorker({ tool: name, args: cleanArgs, outputDir: out.abs }, appRoot);
        return addFilenames(mapPaths(res, out.abs, out.rel));
      }
    });
  }
  api.registerTool({
    name: 'sculta_guide', title: 'Sculta 三维建模使用指南', description: 'Sculta-Rattle 的本地工作流、单位、文件位置与工程边界（不消耗外部网络，不装其他工具）。',
    category: 'Sculta 三维建模', risk: 'read', parameters: { type: 'object', properties: {} }, handler: async () => GUIDE
  });
}

export default register;
