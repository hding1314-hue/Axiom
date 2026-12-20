# Axiom 本地适配版（源自 dsh-find-plugin 0.4.0）

来源：https://github.com/awesome-dsh-plugin/dsh-find-plugin （MIT）。仅做以下本地改动：
- 将 `@deepseek-ai/dsh-tools` 的 `defineTool` 改为恒等函数，入口不再导入 DSH 运行时。
- 为 `find_dsh_plugin` 标注 `readOnly: true`，让 Axiom 权限引擎按只读处理。
- 注册表缓存改到项目 `.runtime/plugin-cache/dsh-find-plugin`，不写 `~/.dsh`。
- 其余搜索逻辑保留原样。搜索结果是第三方信息；Axiom 不自动执行上游返回的 dsh 安装命令。