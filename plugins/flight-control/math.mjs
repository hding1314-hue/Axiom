// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom flight-control: 姿态 PD 初值、延迟相位裕度、舵机、气动舵面、陀螺 ARW 与带宽估算。
const r = (x) => Number(Number(x).toPrecision(10));
const pi = Math.PI;
function num(v, name, { positive = false, nonnegative = false, min = -Infinity, max = Infinity } = {}) {
  const x = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(x)) throw new Error(name + ' 必须是有限数值');
  if (positive && x <= 0) throw new Error(name + ' 必须大于 0');
  if (nonnegative && x < 0) throw new Error(name + ' 不能小于 0');
  if (x < min || x > max) throw new Error(name + ' 超出允许范围 [' + min + ', ' + max + ']');
  return x;
}
export function pdGainsFromDynamics({ inertiaKgM2, naturalFrequencyRadS, dampingRatio, torqueLimitNm }) {
  const J = num(inertiaKgM2, 'inertiaKgM2', { positive: true }), wn = num(naturalFrequencyRadS, 'naturalFrequencyRadS', { positive: true }), z = num(dampingRatio, 'dampingRatio', { positive: true, max: 5 });
  let lim = null; if (torqueLimitNm !== undefined && torqueLimitNm !== null) lim = num(torqueLimitNm, 'torqueLimitNm', { positive: true });
  const kp = J * wn * wn, kd = 2 * z * J * wn;
  const bw = wn * Math.sqrt((1 - 2 * z * z) + Math.sqrt((1 - 2 * z * z) ** 2 + 1));
  return { kpNmPerRad: r(kp), kdNmPerRadPerS: r(kd), closedLoopNaturalFrequencyRadS: r(wn), dampingRatio: r(z), settlingTime2PercentS: r(4 / (z * wn)), closedLoopBandwidthHz: r(bw / (2 * pi)), torqueLimitNm: lim,
    assumptions: ['理想刚体姿态轴 Jθ″=−Kpθ−Kdθ′，忽略执行器动态/延迟/气动阻尼；目标特征多项式 s²+2ζωn s+ωn² ⇒ Kp=Jωn²、Kd=2ζJωn。', '这是理想 PD 初始值；实际需加入积分抗扰、微分滤波、执行器速率/饱和、延迟相位损失，并做闭环稳定性和鲁棒性验证；不能直接当作上板增益。'] };
}
export function delayPhaseMargin({ crossoverFrequencyHz, transportDelayS, baselinePhaseMarginDeg = 180, requiredPhaseMarginDeg = 45 }) {
  const f = num(crossoverFrequencyHz, 'crossoverFrequencyHz', { positive: true }), tau = num(transportDelayS, 'transportDelayS', { nonnegative: true }), pm0 = num(baselinePhaseMarginDeg, 'baselinePhaseMarginDeg', { min: 0, max: 180 }), req = num(requiredPhaseMarginDeg, 'requiredPhaseMarginDeg', { min: 0, max: 180 });
  const lag = 360 * f * tau, pm = pm0 - lag, maxDelay = (pm0 - req) / (360 * f), available = pm0 - req;
  return { delayPhaseLagDeg: r(lag), resultingPhaseMarginDeg: r(pm), meetsRequiredMargin: pm >= req, maxTransportDelayS: available >= 0 ? r(maxDelay) : 0, phaseBudgetForRequirementDeg: r(available), crossoverFrequencyHz: r(f),
    assumptions: ['纯时间延迟 τ 在穿越频率 f_c 产生相位滞后 Δφ=360°·f_c·τ；原有环路相位裕度 PM0 与要求 PMreq 之差为允许的额外滞后。baselinePhaseMarginDeg 应为无该延迟时环路的基础相位裕度（不填时为 180° 的理想上限，偏乐观）。', '线性时不变频域小信号近似；若 PM 小于要求则不可接受。未含执行器速率饱和、采样/滤波器未建模相位、结构模态与非线性。'] };
}
export function servoPwmMap({ angleDeg, minAngleDeg = -30, maxAngleDeg = 30, pwmMinUs = 1000, pwmMaxUs = 2000, trimUs = 0 }) {
  const a = num(angleDeg, 'angleDeg'), amin = num(minAngleDeg, 'minAngleDeg'), amax = num(maxAngleDeg, 'maxAngleDeg');
  const p0 = num(pwmMinUs, 'pwmMinUs', { positive: true }), p1 = num(pwmMaxUs, 'pwmMaxUs', { positive: true }), trim = num(trimUs, 'trimUs');
  if (!(amax > amin)) throw new Error('maxAngleDeg 必须大于 minAngleDeg'); if (!(p1 > p0)) throw new Error('pwmMaxUs 必须大于 pwmMinUs');
  const clamped = Math.min(Math.max(a, amin), amax), u = (clamped - amin) / (amax - amin), mapped = p0 + u * (p1 - p0) + trim;
  return { pwmUs: r(mapped), clamped: clamped !== a, inputAngleDeg: r(a), clampedAngleDeg: r(clamped), normalizedFraction: r(u), usPerDeg: r((p1 - p0) / (amax - amin)), saturatedHigh: a > amax, saturatedLow: a < amin,
    assumptions: ['名义线性 PWM 映射：在 [minAngleDeg,maxAngleDeg] 内线性插值 [pwmMinUs,pwmMaxUs]，超出角度先夹取并标记 clamped；trimUs 为全行程微调偏置，可正可负。', '不是舵机实测标定曲线；实际舵机有死区、非线性、迟滞、负载与温漂，必须用台架限位和实测端点校准，不能靠软件夹取替代机械/电气限位。'] };
}
export function servoSlewTime({ angleChangeDeg, maxSlewRateDegPerS, servoDeadTimeS = 0 }) {
  const d = Math.abs(num(angleChangeDeg, 'angleChangeDeg')), rate = num(maxSlewRateDegPerS, 'maxSlewRateDegPerS', { positive: true }), dead = num(servoDeadTimeS, 'servoDeadTimeS', { nonnegative: true });
  const slew = d / rate, total = slew + dead;
  return { slewTimeS: r(slew), deadTimeS: r(dead), totalTimeS: r(total), totalTimeMs: r(total * 1000), angleChangeDeg: r(d), averageSlewRateDegPerS: d > 0 && total > 0 ? r(d / total) : null,
    assumptions: ['恒最大角速度线性斜坡估算：t_slew=|Δθ|/rate，加上固定等效死区时间；默认 deadTimeS=0。', '实际舵机响应有加速段、反向间隙、负载相关速度与饱和；小信号带宽和阶跃速度不是同一个指标，时间预算需留余量并用实测阶跃验证。'] };
}
export function finAreaRequirement({ dynamicPressurePa, requiredControlMomentNm, momentArmM, normalForceCoefficient = 1.5, finCount = 4 }) {
  const q = num(dynamicPressurePa, 'dynamicPressurePa', { positive: true }), M = num(requiredControlMomentNm, 'requiredControlMomentNm', { positive: true }), arm = num(momentArmM, 'momentArmM', { positive: true });
  const cn = num(normalForceCoefficient, 'normalForceCoefficient', { positive: true }), N = Number(finCount); if (!Number.isInteger(N) || N < 1) throw new Error('finCount 必须是整数且 ≥1');
  const F = M / arm, area = F / (q * cn), per = area / N;
  return { requiredNormalForceN: r(F), totalReferenceAreaM2: r(area), areaPerFinM2: r(per), areaPerFinMm2: r(per * 1e6), dynamicPressurePa: r(q),
    assumptions: ['q·S·CN 给总法向力、作用于力臂 arm 估算 M=q·S·CN·arm；S 为总参考面积，CN=normalForceCoefficient（按该参考面积与攻角定义的无量纲系数，线性化估算）。', '极简刚体/静气动模型，未含压缩性非线性、鳍间干扰、体升力/尾流、铰链力矩、控制效率跨声速变化与失速；CN 必须来自风洞/CFD/工程估算并与参考面积定义一致，不能直接当设计定型。'] };
}
export function servoTorqueSizing({ hingeMomentNm, safetyFactor = 1.5, linkageRatio = 1, servoTorqueLimitNm }) {
  const M = num(hingeMomentNm, 'hingeMomentNm', { nonnegative: true }), sf = num(safetyFactor, 'safetyFactor', { positive: true }), lr = num(linkageRatio, 'linkageRatio', { positive: true });
  let lim = null; if (servoTorqueLimitNm !== undefined && servoTorqueLimitNm !== null) lim = num(servoTorqueLimitNm, 'servoTorqueLimitNm', { positive: true });
  const req = M * sf / lr;
  return { requiredServoTorqueNm: r(req), hingeMomentNm: r(M), safetyFactor: r(sf), linkageRatio: r(lr), servoTorqueLimitNm: lim, torqueMarginRatio: lim === null ? null : r(lim / req), passes: lim === null ? null : lim >= req,
    assumptions: ['所需输出扭矩 = 铰链力矩 × 安全系数 / 连杆比；linkageRatio=舵机侧角位移/舵面侧角位移，连杆理想、无摩擦。', '未含连杆效率/间隙、非线性运动学、舵机堵转与热降额、动压冲击、颤振/气动弹性、冗余与卡阻；输出轴力矩还需按厂家定义（堵转/额定）验证，先做地面限幅台架试验。'] };
}
export function gyroAngleNoise({ angleRandomWalkDegPerSqrtHr, integrationTimeS }) {
  const arw = num(angleRandomWalkDegPerSqrtHr, 'angleRandomWalkDegPerSqrtHr', { nonnegative: true }), t = num(integrationTimeS, 'integrationTimeS', { positive: true });
  const sd = arw * Math.sqrt(t / 3600), rateDensity = arw / 60;
  return { angleRandomWalkDeg: r(sd), angleRandomWalkArcsec: r(sd * 3600), angleRandomWalkRad: r(sd * pi / 180), integrationTimeHours: r(t / 3600), rateNoiseDensityDegPerSqrtS: r(rateDensity),
    assumptions: ['陀螺白噪声角随机游走（ARW）：1σ 姿态误差 σθ=ARW√t；ARW 输入单位 deg/√h，t=3600s 时 σθ 数值等于 ARW。', '这是 1σ 统计估计、非确定性误差；不含偏置不稳定性、温度漂移、振动 rectification、标度因数误差与初始对准误差，不能用于保证额定精度。单位换算：ARW[deg/√s]=ARW[deg/√h]/60。'] };
}
export function riseTimeBandwidth({ riseTimeS }) {
  const tr = num(riseTimeS, 'riseTimeS', { positive: true });
  const wbw = Math.log(9) / tr, fbw = wbw / (2 * pi), tau = tr / Math.log(9);
  return { estimatedBandwidthHz: r(fbw), estimatedAngularBandwidthRadS: r(wbw), timeConstantS: r(tau), settlingTime2PercentS: r(4 * tau), riseTimeS: r(tr),
    assumptions: ['一阶系统 10%→90% 上升时间：tr=ln(9)/ω_bw≈2.197/ω_bw≈0.3497/f_bw，τ=tr/ln(9)。仅由上升时间估带宽的一阶近似。', '真实飞控闭环可能是二阶/高阶、含延迟、超调或非最小相位；不能只凭该式断定稳定裕度。请同时看相位裕度、超调、执行器速率及延迟。'] };
}
