// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// DeepSeek 官方模型目录与协议兼容信息（2026-12-18 核对官方文档）。
// 官方定价 / 模型：https://api-docs.deepseek.com/quick_start/pricing/
// 思考模式与 reasoning_content 回传：https://api-docs.deepseek.com/guides/thinking_mode/

export const DEEPSEEK_PRESET_NOTE = 'DeepSeek 官方 OpenAI 兼容接口：deepseek-flash = DeepSeek-V4.1-Flash-1214（2026-12-14 最新），deepseek-v4-pro = DeepSeek-V4-Pro-0813。均支持 1M 上下文、默认思考模式与工具调用。';

export function deepseekModelChoices() {
  return [
    {
      id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash-1214', badge: '最新 · 1214',
      contextWindow: 1000000, maxOutputTokens: 393216, thinking: true, vision: true,
      summary: '2026-12-14 更新 · 默认思考 · 工具调用 / Agent 优化 · 支持图像'
    },
    {
      id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro-0813', badge: '旗舰',
      contextWindow: 1000000, maxOutputTokens: 393216, thinking: true, vision: false,
      summary: '1M 上下文 · 默认思考 · 文本推理 · 不支持图像'
    }
  ];
}

export function isDeepSeekProvider(provider) {
  if (!provider) return false;
  if (provider.apiDialect === 'deepseek') return true;
  if (provider.id === 'deepseek') return true;
  try { return new URL(provider.baseUrl).hostname.toLowerCase() === 'api.deepseek.com'; } catch { return false; }
}

/** Only DeepSeek Flash accepts image_url blocks; other models keep the text metadata form. */
export function providerSupportsImageInput(provider) {
  if (!provider || provider.kind === 'mock' || !isDeepSeekProvider(provider)) return false;
  const choices = Array.isArray(provider.models) ? provider.models : deepseekModelChoices();
  const choice = choices.find(m => m && m.id === provider.model);
  if (choice && typeof choice.vision === 'boolean') return choice.vision;
  return /deepseek-flash/i.test(String(provider.model || ''));
}

// 只迁移旧版内置默认值，不覆盖用户手选的模型、地址、备注或上下文窗口。
export function migrateDeepSeekPreset(provider) {
  if (!provider || provider.id !== 'deepseek' || !provider.isPreset) return false;
  const before = JSON.stringify(provider);
  const oldDefault = !provider.model || provider.model === 'deepseek-chat';
  if (oldDefault) { provider.model = 'deepseek-flash'; provider.contextWindow = 1000000; }
  else if ((provider.model === 'deepseek-flash' || provider.model === 'deepseek-v4-pro') && (!provider.contextWindow || provider.contextWindow === 128000)) provider.contextWindow = 1000000;
  if (!Array.isArray(provider.models) || JSON.stringify(provider.models) !== JSON.stringify(deepseekModelChoices())) provider.models = deepseekModelChoices();
  if (provider.apiDialect !== 'deepseek') provider.apiDialect = 'deepseek';
  if (!provider.note || provider.note.includes('请按控制台可用模型名修改')) provider.note = DEEPSEEK_PRESET_NOTE;
  return JSON.stringify(provider) !== before;
}
