// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom fluid-mechanics：不可压缩流体、管流阻力与外流边界层基础（SI 单位）。
export const G0 = 9.80665;
const r = (x) => Number(Number(x).toPrecision(10));
function num(v, name, { min = -Infinity, max = Infinity, positive = false, nonnegative = false } = {}) {
  const x = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(x)) throw new Error(name + ' 必须是有限数值');
  if (positive && x <= 0) throw new Error(name + ' 必须大于 0');
  if (nonnegative && x < 0) throw new Error(name + ' 不能小于 0');
  if (x < min || x > max) throw new Error(name + ' 超出允许范围 [' + min + ', ' + max + ']');
  return x;
}

export function reynoldsNumber({ densityKgM3, speedMps, lengthM, dynamicViscosityPaS }) {
  const rho = num(densityKgM3, 'densityKgM3', { positive: true });
  const v = num(speedMps, 'speedMps', { nonnegative: true });
  const L = num(lengthM, 'lengthM', { positive: true });
  const mu = num(dynamicViscosityPaS, 'dynamicViscosityPaS', { positive: true });
  return { reynoldsNumber: r(rho * v * L / mu), kinematicViscosityM2S: r(mu / rho), assumptions: ['Re = ρVL/μ；特征长度 L 必须与所研究几何一致（管径/弦长/板长）。', '临界雷诺数取决于几何和扰动，请勿仅凭数值自动判定层流或湍流。'] };
}

export function pipeDarcy({ densityKgM3, dynamicViscosityPaS, diameterM, lengthM, roughnessM, flowRateM3S, elevationRiseM = 0 }) {
  const rho = num(densityKgM3, 'densityKgM3', { positive: true });
  const mu = num(dynamicViscosityPaS, 'dynamicViscosityPaS', { positive: true });
  const D = num(diameterM, 'diameterM', { positive: true });
  const L = num(lengthM, 'lengthM', { positive: true });
  const eps = num(roughnessM, 'roughnessM', { nonnegative: true });
  const Q = num(flowRateM3S, 'flowRateM3S', { positive: true });
  const dz = num(elevationRiseM, 'elevationRiseM');
  const A = Math.PI * D * D / 4, v = Q / A, Re = rho * v * D / mu;
  let f, regime;
  if (Re < 2300) { f = 64 / Re; regime = '层流（层流圆管经验式 f=64/Re）'; }
  else { f = 0.25 / Math.pow(Math.log10(eps / (3.7 * D) + 5.74 / Math.pow(Re, 0.9)), 2); regime = Re < 4000 ? '过渡区（Swamee-Jain 仅作初估，误差可能较大）' : '湍流（Swamee-Jain 显式近似）'; }
  const hf = f * (L / D) * (v * v) / (2 * G0);
  const totalHead = hf + dz;
  return {
    areaM2: r(A), meanVelocityMps: r(v), reynoldsNumber: r(Re), flowRegime: regime, frictionFactor: r(f),
    majorHeadLossM: r(hf), totalHeadM: r(totalHead), pressureDropMajorPa: r(rho * G0 * hf),
    pumpHydraulicPowerW: r(rho * G0 * Q * totalHead), flowRateLpm: r(Q * 60000),
    assumptions: ['不可压缩、物性常数、充分发展圆管流；Darcy–Weisbach 摩擦因子在 Re<2300 用 64/Re，否则用 Swamee–Jain 近似。', '总扬程=沿程损失+给定高差；忽略局部损失、入口发展段和管壁粗糙度不确定性。']
  };
}

export function venturi({ upstreamDiameterM, throatDiameterM, flowRateM3S, densityKgM3 }) {
  const D1 = num(upstreamDiameterM, 'upstreamDiameterM', { positive: true });
  const D2 = num(throatDiameterM, 'throatDiameterM', { positive: true });
  if (D2 >= D1) throw new Error('throatDiameterM 必须小于 upstreamDiameterM（收缩段）');
  const Q = num(flowRateM3S, 'flowRateM3S', { positive: true });
  const rho = num(densityKgM3, 'densityKgM3', { positive: true });
  const A1 = Math.PI * D1 * D1 / 4, A2 = Math.PI * D2 * D2 / 4;
  const v1 = Q / A1, v2 = Q / A2;
  const dP = 0.5 * rho * (v2 * v2 - v1 * v1);
  const beta = D2 / D1;
  return {
    upstreamAreaM2: r(A1), throatAreaM2: r(A2), upstreamVelocityMps: r(v1), throatVelocityMps: r(v2),
    diameterRatioBeta: r(beta), throatVelocityHeadM: r(v2 * v2 / (2 * G0)),
    pressureDropPa: r(dP), pressureDropKPa: r(dP / 1000),
    assumptions: ['不可压缩、无粘、等熵定常一维文丘里；无损失和流量系数校正，实际流量需乘流量系数 Cd 并由标定确认。', '压差由伯努利方程 0.5ρ(v₂²−v₁²) 给出。']
  };
}

