---
name: flight-control-actuator-sizing
title: 飞控增益、延迟与舵机选型
description: 单轴 PD 初值、延迟相位裕度、闭环带宽、舵面面积、铰链力矩、舵机扭矩与 PWM 标定的初筛。
library: aero-engineering-playbooks
---

# 飞控增益、延迟与舵机选型

## 何时使用
姿态控制回路的初始 PD 增益、相位裕度/延迟约束、舵面面积与舵机扭矩、PWM 映射及陀螺噪声的初算。多轴耦合、结构弹性模态、饱和与速率限制需六自由度/频域分析和 HIL 验证。

## 配套工具
- 回路与带宽：`fcs_pd_gains_from_dynamics`、`fcs_delay_phase_margin`、`fcs_rise_time_bandwidth`。
- 传感噪声：`fcs_gyro_angle_noise`。
- 舵面与舵机：`aero_static_margin`、`aero_fin_hinge_moment`、`fcs_fin_area_requirement`、`fcs_servo_torque_sizing`、`fcs_servo_pwm_map`、`fcs_servo_slew_time`。

## 推荐流程
1. 确定转动惯量 J（可用 `att_cylinder_inertia` 作均质圆柱估算）、目标自然频率 ωn 与阻尼 ζ；用 `fcs_pd_gains_from_dynamics` 得理想刚体 Kp、Kd、2% 调节时间与闭环带宽。用 `fcs_rise_time_bandwidth` 做一阶近似互查。
2. 延迟：`fcs_delay_phase_margin` 的滞后为 360°·f·τ；把采样、计算、通信、滤波器与作动器的延迟合计后与相位裕度要求比较。最大允许延迟是初筛上限。
3. 舵机速率：用 `fcs_servo_slew_time` 按最大角速度、死区与所需转角算最短时间，确认小于回路要求的有效延迟；必要时把结果回带到第 2 步。
4. `fcs_servo_pwm_map` 是线性角度→PWM 标定/夹取工具，不能替代实测端点、死区与温漂；PWM 饱和要在飞控中显式处理。
5. 舵面：`aero_fin_hinge_moment` 估算铰链力矩；`fcs_fin_area_requirement` 用 q、控制力矩、力臂、CN 求总/每片参考面积；`fcs_servo_torque_sizing` 按铰链力矩、安全系数、连杆比求所需输出扭矩并校核可用上限。CN、Ch 必须有风洞/CFD/数据来源。
6. 陀螺：用 `fcs_gyro_angle_noise` 由 ARW 与积分时间求姿态角噪声 1σ，与姿态误差预算比较；速率噪声密度也需核对。

## 复核清单
- [ ] J、ωn、ζ、气动系数与安全系数的来源是否清楚？
- [ ] 是否把作动器速率/位置饱和、时延、滤波器与结构模态纳入验证？
- [ ] 是否比较了舵机输出扭矩、连杆比、铰链力矩与稳态/峰值工况？
- [ ] PWM 是理想线性映射，实测标定、温漂、死区另行确认？
- [ ] 控制律初值须经仿真、HIL 与系留/试飞步骤验证，不能直接上飞行。
