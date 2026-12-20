---
name: mechanical-drive-dynamics
title: 机械传动、轴系与隔振初筛
description: 齿轮、丝杠、轴、弹簧、轴承、惯量折算、振动传递率与 PID 整定的选型与动力学快速校核。
library: aero-engineering-playbooks
---

# 机械传动、轴系与隔振初筛

## 何时使用
电动舵机、推力矢量执行机构、推进剂阀/泵传动链与设备隔振的早期选型。先明确负载、转速、精度和寿命指标，再沿功率链逐项校核。

## 配套工具
- 传动与负载：`mech_gear_reducer`、`mech_lead_screw`、`mech_rotational_dynamics`、`mech_reflected_inertia`。
- 轴、弹簧、轴承：`mech_shaft_torsion`、`mech_helical_spring`、`mech_bearing_life`。
- 响应、隔振与整定：`mech_spring_damper_response`、`mech_vibration_transmissibility`、`mech_pid_ziegler_nichols`。

## 推荐流程
1. 列出负载扭矩/力、行程、速度与效率假设；用 `mech_gear_reducer` 核对速比、输出转速/扭矩和功率闭合。
2. 丝杠传动区分导程与螺距、效率与背驱条件，用 `mech_lead_screw` 算驱动扭矩、直线速度与功率。
3. 用 `mech_reflected_inertia` 检查负载惯量折算到电机轴后的总惯量与加速扭矩；用 `mech_rotational_dynamics` 校核定力矩下的角加速度、转速和转角，区分持续与峰值工况。
4. 扭转用 `mech_shaft_torsion` 得最大剪应力、扭转角与刚度；0 扭矩时刚度仍有意义。螺旋弹簧用 `mech_helical_spring` 查 Wahl 修正剪应力和刚度，不满足弹簧指数范围时不要外推。
5. `mech_spring_damper_response` 仅在给定 m、k、c 和初值下有效，先确认欠/临/过阻尼。`mech_vibration_transmissibility` 必须检查频率比与阻尼，不能只报 T 数字。
6. 轴承用 `mech_bearing_life` 得 L10 基本额定寿命，不是可靠度 100%；载荷谱、润滑与安装另行修正。
7. `mech_pid_ziegler_nichols` 只给初始增益，实际需考虑采样、限幅、限速、噪声和执行器滞后后重新整定。

## 复核清单
- [ ] 效率、安全系数和峰值/连续扭矩是否分开？
- [ ] 轴径、键/花键、联轴器、弯矩与临界转速是否考虑？
- [ ] 回差、间隙、摩擦、热膨胀与润滑条件是否说明？
- [ ] rpm 与 rad/s、N·m 与 N·mm 换算是否一致？
- [ ] 结论是否标注“待台架/样机确认”？
