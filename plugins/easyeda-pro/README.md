# easyeda-pro — 立创EDA专业版原生 CLI 接入

Axiom 的本地电路设计桥：调用立创EDA专业版桌面端自带的官方 CLI，而不是扩展市场插件、网页抓取或第三方 bridge。插件新增 **8 个工具 + 1 个技能**，不安装依赖、不联网、不调用付费模型。

## 前置条件
- Windows 安装 EasyEDA / 立创EDA专业版 **4.1.70+** 桌面版并能在“设置”中启用/看到 CLI（本机实测 4.1.126.e878aa07，`C:\Program Files\lceda-pro\lceda-pro.exe`）。
- 让编辑器在本机运行，并先跑 `easyeda_status`。`connected` 与 `versionMatch` 均为 true 才可用。
- 找不到时设置 `AXIOM_EASYEDA_PRO_PATH`（兼容 `EASYEDA_PRO_PATH`）指向 `lceda-pro.exe`。不指定则查 PATH 和常见安装位置。
- 官方文档：<https://prodocs.easyeda.com/storage/texts/api/guide/cli-for-ai.md>，API 参考：<https://prodocs.lceda.cn/cn/api/reference/pro-api.html>。

## 工具（8 个）
| 工具 | 权限 | 作用 |
| --- | --- | --- |
| `easyeda_status` | read | CLI 是否存在、`--help` 版本、`doctor` 连接与版本匹配 |
| `easyeda_list_sessions` | read | 脱敏列出当前 CLI 会话（无 path、无 renderId）；标记账本内 `ownedByPlugin` |
| `easyeda_doc` | read | 本机 `lceda-pro doc api` 离线搜索类/方法/示例，或返回入门类清单 |
| `easyeda_snapshot` | read | 项目/板/图页/原理图器件（位号、元件、封装、net、坐标）/PCB 计数与网络长度提示 |
| `easyeda_invoke_js` | write（审批） | 在指定会话里跑 EasyEDA Pro 扩展 API 的 async 函数体，参数 `__CLI__.args` |
| `easyeda_open_new_project` | write（审批） | 在工作区新建唯一目录的空白 .eprj3 骨架，CLI 无头打开、轮询就绪并记账 |
| `easyeda_close_session` | write（审批） | 只关闭账本记录的自建会话（先 close，必要时 abort，并确认列表消失） |
| `easyeda_export` | write（审批） | 导出 Gerber/BOM/贴片坐标/网表到工作区子目录；不覆盖同名文件 |

## 安全边界（按代码实现）
- **不触碰用户已有会话**：`easyeda_close_session` 检查插件 dataDir 里的 `easyeda-pro-owned-sessions.json` 账本；只对账本里且列表显示 `origin:'cli', headless:true` 的会话执行 `session close --destroy true`，列表暂时仍见则 `session abort`，确认消失后才删账本项。
- **新建限界**：`easyeda_open_new_project` 只接受当前 `ctx.workspacePath` 内的相对目录，显式目录必须不存在；默认在 `easyeda-projects/<slug>-<时间>/` 创建 `.eprj3`，不覆盖已有文件。open 后记录账本，失败会关掉刚建的会话、清账本并删除这次新建的目录。
- **导出限界**：输出目录必须相对当前工作区，fileName 是纯文件名、无路径遍历；存在同名文件直接拒绝。失败报告不会伪造文件大小。
- **invoke 不设白名单**：`easyeda_invoke_js` 按用户/模型传入的 sessionId 和 JS 真执行（risk:write 审批）。它可以修改编辑器内容；只应对自建空工程或明确授权目标使用。超时不终止已开始的 JS。
- 官方 SDK 的保存路径受客户端白名单约束；CLI open 的窗口才带 session id 可跳过白名单。其他 GUI 会话的导出可能被 SDK 返回 false，工具会报错而不是假装成功。
- 插件只新增 dataDir 账本和临时 invoke 源码（OS 临时目录，finally 删除）。工程新建/导出是工作区内的显式写操作。

## 已验证与未验证（如实）
- 已在本机 4.1.126 真调用：`doctor` connected/versionMatch；只读 snapshot 读取 P1自动驾驶仪工程（10 图页、301 个已加载图页图元、322 个 PCB 图元、PCB 网络长度等）；以 CLI 新建并打开空 .eprj3 得默认 Board1/Schematic1(P1)/PCB1；读取空骨架时 PCB SDK 抛 TypeError，被封进 warnings。
- 未用真实编辑器验证：向原理图/PCB 添加器件、连线、布局布线、修改属性、保存、DRC、自动布线、Gerber/BOM/网表导出。**不要声称已经能够自动画板。** 相关 API 文档可离线查，但必须逐步试错并回读。
- 调研要点：EasyEDA Pro 扩展走客户端内 JS/TS 扩展 API（官方 SDK Apache-2.0），不是 REST API；没有官方 KiCad 导出，官方只支持从 KiCad 5.1/5.9 导入；本插件路线是官方 CLI（4.1.70+）而不是扩展开发/市场手装。

## 文件与测试
- `index.mjs`：8 个工具及风险/参数；
- `helper/easyeda-cli.mjs`：定位 CLI、无 shell spawn、JSON envelope、超时和临时文件 invoke；
- `helper/easyeda-store.mjs`：空白 .eprj3 骨架、工作区目录校验、会话账本；
- `skills/easyeda-pro/SKILL.md`：Agent 使用说明；
- `tests/easyeda-pro.test.mjs`：隔离 mock CLI 的集成测试（不启动真实 lceda-pro，不依赖网络）。

只跑本插件测试：`node --test tests/easyeda-pro.test.mjs`。它会用临时 mock 替代 lceda-pro，不关闭任何真实用户会话。
