// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import { scanText } from './rules.mjs';
import { verifyRewrite } from './verify.mjs';

export default function register(api) {
  api.registerTool({
    name: 'deai_scan',
    title: '扫描 AI 味并打分',
    category: '文本润色',
    risk: 'read',
    description: '对一段中文/英文文本做「AI 味」确定性诊断：按约 60 条模式规则（套话开场结尾、不是…而是…对举、管理黑话、空洞评价、标点/加粗滥用、句长均匀度、列表化等）逐条给出命中次数、上下文片段与改写建议，并给出 0–100 分（0–14 自然，15–34 轻度，35–59 中度，≥60 重度）。代码块、行内代码与 URL 不计。用于改写前定位问题、改写后复盘；本身不改写文本。',
    parameters: {
      type: 'object', additionalProperties: false, required: ['text'],
      properties: {
        text: { type: 'string', description: '待诊断的文本（≤120000 字符，超出截断）' },
        language: { type: 'string', enum: ['auto', 'zh', 'en', 'mixed'], description: '语言；默认 auto 按 CJK/拉丁字符占比判断' },
        maxIssues: { type: 'integer', minimum: 1, maximum: 60, description: '最多返回多少条问题，默认 18（按严重度和权重排序）' }
      }
    },
    handler: (args) => scanText(args.text, args)
  });

  api.registerTool({
    name: 'deai_verify',
    title: '改写保真核对',
    category: '文本润色',
    risk: 'read',
    description: '核对「去 AI 味」改写稿相对原稿是否丢失或篡改事实标记：数字（含精度）、数字+单位组合、行内代码、URL、文件路径、引号内原文引用、下划线标识符；同时报告新增数字与长度/标题/列表/表格结构变化。missing 全部为空且非 strict 即 ok=true。用于改写后交付前把关，防止润色时删掉数据或改错数值。',
    parameters: {
      type: 'object', additionalProperties: false, required: ['original', 'rewritten'],
      properties: {
        original: { type: 'string', description: '原稿全文' },
        rewritten: { type: 'string', description: '改写后的全文' },
        strict: { type: 'boolean', description: 'true 时把改写新增的数字也视为不通过（默认 false，仅列出待确认）' }
      }
    },
    handler: (args) => verifyRewrite(args.original, args.rewritten, args)
  });
}
