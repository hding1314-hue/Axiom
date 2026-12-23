# 飞控与姿态进阶 · flight-control-advanced

面向**运载火箭俯仰/偏航姿态控制、可回收飞行器与飞控系统设计评审**的 Axiom 本地插件。10 个 `fcx_*` 工具是只读、确定性、无网络的量值估算器；配套技能库 `flight-control-playbooks` 含 8 项原创设计/评审方法。它补充 Axiom 已有的 `flight-control`、`rocket-attitude-control`、`rf-telecom`、`structural-mechanics` 等工具，不替代完整六自由度/九自由度仿真、气动数据库、结构/热试验、HIL 或飞行评审。

## 工具（10 个，均 `risk: read`，category「飞行控制」）

| 工具 | 作用 | 核心量 |
|---|---|---|
| `fcx_loop_margins` | 开环频域 Bode 裕度 | 0 dB 穿越频率、相位裕度；-180°±360° 相位穿越频率、增益裕度 |
| `fcx_slosh_mode` | 直立圆柱贮箱前 3 阶液体晃振 | `ω²=(λ·g_eff/R)·tanh(λh/R)`，λ=1.8412/5.3314/8.5363；晃振/控制带宽比 |
| `fcx_rcs_pulse_step` | RCS 同向最小脉冲角冲量 | 总冲量、角冲量、角加速度、Δω、脉冲期间转角、可选 Δv |
| `fcx_thrust_offset_trim` | 推力线横向偏心配平 | 干扰力矩 F·e、所需偏角 `asin(e/L)`、是否超最大偏角、e>L 不可配平 |
| `fcx_tvc_rate_authority` | TVC 权限与速率 | F sinδ、F L sinδ、最大角加速度、满偏时间、最大角 jerk、余弦推力损失 |
| `fcx_mode_separation` | 结构/执行器分离比初筛 | 一弯/穿越、执行器带宽/穿越及 tight(<2×)/marginal(2–4×)/more-separated(≥4×) |
| `fcx_saturation_equivalent_gain` | 对称硬限幅描述函数 | A≤1 线性；A>1 `N(A)=2/π[asin(1/A)+(1/A)√(1−1/A²)]`、增益衰减 dB |
| `fcx_sample_period_budget` | 采样/ZOH/延迟相位预算 | 最大采样周期与采样率、指定采样周期的相位滞后/预算余量 |
| `fcx_attitude_error_budget_rss` | 姿态角 1σ 误差配比 | RSS、最坏代数和、主导项、各贡献方差份额 |
| `fcx_lead_compensator` | 单零点/单极点超前网络 | α、零/极点频率、时间常数、中心/高频增益及相位提升 |

所有工具使用 SI 量纲并返回 `assumptions` 字符串数组。数值校验会拒绝非有限值、范围/逻辑非法输入。

## 技能库 `flight-control-playbooks`（8 项）

技能文件在 `skills/flight-control-playbooks/`，加载前用 `load_skill`。建议按以下顺序使用：

1. `flight-control-requirements.md` — 飞控需求、飞行阶段、控制模式与状态机，把目标写成可验收条目。
2. `launch-vehicle-tvc-control.md` — 运载火箭俯仰-偏航 TVC 控制结构、增益初值与增益调度、权限/延迟/饱和检查。
3. `aerodynamic-stability-fin-sizing.md` — 压心/质心、静稳定裕度、舵面效率、铰链力矩与飞控权限。
4. `attitude-determination-sensor-fusion.md` — 陀螺/加计/星敏/GNSS 到角速率反馈：标定、互补/EKF、NIS 门控、时间对齐。
5. `flex-modes-slosh-filter-design.md` — 模态参与因子、结构/晃振分离比、陷波/低通与不确定性包络。
6. `control-allocation-tvc-rcs.md` — TVC/RCS 效果矩阵、优先级、饱和/速率、最小脉冲、推进剂预算。
7. `reusable-reentry-landing-guidance.md` — 再入减速、着陆点火、TVC/RCS/气动舵切换与关键切换窗口。
8. `flight-control-vv-hil-safety.md` — V&V 分层、测试矩阵、故障注入、数据回放、HIL 与试飞放行 gate。

## 示例（可直接调用 `fcx_loop_margins`）

```json
{
  "numeratorCoefficients": [1],
  "denominatorCoefficients": [0, 2, 3, 1]
}
```

表示 `L(s)=1/(s³+3s²+2s)`。工具返回：增益穿越 0.07094299115 Hz、相位裕度 53.41078618°、相位穿越 0.225079079 Hz、增益裕度 15.56302501 dB（增益改为 10 时相位裕度 −12.997°、增益裕度 −4.437 dB）。纯积分器 `1/[s(s+1)]` 返回 0.1251198778 Hz / 51.827°。输入系数为升幂；`loopMargins` 采用 4000 点对数扫频 + 局部二分，所以窄而高 Q 的共振可能落在网格之间，必须用更密扫频/解析解复核；频点恰落在极/零点时会报错而不是输出虚假穿越。

## 已知边界与工程注意

- **非认证、非飞行软件**：所有数值是初步估算与检查表输入。最终必须做完整 6-DoF/9-DoF 或更高保真仿真、Monte Carlo/灵敏度分析，以及作动器、结构模态、推进剂、气动、热环境、传感器试验。没有经过适航、型号或飞行鉴定。
- **频域裕度**：只处理 LTI 开环多项式有理式；不自动判断右半平面极点稳定性（非最小相位/右半平面极点需要自行判断）；不包含未建模延迟、采样、饱和、间隙、结构耦合和参数不确定性。相位/增益裕度正不代表闭环必然稳定或鲁棒。
- **TVC/RCS、推力偏心**：常值刚体、恒惯量/力臂；未含喷流建立与拖尾、推进剂消耗、压力/温度降额、机械间隙/摩擦、多轴耦合和安装误差。e>L 或超过实际最大偏角/速率时明确不可实现，不能靠工具结论跳过实际作动器极限。
- **晃振/结构**：直立圆柱、无隔板、无粘不可压小振幅线性理论，g_eff 必须含推力/重力投影。模态分离的 tight/marginal/more-separated 分档只是初筛，不是稳定判据；要看参与因子、阻尼和试验。
- **采样/误差/描述函数**：相位预算只覆盖 ZOH+额外延迟；误差 RSS 假设各 1σ 独立零均值；对称硬饱和描述函数为基波近似，忽略其他谐波/迟滞/速率限幅。

## 测试与文件

- `tests/flight-control-advanced.test.mjs` 12 项（注册/10 工具 schema、Bode 解析值、输入校验、极点防护、晃振、RCS、配平/TVC、模态、饱和、采样、RSS、超前校正）。
- 文件：`index.mjs`（10 工具注册）、`math.mjs`（纯函数，`node:fs` 无依赖）、`plugin.json`、`skills/flight-control-playbooks/*.md`（8 个原创技能，约 18–24 KB 中文）。
- 许可证：Apache-2.0（`SPDX-License-Identifier: Apache-2.0`，版权 2026 丁恒树）。
