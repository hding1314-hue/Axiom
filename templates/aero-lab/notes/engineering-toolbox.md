# Axiom 航天工具箱速查（默认已启用）

| 工具 | 用途 | 主要输入 |
|---|---|---|
| aero_rocket_equation | 理想火箭方程 / 多级 Δv | payloadMassKg, stages |
| aero_orbit_circular | 圆轨道速度、周期、逃逸 Δv | altitudeKm |
| aero_hohmann_transfer | 共面圆轨道霍曼转移 | startAltitudeKm, targetAltitudeKm |
| aero_orbit_elements | 位置速度 → 经典轨道根数 | positionKm, velocityKmS |
| aero_isa_atmosphere | ISA 1976，0–86 km | altitudeM |
| aero_isentropic_flow | 等熵可压缩流、A/A* | mach, gamma |
| aero_rocket_nozzle | 一维等熵喷管、推力、比冲 | chamberPressurePa, chamberTemperatureK, throatAreaM2, exitAreaRatio 等 |
| aero_unit_convert | 工程单位换算 | value, from, to |
| aero_mass_budget | 质量预算与余量 | targetMassKg, items |
| aero_link_budget | 自由空间链路预算 | frequencyMHz, distanceKm, txPowerW 等 |

另有 7 份领域技能（如 orbital-mechanics、propulsion-rocket-design、rocket-gnc 等），AI 会按任务用 load_skill 加载；内置文件与终端工具（list_directory、read_file、write_file、edit_file、search_files、run_powershell）可直接读写当前工作区。

> 提示：工具是做确定性估算的，不会代替试验。复杂任务可要求 AI 把中间量、假设与敏感度一并写出。
