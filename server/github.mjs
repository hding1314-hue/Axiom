// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import { validateSchema } from './validate.mjs';

export const GITHUB_DEFAULT_BASE = 'https://api.github.com';
const GITHUB_UA = 'Axiom/0.2 (local aerospace workbench)';

function ghError(message, status = 400, code = 'github_error') { const e = new Error(message); e.status = status; e.code = code; return e; }
function cleanBase(base) { return String(base || GITHUB_DEFAULT_BASE).trim().replace(/\/+$/, '') || GITHUB_DEFAULT_BASE; }
function encodePathPart(s) { return encodeURIComponent(String(s)); }

export async function requestGitHub(settings, token, endpoint, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const base = cleanBase(settings?.github?.apiBaseUrl || settings?.apiBaseUrl);
  let url;
  try { url = new URL(base + (endpoint.startsWith('/') ? endpoint : '/' + endpoint)); }
  catch { throw ghError('GitHub API 地址不是合法 URL', 400, 'github_bad_url'); }
  if (options.query && typeof options.query === 'object') {
    for (const [k, v] of Object.entries(options.query)) { if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v)); }
  }
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': GITHUB_UA };
  if (token) headers.Authorization = 'Bearer ' + token;
  let payload;
  if (options.body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(options.body); }
  let res;
  try { res = await fetch(url, { method, headers, body: payload, signal: AbortSignal.timeout(options.timeoutMs || 25000) }); }
  catch (e) { throw ghError('GitHub 网络请求失败：' + (e?.message || e), 502, 'github_network'); }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text.slice(0, 2000); }
  const toNum = (name) => { const n = Number(res.headers.get(name)); return Number.isFinite(n) && n >= 0 ? n : null; };
  const rateLimit = { limit: toNum('x-ratelimit-limit'), remaining: toNum('x-ratelimit-remaining'), reset: toNum('x-ratelimit-reset'), resource: res.headers.get('x-ratelimit-resource') || null };
  if (!res.ok) {
    const detail = data && typeof data === 'object' ? (data.message || '') : String(data || '').slice(0, 200);
    let msg = 'GitHub API 返回 HTTP ' + res.status + (detail ? '：' + detail : '');
    if (res.status === 401) msg = 'GitHub Token 无效、已过期或缺少权限 (HTTP 401)，请在设置中更新 Token。';
    else if (res.status === 403 && rateLimit.remaining === 0) msg = 'GitHub 请求额度已用完，请稍后再试。重置时间：' + (rateLimit.reset ? new Date(rateLimit.reset * 1000).toLocaleString('zh-CN') : '未知');
    else if (res.status === 404) msg += '（仓库、路径或资源不存在，或当前 Token 无权访问）';
    else if (res.status === 403) msg += '（可能是 Token 权限不足或仓库访问受限）';
    else if (res.status === 422) msg += '（请求参数无效，或提交冲突需要 sha）';
    throw ghError(msg, res.status, 'github_http_' + res.status);
  }
  return { data, status: res.status, rateLimit };
}

export async function getGithubStatus(settingsStore, vault) {
  const g = settingsStore.get().github || {};
  const out = { enabled: g.enabled !== false, hasKey: Boolean(g.keyRef), authenticated: false, login: g.login || '', apiBaseUrl: cleanBase(g.apiBaseUrl), rateLimit: null, error: null };
  if (!out.hasKey) { out.message = '尚未保存 Token：可访问公开资源（60 次/小时）；写操作需要 Token。'; }
  let token = '';
  if (g.keyRef) { try { token = vault.getSecret(g.keyRef); } catch (e) { out.error = '已保存的 GitHub Token 无法解密：' + (e?.message || e); return out; } }
  if (g.enabled === false) { out.message = 'GitHub 集成已停用；启用后工具才会提供给模型。'; return out; }
  try {
    if (token) {
      const r = await requestGitHub({ github: g }, token, '/user');
      out.authenticated = true; out.login = r.data?.login || ''; out.name = r.data?.name || ''; out.avatarUrl = r.data?.avatar_url || ''; out.htmlUrl = r.data?.html_url || ''; out.rateLimit = r.rateLimit;
      if (out.login && settingsStore.get().github.login !== out.login) { settingsStore.get().github.login = out.login; settingsStore.save(); }
      out.message = '已连接 GitHub：@' + out.login;
    } else {
      const r = await requestGitHub({ github: g }, '', '/rate_limit'); const core = r.data?.resources?.core;
      out.rateLimit = core ? { limit: core.limit, remaining: core.remaining, reset: core.reset, resource: 'core' } : r.rateLimit;
      out.message = '未保存 Token：匿名只读请求已连通 GitHub。';
    }
  } catch (e) { out.error = e?.message || String(e); out.code = e?.code || 'github_error'; }
  return out;
}

