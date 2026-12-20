---
name: easyeda-pro-hardware-workflow
title: 立创EDA专业版硬件工作流
description: 配合 Axiom 的 easyeda-pro 插件（官方 lceda-pro CLI）做原理图与 PCB 的需求、只读核验、计划、受限写入、回读和交付检查；强调真实快照与保存证据，不把 DRC 零项当完整签核。
library: eng-methods
license: MIT (adapted from zhoushoujianwork/easyeda-agent, commit add9e801a335)
---

# 立创EDA专业版硬件工作流（Axiom）

## 何时使用

在 Axiom 中检查、评审或设计本机立创EDA专业版（EasyEDA / JLCEDA Pro）的
原理图、PCB、器件与网络，或准备 BOM/制造文件交付时加载。先读同安装的
`easyeda-pro` 技能（如果可用）和工具描述；它们规定本机工具的实时契约。

## 入口与不可越过的边界

- 本机入口是 Axiom 的 `easyeda-pro` 插件：8 个工具为
  `easyeda_status`、`easyeda_list_sessions`、`easyeda_snapshot`、`easyeda_doc`、
  `easyeda_open_new_project`、`easyeda_invoke_js`、`easyeda_export`、`easyeda_close_session`。
  它调用本机官方 `lceda-pro` CLI（4.1.70+；本机是 4.1.126），不是 REST，不联网。
- 不要使用上游 easyeda-agent 另一套 `easyeda` CLI、daemon 或连接器的安装/健康检查/
  playbook 命令。它们不是本机插件，未随 Axiom 安装；不要为补齐流程而安装软件、扩展、
  改编辑器设置或调用 GUI 自动化。
- 已完成实证的范围以插件当前说明为准：真实只读快照与新建空骨架已验证；写原理图/PCB、
  布线和完整导出尚未证明。不要由工具存在就推导“自动画板”“能修 DRC”或“生产签核”。
- 默认只读。写工具（`easyeda_invoke_js`、`easyeda_open_new_project`、
  `easyeda_close_session`、`easyeda_export`）属 risk:write，经 Axiom 审批；只允许
  自建的空/临时工程，或用户明确指定的会话。不要对用户正在编辑的 live 会话盲写。
  `ownedByPlugin:true` 之外的会话不得 close 或 abort；也不能借工具参数绕过该约束。
- 工具缺失、插件未启用、状态未就绪、文档与版本不匹配、无法回读时：说明具体阻塞并停止
  写入。把“不可用/未验证”写入交付，不自行寻找绕过。

## 工作流程

### 1. 锁定需求和基线（只读）

1. 明确要改哪个**工程、图页/板卡、版本或副本**，及需求里的供电、接口、机械、装配、
   工艺和测试约束。影响目标的缺失信息才提问；常规设计取舍写明假设与影响。保留原始快照。
2. 调 `easyeda_status`。只有它明确报告已连接、版本匹配且就绪才可继续；否则原样报告
   状态，不要试装编辑器或修复系统。
3. 调 `easyeda_list_sessions`，按名称/工作区选中最目标 session，并记下
   `ownedByPlugin`。不要对无关会话操作。
4. 调 `easyeda_snapshot`，记录实际加载的图页、板、器件、netHints、PCB 计数和 warnings。
   **限制**：快照只覆盖当前已加载图页；netHints 只是器件 net 字段计数，不是权威网表；
   没有对象或 API 报错出现在 warnings 并不等于计数 0。不要把缺失数据填成 0/NC。
5. 写之前先用 `easyeda_doc` 查当前离线 API。先查类（例如
   `{className:"SCH_PrimitiveComponent"}`），再查方法（加 `methodName:"getAll"`），
   全文检索用 `{query:"PrimitiveWire"}`。只引用查到的签名，不凭名字猜。
6. 在回复/工作记录中列出“事实、假设、未知、尚待回读”。原始观测不得改写来掩盖差异。

### 2. 设计、评审后再考虑写入

- 从需求到框图、电源树、接地分区、接口与外部保护，再到选型；器件参数必须核对数据手册/
  实际库身份（完整引脚、封装变体、额定值与容差）。相近型号不自动等同。多变体不能确认时
  标为阻塞，不默认取第一项。
- 输出表至少含：电源轨与去耦、接口引脚/上下拉/电平、参考与接地、单点或分区连接、NC 和
  未用引脚处置、跨域/隔离、复位与启动、测试点、关键回路。未知和 NC 必须分开写。
- 原理图评审可加载 `analog-front-end-design`、`power-rail-design` 或
  `interface-and-bus-debugging`；EMC 看 `emc-precompliance`；危害与保护看
  `safety-hazard-analysis`。未加载的其它技能不算已经执行。
