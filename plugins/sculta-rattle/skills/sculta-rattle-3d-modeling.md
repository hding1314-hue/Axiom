---
name: sculta-rattle-3d-modeling
title: Sculta-Rattle 三维建模
description: 在本地用 Sculta-Rattle 生成工程实体、齿轮/法兰/轴承/弹簧/行星齿轮组、布尔组合、参数化模型、装配检查、截面与四视图渲染时加载；含单位、调用顺序与安全边界。
---
# Sculta-Rattle 三维建模

## 何时使用
- 需要快速生成可检查的三维 `OBJ/STL` 概念实体、机械零件（齿轮、紧固件、法兰、联轴器、弹簧、轴承、行星齿轮组）、布尔组合、参数化改型、剖面或四视图时。
- 所有计算与文件都在当前工作区本地完成；不需要联网。它不能代替正式 CAD 出图/制造公差、FEA、热、运动学或强度验证。

## 调用规则
- 工具由本地 Sculta-Rattle v0.1.0 的 23 个几何工具 + `sculta_guide` 组成。先调用 `sculta_guide` 或直接按流程调用均可。
- 所有长度使用同一自选单位（推荐 mm），Z 轴向上；默认输出工作区 `reports/sculta/`，可用 `outputDir` 指定工作区内别的相对目录。
- 生成立体工具返回的 `result.path` 是工作区相对路径（可在预览中打开），`result.filename` 是 basename。后续工具的 `filename` 只填该 basename（不能填绝对路径或带目录的路径）。
- 生成/修复/简化/渲染等会写文件，属于可审计写操作；`sculta_inspect` 和 `sculta_guide` 是只读。
- 返回 `ok:false` 时读错误信息修正参数，不要绕过约束或声称已生成。

## 推荐流程
1. 基础实体：`sculta_box`、`sculta_frustum`、`sculta_cylinder`、`sculta_cone`、`sculta_pipe`、`sculta_sphere`、`sculta_torus`、`sculta_revolve`。其中 `sculta_revolve` 的 profile 为按 Z 严格递增的 `[半径, z]` 数组。
2. 布尔组合 `sculta_compose`：`steps` 第一项必须 `op:"base"`；后续 `union` / `difference` / `intersection`。`dimensions` 约定：box [x,y,z]；cylinder [r,h]；pipe [outer,inner,h]；cone [r0,r1,h]；sphere [r]；torus [major,minor]；孔 `hole` [r,depth] 朝 -Z 切。批量阵列用 `copies` 加 `pitch`（或默认绕 Z 旋转均布）。
3. `sculta_parametric`：`design` 可为 `{steps:[...], bindings:[{step,field,index,parameter,factor,offset}], values:{...}}`，或传入之前返回的 `recipe` basename；`changes` 覆盖指定参数。适合“改一个尺寸重新生成”，不会修改原文件。
4. 生成后先 `sculta_inspect`（或 `sculta_render {inspect:true}`）检查：`solid_check_passed:true`、`boundary_edges:0`、`nonmanifold_edges:0`、`winding_conflicts:0`、体积>0；必要时 `sculta_repair`，减面用 `sculta_simplify`（目标三角数合理，默认允许体积变化 2%）；不要为了成功而随意放宽体积变化限制。
5. `sculta_render`（`view_size` 128–768）返回四视图 PNG 路径（`messages[0]`）与检查对象，`imageBlocks:1` 表示上游有图但 Axiom 只回传路径；`sculta_section` 需把 `offset` 选在实体内部，可导出 SVG/DXF，返回净面积与周长。
6. 机械零件：`sculta_gear` 是 20° 渐开线直齿轮，齿数 18–120，孔径是直径；`sculta_fastener` kind 可为 bolt/nut/washer（螺纹强度未做）；`sculta_flange`、`sculta_coupling`、`sculta_spring`、`sculta_bearing`、`sculta_planetary` 按 schema 调用。`sculta_planetary` 返回 sun/planet/ring 等模型与 parts 元数据；需要装配检查时用 `sculta_assemble`，它返回装配 OBJ、BOM CSV、爆炸图 PNG 与干涉/接触对。

## 边界与复核
- 这是 Sculta-Rattle v0.1.0 的 **Rust 兼容构建**（由 src/main.rt 去掉 dialect 头后用 rustc 构建）；上游 README 明确：原生 Rattle 编译与形式化证明仍未完成，属于研究预览，不是生产级验证工具。
- `solid_check_passed:true` 只代表网格在容差内的封闭/定向/体积检查通过，不代表尺寸符合真实设计、公差链、装配配合、强度、热、动力学或制造可行。需要额外工程分析与人工复核。
- 齿轮/轴承/弹簧/行星齿轮等是几何模型，不应声称已做接触疲劳、寿命、运动学仿真或认证；需要时另行计算并说明假设。
- 大模型输出可能很大（弹簧 ~0.7MB OBJ，轴承 ~160KB），避免在回复里贴全部顶点；只给相对路径、文件大小和关键指标。
