// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom aerodynamics：低速气动、机翼载荷与基本气动估算（SI 单位）。
export const G0 = 9.80665;
export const RHO_SL = 1.225;
export const R_AIR = 287.05287;
const r = (x) => Number(Number(x).toPrecision(10));
function num(v, name, { min = -Infinity, max = Infinity, positive = false, nonnegative = false } = {}) {
  const x = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(x)) throw new Error(name + ' 必须是有限数值');
  if (positive && x <= 0) throw new Error(name + ' 必须大于 0');
  if (nonnegative && x < 0) throw new Error(name + ' 不能小于 0');
  if (x < min || x > max) throw new Error(name + ' 超出允许范围 [' + min + ', ' + max + ']');
  return x;
}

export function liftDrag({ densityKgM3, speedMps, wingAreaM2, liftCoefficient, dragCoefficient }) {
  const rho = num(densityKgM3, 'densityKgM3', { positive: true });
  const v = num(speedMps, 'speedMps', { nonnegative: true });
  const S = num(wingAreaM2, 'wingAreaM2', { positive: true });
  const cl = num(liftCoefficient, 'liftCoefficient');
  const cd = num(dragCoefficient, 'dragCoefficient', { positive: true });
  const q = 0.5 * rho * v * v;
  return {
    dynamicPressurePa: r(q), liftN: r(q * S * cl), dragN: r(q * S * cd),
    liftToDragRatio: r(cl / cd), dragPowerW: r(q * S * cd * v),
    assumptions: ['L=q·S·CL，D=q·S·CD，q=0.5ρv²；CL/CD 与参考面积 S 必须同一套风洞/CFD 或手册口径。', '定常低速气动；未给出 CL(α,Re)、失速、压缩性或气动弹性修正。']
  };
}

export function dragPolar({ zeroLiftDragCoefficient, inducedDragFactor, liftCoefficient }) {
  const cd0 = num(zeroLiftDragCoefficient, 'zeroLiftDragCoefficient', { positive: true });
  const k = num(inducedDragFactor, 'inducedDragFactor', { positive: true });
  const cl = num(liftCoefficient, 'liftCoefficient');
  const cdi = k * cl * cl, cd = cd0 + cdi;
  return {
    inducedDragCoefficient: r(cdi), totalDragCoefficient: r(cd),
    liftToDragRatio: cl === 0 ? 0 : r(cl / cd),
    minimumDragLiftCoefficient: r(Math.sqrt(cd0 / k)),
    minimumDragCoefficient: r(2 * cd0),
    assumptions: ['抛物线阻力极曲线 CD=CD0+k·CL²；k 为诱导阻力因子，不含波阻、黏性分离与配平阻力。', '最佳 L/D 在 CL*=√(CD0/k)，此时 CD=2CD0、L/D=1/(2√(CD0·k))。']
  };
}

export function stallSpeed({ massKg, wingAreaM2, maxLiftCoefficient, densityKgM3 = RHO_SL, loadFactor = 1 }) {
  const m = num(massKg, 'massKg', { positive: true });
  const S = num(wingAreaM2, 'wingAreaM2', { positive: true });
  const clmax = num(maxLiftCoefficient, 'maxLiftCoefficient', { positive: true });
  const rho = num(densityKgM3, 'densityKgM3', { positive: true });
  const n = num(loadFactor, 'loadFactor', { positive: true });
  const v = Math.sqrt(2 * m * G0 * n / (rho * S * clmax));
  return {
    stallSpeedMps: r(v), stallSpeedKmh: r(v * 3.6), stallSpeedKt: r(v * 1.943844492),
    wingLoadingNm2: r(m * G0 / S), loadFactor: n,
    assumptions: ['平飞 1g（或给定载荷因子 n）对称定常气动升力平衡：mg·n = 0.5ρV²S·CLmax。', 'CLmax 需按构型、雷诺数、马赫数和结冰/磨损状态取值；未含襟翼偏度、失速前非线性和升力线斜率。']
  };
}

