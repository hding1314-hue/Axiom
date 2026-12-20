---
name: compressible-aerodynamics-heat
title: 高速可压缩流与气动热初筛
description: 用正/斜激波、Prandtl–Meyer 膨胀、Rayleigh 皮托、驻点热流与静稳定/弹道工具做超声速气动初步估算。
library: aero-engineering-playbooks
---

# 高速可压缩流与气动热初筛

## 何时使用
超声速/高超声速外流、进气道前体、舵面局部激波和再入气动热的概念筛选。先确定任务点（高度、速度、攻角、折角），再选用工具；一维均匀流结果不能直接当成整机载荷或热防护设计。

## 配套工具
- 来流/等熵：`aero_isa_atmosphere`、`aero_mach_from_tas`、`aero_isentropic_flow`。
- 激波/膨胀：`aero_normal_shock`、`aero_oblique_shock`、`aero_prandtl_meyer_fan`、`aero_rayleigh_pitot`。
- 气动热、稳定与总体：`aero_stagnation_heating`、`aero_static_margin`、`aero_drag_trajectory`、`aero_fin_hinge_moment`。

## 推荐流程
1. 由高度查 ISA 得静温、密度、声速；用 `aero_mach_from_tas` 换算马赫数时用静温（K），不可用总温。等熵工况可用 `aero_isentropic_flow` 校核总静参数和 A/A*。
2. 超声速压缩选择 `aero_oblique_shock` 的弱解或强解，并记录 θ、β、M；θ=0 的正激波用 `aero_normal_shock`。若 θ 超过最大偏转角工具会报错，表示附体斜激波假设失效，应改查脱体激波/钝头体，不能强行套弱解。
3. `aero_prandtl_meyer_fan` 只适用于 M>1 的外折等熵膨胀（转角≥0）；内折压缩不是 PM 膨胀扇。用 `aero_rayleigh_pitot` 计算超声速皮托总压比时注意它是穿过正激波后的测量值。
4. 驻点温度/热流由 `aero_stagnation_heating` 按 Sutton–Graves 冷壁估算；输入头部半径、速度、静温静密度的来源要写清，热防护选型需风洞/CFD/飞行数据校核。
5. 静稳定裕度用 `aero_static_margin`，压心在质心之后为正，同时报告 m 和口径数。阻力弹道 `aero_drag_trajectory` 是常密度、常 Cd 的二维质点模型，不是六自由度；`aero_fin_hinge_moment` 给铰链力矩量级，Ch 必须来自有依据的气动数据。

## 复核清单
- [ ] γ、气体常数、参考面积和长度、角度与 SI 单位是否一致？
- [ ] 是否明确选了弱/强斜激波解；是否检查了未启动/脱体激波、黏性干扰和激波-边界层相互作用？
- [ ] 静温与总温、静压与总压是否分清？理想气体定比热假设在高温真实气体下是否仍可用？
- [ ] 热流是否留了工程裕度并标注“需高保真验证”？
- [ ] 给出来源、有效数字、适用边界与不能外推的结论。
