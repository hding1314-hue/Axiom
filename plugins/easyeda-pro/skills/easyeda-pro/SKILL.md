---
name: easyeda-pro
title: 立创EDA专业版 电路设计
description: 当需要在 Axiom 中查看本机立创EDA专业版工程、查离线扩展 API、创建隔离的空工程或少量调用官方 CLI 时加载。含安全边界、只读优先流程与尚未验证的写板限制。
---
# 立创EDA专业版 电路设计（easyeda-pro）

## 何时使用
- 需要读取本机已打开的立创EDA专业版（JLCEDA Pro）项目、器件/网络/PCB 数量，或查 EasyEDA Pro 扩展 API 时。
- 需要在当前工作区新建一个空的 .eprj3 工程并用官方 CLI 无头打开，或从已有会话导出制造文件时。

## 先看边界
- 本插件只调用本机官方立创EDA专业版 CLI（lceda-pro，4.1.70+ 的桌面版能力），**不使用联网 API，也不是 REST 服务**。没有安装、也不能自动安装扩展市场扩展。
- 先 `easyeda_status`：`connected` 和 `versionMatch` 都为 true 且 ready=true 才可执行后续工具。`easyeda_list_sessions` 只显示脱敏字段；**不要 close/abort 没有 `ownedByPlugin:true` 的会话**。
- 已实证：真实 lceda-pro 4.1.126 的 doctor、只读调用与新建/打开空骨架。**尚未用本插件实证写原理图/PCB、布线、DRC 修复或完整导出**。不要声称“能自动画板”；写调用返回 ok=true 也只表示 JS 正常返回。
- 写工具（easyeda_invoke_js、easyeda_open_new_project、easyeda_close_session、easyeda_export）是 risk:write，会走 Axiom 的审批。写调用只允许针对用 `easyeda_open_new_project` 新建的空工程/临时项目，或用户明确指定的会话。不要对用户正编辑的 live 会话盲写。

## 推荐流程
1. `easyeda_status` 检查可用性；不可用就如实报告，不要尝试安装或更改编辑器。
2. `easyeda_list_sessions` 找到 sessionId，并确认是否 `ownedByPlugin`。
3. `easyeda_snapshot`（只读）读取项目名、板/图页、器件、netHints、PCB 计数。它只覆盖当前已加载图页，netHints 只是器件 net 字段计数，**不是权威网表**。空板 SDK 抛 TypeError 会放在 warnings 中，不要当作 0。
4. `easyeda_doc` 查离线 API：先 `{className:"SCH_PrimitiveComponent"}`，再 `{className:"SCH_PrimitiveComponent",methodName:"getAll"}`；全文搜索用 `{query:"PrimitiveWire"}`。官网 https://prodocs.lceda.cn/cn/api/reference/pro-api.html 。
5. 如需写：先 `easyeda_open_new_project`（默认建在工作区 easyeda-projects/ 下，只有空骨架默认 Board1 / Schematic1(P1) / PCB1；不会放器件）。在它的 sessionId 上用 `easyeda_invoke_js` 做**小步、可回读**的调用，随后再 snapshot 验证。不要写用户原有工程。
6. 需要导出时用 `easyeda_export`，输出限定在工作区；同名文件存在会拒绝覆盖。优先对 easyeda_open_new_project 的会话导出（CLI 打开的窗口才有绕过保存路径白名单的资格）。BOM/贴片 CSV 是 UTF-16LE 制表符文本，不解析。空工程没有 Gerber 数据时返回不了 File，工具会报错，不会生成假文件。
7. 结束后对自己的会话调用 `easyeda_close_session`；它只关闭账本里记录的自建会话。关闭会话不删工作区中的工程文件；临时新建的东西由调用方确认后清理。

## easyeda_invoke_js 的代码约定
- `code` 是 **async 函数体**（不是完整函数，不要写 function 包裹）；参数通过 `__CLI__.args` 传入，但建议在代码里内联小常量，args 序列化上限 12000 字符。
- 运行时对象都挂在 `eda` 下，例如 `await eda.dmt_Project.getCurrentProjectInfo()`、`await eda.sch_PrimitiveComponent.getAll(undefined, true)`、`await eda.pcb_PrimitiveComponent.getAll()`、`await eda.pcb_Net.getAllNets()`。具体签名以 easyeda_doc 为准。
- 读写 API 的调用要小步、包 try/catch；不要假设调用成功即已保存。CLI 超时不会中断已经运行的 JS，切勿超时后无脑重试有副作用的代码。
- 保存文件用 `eda.sys_FileSystem.saveFileToFileSystem(path, file)`（返回 boolean，false 不是成功），不要让工具猜写入结果。

## 官方资料
- CLI for AI 指南：https://prodocs.easyeda.com/storage/texts/api/guide/cli-for-ai.md
- 扩展 API 参考：https://prodocs.lceda.cn/cn/api/reference/pro-api.html
- 官方扩展 SDK（Apache-2.0）：https://github.com/easyeda/easyeda-api-sdk
- 官方 CLI 案例：https://github.com/easyeda/using-easyeda-cli-to-design-pcb-with-ai
