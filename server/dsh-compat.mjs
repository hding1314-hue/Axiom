// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileP = promisify(execFile);
const TOOL_NAME = /^[a-z][a-z0-9_]{2,60}$/;

function compatError(message, code = 'dsh_compat_error', status = 400) { const e = new Error(message); e.code = code; e.status = status; return e; }

function normalizeProperty(p) {
  if (!p || typeof p !== 'object') return null;
  const out = { ...p }; delete out.required;
  if (out.properties && out.type === 'object' && out.properties.type !== undefined) return out;
  if (out.properties && out.type === 'object' && !Array.isArray(out.properties)) { const r = dshParametersToJsonSchema(out.properties); out.properties = r.properties; if (r.required) out.required = r.required; }
  return out;
}

// DSH host tools declare parameters as a map of field -> schema; some packages also use plain JSON Schema. Support both for the imported host-only subset.
export function dshParametersToJsonSchema(parameters) {
  if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) return { type: 'object', properties: {} };
  if (parameters.type === 'object' && parameters.properties && typeof parameters.properties === 'object' && !Array.isArray(parameters.properties)) {
    const req = Array.isArray(parameters.required) ? [...parameters.required] : [];
    for (const [k, v] of Object.entries(parameters.properties)) { if (v && v.required === true && !req.includes(k)) req.push(k); if (v && typeof v === 'object') v.required = undefined; }
    const out = { ...parameters, properties: parameters.properties };
    if (req.length) out.required = req; else delete out.required;
    return out;
  }
  const properties = {}; const required = [];
  for (const [key, raw] of Object.entries(parameters)) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) continue;
    if (raw.required === true) required.push(key);
    const p = normalizeProperty(raw); if (p) properties[key] = p;
  }
  const out = { type: 'object', properties, additionalProperties: false };
  if (required.length) out.required = required;
  return out;
}

function inferRisk(def) {
  if (def && (def.risk === 'read' || def.risk === 'write' || def.risk === 'exec')) return def.risk;
  if (def && (def.readOnly === true || def.annotations?.readOnlyHint === true)) return 'read';
  return 'write'; // DSH 没有统一的 Axiom 风险标注；默认按有副作用处理，需审批。
}

function fixtureLogger() {
  const out = {}; for (const level of ['debug', 'info', 'warn', 'error']) out[level] = (...args) => { try { console[level === 'debug' ? 'log' : level]('[DSH 兼容]', ...args); } catch {} };
  return out;
}

export async function registerDshPlugin(api, options = {}) {
  const { entryUrl, packageName = 'DSH plugin', config = {} } = options;
  if (!entryUrl) throw new Error('DSH 兼容入口缺少 entryUrl');
  let mod;
  try { mod = await import(entryUrl + (entryUrl.includes('?') ? '&' : '?') + 'ap=' + Date.now()); }
  catch (e) { const err = compatError('导入 DSH 插件入口失败：' + (e?.message || e) + (e?.code === 'ERR_MODULE_NOT_FOUND' ? '（可能缺少依赖；Axiom 不会装载需要 DSH 运行时或客户端包的插件）' : ''), 'dsh_compat_import_failed'); throw err; }
  const inject = mod.inject;
  const injectList = Array.isArray(inject) ? inject.map(x => typeof x === 'string' ? x : x?.name).filter(Boolean) : [];
  const unsupported = injectList.filter(x => x !== 'tools');
  if (unsupported.length) throw compatError('这个 DSH 插件声明依赖宿主服务 [' + unsupported.join(', ') + ']；Axiom 兼容层只提供 tools 子集，已取消加载。', 'dsh_compat_unsupported');
  let apply = null;
  if (typeof mod.apply === 'function') apply = mod.apply;
  else if (typeof mod.default === 'function') apply = mod.default;
  else if (mod.default && typeof mod.default.apply === 'function') apply = mod.default.apply.bind(mod.default);
  if (!apply) throw compatError('插件入口不是 DSH 的 apply(ctx, config) 形式（也未导出默认函数）。', 'dsh_compat_unsupported');
  const ctx = {
    name: packageName,
    config,
    logger: fixtureLogger(),
    tools: {
      register(def) {
        if (!def || !TOOL_NAME.test(String(def.name || ''))) throw new Error('DSH 插件注册了非法工具名: ' + def?.name);
        if (typeof def.execute !== 'function') throw new Error('DSH 工具 ' + def.name + ' 缺少 execute 函数');
        api.registerTool({
          name: def.name, title: def.title || def.name, description: def.description || '', category: 'DSH 导入', risk: inferRisk(def),
          parameters: dshParametersToJsonSchema(def.parameters),
          handler: async (args, context) => await def.execute(args || {}, context || {})
        });
        return () => {};
      }
    },
    effect(fn) { try { const d = fn(); return typeof d === 'function' ? d : () => {}; } catch (e) { console.warn('[DSH 兼容] effect 回调报错：', e?.message || e); return () => {}; } },
    on() { return () => {}; },
    get() { return undefined; }
  };
  await apply(ctx, config);
}

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } }

