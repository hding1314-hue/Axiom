# Axiom RF 电路仿真后端（ngspice 47 + scikit-rf 2.3.0）

这是 Axiom 插件 `plugins/rf-circuit-sim` 的本地后端，仅使用 CLI/原生库，无需 GUI。运行时不访问网络；所有文件都在本目录中，不修改系统 PATH、不安装到 C 盘。

## 已验证版本（2026-12-20，Windows x64）

| 组件 | 版本 | 用途 | 上游 / 许可 |
|---|---|---|---|
| ngspice (`ngspice_con.exe`) | 47，构建日期 2026-08-11 | `.sp` 线性二端口 S 参数 / 噪声、`.ac` 小信号 | https://ngspice.sourceforge.io/ ；[COPYING](ngspice-47/Spice64/docs/COPYING)：Modified BSD 为主，含 LGPLv2（tclspice、KLU）等组件例外 |
| scikit-rf（Python 包名 `scikit-rf`） | 2.3.0，PyPI 上传 2026-12-01 | Touchstone、微带线模型、S 参数换算 | https://scikit-rf.org/ ; https://github.com/scikit-rf/scikit-rf ; https://pypi.org/project/scikit-rf/2.3.0/ ：BSD-3-Clause（PyPI 元数据 License 指向 LICENSE.txt；本地 wheel 未单独附带该文本文件） |
| 其它锁定 Python 包 | numpy 2.5.5 / scipy 1.18.1 / pandas 3.1.2 / python-dateutil 4.0.0 / typing_extensions 4.16.0 / tzdata 2026.6 | 传递依赖 | 版本与哈希见 `provenance.json`、`requirements.lock.txt`；具体许可见 `venv/Lib/site-packages/*.dist-info/METADATA` |
| Python（宿主提供） | 3.12.10 x64 | 创建 venv | 本机已有 Python，仅作前置条件，不复制的发行版 |

ngspice 官方 47 包 SHA-256：`59225971BD68CDD1199443649AA4615A9E6D684933F205AB49006A3942518F5A`。已保存在 `downloads/ngspice-47_64.7z`（13,814,879 字节）。`downloads/7zr.exe` 为 7-Zip 26.04（Public domain），仅用于解压。

## 安装 / 复现

前置：Windows x64、PowerShell 7（实测 `pwsh`）、Python 3.12 x64（已在 `%LOCALAPPDATA%\Programs\Python\Python312\python.exe` 找到）。在仓库 `I:\超级AI助手\aeropilot` 下：

```powershell
# 离线复现（已缓存 archive 与全部 wheels；脚本只从本地目录安装）
pwsh -NoProfile -File .\tools\rf-sim\install-rf-sim.ps1 -Offline
# 若本机缺少下载缓存，去掉 -Offline 从官方源取回；脚本仍强制校验 SHA-256
pwsh -NoProfile -File .\tools\rf-sim\install-rf-sim.ps1
# 仅校验当前安装，不下载、不写入；会实际运行引擎探针
pwsh -NoProfile -File .\tools\rf-sim\install-rf-sim.ps1 -VerifyOnly
# Python 不在默认位置时
pwsh -NoProfile -File .\tools\rf-sim\install-rf-sim.ps1 -PythonExe C:\path\to\python.exe
```

脚本步骤：验证 ngspice 压缩包 SHA-256 → 缺文件时创建 `venv/`（`python -m venv`）→ 按 `requirements.lock.txt` 的 7 个精确版本下载/校验逐文件 SHA-256 → `pip install --no-index --find-links downloads/wheels -r requirements.lock.txt` → 使用已有 `downloads/7zr.exe`（否则回退系统 `tar.exe`）解压到 `ngspice-47/` → 校验版本并运行真实 1 pF 探针。所有缓存存在时不联网。脚本不覆盖已存在的 `ngspice-47` 目录；若解压不完整会明确报错，不删除已有目录。

已实测：`install-rf-sim.ps1 -VerifyOnly` 退出 0，探针 `ready=True`、`smokeTest.passed=True`、`maxAbsErrorVsClosedForm=1.66533453693773E-16`。最初的后端是手工按同等步骤安装的；脚本的完整空目录安装分支未另在干净机器重跑，离线依赖缓存本身已在本机验证。

## 插件与测试

- 插件：`plugins/rf-circuit-sim/index.mjs`、`rf_worker.py`、`plugin.json`、`skills/rf-circuit-simulation.md`。8 个工具：`rf_engine_probe`、`rf_sim_guide`、`rf_sparam_analyze`、`rf_sparam_simulate`、`rf_circuit_ac`、`rf_smith_eval`、`rf_matching`、`rf_microstrip_calc`。前 6 个中的只读工具 `risk=read`，`rf_sparam_simulate` 与 `rf_circuit_ac` 为 `risk=write`。
- 集成测试：`cd I:\超级AI助手\aeropilot; node --test tests/rf-circuit-sim.test.mjs` → 2026-12-20 实跑 **4 tests / 4 pass / 0 fail**（约 11.3 s）。覆盖插件加载、8 工具注册与 skill、ngspice/scikit-rf 真值、Touchstone/内联 S 参数、斯密斯与匹配、微带线、输出越界拒绝、SPICE 注入拒绝、Windows junction 逃逸拒绝。
- 真实探针样例：1 pF 串联在 50 Ω 两端口之间、1 GHz：Z = −j159.154943 Ω，S11 = 0.7169568003 − j0.4504772434（−1.44507 dB），S21 = 0.2830431997 + j0.4504772434（−5.48147 dB），与闭式解最大绝对误差约 1.67e-16。
- 其它已验证：RC 低通 @1 GHz = −0.40878 dB / −17.4406°；理想 TLINE 四分之一波长 @1 GHz 为 S21 ≈ −j；25 Ω→50 Ω L 匹配 L=3.978873577e-9 H + 并联 C=3.183098862e-12 F（并联支路在源侧；worker 输出 `shuntSide: source`），输入阻抗回到 50 Ω。

边界：仅线性小信号。支持两个射频口的 `.sp` S 参数（含可选线性噪声输出）、单源 `.ac`、`.s1p/.s2p` 分析、理想 R/L/C/TLINE 模板、斯密斯换算、L 匹配和微带估算。**不支持谐波平衡、P1dB/大信号、晶体管偏置、非线性瞬态或全波 EM**；没有 GUI 或通用自由文本 SPICE 输出工具。不要把结果称为签核级验证。

## 文件与来源

- `requirements.lock.txt`：精确版本锁定；`provenance.json`：原件来源、缓存文件名、SHA-256、日期和许可证说明。
- `ngspice-47/Spice64/docs/COPYING` 是随官方包附带的完整 ngspice 许可文本；`venv/Lib/site-packages/*.dist-info/METADATA` 是 skf 及依赖的本地许可元数据。
- 安装脚本使用 SourceForge 官方 64 位包 URL：https://downloads.sourceforge.net/project/ngspice/ng-spice-rework/47/ngspice-47_64.7z 。PyPI 2.3.0 的发布信息：https://pypi.org/pypi/scikit-rf/2.3.0/json 。GitHub API 当次返回 403 rate limit，故“最近更新”以官方构建日期 / PyPI 上传时间为准，未取得 GitHub 最后 commit 日期。
- 细节和限制优先看 `plugins/rf-circuit-sim/skills/rf-circuit-simulation.md` 与工具 `rf_sim_guide`。