export function finiteWingInducedDrag({ spanM, wingAreaM2, oswaldEfficiency = 0.8, liftCoefficient }) {
  const b = num(spanM, 'spanM', { positive: true });
  const S = num(wingAreaM2, 'wingAreaM2', { positive: true });
  const e = num(oswaldEfficiency, 'oswaldEfficiency', { positive: true, max: 1 });
  const cl = num(liftCoefficient, 'liftCoefficient');
  const ar = b * b / S, k = 1 / (Math.PI * e * ar), cdi = k * cl * cl;
  return { aspectRatio: r(ar), inducedDragFactor: r(k), inducedDragCoefficient: r(cdi), assumptions: ['有限翼展椭圆升力分布修正：AR=b²/S，k=1/(π·e·AR)，CDi=k·CL²；e 为 Oswald 效率（给定值，非本工具估算）。'] };
}

export function glidePerformance({ liftToDragRatio, altitudeM, speedMps }) {
  const LD = num(liftToDragRatio, 'liftToDragRatio', { positive: true });
  const h = num(altitudeM, 'altitudeM', { positive: true });
  const v = num(speedMps, 'speedMps', { positive: true });
  const gamma = Math.atan(1 / LD);
  const sink = v * Math.sin(gamma);
  const hs = v * Math.cos(gamma);
  return {
    glideAngleDeg: r(gamma * 180 / Math.PI), horizontalSpeedMps: r(hs), sinkRateMps: r(sink),
    stillAirRangeM: r(h / Math.tan(gamma)), stillAirRangeKm: r(h / Math.tan(gamma) / 1000),
    glideEnduranceMin: r(h / sink / 60),
    assumptions: ['无动力、定常直线滑翔、常 L/D、无风、无加速/减速能量交换；最佳滑翔角 γ=arctan(1/(L/D))，理论静风航程=h·L/D。', '实际还有诱导/型阻随速度变化、风和操纵损失，需用极曲线积分校核。']
  };
}

export function machFromTas({ trueAirspeedMps, staticTemperatureK, gamma = 1.4, gasConstantJkgK = R_AIR }) {
  const v = num(trueAirspeedMps, 'trueAirspeedMps', { nonnegative: true });
  const T = num(staticTemperatureK, 'staticTemperatureK', { positive: true });
  const g = num(gamma, 'gamma', { min: 1.01, max: 2 });
  const R = num(gasConstantJkgK, 'gasConstantJkgK', { positive: true });
  const a = Math.sqrt(g * R * T);
  return { speedOfSoundMps: r(a), mach: r(v / a), trueAirspeedMps: v, staticTemperatureK: T, assumptions: ['理想气体声速 a=√(γRT)；T 必须是远场静温（K），不是总温。', 'TAS 为相对空气速度；高空需按当地温度/湿度修正，跨声速时定义需谨慎。'] };
}

export function ballisticCoefficient({ massKg, dragCoefficient, crossSectionAreaM2 }) {
  const m = num(massKg, 'massKg', { positive: true });
  const cd = num(dragCoefficient, 'dragCoefficient', { positive: true });
  const A = num(crossSectionAreaM2, 'crossSectionAreaM2', { positive: true });
  return { ballisticCoefficientKgM2: r(m / (cd * A)), sectionalDensityKgM2: r(m / A), assumptions: ['BC=m/(Cd·A)，采用质量/阻力面积制（kg/m²）；不同弹道软件可能使用 lb/in² 制，需先确认单位约定。', 'Cd 并非常数，BC 只适用于指定马赫范围；未修正跨声速变化。'] };
}

export function wingLoading({ massKg, wingAreaM2 }) {
  const m = num(massKg, 'massKg', { positive: true });
  const S = num(wingAreaM2, 'wingAreaM2', { positive: true });
  return { wingAreaM2: S, wingLoadingKgM2: r(m / S), wingLoadingNm2: r(m * G0 / S), weightAtStandardGravityN: r(m * G0), assumptions: ['W/S=mg/S；质量取当前全重，面积应明确是基准机翼面积还是包含鸭翼/尾翼的等效面积。'] };
}
