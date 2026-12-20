// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom aero-compressible: 超声速/高超声速气动与气动热（SI 单位，确定性公式）。
const r = (x) => Number(Number(x).toPrecision(10));
const rad = (d) => d * Math.PI / 180;
const deg = (v) => v * 180 / Math.PI;
function num(v, name, { min = -Infinity, max = Infinity, positive = false, nonnegative = false } = {}) {
  const x = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(x)) throw new Error(name + ' 必须是有限数值');
  if (positive && x <= 0) throw new Error(name + ' 必须大于 0');
  if (nonnegative && x < 0) throw new Error(name + ' 不能小于 0');
  if (x < min || x > max) throw new Error(name + ' 超出允许范围 [' + min + ', ' + max + ']');
  return x;
}
const gammaOf = (gamma) => num(gamma, 'gamma', { min: 1.01, max: 2 });
function normalFromMn(mn, gamma) {
  const m2 = Math.sqrt((1 + (gamma - 1) / 2 * mn * mn) / (gamma * mn * mn - (gamma - 1) / 2));
  const p = 1 + 2 * gamma / (gamma + 1) * (mn * mn - 1);
  const rho = (gamma + 1) * mn * mn / ((gamma - 1) * mn * mn + 2);
  const t = p / rho;
  const p02p01 = p * Math.pow((1 + (gamma - 1) / 2 * m2 * m2) / (1 + (gamma - 1) / 2 * mn * mn), gamma / (gamma - 1));
  return { m2, p, rho, t, p02p01 };
}
export function normalShock({ upstreamMachNumber, gamma = 1.4 }) {
  const m1 = num(upstreamMachNumber, 'upstreamMachNumber', { min: 1 });
  const g = gammaOf(gamma);
  const x = normalFromMn(m1, g);
  return {
    upstreamMachNumber: r(m1), downstreamMachNumber: r(x.m2), staticPressureRatio: r(x.p),
    staticTemperatureRatio: r(x.t), densityRatio: r(x.rho), totalPressureRatio: r(x.p02p01),
    totalPressureLossFraction: r(1 - x.p02p01),
    assumptions: ['完全气体、量热完全气体、定常正激波、无化学反应；M1 取激波上游法向分速。', '总压比 p02/p01 为激波总压损失；总温不变。强激波实际需考虑真实气体效应。']
  };
}
function thetaOfBeta(beta, m, gamma) {
  return Math.atan(2 * (m * m * Math.sin(beta) ** 2 - 1) / (Math.tan(beta) * (m * m * (gamma + Math.cos(2 * beta)) + 2)));
}
function bisect(f, lo, hi) {
  let a = lo, b = hi, fa = f(a);
  for (let i = 0; i < 90; i++) { const m = (a + b) / 2, fm = f(m); if ((fa <= 0 && fm <= 0) || (fa >= 0 && fm >= 0)) { a = m; fa = fm; } else b = m; }
  return (a + b) / 2;
}
export function obliqueShock({ upstreamMachNumber, deflectionDeg, gamma = 1.4 }) {
  const m = num(upstreamMachNumber, 'upstreamMachNumber', { min: 1.000001 });
  const g = gammaOf(gamma);
  const theta = rad(num(deflectionDeg, 'deflectionDeg', { nonnegative: true, max: 80 }));
  const betaMin = Math.asin(1 / m), betaMax = Math.PI / 2;
  let thetaMax = 0, betaStar = betaMin;
  for (let i = 1; i < 2000; i++) { const b = betaMin + (betaMax - betaMin) * i / 2000; const th = thetaOfBeta(b, m, g); if (th > thetaMax) { thetaMax = th; betaStar = b; } }
  if (theta > thetaMax + 1e-12) throw new Error('deflectionDeg 超过该马赫数的最大斜激波偏转角 ' + r(deg(thetaMax)) + '°');
  const weakBeta = theta === 0 ? betaMin : bisect((b) => thetaOfBeta(b, m, g) - theta, betaMin, betaStar);
  const strongBeta = theta === 0 ? betaMax : bisect((b) => thetaOfBeta(b, m, g) - theta, betaStar, betaMax);
  function branch(beta) {
    const mn1 = m * Math.sin(beta), x = normalFromMn(mn1, g);
    const m2 = x.m2 / Math.sin(beta - theta);
    return { betaDeg: r(deg(beta)), downstreamMachNumber: r(m2), normalUpstreamMach: r(mn1), pressureRatio: r(x.p), temperatureRatio: r(x.t), densityRatio: r(x.rho), totalPressureRatio: r(x.p02p01) };
  }
  const w = branch(weakBeta), s = branch(strongBeta);
  return { upstreamMachNumber: r(m), deflectionDeg: r(deg(theta)), maxDeflectionDeg: r(deg(thetaMax)),
    weakShockAngleDeg: w.betaDeg, weakDownstreamMachNumber: w.downstreamMachNumber, weakPressureRatio: w.pressureRatio, weakTemperatureRatio: w.temperatureRatio, weakDensityRatio: w.densityRatio, weakTotalPressureRatio: w.totalPressureRatio,
    strongShockAngleDeg: s.betaDeg, strongDownstreamMachNumber: s.downstreamMachNumber, strongPressureRatio: s.pressureRatio, strongTemperatureRatio: s.temperatureRatio, strongDensityRatio: s.densityRatio, strongTotalPressureRatio: s.totalPressureRatio,
    assumptions: ['θ-β-M 斜激波关系，完全气体；默认分析弱斜激波支，同时给出强支参考（强支通常伴随高总压损失）。', '未考虑激波/边界层干扰、分离与真实气体效应；实际偏转角超限会导致激波脱体，需改用钝体/正激波模型。'] };
}
function prandtlMeyerRad(m, gamma) { const a = Math.sqrt((gamma + 1) / (gamma - 1)); const b = Math.sqrt((gamma - 1) / (gamma + 1) * (m * m - 1)); return a * Math.atan(b) - Math.atan(Math.sqrt(m * m - 1)); }
export function prandtlMeyerFan({ upstreamMachNumber, turnAngleDeg, gamma = 1.4 }) {
  const m1 = num(upstreamMachNumber, 'upstreamMachNumber', { min: 1 });
  const g = gammaOf(gamma); const theta = rad(num(turnAngleDeg, 'turnAngleDeg', { nonnegative: true, max: 80 }));
  const nu1 = prandtlMeyerRad(m1, g), target = nu1 + theta;
  let hi = 2; while (prandtlMeyerRad(hi, g) < target) hi *= 2;
  const m2 = bisect((m) => prandtlMeyerRad(m, g) - target, m1, hi);
  const p = Math.pow((1 + (g - 1) / 2 * m1 * m1) / (1 + (g - 1) / 2 * m2 * m2), g / (g - 1));
  const t = (1 + (g - 1) / 2 * m1 * m1) / (1 + (g - 1) / 2 * m2 * m2);
  return { upstreamMachNumber: r(m1), downstreamMachNumber: r(m2), upstreamPrandtlMeyerDeg: r(deg(nu1)), downstreamPrandtlMeyerDeg: r(deg(nu1 + theta)), pressureRatio: r(p), temperatureRatio: r(t), densityRatio: r(p / t),
    assumptions: ['定常等熵普朗特-迈耶膨胀扇，完全气体；turnAngleDeg 为气流向外膨胀转角（≥0，M 必须增大）。', 'p2/p1 为膨胀扇前后静压比；未包含黏性、激波边界层干扰、分离与真实气体效应。'] };
}
export function rayleighPitot({ upstreamMachNumber, gamma = 1.4 }) {
  const m = num(upstreamMachNumber, 'upstreamMachNumber', { min: 1 }); const g = gammaOf(gamma);
  const ratio = Math.pow((g + 1) * m * m / 2, g / (g - 1)) * Math.pow((g + 1) / (2 * g * m * m - (g - 1)), 1 / (g - 1));
  return { upstreamMachNumber: r(m), pitotToStaticPressureRatio: r(ratio), isentropicStagnationRatio: r(Math.pow(1 + (g - 1) / 2 * m * m, g / (g - 1))),
    assumptions: ['瑞利皮托公式：气流经正激波后等熵滞止到皮托管压力 p02，p02/p1 为拍托压与自由流静压比。', '适用于完全气体定常正激波；皮托管须在激波后亚声速区内测量。'] };
}
export function stagnationHeating({ speedMps, staticTemperatureK, densityKgM3, noseRadiusM, recoveryFactor = 0.85, gamma = 1.4, gasConstantJkgK = 287.05287 }) {
  const v = num(speedMps, 'speedMps', { nonnegative: true }); const T = num(staticTemperatureK, 'staticTemperatureK', { positive: true });
  const rho = num(densityKgM3, 'densityKgM3', { positive: true }); const rn = num(noseRadiusM, 'noseRadiusM', { positive: true });
  const rf = num(recoveryFactor, 'recoveryFactor', { nonnegative: true, max: 1 }); const g = gammaOf(gamma); const R = num(gasConstantJkgK, 'gasConstantJkgK', { positive: true });
  const a = Math.sqrt(g * R * T), m = v / a;
  const totalT = T * (1 + (g - 1) / 2 * m * m), recoveryT = T * (1 + rf * (g - 1) / 2 * m * m);
  const q = 1.7415e-4 * Math.sqrt(rho / rn) * v * v * v;
  return { mach: r(m), speedOfSoundMps: r(a), totalTemperatureK: r(totalT), recoveryTemperatureK: r(recoveryT), recoveryTemperatureC: r(recoveryT - 273.15), stagnationPointHeatFluxWm2: r(q), stagnationPointHeatFluxWcm2: r(q / 10000),
    assumptions: ['Sutton–Graves 驻点冷壁对流传热关联式 q=1.7415e-4·sqrt(ρ/Rn)·V³（地球空气，SI；ρ kg/m³、Rn m、V m/s，得到 W/m²；常数 k=1.7415e-4 为空气）。', 'T0=T∞(1+(γ-1)/2·M²)、Tr=T∞(1+r(γ-1)/2·M²)；驻点热流是冷壁/驻点参考量，实际壁温、辐射平衡、烧蚀、催化与形状变化会显著降低/改变热流。', '热流公式主要经高超声速驻点数据标定；低马赫数只作尺度估算，不用于热防护选型最终结论。'] };
}
export function staticMargin({ centerOfPressureM, centerOfMassM, referenceDiameterM, normalForceSlopePerRad }) {
  const cp = num(centerOfPressureM, 'centerOfPressureM'); const cg = num(centerOfMassM, 'centerOfMassM'); const d = num(referenceDiameterM, 'referenceDiameterM', { positive: true }); const cna = num(normalForceSlopePerRad, 'normalForceSlopePerRad', { positive: true });
  const margin = cp - cg; const cal = margin / d;
  return { centerOfPressureM: r(cp), centerOfMassM: r(cg), referenceDiameterM: r(d), staticMarginM: r(margin), staticMarginCalibers: r(cal), isStaticallyStable: margin > 0, stabilityCoefficientPerRad: r(cna * cal), normalForceSlopePerRad: r(cna),
    assumptions: ['正静稳定裕度要求压心在质心之后（本工具以 xCp-xCg 为正；参考坐标系两者同轴同向）。静态裕度（口径数）=(xCp-xCg)/d。', '线性小扰动、常气动系数；推进剂晃动、气动弹性变形、推进/质心跳变与非线性失速会改变真实稳定裕度；通常还需做时域仿真与飞行试验。'] };
}
function deriv(s, p) { const v = Math.hypot(s[2], s[3]); const k = 0.5 * p.rho * p.cd * p.A / p.m; return [s[2], s[3], -k * v * s[2], -p.g - k * v * s[3]]; }
function rk4(s, h, p) { const add = (a, b, q) => a.map((x, i) => x + b[i] * q); const k1 = deriv(s, p), k2 = deriv(add(s, k1, h / 2), p), k3 = deriv(add(s, k2, h / 2), p), k4 = deriv(add(s, k3, h), p); return s.map((x, i) => x + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])); }
export function dragTrajectory({ massKg, dragCoefficient, referenceAreaM2, launchSpeedMps, launchAngleDeg, initialAltitudeM = 0, densityKgM3 = 1.225, gravityMps2 = 9.80665, timeStepS = 0.005 }) {
  const m = num(massKg, 'massKg', { positive: true }), cd = num(dragCoefficient, 'dragCoefficient', { nonnegative: true }), A = num(referenceAreaM2, 'referenceAreaM2', { positive: true });
  const v0 = num(launchSpeedMps, 'launchSpeedMps', { positive: true }); const ang = num(launchAngleDeg, 'launchAngleDeg', { min: 0, max: 90 }); const h0 = num(initialAltitudeM, 'initialAltitudeM', { nonnegative: true });
  const rho = num(densityKgM3, 'densityKgM3', { nonnegative: true }); const g = num(gravityMps2, 'gravityMps2', { positive: true }); const dt = num(timeStepS, 'timeStepS', { min: 0.0005, max: 0.05 });
  const p = { m, cd, A, rho, g }; const a = ang * Math.PI / 180;
  let s = [0, h0, v0 * Math.cos(a), v0 * Math.sin(a)], t = 0, maxAlt = h0; const maxSteps = Math.ceil(300 / dt);
  for (let i = 0; i < maxSteps; i++) {
    const prev = s; const next = rk4(s, dt, p); t += dt;
    if (next[1] > maxAlt) maxAlt = next[1];
    if (next[1] <= 0) {
      const frac = prev[1] / (prev[1] - next[1]); const y = (u) => prev[u] + frac * (next[u] - prev[u]);
      const vx = y(2), vy = y(3);
      return { rangeM: r(y(0)), maxAltitudeM: r(maxAlt), flightTimeS: r(t - dt + frac * dt), impactSpeedMps: r(Math.hypot(vx, vy)), impactAngleDeg: r(deg(Math.atan2(-vy, vx))), finalHorizontalSpeedMps: r(vx), finalVerticalSpeedMps: r(vy), integrationStepS: dt, method: 'RK4',
        assumptions: ['二维质点、平坦不旋转地球、常密度 rho 与常阻力系数 Cd；阻力 D=0.5·rho·Cd·A·|v|²，方向与速度相反；未含推力、升力、风、马赫相关 Cd 与高度变化。', 'RK4 固定步长数值积分；撞地时刻由最后一步线性插值，步长越小平滑轨迹越准；结果仅作为方案估算，需用真实气动表/6-DOF 仿真校核。'] };
    }
    s = next;
  }
  throw new Error('在 300 s 内未落地，请检查输入或减小 timeStepS');
}
export function finHingeMoment({ dynamicPressurePa, finAreaM2, meanChordM, hingeMomentCoefficient }) {
  const q = num(dynamicPressurePa, 'dynamicPressurePa', { nonnegative: true }), S = num(finAreaM2, 'finAreaM2', { positive: true }), c = num(meanChordM, 'meanChordM', { positive: true }), ch = num(hingeMomentCoefficient, 'hingeMomentCoefficient');
  const H = Math.abs(q * S * c * ch);
  return { hingeMomentNm: r(H), hingeMomentNmm: r(H * 1000), absoluteHingeMomentCoefficient: r(Math.abs(ch)),
    assumptions: ['H=q·S·c·|Ch|；Ch 需来自风洞/CFD 或手册，且与参考面积、平均气动弦和舵偏角定义一致。', '给出力矩绝对值；实际方向由符号约定决定，静态铰链力矩不能替代动态气动弹性与摩擦/惯量分析。'] };
}