export function fluidDrag({ densityKgM3, speedMps, dragCoefficient, referenceAreaM2 }) {
  const rho = num(densityKgM3, 'densityKgM3', { positive: true });
  const v = num(speedMps, 'speedMps', { nonnegative: true });
  const cd = num(dragCoefficient, 'dragCoefficient', { positive: true });
  const A = num(referenceAreaM2, 'referenceAreaM2', { positive: true });
  const q = 0.5 * rho * v * v, drag = q * cd * A;
  return { dynamicPressurePa: r(q), dragN: r(drag), dragPowerW: r(drag * v), assumptions: ['D = q·Cd·A，q=0.5ρv²；Cd 与参考面积 A 必须来自同一参考（如迎风面积、动压或天平数据）。', '定常不可压缩外流；未独立计算雷诺数/马赫数影响。'] };
}

export function terminalVelocity({ massKg, dragCoefficient, referenceAreaM2, densityKgM3, gravityMps2 = G0 }) {
  const m = num(massKg, 'massKg', { positive: true });
  const cd = num(dragCoefficient, 'dragCoefficient', { positive: true });
  const A = num(referenceAreaM2, 'referenceAreaM2', { positive: true });
  const rho = num(densityKgM3, 'densityKgM3', { positive: true });
  const g = num(gravityMps2, 'gravityMps2', { positive: true });
  const v = Math.sqrt(2 * m * g / (rho * cd * A));
  return { terminalVelocityMps: r(v), terminalVelocityKmh: r(v * 3.6), dynamicPressureAtTerminalPa: r(0.5 * rho * v * v), assumptions: ['恒物性、恒 Cd、零浮力；重力与二次阻力平衡时达到终端速度，未考虑马赫数变化或风。'] };
}

export function boundaryLayerFlatPlate({ densityKgM3, velocityMps, lengthM, dynamicViscosityPaS, transitionReynolds = 500000 }) {
  const rho = num(densityKgM3, 'densityKgM3', { positive: true });
  const U = num(velocityMps, 'velocityMps', { positive: true });
  const L = num(lengthM, 'lengthM', { positive: true });
  const mu = num(dynamicViscosityPaS, 'dynamicViscosityPaS', { positive: true });
  const Rex = num(transitionReynolds, 'transitionReynolds', { positive: true });
  const Re = rho * U * L / mu;
  let delta, CfAvg, CfLocal, regime;
  if (Re < Rex) {
    delta = 5 * L / Math.sqrt(Re); CfAvg = 1.328 / Math.sqrt(Re); CfLocal = 0.664 / Math.sqrt(Re); regime = '层流（Blasius，全平板）';
  } else {
    delta = 0.37 * L / Math.pow(Re, 0.2); CfAvg = 0.074 / Math.pow(Re, 0.2); CfLocal = 0.0592 / Math.pow(Re, 0.2); regime = '湍流（平板自前缘起，近似）';
  }
  const q = 0.5 * rho * U * U;
  return {
    reynoldsNumberAtEnd: r(Re), regime, boundaryLayerThicknessM: r(delta),
    localSkinFrictionCoeffAtEnd: r(CfLocal), averageSkinFrictionCoeff: r(CfAvg),
    skinFrictionDragPerWidthNPerM: r(q * CfAvg * L),
    assumptions: ['光滑零压力梯度平板、不可压缩、无热/粗糙度效应；层流分支为 Blasius，湍流分支用 Re^-1/5 幂律并假设前缘即湍流。', '实际转捩平板为混合边界层，本工具未积分转捩区。']
  };
}

export function orificeFlow({ dischargeCoefficient = 0.61, diameterM, pressureDropPa, densityKgM3 }) {
  const cd = num(dischargeCoefficient, 'dischargeCoefficient', { positive: true, max: 1 });
  const D = num(diameterM, 'diameterM', { positive: true });
  const dP = num(pressureDropPa, 'pressureDropPa', { nonnegative: true });
  const rho = num(densityKgM3, 'densityKgM3', { positive: true });
  const A = Math.PI * D * D / 4;
  const Q = cd * A * Math.sqrt(2 * dP / rho);
  return { areaM2: r(A), flowRateM3S: r(Q), flowRateLpm: r(Q * 60000), massFlowKgs: r(rho * Q), assumptions: ['薄壁锐边孔板、不可压缩定常小孔出流 Q=Cd·A·√(2Δp/ρ)；Cd 为总损失系数，须由黏度、孔径比和几何标定。'] };
}

export function hydraulicPower({ flowRateM3S, densityKgM3, headM, efficiency = 1 }) {
  const Q = num(flowRateM3S, 'flowRateM3S', { positive: true });
  const rho = num(densityKgM3, 'densityKgM3', { positive: true });
  const H = num(headM, 'headM', { positive: true });
  const eta = num(efficiency, 'efficiency', { positive: true, max: 1 });
  const hydraulic = rho * G0 * Q * H;
  return { hydraulicPowerW: r(hydraulic), shaftPowerRequiredW: r(hydraulic / eta), shaftPowerRequiredKw: r(hydraulic / eta / 1000), efficiency: eta, assumptions: ['水功率=ρgQH；轴功率=水力功率/效率。效率取值范围 (0,1]，未包括电机和传动损失。'] };
}