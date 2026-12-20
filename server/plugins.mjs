// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PLUGIN_ID = /^[a-z0-9][a-z0-9_-]{1,40}$/i;
const TOOL_NAME = /^[a-z][a-z0-9_]{2,60}$/;
const SUPERVISOR_ID = /^[a-z][a-z0-9_-]{1,60}$/;

export function parseSkill(text, fallbackName = 'skill') {
  let meta = {};
  let body = String(text || '');
  const m = body.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (m) {
    body = body.slice(m[0].length);
    for (const line of m[1].split(/\r?\n/)) {
      const i = line.indexOf(':');
      if (i < 0) continue;
      const key = line.slice(0, i).trim();
      meta[key] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
    }
  }
  const name = meta.name || fallbackName;
  const title = meta.title || name;
  const description = meta.description || body.split(/\r?\n/).find(l => l.trim())?.slice(0, 160) || '';
  return { name, title, description, content: body.trim(), meta };
}

export class PluginManager {
  constructor({ appRoot, dataDir, stateStore }) {
    this.appRoot = appRoot;
    this.dataDir = dataDir;
    this.stateStore = stateStore;
    this.pluginsDir = path.join(appRoot, 'plugins');
    this.plugins = new Map();
    this.tools = new Map();
    this.skills = new Map();
    this.supervisors = new Map();
    this.errors = [];
    this.loadedAt = null;
  }

  async loadAll() {
    this.plugins = new Map();
    this.tools = new Map();
    this.skills = new Map();
    this.supervisors = new Map();
    this.errors = [];
    if (!fs.existsSync(this.pluginsDir)) { this.loadedAt = new Date().toISOString(); return this.summary(); }
    const entries = fs.readdirSync(this.pluginsDir, { withFileTypes: true }).filter(e => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      try { await this._loadOne(path.join(this.pluginsDir, ent.name)); }
      catch (e) { this.errors.push({ pluginDir: ent.name, error: String(e?.stack || e) }); }
    }
    this.loadedAt = new Date().toISOString();
    return this.summary();
  }

