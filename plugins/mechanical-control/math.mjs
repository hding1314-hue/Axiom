// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom mechanical-control: 传动、转子/弹簧阻尼、轴承、轴、隔振与 PID 初始参数整定。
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
export function gearReducer({ teethIn, teethOut, inputTorqueNm, inputSpeedRpm, efficiency = 0.95 }) {
  const zin = num(teethIn, 'teethIn', { positive: true }), zout = num(teethOut, 'teethOut', { positive: true });
  const Tin = num(inputTorqueNm, 'inputTorqueNm', { nonnegative: true }), nin = num(inputSpeedRpm, 'inputSpeedRpm', { nonnegative: true }), eta = num(efficiency, 'efficiency', { positive: true, max: 1 });
  if (!Number.isInteger(zin) || !Number.isInteger(zout)) throw new Error('teethIn 与 teethOut 必须是整数');
  const ratio = zout / zin, nout = nin / ratio, Tout = Tin * ratio * eta, w = nin * 2 * pi / 60;
  return { gearRatio: r(ratio), outputSpeedRpm: r(nout), outputTorqueNm: r(Tout), inputPowerW: r(Tin * w), outputPowerW: r(Tin * w * eta), efficiency: r(eta),
    assumptions: ['单级理想外啮合圆柱齿轮，恒定角速度：速比 i=zout/zin，输出转速 nin/i，输出扭矩 Tin·i·η；效率 η 已含轴承/搅油与啮合损失。', '忽略齿侧间隙、扭转刚度、齿根弯曲/接触强度、动载系数、惯量加速与润滑变化。'] };
}
export function leadScrew({ axialLoadN, leadM, efficiency = 0.8, inputSpeedRpm, travelLengthM }) {
  const F = num(axialLoadN, 'axialLoadN', { nonnegative: true }), lead = num(leadM, 'leadM', { positive: true }), eta = num(efficiency, 'efficiency', { positive: true, max: 1 });
  const n = num(inputSpeedRpm, 'inputSpeedRpm', { nonnegative: true }), s = num(travelLengthM, 'travelLengthM', { nonnegative: true });
  const w = n * 2 * pi / 60, v = lead * n / 60, torque = F * lead / (2 * pi * eta), ti = s / v;
  return { driveTorqueNm: r(torque), linearSpeedMps: r(v), linearSpeedMmPerMin: r(v * 60000), outputPowerW: r(F * v), inputPowerW: r(F * v / eta), travelTimeS: v > 0 ? r(ti) : null,
    assumptions: ['单头螺杆导程=lead，轴向载荷恒定、忽略加速：T=F·l/(2πη)，线速度 v=l·n/60。效率 η 为螺旋副正效率。', '不含导程/转速对应的临界转速、压杆屈曲、DN 值发热、间隙回差与轴向刚度；若输入转速为 0，行程时间为 null。'] };
}
export function rotationalDynamics({ torqueNm, inertiaKgM2, initialOmegaRadS = 0, durationS }) {
  const T = num(torqueNm, 'torqueNm'), J = num(inertiaKgM2, 'inertiaKgM2', { positive: true }), w0 = num(initialOmegaRadS, 'initialOmegaRadS'), t = num(durationS, 'durationS', { nonnegative: true });
  const alpha = T / J, w = w0 + alpha * t, theta = w0 * t + 0.5 * alpha * t * t, K0 = 0.5 * J * w0 * w0, K1 = 0.5 * J * w * w;
  return { angularAccelerationRadS2: r(alpha), finalAngularSpeedRadS: r(w), finalSpeedRpm: r(w * 60 / (2 * pi)), angleRad: r(theta), angleDeg: r(theta * 180 / pi), initialKineticEnergyJ: r(K0), finalKineticEnergyJ: r(K1), energyChangeJ: r(K1 - K0), workByTorqueJ: r(T * theta),
    assumptions: ['固定转动惯量刚体绕固定轴，净力矩恒定：α=T/J，ω=ω0+αt，θ=ω0t+½αt²，ΔEk=Tθ。', 'net torqueNm 必须包含驱动、摩擦、气动与负载净效应；未含变惯量、柔性轴、齿轮间隙与速度相关阻力。'] };
}
export function springDamperResponse({ massKg, stiffnessNPerM, dampingNsPerM, initialDisplacementM, initialVelocityMps = 0, timeS }) {
  const m = num(massKg, 'massKg', { positive: true }), k = num(stiffnessNPerM, 'stiffnessNPerM', { positive: true }), c = num(dampingNsPerM, 'dampingNsPerM', { nonnegative: true });
  const x0 = num(initialDisplacementM, 'initialDisplacementM'), v0 = num(initialVelocityMps, 'initialVelocityMps'), t = num(timeS, 'timeS', { nonnegative: true });
  const wn = Math.sqrt(k / m), zeta = c / (2 * Math.sqrt(k * m));
  let x, v, regime;
  if (Math.abs(zeta - 1) < 1e-9) { regime = 'critically-damped'; const B = v0 + wn * x0; const e = Math.exp(-wn * t); x = (x0 + B * t) * e; v = (B - wn * (x0 + B * t)) * e; }
  else if (zeta < 1) { regime = 'underdamped'; const wd = wn * Math.sqrt(1 - zeta * zeta); const A = x0, B = (v0 + zeta * wn * x0) / wd; const e = Math.exp(-zeta * wn * t); x = e * (A * Math.cos(wd * t) + B * Math.sin(wd * t)); v = e * ((-zeta * wn * A + wd * B) * Math.cos(wd * t) + (-zeta * wn * B - wd * A) * Math.sin(wd * t)); }
  else { regime = 'overdamped'; const s = Math.sqrt(zeta * zeta - 1), r1 = wn * (-zeta + s), r2 = wn * (-zeta - s); const A = (v0 - r2 * x0) / (r1 - r2), B = x0 - A; x = A * Math.exp(r1 * t) + B * Math.exp(r2 * t); v = A * r1 * Math.exp(r1 * t) + B * r2 * Math.exp(r2 * t); }
  return { naturalFrequencyRadS: r(wn), naturalFrequencyHz: r(wn / (2 * pi)), dampingRatio: r(zeta), dampedFrequencyRadS: zeta < 1 ? r(wn * Math.sqrt(1 - zeta * zeta)) : null, regime, displacementM: r(x), velocityMps: r(v),
    assumptions: ['单自由度线性黏性阻尼系统 m x″+c x′+k x=0，无外部激励；x0 与 v0 为 t=0 初始条件，计算给定 timeS 的位移/速度。', '阻尼比 ζ=c/(2√km)：<1 欠阻尼、≈1 临界、>1 过阻尼，Duffing/干摩擦/间隙和时变参数不适用；结果不包含重力静平衡偏置。'] };
}
export function helicalSpring({ wireDiameterM, coilDiameterM, activeCoils, shearModulusGPa, axialLoadN }) {
  const d = num(wireDiameterM, 'wireDiameterM', { positive: true }), D = num(coilDiameterM, 'coilDiameterM', { positive: true }), n = num(activeCoils, 'activeCoils', { positive: true });
  const G = num(shearModulusGPa, 'shearModulusGPa', { positive: true }) * 1e9, F = num(axialLoadN, 'axialLoadN', { nonnegative: true });
  const C = D / d; if (C < 3) throw new Error('弹簧指数 C=D/d 过小（要求 ≥3，否则近似与制造都不合理）');
  const Kw = (4 * C - 1) / (4 * C - 4) + 0.615 / C, tau = Kw * 8 * F * D / (pi * d ** 3), k = G * d ** 4 / (8 * D ** 3 * n), def = F / k;
  return { springIndex: r(C), wahlStressFactor: r(Kw), springRateNPerM: r(k), deflectionM: r(def), correctedShearStressMPa: r(tau / 1e6), uncorrectedShearStressMPa: r(8 * F * D / (pi * d ** 3) / 1e6), indexInRecommendedRange: C >= 4 && C <= 12,
    assumptions: ['圆柱螺旋压缩弹簧线弹性，闭端条件近似；C=D/d，Wahl 因子 K=(4C−1)/(4C−4)+0.615/C，τmax=K·8FD/(πd³)，k=Gd⁴/(8D³n)，δ=F/k。', 'n 为有效圈数；未含端圈、接触压并、屈曲、冲击/疲劳、松弛与材料剪切强度校核。簧丝直径与弹簧中径使用同一长度单位。'] };
}
export function bearingLife({ dynamicLoadRatingN, equivalentLoadN, speedRpm, exponent = 3, desiredLifeHours }) {
  const C = num(dynamicLoadRatingN, 'dynamicLoadRatingN', { positive: true }), P = num(equivalentLoadN, 'equivalentLoadN', { positive: true }), n = num(speedRpm, 'speedRpm', { positive: true }), p = num(exponent, 'exponent', { positive: true, max: 5 });
  let desired = null; if (desiredLifeHours !== undefined && desiredLifeHours !== null) desired = num(desiredLifeHours, 'desiredLifeHours', { positive: true });
  const L10 = (C / P) ** p, L10h = L10 * 1e6 / (60 * n);
  return { ratingLifeMillionRevolutions: r(L10), ratingLifeHours: r(L10h), dynamicLoadRatingN: r(C), equivalentLoadN: r(P), exponentUsed: r(p), desiredLifeHours: desired, desiredLifeCRequiredN: desired !== null ? r(P * (60 * n * desired / 1e6) ** (1 / p)) : null,
    assumptions: ['滚动轴承基本额定寿命（可靠度 90%，L10）L10=(C/P)^p（百万转），L10h=L10·10⁶/(60n)；球轴承 p=3，滚子轴承 p=10/3。', '未含可靠度修正 a1、润滑 aISO、污染、安装游隙、冲击、极限转速、静额定载荷与转速/温度修正；C 与 P 必须使用厂家同一定义（通常为 N 或 kN 同单位）。'] };
}
export function shaftTorsion({ torqueNm, lengthM, diameterM, shearModulusGPa }) {
  const T = num(torqueNm, 'torqueNm', { nonnegative: true }), L = num(lengthM, 'lengthM', { positive: true }), d = num(diameterM, 'diameterM', { positive: true });
  const G = num(shearModulusGPa, 'shearModulusGPa', { positive: true }) * 1e9;
  const J = pi * d ** 4 / 32, tau = T * d / 2 / J, angle = T * L / (G * J);
  return { polarSecondMomentM4: r(J), maxShearStressMPa: r(tau / 1e6), twistAngleRad: r(angle), twistAngleDeg: r(angle * 180 / pi), torsionalStiffnessNmPerRad: r(G * J / L), strainEnergyJ: r(T * T * L / (2 * G * J)), sectionModulusM3: r(J / (d / 2)),
    assumptions: ['实心圆轴、均匀圆截面、纯扭转、线弹性小变形：J=πd⁴/32，τmax=T(d/2)/J，φ=TL/(GJ)，扭转刚度 k=GJ/L。', '不含键槽/孔等应力集中、弯曲-扭转复合、屈服、疲劳、临界转速和长轴几何非线性；d 为实心直径。'] };
}
export function reflectedInertia({ loadMassKg, radiusM, gearRatio, motorInertiaKgM2, loadTorqueNm = 0, gearEfficiency = 0.9 }) {
  const m = num(loadMassKg, 'loadMassKg', { nonnegative: true }), rad = num(radiusM, 'radiusM', { positive: true }), N = num(gearRatio, 'gearRatio', { positive: true });
  const Jm = num(motorInertiaKgM2, 'motorInertiaKgM2', { nonnegative: true }), TL = num(loadTorqueNm, 'loadTorqueNm', { nonnegative: true }), eta = num(gearEfficiency, 'gearEfficiency', { positive: true, max: 1 });
  const Jload = m * rad * rad, Jeq = Jload / (N * N), Jtotal = Jm + Jeq;
  return { loadInertiaKgM2: r(Jload), equivalentLoadInertiaAtMotorKgM2: r(Jeq), totalInertiaAtMotorKgM2: r(Jtotal), inertiaRatioLoadToMotor: Jm > 0 ? r(Jeq / Jm) : null, reflectedLoadTorqueNm: r(TL / (N * eta)), motorTorqueForUnitLoadAccelerationNm: r(Jtotal * N),
    assumptions: ['旋转副经刚性减速器驱动质量为 m、卷绕/旋转半径 R 的负载；减速比 N=ωmotor/ωload>1，负载惯量 J=mR² 折算到电机轴 J_eq=J/N²，总惯量 J_total=Jm+J_eq。', '惯量折算忽略减速器自身惯量与柔性；负载转矩折算 TL/(Nη) 含效率，未含摩擦、加速轨迹或齿轮背隙；motorTorqueForUnitLoadAccelerationNm 为使负载侧角加速度为 1 rad/s² 时所需的电机轴加速扭矩（=Jtotal·N）；一般加速扭矩请按 α_load=α_motor/N 另算。'] };
}
export function vibrationTransmissibility({ baseExcitationFrequencyHz, naturalFrequencyHz, dampingRatio, baseAmplitudeM = 0 }) {
  const f = num(baseExcitationFrequencyHz, 'baseExcitationFrequencyHz', { positive: true }), fn = num(naturalFrequencyHz, 'naturalFrequencyHz', { positive: true }), z = num(dampingRatio, 'dampingRatio', { nonnegative: true, max: 2 }), A = num(baseAmplitudeM, 'baseAmplitudeM', { nonnegative: true });
  const rr = f / fn, den = (1 - rr * rr) ** 2 + (2 * z * rr) ** 2;
  if (den < 1e-30) throw new Error('无阻尼共振点（f=fn 且 ζ=0），传递率无穷大；请给 dampingRatio>0 或避开共振');
  const T = Math.sqrt((1 + (2 * z * rr) ** 2) / den), phi = Math.atan2(2 * z * rr, 1 - rr * rr);
  return { frequencyRatio: r(rr), transmissibility: r(T), transmissibilityDb: r(20 * Math.log10(T)), phaseLagDeg: r(phi * 180 / pi), absoluteDisplacementAmplitudeM: r(T * A), doesAttenuate: T < 1,
    assumptions: ['单自由度基础简谐位移激励（绝对位移传递率）T=√((1+(2ζr)²)/((1−r²)²+(2ζr)²))，r=f/fn，相位滞后 φ=atan2(2ζr,1−r²)。', 'T<1 才会隔振（r>√2 且阻尼不宜大）；未含基础柔性、多自由度模态、冲击瞬态、非线性隔振器与隔振器自身共振。'] };
}
export function pidZieglerNichols({ ultimateGain, ultimatePeriodS, controllerType = 'PID' }) {
  const Ku = num(ultimateGain, 'ultimateGain', { positive: true }), Tu = num(ultimatePeriodS, 'ultimatePeriodS', { positive: true });
  const ct = String(controllerType || 'PID').toUpperCase(); if (!['P', 'PI', 'PID'].includes(ct)) throw new Error('controllerType 只能是 P、PI 或 PID');
  let Kp, Ti = null, Td = 0;
  if (ct === 'P') Kp = 0.5 * Ku;
  else if (ct === 'PI') { Kp = 0.45 * Ku; Ti = Tu / 1.2; }
  else { Kp = 0.6 * Ku; Ti = 0.5 * Tu; Td = 0.125 * Tu; }
  return { controllerType: ct, kp: r(Kp), integralTimeS: Ti === null ? null : r(Ti), derivativeTimeS: r(Td), ki: Ti === null ? 0 : r(Kp / Ti), kd: r(Kp * Td), ultimateGain: r(Ku), ultimatePeriodS: r(Tu),
    assumptions: ['Ziegler–Nichols 闭环临界比例度法（以 Ku、Tu 为输入）的初始整定：P: Kp=0.5Ku；PI: Kp=0.45Ku, Ti=Tu/1.2；PID: Kp=0.6Ku, Ti=Tu/2, Td=Tu/8；ki=Kp/Ti, kd=Kp·Td。', '仅作为初始增益，需在实际对象上校核稳定性、执行器饱和/速率、微分滤波与噪声；该整定常偏激进，不能替代现场/仿真调试与安全限幅。'] };
}