function pickExport(pkg) {
  const ex = pkg.exports; let target = null;
  if (typeof ex === 'string') target = ex;
  else if (ex && typeof ex === 'object') {
    let dot = ex['.'] ?? (ex.import || ex.default ? ex : null);
    if (typeof dot === 'string') target = dot;
    else if (dot && typeof dot === 'object') target = dot.import || dot.node || dot.default || Object.values(dot).find(v => typeof v === 'string') || null;
  }
  if (!target) target = pkg.main || 'index.js';
  return String(target).replace(/^\.\//, '');
}

function safeSlug(name) {
  const base = String(name || '').split('/').pop();
  return base.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'plugin';
}

function localeMeta(pkgDir, pkg) {
  for (const loc of ['zh', 'en']) {
    const file = path.join(pkgDir, 'locale', loc + '.json'); const j = readJson(file);
    if (j?.meta) return { title: j.meta.title || '', description: j.meta.description || '' };
  }
  return { title: pkg.displayName || pkg.name || 'DSH 导入插件', description: pkg.description || '从本机 DSH 风格插件包导入的宿主工具。' };
}

export async function installDshBundle({ appRoot, sourcePath, config = {} }) {
  if (typeof sourcePath !== 'string' || !sourcePath.trim()) throw compatError('请填写 DSH 插件包目录或 .tgz 的本地路径');
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw compatError('config 必须是 JSON 对象');
  const sourceAbs = path.resolve(sourcePath.trim());
  let st; try { st = await fsp.stat(sourceAbs); } catch { throw compatError('找不到插件来源：' + sourceAbs); }
  let srcDir = sourceAbs; let tempDir = null;
  try {
    if (st.isFile()) {
      if (!/\.(tgz|tar\.gz)$/i.test(sourceAbs)) throw compatError('只支持本地插件目录或 .tgz 包');
      await fsp.mkdir(path.join(appRoot, '.runtime'), { recursive: true });
      tempDir = await fsp.mkdtemp(path.join(appRoot, '.runtime', 'dsh-import-'));
      const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
      try { await execFileP(tar, ['-xzf', sourceAbs, '-C', tempDir], { windowsHide: true, timeout: 60000 }); }
      catch (e) { throw compatError('解压 .tgz 失败：' + String(e?.stderr || e?.message || e).slice(0, 300)); }
      if (fs.existsSync(path.join(tempDir, 'package.json'))) srcDir = tempDir;
      else { const dirs = (await fsp.readdir(tempDir, { withFileTypes: true })).filter(d => d.isDirectory()).map(d => path.join(tempDir, d.name)); const hit = dirs.find(d => fs.existsSync(path.join(d, 'package.json'))); if (!hit) throw compatError('.tgz 内没有找到 package.json'); srcDir = hit; }
    } else if (!st.isDirectory()) throw compatError('插件来源必须是目录或 .tgz 文件');
    const pkg = readJson(path.join(srcDir, 'package.json'));
    if (!pkg) throw compatError('插件包缺少合法 package.json');
    if (!pkg.dsh?.bundle) throw compatError('这不是 DSH bundle：package.json 缺少 dsh.bundle 声明。普通 npm 包不能直接按 DSH 插件导入。');
    const exObj = pkg.exports && typeof pkg.exports === 'object' ? pkg.exports : {};
    if (exObj['./client'] || pkg.dsh?.client) throw compatError('该 DSH bundle 带 client/Web UI，需 DSH 客户端加载器，不能在 Axiom 中运行；已取消导入。可导入的无 UI 宿主工具子集必须是 Host-only。', 'dsh_compat_unsupported');
    const entry = pickExport(pkg);
    const entryAbs = path.resolve(srcDir, entry);
    if (!entryAbs.startsWith(path.resolve(srcDir) + path.sep) || !fs.existsSync(entryAbs)) throw compatError('DSH bundle 入口不存在：' + entry);
    const pluginsDir = path.join(appRoot, 'plugins'); await fsp.mkdir(pluginsDir, { recursive: true });
    let id = 'dsh-' + safeSlug(pkg.name); let dest = path.join(pluginsDir, id); let n = 1;
    while (fs.existsSync(dest)) { n++; id = 'dsh-' + safeSlug(pkg.name) + '-' + n; dest = path.join(pluginsDir, id); }
    const upstream = path.join(dest, 'upstream'); await fsp.mkdir(dest, { recursive: true });
    await fsp.cp(srcDir, upstream, { recursive: true, force: true, errorOnExist: false });
    const meta = localeMeta(srcDir, pkg);
    const manifest = { id, name: meta.title || pkg.name || id, version: pkg.version || '0.0.0', icon: 'package', accent: '#8ab4ff', description: (meta.description || pkg.description || 'DSH 宿主工具兼容导入').slice(0, 400), author: typeof pkg.author === 'string' ? pkg.author : (pkg.author?.name || 'DSH 导入'), builtin: false, order: 90, managedBy: 'dsh-compat', dshCompat: { packageName: pkg.name || '', sourcePath: sourceAbs, entry, importedAt: new Date().toISOString(), note: 'DSH Host-only 兼容子集：仅 tools 服务 + JSON Schema/DSH 参数 DSL；不加载 client/Web UI 或 DSH 其他服务。' } };
    await fsp.writeFile(path.join(dest, 'plugin.json'), JSON.stringify(manifest, null, 2), 'utf8');
    const adapter = ['import { registerDshPlugin } from \'../../server/dsh-compat.mjs\';', 'export default async function register(api) {', '  return registerDshPlugin(api, { entryUrl: new URL(' + JSON.stringify('./upstream/' + entry.replace(/\\/g, '/')) + ', import.meta.url).href, packageName: ' + JSON.stringify(pkg.name || id) + ', config: ' + JSON.stringify(config) + ' });', '}', ''].join('\n');
    await fsp.writeFile(path.join(dest, 'index.mjs'), adapter, 'utf8');
    // Check for obvious DSH runtime dependencies before returning; actual load happens after this function via pluginManager.loadAll().
    const deps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.peerDependencies || {}) }).filter(x => x.startsWith('@deepseek-ai/') && x !== '@deepseek-ai/dsh-tools');
    const warnings = []; if (deps.length) warnings.push('包声明了 DSH 运行时依赖：' + deps.join('、') + '；加载可能失败（未提供这些 DSH 内部服务）。');
    if (pkg.dependencies && Object.keys(pkg.dependencies).length) warnings.push('外部依赖可能无法解析：Axiom 不会自动 npm install DSH 插件的能力。');
    warnings.push('默认按需审批：DSH 工具若无明确 risk 标记，按 write 风险处理。');
    warnings.push('只导入 Host-only 兼容子集；客户端 UI 与其他 DSH 服务不支持。patch 配置不自动迁移（已使用传入 config）。');
    return { pluginId: id, dir: dest, name: manifest.name, version: manifest.version, warnings, packageName: pkg.name || '' };
  } catch (e) {
    if (e && !e.code) e.code = 'dsh_compat_error';
    throw e;
  } finally { if (tempDir) await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {}); }
}

export async function removeDshBundle({ appRoot, pluginId }) {
  if (!/^dsh-[a-z0-9_-]+$/i.test(String(pluginId || ''))) throw compatError('只能移除通过 DSH 兼容层导入的插件。', 'forbidden', 400);
  const pluginsDir = path.resolve(path.join(appRoot, 'plugins')); const dir = path.resolve(pluginsDir, pluginId);
  if (!dir.startsWith(pluginsDir + path.sep)) throw compatError('插件路径非法');
  const manifest = readJson(path.join(dir, 'plugin.json'));
  if (!manifest || manifest.managedBy !== 'dsh-compat') throw compatError('找不到这个 DSH 导入插件，或它不是兼容层导入的。', 'not_found', 404);
  await fsp.rm(dir, { recursive: true, force: true }); return { ok: true, pluginId };
}

// Exported for tests/verification only: proves the compatibility adapter maps DSH-style parameters.
export function __test_dshCompatShape(parameters) { return dshParametersToJsonSchema(parameters); }
