# 第三方许可与来源说明（THIRD_PARTY_NOTICES）

本文件记录 `plugins/engineering-skills/` 内改编文本、保留的上游支持文件与许可证。获取日期均为
**2026-12-20**（UTC）；上游 commit 固定在下列 SHA，引用时请同时保留作者、许可与修改说明。
本插件不包含第三方可执行文件；Python 运行依赖已安装在本项目 `tools/engineering-skills/venv`（见该目录 README 与 requirements lock）。来源标注不代表原作者为 Axiom 背书。

## 1. wedsamuel1230/embedded-engineering-skills — 7 个电子硬件技能

- 仓库：https://github.com/wedsamuel1230/embedded-engineering-skills
- 固定提交：`02744ef4682b97ec3d2f55c6d91d744b3563e08a`
- 许可证：**MIT**，Copyright (c) 2026 Samuel F.；原文：[`licenses/embedded-engineering-skills-LICENSE.txt`](licenses/embedded-engineering-skills-LICENSE.txt)
- 使用的上游文件：`skills/<name>/SKILL.md` 及其 `references/`、`scripts/`，其中
  name ∈ { analog-front-end-design, power-rail-design, signal-integrity-review, emc-precompliance,
  interface-and-bus-debugging, board-bringup-and-production-test, safety-hazard-analysis }。
- 改编位置：`skills/<name>.md`（同名 7 篇）。完整的上游目录（含原始 SKILL.md）原样保存在
  `references/embedded/<name>/`，仅供溯源与按需阅读；**Axiom 不扫描这个目录作为技能**。
- 修改：去掉上游多行 YAML frontmatter，改为 Axiom 的单行 name/title/description/library/license；
  加中文标题与 Axiom 集成边界说明；将 `references/`、`scripts/` 路径改到本插件内；去掉未随包提供
  的 `../../docs/arduino-skill-contract.md` 引导句并保留等价的证据要求（analog 的板卡资料提醒经英文改写）；
  重排通用输出要求。未修改原始支持文件与脚本。
- 说明：上游原文里可能仍出现旧的相对链接；需要执行时以 `skills/<name>.md` 的现行路径为准。
- 上游能力概览：模拟前端误差预算、电源轨计算、临界长度/串扰估算、预扫描计划、接口调试草稿、
  首件/量产测试表、危害/FMEA 表，含标准库 Python 小工具。它们是设计检查清单，不是认证报告。

## 2. K-Dense-AI/scientific-agent-skills（旧名 claude-scientific-skills）— 2 个技能

- 仓库：https://github.com/K-Dense-AI/scientific-agent-skills
- 固定提交：`157fc7be3a4b6784821be0b58fa19d69b26990e0`
- 仓库根许可：**MIT**，Copyright (c) 2025 K-Dense Inc.；原文在
  [`licenses/K-Dense-AI-scientific-agent-skills-LICENSE.md`](licenses/K-Dense-AI-scientific-agent-skills-LICENSE.md)。
  **根许可不自动覆盖每个 skill：以下按各自 frontmatter 与随附上游许可原文处理。**
- `skills/uncertainty-and-units`（v1.3，last-reviewed 2026-10-01）：该 skill frontmatter 声明
  `license: MIT`，作者 K-Dense Inc.。上游 SKILL、7 个 references、7 个 scripts 已原样保存在
  `references/uncertainty-and-units/`。改编位置：`skills/uncertainty-and-units.md`：单行 frontmatter，
  中文标题/描述与边界，references/scripts 路径改到本插件根，正文保留。脚本和参考原文未改。
- `skills/sympy`（v1.5，last-reviewed 2026-10-01，upstream-version 1.14.0）：该 skill frontmatter 的
  `license` 是一个 URL，指向 SymPy 上游许可
  https://github.com/sympy/sympy/blob/master/LICENSE 。该文本为 **BSD-3-Clause 风格**、
  Copyright (c) 2006-2023 SymPy Development Team；原文在
  [`licenses/sympy-LICENSE.txt`](licenses/sympy-LICENSE.txt)（2026-12-20 从 sympy/sympy 的 master 获取，
  未固定其 commit；本插件没有复制 SymPy 源程序）。K-Dense 的根许可同为 MIT。上游 SKILL 与 7 个
  references 保存在 `references/sympy/`；改编位置 `skills/sympy.md` 只改 frontmatter、路径与集成说明，
  正文保留，特别保留“sympify/parse_expr/lambdify 对不可信输入可执行任意代码”的安全边界。
- 依赖：uncertainty 数值 CLI 要求 Python 3.12+、pint、uncertainties、NumPy、SciPy（audit_units 仅标准库）；
  SymPy 要求 Python 3.9+、sympy==1.14.0。**这些依赖已安装在本项目 `tools/engineering-skills/venv`**
  （Python 3.12.10；pint 0.26.1、uncertainties 3.2.3、NumPy 2.5.3、SciPy 1.18.1、SymPy 1.14.0、mpmath 1.3.0），
  并已实际运行各 CLI 与 SymPy 算例；安装不改变全局 Python，也不由插件加载自动触发。证据见
  `tools/engineering-skills/README.md` 与 `requirements.lock.txt`。

