# Axiom 第三方组件许可与来源说明（THIRD_PARTY_NOTICES）

> 本文件是便于查阅的摘要，不修改任何第三方许可证。各组件以其原有 LICENSE / COPYING / NOTICE /
> THIRD_PARTY_NOTICES 为准；如本摘要与上游文本不一致，以上游文本为准。

## 许可范围

- **Axiom 原创代码**：Copyright 2026 丁恒树（GitHub: [hding1314-hue](https://github.com/hding1314-hue)，昵称 MoLi），
  按 [Apache License 2.0](LICENSE) 授权。仓库中带有 `SPDX-License-Identifier: Apache-2.0` 的源码属于这一范围。
- **第三方组件及其改编文本**：仍适用其自身许可，例如 `vendor/`、`node_modules/`、各 Python venv、
  `plugins/*/references/`、`plugins/*/licenses/` 和带原有版权/许可头的文件。它们不在 Axiom 原创代码的 Apache-2.0 授权范围内。
- 部分第三方许可（尤其 GPL-3.0）对再分发有额外要求；本文件不构成法律意见。

## 需要特别注意的组件

| 组件 | 版本 / 来源 | 许可 | 位置与许可文本 |
| --- | --- | --- | --- |
| Sculta-Rattle | ShuaixinHuang/sculta-rattle（vendored） | **GPL-3.0** | `vendor/sculta-rattle/`；`vendor/sculta-rattle/LICENSE`。此目录作为独立组件随包提供，源码可见。随附 `NOTICE.md` 与上游声明保留。 |
| REA | 官方 npm `rea-agents@7.2.0`（github.com/morluto/rea） | MIT | `tools/rea/node_modules/rea-agents/LICENSE`、`THIRD_PARTY_NOTICES.md`；该包另含上游组件（其 `node_modules/` 等保留各自许可）。 |
| rea-aegis | ShuaixinHuang/rea-aegis v0.1.1 | MIT | `tools/rea-aegis/source/LICENSE`；`tools/rea-aegis/SOURCE.json` 记录来源与校验。 |
| Engineering Skills 技能包 | 多个上游，见其说明 | MIT 等（各技能不同） | `plugins/engineering-skills/THIRD_PARTY_NOTICES.md` 及 `plugins/engineering-skills/licenses/`；上游修改与固定 commit 一并记录。 |
| 工程技能 Python 依赖 | pint, uncertainties, numpy, scipy, sympy, mpmath 等 | 各自包许可（BSD/MIT 等） | `tools/engineering-skills/requirements.lock.txt`；venv 内 `*.dist-info/METADATA` 与附带许可证。 |
| RF 仿真后端 | ngspice 47 Windows x64；scikit-rf 2.3.0；numpy/scipy/pandas 等 | ngspice：Modified BSD 为主、含组件例外；scikit-rf：BSD-3-Clause；其余见包元数据 | `tools/rf-sim/README.md`、`tools/rf-sim/provenance.json`、`tools/rf-sim/ngspice-47/Spice64/docs/COPYING`、`tools/rf-sim/venv/Lib/site-packages/*.dist-info/`。 |
| billion-context | v0.1.219（vendored） | MIT | `vendor/billion-context/LICENSE`；上游 README 与其代码内许可声明保留。 |
| Electron | 45.8.2 | MIT | `node_modules/electron/LICENSE`（Electron/Chromium/Node.js 等随附声明保留在各自安装目录中）。 |
| 其它 Node 运行时依赖 | 见 `package-lock.json` / `package.json` | 各自的包许可 | `node_modules/<package>/LICENSE*` 与包元数据；全部按安装状态保留。 |
| 其它绘图、Web、科学计算 Python 依赖 | 本地 venv | 各包许可 | `.runtime/venv`、各 `tools/`、`vendor/` 下的 venv 及 `*.dist-info/`；本地安装保留元数据。 |

## 改编与来源保留

- `plugins/engineering-skills/` 的 12 个技能是带修改说明的上游整理稿：作者、许可、固定 commit、
  原始参考材料与修改列表见该目录 `THIRD_PARTY_NOTICES.md`。其 `licenses/` 下保留原文。
- `plugins/dsh-dsh-find-plugin/upstream/` 以及其它插件的 `skills/`、`references/`、`licenses/`
  仅作为上游资料保留；不改变原作者版权与许可。
- `tools/rea/`、`tools/rea-aegis/`、`tools/rf-sim/`、`vendor/sculta-rattle/` 保留各自的上游源码、
  LICENSE / COPYING、PROVENANCE / SOURCE / requirements lock 文件，未用 Apache-2.0 覆盖。

## GPL-3.0 边界（Sculta-Rattle）

Axiom 原创代码的 Apache-2.0 许可不改变 `vendor/sculta-rattle` 的 GPL-3.0 许可。若再分发把
Sculta-Rattle 与 Axiom 一起提供的组合物，接收者可按 GPL-3.0 获得 Sculta-Rattle 的相应权利，
分发者还需遵守 GPL-3.0 的源码提供等义务。若只使用或分发不含该 GPL 组件的 Axiom 部分，
该部分仍可按 Apache-2.0 使用。具体合规安排请咨询合格的法律/合规人员。

## 说明

- 根 `LICENSE` 是来自 <https://www.apache.org/licenses/LICENSE-2.0.txt> 的 Apache License 2.0 原文（11358 字符，
  未改写）。`NOTICE` 为 Axiom 的版权归属声明。
- 本文件没有把所有传递依赖逐项展开；请以随包保留的许可证文件与包元数据为准。
