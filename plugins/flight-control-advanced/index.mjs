// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import * as M from './math.mjs';
const n = (description, extra = {}) => ({ type: 'number', description, ...extra });
const arrNum = (description) => ({ type: 'array', items: { type: 'number' }, description });
const sch = (required, properties) => ({ type: 'object', additionalProperties: false, required, properties });
const defs = [
 { name: 'fcx_loop_margins', title: '开环频响与稳定裕度（Bode 裕度）', fn: 'loopMargins', description: '由升幂系数定义连续开环传递函数 L(s)=N(s)/D(s)，数值扫频求 0 dB 穿越/相位裕度及 -180° 相位穿越/增益裕度；仅线性频域估算。', parameters: sch(['numeratorCoefficients', 'denominatorCoefficients'], {
   numeratorCoefficients: arrNum('开环分子 N(s) 的升幂实系数数组 [a0,a1,...]，a_k 是 s^k 的系数；例如 K/(s(s+1)(s+2)) 的 N=[K]、D=[0,2,3,1]'),
   denominatorCoefficients: arrNum('开环分母 D(s) 的升幂实系数数组 [a0,a1,...]；不得全 0，长度 1–32'),
   minFrequencyHz: n('扫频下限 Hz，默认 1e-4，>0'), maxFrequencyHz: n('扫频上限 Hz，默认 1e5，>minFrequencyHz')
 }) },
 { name: 'fcx_slosh_mode', title: '圆柱贮箱液体晃振频率（Bessel 模态）', fn: 'sloshMode', description: '直立圆柱贮箱无隔板、不可压无粘小振幅理论：ω²=(λ·g_eff/R)tanh(λh/R)，给出前三阶模态频率/周期及与控制穿越频率之比。', parameters: sch(['tankRadiusM', 'fillHeightM', 'axialAccelerationMps2'], {
   tankRadiusM: n('贮箱半径 R (m)，>0'), fillHeightM: n('液面高度 h (m)，>0'), axialAccelerationMps2: n('液体的有效轴向加速度 g_eff (m/s²)，>0（含推力/重力几何投影，不是过载 g 数）'), modeNumber: n('模态阶数 1–3（整数，默认 1；λ=[1.8412,5.3314,8.5363]）'), controlCrossoverHz: n('可选：控制穿越频率 (Hz)，>0 → 输出晃振/控制频率比')
 }) },
 { name: 'fcx_rcs_pulse_step', title: 'RCS 最小脉冲角冲量与角步进', fn: 'rcsPulseStep', description: 'F、脉冲宽度、力臂、转动惯量 → 总冲量/角冲量/角速度增量、脉冲期间转角及可选 Δv；用于 RCS 最小脉冲分辨率初估。', parameters: sch(['thrustN', 'pulseWidthS', 'momentArmM', 'inertiaKgM2'], {
   thrustN: n('单喷管推力 F (N)，>0'), pulseWidthS: n('脉冲宽度 (s)，>0'), momentArmM: n('力臂 (m)，>0'), inertiaKgM2: n('该轴转动惯量 J (kg·m²)，>0'), pulseCount: n('同向同时作用的相同喷管数量，1–100 整数，默认 1'), vehicleMassKg: n('可选：整器质量 (kg)，>0 → 输出由总冲量估算的 Δv')
 }) },
 { name: 'fcx_thrust_offset_trim', title: '推力偏心配平角与 TVC 权限', fn: 'thrustOffsetTrim', description: '推力线横向偏心 e → 常值干扰力矩 F·e、角加速度与所需 TVC 配平角 asin(e/L)；与最大偏角比较，e>L 时明确不可配平。', parameters: sch(['thrustN', 'lateralOffsetM', 'tvcMomentArmM'], {
   thrustN: n('推力 F (N)，>0'), lateralOffsetM: n('推力线相对质心的横向偏心 e (m)，≥0'), tvcMomentArmM: n('TVC 侧向力到质心的有效力臂 L (m)，>0'), inertiaKgM2: n('可选：该轴转动惯量 J (kg·m²)，>0 → 输出偏心角加速度'), maxGimbalAngleDeg: n('可选：可用最大 TVC 偏角 δ_max (°)，>0 且 ≤89 → 输出是否在权限内')
 }) },
 { name: 'fcx_tvc_rate_authority', title: 'TVC 角加速度 / 速率 / 角 jerk 权限', fn: 'tvcRateAuthority', description: '给定推力、力臂、惯量、最大偏角和最大角速率，求最大侧向力/控制力矩/角加速度、满偏时间、最大偏角处角 jerk 及推力余弦损失。', parameters: sch(['thrustN', 'momentArmM', 'inertiaKgM2', 'maxDeflectionDeg', 'maxSlewRateDegPerS'], {
   thrustN: n('轴向推力 F (N)，>0'), momentArmM: n('TVC 力臂 L (m)，>0'), inertiaKgM2: n('该轴转动惯量 J (kg·m²)，>0'), maxDeflectionDeg: n('最大摆动角 δ_max (°)，>0 且 ≤80'), maxSlewRateDegPerS: n('作动器最大角速率 (°/s)，>0')
 }) },
 { name: 'fcx_mode_separation', title: '结构模态/执行器带宽分离比（启发式）', fn: 'modeSeparation', description: '控制穿越频率与一弯结构频率/执行器带宽的分离比及 tight(<2×)/marginal(2–4×)/more-separated(≥4×) 提示；只是初筛，不是稳定判据。', parameters: sch(['controlCrossoverHz', 'firstBendingModeHz'], {
   controlCrossoverHz: n('姿态控制环开环穿越频率 f_c (Hz)，>0'), firstBendingModeHz: n('一弯结构模态频率 f_b (Hz)，>0'), actuatorBandwidthHz: n('可选：执行器小信号带宽 (Hz)，>0 → 输出执行器分离比')
 }) },
 { name: 'fcx_saturation_equivalent_gain', title: '对称饱和描述函数等效增益', fn: 'saturationEquivalentGain', description: '单位斜率对称硬饱和、正弦输入幅度比 A：A≤1 等效增益 1；A>1 时 N(A)=(2/π)[asin(1/A)+(1/A)√(1−1/A²)]、增益下降 dB，用于极限环近似审查。', parameters: sch(['inputAmplitudeRatio'], { inputAmplitudeRatio: n('输入正弦幅度 / 线性区最大幅度 A，>0') }) },
 { name: 'fcx_sample_period_budget', title: '采样周期与 ZOH/计算延迟相位预算', fn: 'samplePeriodBudget', description: '在给定穿越频率和允许相位滞后下，按 ZOH 等效 T/2 及额外延迟 d·T 求最大采样周期/采样率，并可评估指定采样周期。', parameters: sch(['crossoverFrequencyHz'], {
   crossoverFrequencyHz: n('控制环路穿越频率 f_c (Hz)，>0'), allowablePhaseLagDeg: n('采样/保持与延迟允许吃掉的相位裕度预算 (°)，默认 10，>0 且 ≤90'), extraDelaySamples: n('相对 ZOH T/2 的额外等效延迟（以采样周期计，d≥0，默认 1），如计算+传输+作动引起'), samplePeriodS: n('可选：待评估采样周期 T (s)，>0 → 输出该 T 的实际相位滞后与剩余预算')
 }) },
 { name: 'fcx_attitude_error_budget_rss', title: '姿态角 1σ 误差预算（RSS/最坏和）', fn: 'attitudeErrorBudgetRss', description: '输入多项 1σ 姿态误差（deg），计算 RSS、最坏代数和、各贡献方差份额与主导项；假设不相关零均值，不能用于相关误差。', parameters: sch(['contributions'], { contributions: { type: 'array', description: '1–30 项误差贡献 [{name, oneSigmaDeg}]；单位 deg，oneSigmaDeg≥0', items: { type: 'object', additionalProperties: false, required: ['name', 'oneSigmaDeg'], properties: { name: { type: 'string', description: '贡献项名称（如陀螺 ARW、安装误差、星敏噪声）' }, oneSigmaDeg: n('该项 1σ 姿态角误差 (°)，≥0') } } } }) },
 { name: 'fcx_lead_compensator', title: '超前校正网络参数（给定相位提升与中心频率）', fn: 'leadCompensator', description: '给定目标最大相位提升 φ 与中心频率 f_c：α=(1+sinφ)/(1−sinφ)，ω_z=ω_c/√α，ω_p=ω_c√α，给零极点频率、时间常数与中/高频增益。', parameters: sch(['requiredPhaseBoostDeg', 'centerFrequencyHz'], {
   requiredPhaseBoostDeg: n('目标最大相位提升 φ (°)，0<φ≤75；α 随 φ 迅速增大'), centerFrequencyHz: n('希望最大相位出现的频率 f_c (Hz)，>0'), dcGain: n('低频增益 K_dc（默认 1，>0；整体缩放、不改变相位形状）')
 }) }
];
export default function register(api) { for (const d of defs) api.registerTool({ ...d, category: '飞行控制', risk: 'read', handler: (args) => M[d.fn](args) }); }
export { defs };