export function createGitHubTools({ settingsStore, vault }) {
  function ctx() {
    const s = settingsStore.get(); const g = s.github || {};
    if (g.enabled === false) throw new Error('GitHub 集成已在设置中停用。');
    let token = ''; if (g.keyRef) { try { token = vault.getSecret(g.keyRef); } catch (e) { throw new Error('GitHub Token 无法解密，请在设置中重新保存。'); } }
    return { settings: s, token };
  }
  function needToken(token) { if (!token) throw new Error('这个 GitHub 操作需要 Token。请在「设置 → GitHub」中加密保存 Personal Access Token；只读公开搜索可不设 Token。'); }
  const repoPath = (a) => '/repos/' + encodePathPart(a.owner) + '/' + encodePathPart(a.repo);
  function shortRepo(d) { return { fullName: d.full_name, htmlUrl: d.html_url, description: d.description, private: d.private, language: d.language, stars: d.stargazers_count, forks: d.forks_count, openIssues: d.open_issues_count, defaultBranch: d.default_branch, updatedAt: d.updated_at, archived: d.archived }; }
  return [
    {
      name: 'github_search_repositories', title: '搜索 GitHub 仓库', category: 'GitHub', pluginId: 'github-native', risk: 'read',
      description: '在 GitHub 上搜索仓库。未配置 Token 也可搜索公开仓库。只返回精简字段（名称、链接、描述、星数、语言等）。',
      parameters: { type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string', minLength: 1, maxLength: 300, description: 'GitHub 搜索语法，例如 "rocket guidance language:python"' }, limit: { type: 'integer', minimum: 1, maximum: 20, description: '结果数，默认 8' }, sort: { type: 'string', enum: ['best-match', 'stars', 'forks', 'updated'], description: '排序方式，默认 best-match' } } },
      handler: async (args) => { const { settings, token } = ctx(); const sort = args.sort === 'best-match' ? undefined : args.sort; const r = await requestGitHub(settings, token, '/search/repositories', { query: { q: args.query, sort, order: sort ? 'desc' : undefined, per_page: Math.min(20, Number(args.limit) || 8) } }); return { totalCount: r.data.total_count, incompleteResults: r.data.incomplete_results, rateLimit: r.rateLimit, items: (r.data.items || []).map(shortRepo) }; }
    },
    {
      name: 'github_get_repository', title: 'GitHub 仓库详情', category: 'GitHub', pluginId: 'github-native', risk: 'read',
      description: '读取指定 GitHub 仓库的元数据（描述、默认分支、星数、许可证、主页等）。',
      parameters: { type: 'object', additionalProperties: false, required: ['owner', 'repo'], properties: { owner: { type: 'string', minLength: 1, maxLength: 100 }, repo: { type: 'string', minLength: 1, maxLength: 100 } } },
      handler: async (args) => { const { settings, token } = ctx(); const r = await requestGitHub(settings, token, repoPath(args)); const d = r.data; return { ...shortRepo(d), homepage: d.homepage, topics: d.topics || [], license: d.license?.spdx_id || null, createdAt: d.created_at, pushedAt: d.pushed_at, sizeKb: d.size, owner: d.owner?.login }; }
    },
    {
      name: 'github_list_issues', title: '列出 GitHub Issue', category: 'GitHub', pluginId: 'github-native', risk: 'read',
      description: '列出仓库的 Issue（不包含 Pull Request）。可按 open / closed / all 状态过滤。',
      parameters: { type: 'object', additionalProperties: false, required: ['owner', 'repo'], properties: { owner: { type: 'string', minLength: 1, maxLength: 100 }, repo: { type: 'string', minLength: 1, maxLength: 100 }, state: { type: 'string', enum: ['open', 'closed', 'all'], description: '默认 open' }, limit: { type: 'integer', minimum: 1, maximum: 30, description: '默认 10' } } },
      handler: async (args) => { const { settings, token } = ctx(); const r = await requestGitHub(settings, token, repoPath(args) + '/issues', { query: { state: args.state || 'open', per_page: Math.min(30, Number(args.limit) || 10) } }); return { rateLimit: r.rateLimit, issues: (r.data || []).filter(x => !x.pull_request).map(x => ({ number: x.number, title: x.title, state: x.state, htmlUrl: x.html_url, author: x.user?.login || null, labels: (x.labels || []).map(l => typeof l === 'string' ? l : l.name), comments: x.comments, createdAt: x.created_at, updatedAt: x.updated_at })) }; }
    },
    {
      name: 'github_get_file', title: '读取 GitHub 仓库文件', category: 'GitHub', pluginId: 'github-native', risk: 'read',
      description: '读取 GitHub 仓库中的文本文件（返回内容和解码后的文本）。大文件会被截断，适合先定位文件再阅读。',
      parameters: { type: 'object', additionalProperties: false, required: ['owner', 'repo', 'path'], properties: { owner: { type: 'string', minLength: 1, maxLength: 100 }, repo: { type: 'string', minLength: 1, maxLength: 100 }, path: { type: 'string', minLength: 1, maxLength: 1000, description: '仓库内相对路径，例如 README.md' }, ref: { type: 'string', maxLength: 200, description: '可选：分支、标签或 commit SHA' } } },
      handler: async (args) => { const { settings, token } = ctx(); const p = String(args.path).replace(/^\/+/, '').split('/').map(encodePathPart).join('/'); const r = await requestGitHub(settings, token, repoPath(args) + '/contents/' + p, { query: { ref: args.ref } }); const d = r.data; if (Array.isArray(d)) return { kind: 'directory', entries: d.map(x => ({ name: x.name, path: x.path, type: x.type, size: x.size, htmlUrl: x.html_url })) }; if (!d || typeof d !== 'object') throw new Error('GitHub 返回了无法识别的文件内容。'); let content = ''; let truncated = false; if (d.encoding === 'base64' && typeof d.content === 'string') { const buf = Buffer.from(d.content.replace(/\s/g, ''), 'base64'); if (buf.includes(0)) { return { path: d.path, sha: d.sha, size: d.size, kind: 'binary', message: '这是二进制文件，不返回正文。' }; } content = buf.toString('utf8'); if (content.length > 24000) { content = content.slice(0, 24000) + '\n…（内容已截断，共 ' + content.length + ' 字符）'; truncated = true; } } return { path: d.path, sha: d.sha, size: d.size, encoding: d.encoding, truncated, htmlUrl: d.html_url, content }; }
    },
    {
      name: 'github_create_issue', title: '创建 GitHub Issue', category: 'GitHub', pluginId: 'github-native', risk: 'write',
      description: '在 GitHub 仓库中创建 Issue。属于写操作，默认需要用户审批。需要已配置具有相应权限的 Token。',
      parameters: { type: 'object', additionalProperties: false, required: ['owner', 'repo', 'title'], properties: { owner: { type: 'string', minLength: 1, maxLength: 100 }, repo: { type: 'string', minLength: 1, maxLength: 100 }, title: { type: 'string', minLength: 1, maxLength: 256 }, body: { type: 'string', maxLength: 20000 }, labels: { type: 'array', maxItems: 20, items: { type: 'string' } } } },
      handler: async (args) => { const { settings, token } = ctx(); needToken(token); const body = { title: args.title }; if (args.body) body.body = args.body; if (Array.isArray(args.labels) && args.labels.length) body.labels = args.labels; const r = await requestGitHub(settings, token, repoPath(args) + '/issues', { method: 'POST', body }); return { number: r.data.number, title: r.data.title, state: r.data.state, htmlUrl: r.data.html_url }; }
    },
    {
      name: 'github_create_or_update_file', title: '写入 GitHub 仓库文件', category: 'GitHub', pluginId: 'github-native', risk: 'write',
      description: '在 GitHub 仓库创建或更新一个文件（会生成一个 commit）。更新已有文件时必须传该文件当前 blob 的 sha；可用 github_get_file 获取。属于写操作，默认需要审批，并且需要 Token。',
      parameters: { type: 'object', additionalProperties: false, required: ['owner', 'repo', 'path', 'message', 'content'], properties: { owner: { type: 'string', minLength: 1, maxLength: 100 }, repo: { type: 'string', minLength: 1, maxLength: 100 }, path: { type: 'string', minLength: 1, maxLength: 1000 }, message: { type: 'string', minLength: 1, maxLength: 500 }, content: { type: 'string', maxLength: 200000 }, sha: { type: 'string', maxLength: 200 }, branch: { type: 'string', maxLength: 200 } } },
      handler: async (args) => { const { settings, token } = ctx(); needToken(token); const p = String(args.path).replace(/^\/+/, '').split('/').map(encodePathPart).join('/'); const body = { message: args.message, content: Buffer.from(args.content, 'utf8').toString('base64') }; if (args.sha) body.sha = args.sha; if (args.branch) body.branch = args.branch; const r = await requestGitHub(settings, token, repoPath(args) + '/contents/' + p, { method: 'PUT', body }); return { commitSha: r.data?.commit?.sha || null, htmlUrl: r.data?.content?.html_url || null, path: r.data?.content?.path || args.path, message: r.data?.commit?.message || args.message }; }
    }
  ];
}

export function validateGithubToolsForTest(tools) { for (const t of tools) validateSchema(t.parameters, {}); return tools.map(t => t.name); }