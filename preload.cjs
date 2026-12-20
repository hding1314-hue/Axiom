// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// 仅暴露桌面环境标记，不给渲染页面任何 Node 权限。
const { contextBridge, webUtils, ipcRenderer } = require('electron');
function getPathForFile(file) {
  try { return webUtils.getPathForFile(file) || ''; } catch { return ''; }
}
function onBrowserState(callback) {
  if (typeof callback !== 'function') return () => {};
  const handler = (_event, state) => { try { callback(state); } catch {} };
  ipcRenderer.on('aeropilot:browser-state', handler);
  return () => ipcRenderer.removeListener('aeropilot:browser-state', handler);
}
const browser = {
  show: (bounds) => ipcRenderer.invoke('aeropilot:browser-show', bounds),
  hide: () => ipcRenderer.invoke('aeropilot:browser-hide'),
  navigate: (input) => ipcRenderer.invoke('aeropilot:browser-navigate', String(input == null ? '' : input)),
  command: (name) => ipcRenderer.invoke('aeropilot:browser-command', String(name || '')),
  getState: () => ipcRenderer.invoke('aeropilot:browser-get-state'),
  openExternal: () => ipcRenderer.invoke('aeropilot:browser-open-external'),
  onState: onBrowserState,
};
contextBridge.exposeInMainWorld('aeroDesktop', { isDesktop: true, platform: process.platform, electron: process.versions.electron, getPathForFile, chooseDirectory: () => ipcRenderer.invoke('aeropilot:choose-directory'), browser });
