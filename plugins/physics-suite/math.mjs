// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom physics-suite：确定性的经典物理/相对论基础计算（SI 单位）。
export const G0 = 9.80665;
export const C0 = 299792458;
const r = (x) => Number(Number(x).toPrecision(10));
function num(v, name, { min = -Infinity, max = Infinity, positive = false } = {}) {
  const x = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(x)) throw new Error(name + ' 必须是有限数值');
  if (positive && x <= 0) throw new Error(name + ' 必须大于 0');
  if (x < min || x > max) throw new Error(name + ' 超出允许范围 [' + min + ', ' + max + ']');
  return x;
}

export function projectile({ speedMps, angleDeg, initialHeightM = 0, gravityMps2 = G0 }) {
  const v = num(speedMps, 'speedMps', { positive: true });
  const a = num(angleDeg, 'angleDeg', { min: 0, max: 90 });
  const h = num(initialHeightM, 'initialHeightM', { min: 0 });
  const g = num(gravityMps2, 'gravityMps2', { positive: true });
  const th = a * Math.PI / 180;
  const vx = v * Math.cos(th), vy = v * Math.sin(th);
  const t = (vy + Math.sqrt(vy * vy + 2 * g * h)) / g;
  const apex = h + vy * vy / (2 * g);
  const impactVy = vy - g * t;
  return {
    flightTimeS: r(t), rangeM: r(vx * t), maxHeightM: r(apex),
    impactSpeedMps: r(Math.hypot(vx, impactVy)),
    impactAngleDeg: r(Math.atan2(Math.abs(impactVy), vx) * 180 / Math.PI),
    horizontalSpeedMps: r(vx), initialVerticalSpeedMps: r(vy),
    assumptions: ['真空、平坦地面、匀强重力场；不含空气阻力、地球曲率与自转。', '落地时刻取轨迹与初始高度同一水平面的首次交点。']
  };
}

export function newtonSecond({ massKg, forceN }) {
  const m = num(massKg, 'massKg', { positive: true });
  const f = num(forceN, 'forceN');
  return { accelerationMps2: r(f / m), weightAtStandardGravityN: r(m * G0), assumptions: ['惯性参考系中的质点，合力 ' + 'F=' + 'ma' + '；忽略转动与变形。'] };
}

export function mechanicalEnergy({ massKg, speedMps, heightM = 0, gravityMps2 = G0 }) {
  const m = num(massKg, 'massKg', { positive: true });
  const v = num(speedMps, 'speedMps');
  const h = num(heightM, 'heightM');
  const g = num(gravityMps2, 'gravityMps2', { positive: true });
  const ke = 0.5 * m * v * v, pe = m * g * h, total = ke + pe;
  return { kineticEnergyJ: r(ke), potentialEnergyJ: r(pe), totalMechanicalEnergyJ: r(total), specificEnergyJPerKg: r(total / m), assumptions: ['质点，高度相对给定零势能面测量；仅保守重力势。'] };
}

export function elasticCollision1D({ mass1Kg, velocity1Mps, mass2Kg, velocity2Mps }) {
  const m1 = num(mass1Kg, 'mass1Kg', { positive: true });
  const u1 = num(velocity1Mps, 'velocity1Mps');
  const m2 = num(mass2Kg, 'mass2Kg', { positive: true });
  const u2 = num(velocity2Mps, 'velocity2Mps');
  const v1 = ((m1 - m2) * u1 + 2 * m2 * u2) / (m1 + m2);
  const v2 = (2 * m1 * u1 + (m2 - m1) * u2) / (m1 + m2);
  return {
    velocity1FinalMps: r(v1), velocity2FinalMps: r(v2),
    momentumBeforeKgMps: r(m1 * u1 + m2 * u2), momentumAfterKgMps: r(m1 * v1 + m2 * v2),
    kineticEnergyBeforeJ: r(0.5 * m1 * u1 * u1 + 0.5 * m2 * u2 * u2),
    kineticEnergyAfterJ: r(0.5 * m1 * v1 * v1 + 0.5 * m2 * v2 * v2),
    assumptions: ['一维、正碰、完全弹性、无外力冲量；正方向由速度符号给出。']
  };
}

export function relativity({ speedMps, restMassKg = 1 }) {
  const v = num(speedMps, 'speedMps', { min: 0 });
  if (v >= C0) throw new Error('speedMps 必须小于光速 299792458 m/s');
  const m = num(restMassKg, 'restMassKg', { positive: true });
  const beta = v / C0;
  const gamma = 1 / Math.sqrt(1 - beta * beta);
  return {
    beta: r(beta), lorentzFactor: r(gamma), timeDilationFactor: r(gamma), lengthContractionFactor: r(1 / gamma),
    restEnergyJ: r(m * C0 * C0), kineticEnergyJ: r((gamma - 1) * m * C0 * C0),
    totalEnergyJ: r(gamma * m * C0 * C0), assumptions: ['狭义相对论平直时空；速度为惯性系中相对速度，质量指静质量。']
  };
}

export function springMassFrequency({ massKg, stiffnessNPerM, dampingRatio = 0 }) {
  const m = num(massKg, 'massKg', { positive: true });
  const k = num(stiffnessNPerM, 'stiffnessNPerM', { positive: true });
  const z = num(dampingRatio, 'dampingRatio', { min: 0, max: 1 });
  const w0 = Math.sqrt(k / m);
  let damped = 0, state = 'undamped';
  if (z > 0 && z < 1) { damped = w0 * Math.sqrt(1 - z * z); state = 'underdamped'; }
  else if (z === 1) state = 'critically damped';
  else if (z === 0) state = 'undamped';
  return {
    naturalFrequencyHz: r(w0 / (2 * Math.PI)), naturalAngularFrequencyRadS: r(w0), naturalPeriodS: r(2 * Math.PI / w0),
    dampedFrequencyHz: r(damped / (2 * Math.PI)), dampingState: state,
    assumptions: ['单自由度线性粘性阻尼系统 m·x″ + c·x′ + k·x = 0；阻尼比 ζ=c/(2√(km))。']
  };
}

export function impulseForce({ massKg, deltaVMps, burnTimeSec }) {
  const m = num(massKg, 'massKg', { positive: true });
  const dv = num(deltaVMps, 'deltaVMps');
  const t = num(burnTimeSec, 'burnTimeSec', { positive: true });
  const imp = m * dv;
  return {
    impulseNs: r(imp), averageForceN: r(imp / t), averageThrustMagnitudeN: r(Math.abs(imp) / t),
    momentumBeforeEquivalent: '取初速度为零时 Δp = m·Δv（矢量同向）',
    assumptions: ['净外力冲量等于动量变化；假设推力在该 burnTimeSec 内恒定且忽略阻力和重力。']
  };
}

export function circularMotion({ radiusM, rpm }) {
  const rad = num(radiusM, 'radiusM', { positive: true });
  const n = num(rpm, 'rpm', { positive: true });
  const w = 2 * Math.PI * n / 60;
  const v = w * rad, a = w * w * rad;
  return {
    angularSpeedRadS: r(w), tangentialSpeedMps: r(v), centripetalAccelMps2: r(a), centripetalAccelG: r(a / G0),
    periodS: r(2 * Math.PI / w), assumptions: ['匀速圆周运动，半径不变；向心加速度为 v²/r = ω²r。']
  };
}
