---
name: rocket-attitude-tvc-rcs
title: 火箭姿态控制、TVC 与 RCS 初算
description: 推力矢量摆角/控制力矩/作动器力，RCS 力矩与推进剂预算，风扰、惯量、四元数与控制权限校核。
library: aero-engineering-playbooks
---

# 火箭姿态控制、TVC 与 RCS 初算

## 何时使用
火箭/悬停试验台/上面级在方案阶段估算姿态控制权限、摆角与舵机/作动器负担、RCS 冲量/推进剂、风扰以及四元数旋转。简化刚体模型不含气动弹性和液体晃动，进入控制律设计前需六自由度/时域仿真与 HIL。

## 配套工具
- TVC：`tvc_control_moment`、`tvc_required_deflection`、`tvc_actuator_force`。
- RCS：`att_rcs_moment`、`att_rcs_propellant_budget`。
- 动力学与惯量：`att_angular_accel`、`att_cylinder_inertia`、`att_wind_disturbance_moment`、`att_control_authority_margin`。
- 姿态运动学：`att_quat_to_euler`、`att_euler_to_quat`、`att_quat_rotate_vector`。

## 推荐流程
1. 用质量特性取得各轴转动惯量；早期可用 `att_cylinder_inertia` 作均质圆柱近似（Iz=½mR²，Ix=Iy=m(3R²+L²)/12），实际贮箱、发动机和推进剂分布应更新惯量。
2. 按需用 `att_wind_disturbance_moment` 由动压 q、参考面积、横向力系数与力臂估算风扰力矩；q 与气动系数需从轨迹/风场/气动数据获得。
3. 用 `tvc_control_moment` 由推力 T、摆角 δ、摆心到质心臂长 L 得侧向力 T sinδ、轴向 T cosδ 与控制力矩；用 `tvc_required_deflection` 反求所需摆角并与几何/作动器限位比较；再用 `tvc_actuator_force` 按关节力矩、作动器力臂和效率求输出力，并留裕度。
4. 用 `att_control_authority_margin` 比较可用控制力矩与扰动力矩，目标裕度依据任务规范设定；评估 `att_angular_accel` 的角加速度/响应，并确认各轴耦合与饱和。
5. RCS：`att_rcs_moment` 由喷力、喷嘴数和力臂求力矩；`att_rcs_propellant_budget` 按占空比、工作时间、Isp 与余量估算推进剂，占空比需来自真实脉冲/控制器模型。
6. 姿态表示：约定 Hamilton 四元数 wxyz（标量在前）、ZYX 内旋 yaw→pitch→roll。用 `att_euler_to_quat` 与 `att_quat_to_euler` 互查，`att_quat_to_euler` 在万向节锁附近需注意奇异性；`att_quat_rotate_vector` 可核对机体系/惯性系旋转方向，切勿混用约定。

## 复核清单
- [ ] 推力、力臂、质心/压心位置与变化范围是否取最不利工况？
- [ ] 摆角是否超出几何极限、作动器行程和速率；控制器是否考虑饱和？
- [ ] 控制权限是否对所有轴、全程（含风扰、质量变化与抖动）校核？
- [ ] RCS 推进剂是否含脉冲占空比、余量与贮箱不可用体积？
- [ ] 四元数约定、旋转方向与坐标系是否统一，并在动力学中复核？
- [ ] 结论是否符合工程审慎，明确需专业评审、仿真和试验？