## 3. obra/superpowers — 2 个工程方法论技能

- 仓库：https://github.com/obra/superpowers
- 固定提交：`522986dabe61efd8bee711a6ffe30df679cf6195`
- 许可证：**MIT**，Copyright (c) 2025 Jesse Vincent；原文：
  [`licenses/superpowers-LICENSE.txt`](licenses/superpowers-LICENSE.txt)。
- 使用：`skills/systematic-debugging`（全部 6 个文件，包括原文、condition-based-waiting/defense-in-depth/
  root-cause-tracing、示例 TypeScript、find-polluter.sh）与 `skills/verification-before-completion/SKILL.md`。
  完整上游原件保存在 `references/superpowers/`（未改）。
- 改编位置：`skills/systematic-debugging.md`、`skills/verification-before-completion.md`：单行 frontmatter、
  中文标题与摘要；systematic-debugging 把同目录支持文件名改为本插件内相对路径；加 Axiom 边界说明。
  正文主体保留。`find-polluter.sh` 等支持脚本没有被执行。

## 4. zhoushoujianwork/easyeda-agent — 立创EDA专业版工作流的方法来源

- 仓库：https://github.com/zhoushoujianwork/easyeda-agent
- 固定提交：`add9e801a3351d8d56f85c3bb6a3749bca8f22c3`
- 许可证：**MIT**，Copyright (c) 2026 zhoushoujianwork and contributors；
  [`licenses/easyeda-agent-ROOT-LICENSE.txt`](licenses/easyeda-agent-ROOT-LICENSE.txt)、
  [`licenses/easyeda-agent-SKILL-LICENSE.txt`](licenses/easyeda-agent-SKILL-LICENSE.txt) 与
  [`licenses/easyeda-agent-NOTICE.txt`](licenses/easyeda-agent-NOTICE.txt) 均为上游原件。
- 使用：参考 `.agents/skills/easyeda-agent/SKILL.md`（v1.27.0）的只读基线→计划→回读→证据与保存边界，
  改写成 Axiom 专用的 `skills/easyeda-pro-hardware-workflow.md`。**不是逐字复制**；入口换成 Axiom
  `easyeda-pro` 插件的 8 个工具及官方 `lceda-pro` CLI（4.1.70+），删除不适用于本机的上游 easyeda CLI /
  daemon / 环境安装/健康检查命令，保留 MIT 署名并标明修改。
- 上游根 LICENSE 说明：`extension/src/beautify/` 中四个文件来自 Easy_EDA_PCB_Beautify (m-RNA)
  且保持 Apache-2.0，NOTICE 载有归属/修改记录；上游 skill bundle 声明不含这些第三方代码。
  **本插件未复制 extension/、连接器、.eext 或任何 beautify 文件，未复制上游的未随包 references**；
  随附 NOTICE 只是保留上游归属记录和许可证信息。本插件自编技能文本也不属于 Apache-2.0 文件。

## 5. 许可原文与文件对应

| 文件 | 用途 | 上游路径（完整 URL 见正文） |
|---|---|---|
| `licenses/embedded-engineering-skills-LICENSE.txt` | embedded 7 技能 MIT | `LICENSE` @ 02744ef4682b |
| `licenses/K-Dense-AI-scientific-agent-skills-LICENSE.md` | K-Dense 根 MIT | `LICENSE.md` @ 157fc7be3a4b |
| `licenses/sympy-LICENSE.txt` | SymPy 许可证（由 sympy skill 的 license URL 指向） | sympy/sympy `LICENSE`（master） |
| `licenses/superpowers-LICENSE.txt` | superpowers MIT | `LICENSE` @ 522986dabe61 |
| `licenses/easyeda-agent-ROOT-LICENSE.txt` | easyeda-agent 根 MIT 及例外说明 | `LICENSE` @ add9e801a335 |
| `licenses/easyeda-agent-SKILL-LICENSE.txt` | 上游 easyeda skill 自带 MIT | `.agents/skills/easyeda-agent/LICENSE` |
| `licenses/easyeda-agent-NOTICE.txt` | 上游备查 NOTICE；本插件未用 beautify 代码 | `NOTICE` @ add9e801a335 |

## 6. 许可/使用边界

- 各许可证均有随附原文；MIT/BSD 的版权与许可声明不得删除。复制、再分发或改编本插件时请保留
  `licenses/`、本 NOTICE 以及各技能末尾来源行；若只取某个技能，请同时携带其来源许可。
- 上游文字与数据手册引用不是 Axiom 的保证：设计结果、EMC/安规/可靠性结论必须经实际计算、评审和台架/
  实验室验证。Axiom 的加载验证只证明能解析并启用这些文字，不代表任何工程计算已在目标硬件上验证。
- 上游商标与项目名仅用于归属。此包不再分发第三方依赖的二进制；Python 依赖安装位置见上文，未运行上游完整测试套件。
