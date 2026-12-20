// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom 桌面入口：在当前 Electron 进程内启动仅监听 127.0.0.1 的本地服务，并打开独立窗口。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, Menu, dialog, shell, ipcMain, session, WebContentsView } from 'electron';
import { normalizeBrowserAddress } from './browser-address.mjs';
import { createRuntime, createHttpServer, applyProxyFromSettings, APP_VERSION } from './server/app.mjs';
import { startBackupScheduler } from './server/selfcheck.mjs';

const appRoot = path.dirname(fileURLToPath(import.meta.url));
const host = '127.0.0.1';
// 浏览器内核的缓存、会话存储等也固定放在 I 盘项目目录内，避免在新机器上占用系统盘。
app.setPath('userData', path.join(appRoot, '.runtime', 'electron-user-data'));
try { app.setPath('sessionData', path.join(appRoot, '.runtime', 'electron-user-data')); } catch {}
const isSmoke = process.argv.includes('--smoke-test');
const dataDir = process.env.AEROPILOT_DATA_DIR ? path.resolve(process.env.AEROPILOT_DATA_DIR) : path.join(appRoot, 'data');
const runtimeFile = path.join(dataDir, 'runtime.json');
let runtime = null; let httpServer = null; let mainWindow = null; let bootedUrl = null; let stopping = false; let stopBackupScheduler = null;
let browserView = null; let browserState = { started: false, url: '', title: '', loading: false, error: null };