- PCB 先布局再布线：连接器与机械边界、功率回路、去耦/回流、模拟与敏感节点、时钟与差分、
  跨分割/层叠、间距与大电流/热。用当前工具实际能查到的规则与数值，不引用过时命令。
- 跨领域计算/不确定度可加载 `uncertainty-and-units`；是否已执行以本轮实际调用为准。

### 3. 隔离写入和小步回读

- 写试验先在 `easyeda_open_new_project` 新建的**空骨架**（工作区内
  `easyeda-projects/` 下，默认只有空 Board1/Schematic1(P1)/PCB1）按其 sessionId 做。
  不得在用户原有工程上试验未知写入；用户明确授权后才可在其指定会话做已核准的小改动。
- `easyeda_invoke_js` 的 code 是 **async 函数体**（不是完整函数，不要写 function 包裹）；
  小常量内联即可，args 受 12000 字符序列化上限约束。运行时对象挂在 `eda` 下，例如
  `await eda.dmt_Project.getCurrentProjectInfo()`（具体以 easyeda_doc 为准）。不要把
  “示例”当作已证实接口。
- 每次写前写清：目标对象身份/ID、要改的属性、预期回读、失败时的停止条件。只调用已查到
  的 typed API，包 try/catch；不用 GUI、属性面板或 `debug.exec_js` 绕过缺失接口。
  接口缺失就留下输入与错误，标 `unsupported/incomplete`。
- 写后立刻快照/按 ID 读取：器件身份、逐脚连接、网络、几何、NC 与规则。对账失败时
  先回读区分“未执行”“部分成功”“超时/旧 ID”，再决定是否修正；**CLI ok=true 或 JS
  正常返回不等于保存成功**。工具超时不会停止已运行的 JS，不得立即重试有副作用的调用。
- 保存后尽可能用当前官方 API 重新加载/新读，确认落盘；目前插件如果没有可靠保存回执或
  重载能力，就如实标“尚未验证保存”，不能编造 `saved:true`。稳定检查点与最终检查
  均需保留证据；不要用手改回读、SVG 或队列隐藏差异。
- 导出用 `easyeda_export`，输出限定在工作区且同名文件会被拒绝覆盖。优先对自己新建的
  会话导出；空工程没有 Gerber 数据时应报错，不制造假文件。若导出格式描述为 UTF-16LE
  制表符文本，勿按普通 UTF-8 CSV 解析后当作 BOM 结论。
- 完成后只关闭自己账本中的会话（`easyeda_close_session`）；它不删除文件。清理新生成的
  临时文件前先确认路径与归属。关闭失败如实报告，不能宣称已清理。

### 4. 交付前检查

- 列“需求 → 设计 → 实际改动 → 回读证据 → 未覆盖项”。每个声称给出来源：快照字段实际值、
  API 文档签名、工具响应或文件路径。有 warnings 必须原文摘要并计数。
- “DRC 0”只在当前工具确实对目标板运行了其可用检查并返回可读结果时成立；还要报告
  检查范围、告警/豁免、未检查项与刚保存的版本。它不等于 EMC、电气安全、DFM 或量产认证。
- 没有真实写入+保存+回读的图，最多称“设计草稿/计划”，不得标“已画完/已验证/已通过”。
  如果只完成了只读评审，交付评审发现和明确未做项。
- 结束时保留用户可检查的路径和重复验证命令/工具步骤；按 Axiom 当前审批规则执行，
  不调用模型、不调用外部在线服务、不自行装依赖或更新软件。

## 输出模板

1. 目标与版本（工程/图页、读取时间、用户约束）
2. 事实与假设（数值来自数据手册/快照/计算的出处分列）
3. 设计或审查发现（严重度、位置、建议动作）
4. 实际发生的写操作（是否新建/被审批/目标 ID/回滚办法；未写就说未写）
5. 验证证据（实际工具返回、回读计数、warnings、保存状态；失败原样保留）
6. 未验证/未覆盖、下一步和停止条件

---

方法来源与改写：方法结构参考 zhoushoujianwork/easyeda-agent 的
`.agents/skills/easyeda-agent/SKILL.md`（v1.27.0，MIT，Copyright (c) 2026
zhoushoujianwork and contributors，commit add9e801a3351d8d56f85c3bb6a3749bca8f22c3）。本文件为 Axiom 专用
改写，把入口换成 `easyeda-pro` 插件及其官方 `lceda-pro` CLI 边界，删除了上游
未适用于本机的 easyeda CLI/daemon/环境安装说明；不复用 extension 目录中的
Apache-2.0 文件，也不代表原作者背书。许可证和 NOTICE 原文在 licenses/。
获取日期 2026-12-20。