  async _loadOne(dir) {
    const manifestFile = path.join(dir, 'plugin.json');
    if (!fs.existsSync(manifestFile)) return;
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8').replace(/^\uFEFF/, ''));
    const id = String(manifest.id || '').trim();
    if (!PLUGIN_ID.test(id)) throw new Error('插件 id 非法: ' + id);
    if (this.plugins.has(id)) throw new Error('插件 id 重复: ' + id);
    const record = {
      ...manifest, id, dir, tools: [], skills: [], supervisors: [],
      name: manifest.name || id, version: manifest.version || '0.1.0',
      description: manifest.description || '', icon: manifest.icon || 'package',
      accent: manifest.accent || '#5bd7ff', author: manifest.author || 'local',
      builtin: !!manifest.builtin, order: Number(manifest.order) || 100
    };
    const libMap = new Map();
    for (const lib of Array.isArray(manifest.skillLibraries) ? manifest.skillLibraries : []) {
      if (!lib || !PLUGIN_ID.test(String(lib.id || ''))) throw new Error('插件 ' + id + ' 的 skillLibraries 非法');
      if (libMap.has(lib.id)) throw new Error('插件 ' + id + ' 的技能库 id 重复: ' + lib.id);
      libMap.set(lib.id, { id: lib.id, title: String(lib.title || lib.id), description: String(lib.description || '') });
    }
    function walkSkillFiles(root) {
      const out = [];
      for (const ent of fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const full = path.join(root, ent.name);
        if (ent.isDirectory()) out.push(...walkSkillFiles(full));
        else if (ent.isFile() && /\.md$/i.test(ent.name)) out.push(full);
      }
      return out;
    }
    const api = {
      registerTool: (def) => {
        if (!def || !TOOL_NAME.test(String(def.name || ''))) throw new Error('工具名非法: ' + def?.name);
        if (record.tools.some(t => t.name === def.name)) throw new Error('插件 ' + id + ' 内工具名重复: ' + def.name);
        if (!def.parameters || def.parameters.type !== 'object') throw new Error('工具缺少 object JSON Schema: ' + def.name);
        if (typeof def.handler !== 'function') throw new Error('工具缺少 handler: ' + def.name);
        record.tools.push({
          name: def.name, title: def.title || def.name, description: def.description || '',
          category: def.category || '通用', risk: def.risk || 'read',
          parameters: def.parameters, handler: def.handler, pluginId: id
        });
      },
      registerSupervisor: (def) => {
        if (!def || typeof def !== 'object' || Array.isArray(def)) throw new Error('监督器定义必须是对象: ' + id);
        const sid = String(def.id || '');
        if (!SUPERVISOR_ID.test(sid)) throw new Error('监督器 id 非法: ' + sid);
        if (record.supervisors.some(s => s.id === sid)) throw new Error('插件 ' + id + ' 内监督器 id 重复: ' + sid);
        const fn = (k) => (typeof def[k] === 'function' ? def[k] : null);
        record.supervisors.push({ id: sid, pluginId: id, name: String(def.name || sid), description: String(def.description || ''), create: fn('create'), tick: fn('tick'), command: fn('command'), getState: fn('getState'), dispose: fn('dispose'), order: Number(def.order) || 100 });
      }
    };
    const indexFile = path.join(dir, 'index.mjs');
    if (fs.existsSync(indexFile)) {
      const mod = await import(pathToFileURL(indexFile).href + '?v=' + Date.now());
      const register = mod.default || mod.register;
      if (typeof register !== 'function') throw new Error('插件入口缺少默认导出的 register(api): ' + id);
      await register(api);
    }
    const skillDir = path.join(dir, 'skills');
    if (fs.existsSync(skillDir)) {
      const skillFiles = walkSkillFiles(skillDir).sort();
      for (const f of skillFiles) {
        const rel = path.relative(skillDir, f).replace(/\\/g, '/');
        const fallback = rel.replace(/(^|\/)SKILL\.md$/i, '').replace(/\.md$/i, '').split('/').pop();
        const s = parseSkill(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''), fallback);
        if (record.skills.some(x => x.name === s.name)) throw new Error('插件 ' + id + ' 内技能名重复: ' + s.name);
        const library = libMap.size ? (s.meta.library || libMap.keys().next().value) : (s.meta.library || id);
        const lm = libMap.get(library) || { id: library, title: s.meta.libraryTitle || record.name, description: s.meta.libraryDescription || '' };
        if (libMap.size && !libMap.has(library)) throw new Error('技能 ' + s.name + ' 引用了未声明的技能库: ' + library);
        record.skills.push({ name: s.name, title: s.title, description: s.description, content: s.content, pluginId: id, library, libraryTitle: lm.title, libraryDescription: lm.description });
      }
    }
    for (const t of record.tools) if (this.tools.has(t.name)) throw new Error('工具名与其他插件冲突: ' + t.name);
    for (const s of record.skills) if (this.skills.has(s.name)) throw new Error('技能名与其他插件冲突: ' + s.name);
    for (const sup of record.supervisors) if (this.supervisors.has(sup.id)) throw new Error('监督器 id 与其他插件冲突: ' + sup.id);
    this.plugins.set(id, record);
    for (const t of record.tools) this.tools.set(t.name, t);
    for (const s of record.skills) this.skills.set(s.name, s);
    for (const sup of record.supervisors) this.supervisors.set(sup.id, sup);
  }

  isEnabled(id) { return this.plugins.has(id) && this.stateStore.isEnabled(id); }
  publicPlugin(p) {
    return {
      id: p.id, name: p.name, version: p.version, description: p.description, icon: p.icon, accent: p.accent,
      author: p.author, builtin: p.builtin, enabled: this.isEnabled(p.id),
      managedBy: p.managedBy || null, dshCompat: p.dshCompat || null,
      tools: p.tools.map(t => ({ name: t.name, title: t.title, description: t.description, category: t.category, risk: t.risk })),
      skills: p.skills.map(s => ({ name: s.name, title: s.title, description: s.description, library: s.library || p.id, libraryTitle: s.libraryTitle || p.name })),
      supervisors: (p.supervisors || []).map(s => ({ id: s.id, name: s.name, description: s.description })),
      skillLibraries: Array.isArray(p.skillLibraries) ? p.skillLibraries : []
    };
  }
  list() {
    return [...this.plugins.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)).map(p => this.publicPlugin(p));
  }
  getTool(name) { const t = this.tools.get(name); return t && this.isEnabled(t.pluginId) ? t : null; }
  enabledTools() { return [...this.tools.values()].filter(t => this.isEnabled(t.pluginId)); }
  getSkill(name) { const s = this.skills.get(name); return s && this.isEnabled(s.pluginId) ? s : null; }
  getSkillContent(name) { const s = this.getSkill(name); return s ? s.content : null; }
  listSkills() { return [...this.skills.values()].filter(s => this.isEnabled(s.pluginId)).map(s => ({ name: s.name, title: s.title, description: s.description, pluginId: s.pluginId, library: s.library || s.pluginId, libraryTitle: s.libraryTitle || s.pluginId, libraryDescription: s.libraryDescription || '' })); }
  listSkillLibraries() {
    const out = new Map();
    for (const s of this.listSkills()) {
      const id = s.library || s.pluginId;
      if (!out.has(id)) out.set(id, { id, title: s.libraryTitle || id, description: s.libraryDescription || '', skillCount: 0, skills: [] });
      const lib = out.get(id); lib.skillCount++; lib.skills.push({ name: s.name, title: s.title });
    }
    return [...out.values()];
  }
  setEnabled(id, on) {
    const p = this.plugins.get(id);
    if (!p) throw new Error('未知插件: ' + id);
    this.stateStore.setEnabled(id, !!on);
    return this.publicPlugin(p);
  }
  listSupervisors() { return [...this.supervisors.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)).map(s => ({ id: s.id, pluginId: s.pluginId, pluginName: this.plugins.get(s.pluginId)?.name || s.pluginId, name: s.name, description: s.description, enabled: this.isEnabled(s.pluginId) })); }
  enabledSupervisors() { return [...this.supervisors.values()].filter(s => this.isEnabled(s.pluginId)); }
  summary() {
    const list = this.list();
    return {
      total: list.length, enabled: list.filter(p => p.enabled).length,
      toolCount: this.enabledTools().length,
      skillCount: this.listSkills().length,
      supervisorCount: this.listSupervisors().filter(s => s.enabled).length,
      errors: this.errors, loadedAt: this.loadedAt
    };
  }
}
