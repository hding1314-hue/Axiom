---
name: rf-link-antenna-engineering
title: 射频链路、天线与传播初算
description: dBm/W 换算、FSPL、Friis、抛物面天线、菲涅耳区、视距、噪声、灵敏度、多普勒与 VSWR 的早期链路预算。
library: aero-engineering-playbooks
---

# 射频链路、天线与传播初算

## 何时使用
地面站—火箭遥测/测控、数传天线与无线路由的早期预算及参数敏感性分析。自由空间模型不含雨衰、地形、多径、遮挡、极化失配和同频干扰，不能代替外场测试或规范评估。

## 配套工具
- 功率/几何：`rf_watts_to_dbm`、`rf_dbm_to_watts`、`rf_wavelength_antenna`、`rf_fspl`。
- 天线与接收：`rf_parabolic_antenna`、`rf_friis_received_power`、`rf_two_stage_noise_figure`、`rf_receiver_sensitivity`、`rf_vswr_mismatch`。
- 传播/运动：`rf_fresnel_zone`、`rf_radio_horizon`、`rf_doppler_shift`、`rf_link_margin`。

## 推荐流程
1. 统一 dBm/W：用 `rf_watts_to_dbm`、`rf_dbm_to_watts` 转换；EIRP(dBm)=发射功率+发射天线增益−馈线损耗。
2. 用 `rf_wavelength_antenna` 得 λ 与基本天线参考尺寸；抛物面用 `rf_parabolic_antenna` 看增益和 3 dB 波束宽度，效率需标来源。
3. `rf_fspl` 得 20·log10(4πd/λ)；若用 `rf_friis_received_power` 或 `rf_link_margin`，确认距离 km、频率 MHz、天线增益 dBi、附加损耗和接收灵敏度口径。
4. 接收机：`rf_receiver_sensitivity` 由 kTB、NF 与所需 SNR 求灵敏度；级联选择用 `rf_two_stage_noise_figure`，确认第一级增益和噪声系数。`rf_vswr_mismatch` 给回波损耗和失配损耗，失配和极化损耗不可重复计入。
5. 几何：`rf_radio_horizon` 给光滑地球标准折射视距；`rf_fresnel_zone` 查第一菲涅耳区及 60% 净空，需地形/高度数据确认。
6. 高动态场景用 `rf_doppler_shift` 检查载波偏移；接收机捕获/跟踪范围与符号定时需后级链路验证。
7. 用 `rf_link_margin` 得单程链路余量；负值或过小说明不满足。记录雨衰、指向误差、极化/馈线/实现损耗的预留与验证项。

## 复核清单
- [ ] dBm/W、km/m、MHz/Hz、dBi/dB 的换算是否正确？
- [ ] 距离是斜距还是地距？天线是否对准，波束宽度/覆盖率是否够？
- [ ] 自由空间之外是否留了雨衰、多径、遮挡、极化、老化与实现损耗余量？
- [ ] 噪声系数、灵敏度、带宽、所需 SNR 与数据率是否配套？
- [ ] 地球曲率、菲涅耳净空与链路最坏几何点是否检查？
