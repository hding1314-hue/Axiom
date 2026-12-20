# 工程技能包 · engineering-skills

Axiom 的独立领域技能插件，新增 **3 个技能库、12 篇技能**，不注册工具、不改运行进程。Python 依赖已安装在本项目 `tools/engineering-skills/venv`（见该目录 README 与锁定清单），不会在加载插件时自动安装或修改全局 Python。
加载时 Axiom 只把名称/标题/摘要收入提示，正文由 (`read`)/技能系统按需读取。

## 技能库与技能

| 库 id | 标题 | 技能（文件名） |
|---|---|---|
| `eng-hardware` | 电子硬件与板级工程 | analog-front-end-design 模拟前端设计；power-rail-design 电源轨设计；signal-integrity-review 信号完整性审查；emc-precompliance EMC 预合规；interface-and-bus-debugging 接口与总线调试；board-bringup-and-production-test 板级首件与量产测试；safety-hazard-analysis 安全危害分析 |
| `eng-computation` | 工程数学与不确定度 | uncertainty-and-units 不确定度与单位；sympy 符号计算 |
| `eng-methods` | 工程方法与验证 | systematic-debugging 系统化调试；verification-before-completion 完成前验证；easyeda-pro-hardware-workflow 立创EDA专业版硬件工作流 |

每篇 `skills/*.md` 都有 Axiom 需要的单行 frontmatter：`name`、`title`、`description`、
`library`、`license`。文件名与 name 相同，跨库不重名。

## 开始使用

1. 在 Axiom 的插件管理器里重载/刷新插件列表；`engineering-skills` 为 `builtin:true`，默认启用。
2. 需要时在设置里单独开关某个技能库，或仅载入与该任务相关的少数技能。
3. 技能正文里的 `references/…` 都相对本插件根 `plugins/engineering-skills/`，由代理用读文件工具按需读取；
   不要把整个 references 目录塞入对话。

## 文件结构与依赖

- `plugin.json` — 清单与 3 个库。
- `skills/*.md` — 12 篇整理后的技能（Axiom 递归扫描 `skills/`，所以支持材料不能放进去）。
- `references/embedded/<name>/` — embedded 7 个技能的**上游完整目录**及标准库脚本。
- `references/uncertainty-and-units/` — 上游 SKILL、references、scripts（不改）。
- `references/sympy/` — 上游 SKILL 与 references（不改）。
- `references/superpowers/<skill>/` — 上游原文与支持文件。
- `licenses/`、`THIRD_PARTY_NOTICES.md` — 许可原文、commit、来源与修改说明。
- `README.md` — 本文件。

### 本地运行条件（项目内 venv 已安装）

- embedded 7 个技能中各计算脚本为 Python 标准库；本机 Python 3.12.10 已运行 7 个 `--help`。
- uncertainty-and-units：数值 CLI 上游要求 Python 3.12+ 及 pint、uncertainties、NumPy、SciPy；
  这些依赖已安装在本项目 `tools/engineering-skills/venv`（Python 3.12.10；pint 0.26.1、uncertainties 3.2.3、NumPy 2.5.3、SciPy 1.18.1）。
  运行该技能的数值 CLI 请用 `tools/engineering-skills/venv/Scripts/python.exe`；audit_units.py 仅标准库。
  依赖已做真实 CLI 算例验证，见 `tools/engineering-skills/README.md` 与 `tests/engineering-skills-runtime.test.mjs`；
  加载插件本身不会自动安装依赖，也不需要联网。
- sympy：需 Python 3.9+、SymPy 1.14.0，已安装于同一项目 venv（mpmath 1.3.0 已实跑）；**不要把不可信字符串交给 sympify/parse_expr/lambdify。**
- superpowers 两个技能无运行依赖。
- easyeda-pro-hardware-workflow 依赖 Axiom 同安装的 `easyeda-pro` 插件与作者自备的官方 lceda-pro CLI；
  本技能不假设它已连接。它只做方法与安全边界，不复制上游 easyeda CLI/daemon 命令，也不声称能自动布板/DRC 签核。

## 使用边界

这些是工程检查清单与计算方法，**不是认证、台架实测或仿真签核**。EMC 是预合规规划，不替代 CISPR/IEC 认证；
不确定度是 GUM 预算而非计量认可；EasyEDA DRC 0 项只代表当前工具检查范围。任何“已通过/已完成”的声称都应
有本轮真实输出与回读证据。上游快照、netHints、warnings 的已知限制写在对应技能里，仍以本机工具真实输出为准。

## 来源、许可与再分发

正文改编自 MIT 许可的工程技能仓库；SymPy 技能的 license 字段指向 SymPy 的 BSD 许可。
详见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) 和 `licenses/`；再分发请随附 copyright/permission 原文与修改说明。
本项目/上游名称仅为署名，不代表原作者背书。

## 验证

新增插件只读加载与技能路径校验见 `tests/engineering-skills.test.mjs`；依赖与真实脚本回归见
`tests/engineering-skills-runtime.test.mjs`（从项目根运行 `node --test tests/engineering-skills*.test.mjs`）。
实际依赖安装、精确版本和算例结果记录在 `tools/engineering-skills/README.md`、`requirements.txt` 与
`requirements.lock.txt`。测试用临时 app 副本/临时 dataDir，不用真实用户数据，不调用模型、不启正式进程。
