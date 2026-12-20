// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// 技能库筛选：settings.skillLibraries.selected 为 null/undefined 时启用全部技能库；
// 为数组时只启用列出的库。与插件启用状态叠加（插件禁用后的技能不会出现在 pluginManager.listSkills()）。
export function selectedSkillLibraryIds(settings) {
  const sel = settings?.skillLibraries?.selected;
  return Array.isArray(sel) ? new Set(sel.map(String)) : null;
}
export function filterSkillsForSettings(skills, settings) {
  const sel = selectedSkillLibraryIds(settings);
  if (!sel) return skills || [];
  return (skills || []).filter(s => sel.has(String(s.library || s.pluginId || '')));
}
