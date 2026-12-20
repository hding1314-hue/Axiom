---
name: structural-strength-stability
title: 结构强度、屈曲与振动初筛
description: 从截面、轴向/平面/三向应力到梁、薄板屈曲、压力容器、固有频率与螺栓、圆管截面的快速校核。
library: aero-engineering-playbooks
---

# 结构强度、屈曲与振动初筛

## 何时使用
箭体、贮箱、支架、舵面与连接件的静强度、稳定性、固有频率和螺栓连接初步校核。工具结果属于线弹性、小变形等简化模型的快速筛查，不替代有限元、试验或有资质评审。

## 配套工具
- 截面与应力：`struct_tube_section_properties`、`struct_axial_stress_strain`、`struct_plane_stress_principal`、`struct_von_mises_principal`。
- 梁、板与稳定性：`struct_beam_cantilever_point_load`、`struct_beam_simply_supported_udl`、`struct_euler_buckling`、`struct_plate_buckling`。
- 压力、振动与连接：`struct_thin_wall_pressure_vessel`、`struct_beam_natural_frequency`、`struct_plate_natural_frequency`、`struct_bolted_joint_strength`。

## 推荐流程
1. 先明确几何、材料与载荷路径；用 `struct_tube_section_properties` 或图纸取得 A、I、J、r，统一 SI 单位。
2. 单轴拉压用 `struct_axial_stress_strain`；二向应力用 `struct_plane_stress_principal`，三向主应力求 von Mises 用 `struct_von_mises_principal`，不要把单轴许用值直接套到复杂应力状态。
3. 梁模型先确认边界与载荷形式匹配悬臂端载/简支均布梁假设；报告最大弯矩、弯曲应力与挠度，并检查小变形。
4. 屈曲分别检查 Euler 压杆、单向受压板、薄壁压力壳与局部失稳。Euler 结果先看长细比与屈服强度，判断是否仍在弹性范围；`struct_plate_buckling` 默认四边简支，k 须有边界依据。
5. `struct_thin_wall_pressure_vessel` 的薄壁公式要求 r/t≥10；不满足时改用厚壁解或数值分析并考虑封头不连续应力。
6. 固有频率只反映给定边界的一阶估算，阻尼、连接柔度、贮箱液体晃动与安装座会改变实测值。
7. 螺栓连接为名义均分载荷的单剪校核；预紧、偏心、疲劳、滑移与防松需另行考虑。

## 复核清单
- [ ] 材料许用值用屈服还是极限、安全系数大小与来源是否写明？
- [ ] 强度、刚度、稳定性、频率与连接是否分别校核？
- [ ] 屈曲是否考虑缺陷折减与试验依据，而非把特征值当设计许用值？
- [ ] 单位（Pa/MPa、m/mm）和载荷系数是否一致？
- [ ] 是否标出“工具初算，需 FEA/试验确认”的边界？