function getPreferredPort() {
  const n = Number(process.env.AEROPILOT_PORT);
  return Number.isInteger(n) && n >= 0 && n < 65536 ? n : 18765;
}
function listenOnce(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => { server.off('listening', onListening); reject(err); };
    const onListening = () => { server.off('error', onError); resolve(); };
    server.once('error', onError); server.once('listening', onListening); server.listen(port, host);
  });
}
async function bootBackend() {
  fs.mkdirSync(dataDir, { recursive: true });
  runtime = await createRuntime({ appRoot, dataDir });
  applyProxyFromSettings(runtime.settingsStore.get());
  httpServer = createHttpServer(runtime);
  const preferred = getPreferredPort();
  let port;
  try { await listenOnce(httpServer, preferred); port = httpServer.address().port; }
  catch (err) {
    if (err && err.code === 'EADDRINUSE') throw new Error('本地端口 ' + preferred + ' 已被占用。可能已有 Axiom 或其它程序在使用；请先运行 stop.cmd，或关闭占用该端口的程序。');
    throw err;
  }
  runtime.port = port; bootedUrl = 'http://' + host + ':' + port;
  fs.writeFileSync(runtimeFile, JSON.stringify({ pid: process.pid, host, port, url: bootedUrl, version: APP_VERSION, startedAt: runtime.startedAt, mode: 'desktop' }, null, 2));
  console.log('[Axiom Desktop] ' + APP_VERSION + ' 本地服务 ' + bootedUrl + '（仅 127.0.0.1），数据目录 ' + dataDir);
  try { stopBackupScheduler = startBackupScheduler(runtime); } catch (err) { console.error('[Axiom Desktop] 自动备份调度启动失败：' + (err?.message || err)); }
  try { runtime.supervisorHost?.start?.(); } catch (err) { console.error('[Axiom Desktop] 监督器调度启动失败：' + (err?.message || err)); }
}
function openExternalSafe(url) {
  try { const u = new URL(url); if (u.protocol === 'http:' || u.protocol === 'https:') void shell.openExternal(u.href); } catch {}
}
function isHttpBrowserUrl(value) {
  try { const u = new URL(value); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; }
}
function browserSnapshot() {
  let canGoBack = false; let canGoForward = false;
  try {
    if (browserView && browserView.webContents && !browserView.webContents.isDestroyed()) {
      const nav = browserView.webContents.navigationHistory;
      canGoBack = !!nav.canGoBack(); canGoForward = !!nav.canGoForward();
    }
  } catch {}
  return { started: !!browserState.started, url: browserState.url || '', title: browserState.title || '', loading: !!browserState.loading, error: browserState.error || null, canGoBack, canGoForward };
}
function emitBrowserState() {
  try { if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send('aeropilot:browser-state', browserSnapshot()); } catch {}
}
function ensureBrowserView() {
  try { if (browserView && !browserView.webContents.isDestroyed()) return browserView; } catch {}
  browserView = null;
  const browserSession = session.fromPartition('persist:aeropilot-web');
  browserSession.setPermissionRequestHandler((_webContents, _permission, callback) => { try { callback(false); } catch {} });
  browserSession.setPermissionCheckHandler(() => false);
  const view = new WebContentsView({ webPreferences: { partition: 'persist:aeropilot-web', contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, spellcheck: false } });
  view.setBackgroundColor('#ffffff');
  try { view.setBorderRadius(12); } catch {}
  view.setVisible(false);
  mainWindow.contentView.addChildView(view);
  browserView = view;
  const wc = view.webContents;
  try { wc.setUserAgent(wc.getUserAgent().replace(/\sElectron\/\S+/g, '').replace(/\saeropilot\/\S+/gi, '').trim()); } catch {}
  wc.setWindowOpenHandler(({ url }) => {
    if (isHttpBrowserUrl(url)) {
      setTimeout(() => { try { if (browserView === view && !wc.isDestroyed()) void wc.loadURL(url).catch(() => {}); } catch {} }, 0);
    }
    return { action: 'deny' };
  });
  wc.on('will-navigate', (details) => {
    try {
      if (!details.isMainFrame) return;
      if (!isHttpBrowserUrl(details.url)) { details.preventDefault(); browserState.error = '已拦截非网页地址（仅支持 http/https）：' + String(details.url || '').slice(0, 200); browserState.loading = false; emitBrowserState(); }
    } catch {}
  });
  wc.on('will-redirect', (details) => {
    try {
      if (!details.isMainFrame) return;
      if (!isHttpBrowserUrl(details.url)) { details.preventDefault(); browserState.error = '已拦截跳转到非网页地址（仅支持 http/https）：' + String(details.url || '').slice(0, 200); browserState.loading = false; emitBrowserState(); }
    } catch {}
  });
  wc.on('did-start-navigation', (details) => {
    if (details && details.isMainFrame && !details.isSameDocument) { browserState.error = null; browserState.loading = true; }
    emitBrowserState();
  });
  wc.on('did-start-loading', () => { browserState.loading = true; emitBrowserState(); });
  wc.on('did-stop-loading', () => { browserState.loading = false; emitBrowserState(); });
  wc.on('did-navigate', (_event, url) => { if (isHttpBrowserUrl(url)) { browserState.url = url; } emitBrowserState(); });
  wc.on('did-navigate-in-page', (_event, url, isMainFrame) => { if (isMainFrame && isHttpBrowserUrl(url)) { browserState.url = url; emitBrowserState(); } });
  wc.on('page-title-updated', (event, title) => { try { event.preventDefault(); } catch {} browserState.title = String(title || '').slice(0, 300); emitBrowserState(); });
  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    browserState.error = '网页加载失败（' + errorCode + '）：' + (errorDescription || '未知错误') + (validatedURL ? ' · ' + validatedURL : '');
    browserState.loading = false; emitBrowserState();
  });
  wc.on('render-process-gone', (_event, details) => { browserState.error = '网页渲染进程已退出：' + ((details && details.reason) || 'unknown'); browserState.loading = false; emitBrowserState(); });
  return view;
}
function browserNavigate(input) {
  let address;
  try { address = normalizeBrowserAddress(input); } catch (err) { return { ok: false, error: (err && err.message) || '无效地址', state: browserSnapshot() }; }
  let view;
  try { view = ensureBrowserView(); } catch (err) { return { ok: false, error: '无法创建内嵌浏览器：' + ((err && err.message) || err), state: browserSnapshot() }; }
  browserState.started = true; browserState.url = address; browserState.title = ''; browserState.loading = true; browserState.error = null; emitBrowserState();
  try {
    view.webContents.loadURL(address).catch((err) => {
      if (browserView !== view) return;
      if (err && err.code === 'ERR_ABORTED') return;
      browserState.loading = false; browserState.error = '网页加载失败：' + ((err && err.message) || '未知错误'); emitBrowserState();
    });
  } catch (err) { browserState.loading = false; browserState.error = '网页加载失败：' + ((err && err.message) || err); emitBrowserState(); return { ok: false, error: browserState.error, state: browserSnapshot() }; }
  return { ok: true, state: browserSnapshot() };
}
function browserCommand(name) {
  if (!['back', 'forward', 'reload', 'stop'].includes(name)) return { ok: false, error: '未知的浏览命令', state: browserSnapshot() };
  if (!browserView || browserView.webContents.isDestroyed()) return { ok: false, error: '还没有打开网页', state: browserSnapshot() };
  try {
    const wc = browserView.webContents; const nav = wc.navigationHistory;
    if (name === 'back') { if (!nav.canGoBack()) return { ok: false, error: '没有上一页', state: browserSnapshot() }; nav.goBack(); }
    else if (name === 'forward') { if (!nav.canGoForward()) return { ok: false, error: '没有下一页', state: browserSnapshot() }; nav.goForward(); }
    else if (name === 'reload') { if (!browserState.started) return { ok: false, error: '还没有打开网页', state: browserSnapshot() }; browserState.error = null; browserState.loading = true; wc.reload(); emitBrowserState(); }
    else if (name === 'stop') { wc.stop(); browserState.loading = false; emitBrowserState(); }
    return { ok: true, state: browserSnapshot() };
  } catch (err) { return { ok: false, error: (err && err.message) || '浏览操作失败', state: browserSnapshot() }; }
}
function setBrowserBounds(input) {
  if (!input || typeof input !== 'object') return { ok: false, error: '缺少预览区域尺寸' };
  if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, error: '主窗口未就绪' };
  const raw = [input.x, input.y, input.width, input.height].map(Number);
  if (!raw.every(Number.isFinite)) return { ok: false, error: '预览区域尺寸无效' };
  const maxW = Math.max(1, Math.round(mainWindow.getContentBounds().width));
  const maxH = Math.max(1, Math.round(mainWindow.getContentBounds().height));
  const x = Math.max(0, Math.min(Math.round(raw[0]), maxW - 1)); const y = Math.max(0, Math.min(Math.round(raw[1]), maxH - 1));
  const width = Math.min(Math.round(raw[2]), maxW - x); const height = Math.min(Math.round(raw[3]), maxH - y);
  if (width < 40 || height < 40) return { ok: false, error: '预览区域过小' };
  try { const view = ensureBrowserView(); view.setBounds({ x, y, width, height }); view.setVisible(true); return { ok: true, state: browserSnapshot() }; }
  catch (err) { return { ok: false, error: '无法显示内嵌浏览器：' + ((err && err.message) || err) }; }
}
function registerBrowserIpc() {
  const trusted = (event) => !!(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
  ipcMain.handle('aeropilot:browser-show', (event, bounds) => { if (!trusted(event)) throw new Error('未授权的调用'); return setBrowserBounds(bounds); });
  ipcMain.handle('aeropilot:browser-hide', (event) => { if (!trusted(event)) throw new Error('未授权的调用'); try { if (browserView && !browserView.webContents.isDestroyed()) browserView.setVisible(false); } catch {} return { ok: true, state: browserSnapshot() }; });
  ipcMain.handle('aeropilot:browser-navigate', (event, input) => { if (!trusted(event)) throw new Error('未授权的调用'); return browserNavigate(input); });
  ipcMain.handle('aeropilot:browser-command', (event, name) => { if (!trusted(event)) throw new Error('未授权的调用'); return browserCommand(String(name || '')); });
  ipcMain.handle('aeropilot:browser-get-state', (event) => { if (!trusted(event)) throw new Error('未授权的调用'); return { ok: true, state: browserSnapshot() }; });
  ipcMain.handle('aeropilot:browser-open-external', (event) => { if (!trusted(event)) throw new Error('未授权的调用'); if (isHttpBrowserUrl(browserState.url)) { openExternalSafe(browserState.url); return { ok: true }; } return { ok: false, error: '当前没有可打开的网页' }; });
}
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440, height: 960, minWidth: 960, minHeight: 640, show: false,
    backgroundColor: '#050b17', title: 'Axiom · Aerospace Special Edition',
    icon: path.join(appRoot, 'assets', 'aeropilot.ico'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(appRoot, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, devTools: !app.isPackaged }
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.once('ready-to-show', () => { if (!isSmoke) mainWindow.show(); });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => { openExternalSafe(url); return { action: 'deny' }; });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!bootedUrl || !url.startsWith(bootedUrl + '/')) { event.preventDefault(); openExternalSafe(url); }
  });
  mainWindow.webContents.on('did-fail-load', (_e, code, desc) => { console.error('[Axiom Desktop] 页面加载失败 ' + code + ' ' + desc); });
  mainWindow.on('closed', () => { mainWindow = null; browserView = null; });
  mainWindow.loadURL(bootedUrl);
  if (isSmoke) {
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const info = await mainWindow.webContents.executeJavaScript('({title:document.title, ready:document.readyState, hasApp:!!document.querySelector("#app .app-shell"), hasDirectoryPicker:typeof window.aeroDesktop?.chooseDirectory === "function", hasBrowserBridge:typeof window.aeroDesktop?.browser?.navigate === "function", text:(document.querySelector("#app")?.innerText||"").slice(0,160)})');
          console.log('AEROPILOT_SMOKE ' + JSON.stringify(info));
          const shot = process.env.AEROPILOT_SMOKE_SCREENSHOT;
          if (shot) { const img = await mainWindow.webContents.capturePage(); fs.writeFileSync(shot, img.toPNG()); console.log('AEROPILOT_SMOKE_SCREENSHOT ' + shot); }
          const smokeWeb = process.env.AEROPILOT_SMOKE_WEB_URL;
          if (smokeWeb) {
            const page = await mainWindow.webContents.executeJavaScript('(async () => {' +
              'const wait = (ms) => new Promise((r) => setTimeout(r, ms));' +
              'const nav = document.querySelector(\'[data-action="open-web-tab"]\'); if (nav) nav.click(); await wait(300);' +
              'const input = document.getElementById("web-address"); if (!input) return { ok: false, error: "no web address input" };' +
              'input.value = ' + JSON.stringify(smokeWeb) + '; input.dispatchEvent(new Event("input", { bubbles: true }));' +
              'document.querySelector(\'form[data-form="web-navigate"]\').requestSubmit();' +
              'let state = null; for (let i = 0; i < 100; i++) { const res = await window.aeroDesktop.browser.getState(); state = res && res.state; if (state && state.started && !state.loading && state.title) break; await wait(100); }' +
              'const rect = document.getElementById("web-viewport")?.getBoundingClientRect();' +
              'return { ok: !!(state && state.started && !state.loading), state, webView: !!document.querySelector(".preview-web"), pageTitle: document.getElementById("web-page-title")?.textContent, status: document.getElementById("web-status-text")?.textContent, rect: rect ? {x:rect.left,y:rect.top,width:rect.width,height:rect.height} : null, error: document.getElementById("web-error-text")?.textContent || "", address: document.getElementById("web-address")?.value || "", addressForm: !!document.querySelector(\'form[data-form="web-navigate"]\') };' +
              '})()');
            console.log('AEROPILOT_SMOKE_WEB ' + JSON.stringify(page));
            try {
              const vis = browserView && typeof browserView.getVisible === 'function' ? browserView.getVisible() : null;
              const bounds = browserView && typeof browserView.getBounds === 'function' ? browserView.getBounds() : null;
              console.log('AEROPILOT_SMOKE_WEB_VIEW ' + JSON.stringify({ visible: vis, bounds, url: browserView?.webContents?.getURL?.() || '', title: browserView?.webContents?.getTitle?.() || '' }));
            } catch (e) { console.log('AEROPILOT_SMOKE_WEB_VIEW_FAIL ' + e.message); }
            const page2 = process.env.AEROPILOT_SMOKE_WEB_PAGE2;
            if (page2) {
              const second = await mainWindow.webContents.executeJavaScript('(async () => {' +
                'const wait = (ms) => new Promise((r) => setTimeout(r, ms));' +
                'await window.aeroDesktop.browser.navigate(' + JSON.stringify(page2) + ');' +
                'for (let i = 0; i < 100; i++) { const res = await window.aeroDesktop.browser.getState(); if (res && res.state && !res.state.loading && res.state.url === ' + JSON.stringify(page2) + ' && res.state.title) return { ok: true, state: res.state, pageTitle: document.getElementById("web-page-title")?.textContent }; await wait(100); }' +
                'return { ok: false, error: "second page timeout" };' +
                '})()');
              console.log('AEROPILOT_SMOKE_WEB2 ' + JSON.stringify(second));
              const back = await mainWindow.webContents.executeJavaScript('(async () => {' +
                'const wait = (ms) => new Promise((r) => setTimeout(r, ms));' +
                'await window.aeroDesktop.browser.command("back");' +
                'for (let i = 0; i < 100; i++) { const res = await window.aeroDesktop.browser.getState(); if (res && res.state && !res.state.loading && res.state.url === ' + JSON.stringify(smokeWeb) + ') return { ok: true, state: res.state }; await wait(100); }' +
                'return { ok: false, error: "back timeout" };' +
                '})()');
              console.log('AEROPILOT_SMOKE_WEB_BACK ' + JSON.stringify(back));
            }
            if (shot) { try { const png = await browserView.webContents.capturePage(); fs.writeFileSync(shot.replace(/\.png$/i, '') + '.webpage.png', png.toPNG()); console.log('AEROPILOT_SMOKE_WEB_SCREENSHOT saved'); } catch (e) { console.log('AEROPILOT_SMOKE_WEB_SCREENSHOT_FAIL ' + e.message); } }
          }
        } catch (e) { console.error('[Axiom Desktop] smoke 检查失败：' + e.message); }
        setTimeout(() => app.quit(), 300);
      }, 2200);
    });
  }
}
async function cleanup() {
  if (stopping) return; stopping = true;
  try { for (const id of [...runtime.agent.busy]) runtime.agent.cancel(id); } catch {}
  try { stopBackupScheduler?.(); stopBackupScheduler = null; } catch {}
  try { runtime?.supervisorHost?.stop?.(); } catch {}
  try { void runtime?.supervisorHost?.dispose?.(); } catch {}
  try { void runtime?.contextCompression?.stop?.(); } catch {}
  try { if (fs.existsSync(runtimeFile) && JSON.parse(fs.readFileSync(runtimeFile, 'utf8')).pid === process.pid) fs.rmSync(runtimeFile, { force: true }); } catch {}
  try { if (browserView && !browserView.webContents.isDestroyed()) { browserView.webContents.stop(); mainWindow?.contentView?.removeChildView(browserView); } browserView = null; } catch {}
  try { if (httpServer) httpServer.close(); } catch {}
  try { if (httpServer && typeof httpServer.closeAllConnections === 'function') httpServer.closeAllConnections(); } catch {}
}

if (!app.requestSingleInstanceLock()) { app.quit(); } else {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { void cleanup(); });
  app.whenReady().then(async () => {
    try {
      app.setAppUserModelId('com.axiom.aerospace');
      Menu.setApplicationMenu(null);
      await bootBackend();
      ipcMain.handle('aeropilot:choose-directory', async (event) => {
        if (!mainWindow || event.sender !== mainWindow.webContents) return null;
        const result = await dialog.showOpenDialog(mainWindow, {
          title: '选择工作区文件夹',
          buttonLabel: '选择此文件夹',
          properties: ['openDirectory', 'createDirectory']
        });
        return !result.canceled && result.filePaths && result.filePaths[0] ? result.filePaths[0] : null;
      });
      registerBrowserIpc();
      createWindow();
    } catch (err) {
      console.error('[Axiom Desktop] 启动失败：' + (err && err.stack || err));
      try { dialog.showErrorBox('Axiom 无法启动', String(err && err.message || err)); } catch {}
      app.quit();
    }
  });
  process.on('SIGTERM', () => app.quit());
  process.on('SIGINT', () => app.quit());
}
