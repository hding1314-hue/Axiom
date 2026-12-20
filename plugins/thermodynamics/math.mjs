// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom thermodynamics：传热、理想气体、热力循环与热应力基础（SI 单位）。
export const SIGMA = 5.670374419e-8;
export const R_UNIVERSAL = 8.31446261815324;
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
function kelvin(v, name) { const x = num(v, name); if (x <= 0) throw new Error(name + ' 必须以 K 为单位且大于 0'); return x; }
function celsiusToK(v, name) { const c = num(v, name); if (c <= -273.15) throw new Error(name + ' 必须高于绝对零度 -273.15 °C'); return c + 273.15; }

export function heatConduction({ thermalConductivityWmK, areaM2, thicknessM, hotTemperatureC, coldTemperatureC }) {
  const k = num(thermalConductivityWmK, 'thermalConductivityWmK', { positive: true });
  const A = num(areaM2, 'areaM2', { positive: true });
  const L = num(thicknessM, 'thicknessM', { positive: true });
  const Th = celsiusToK(hotTemperatureC, 'hotTemperatureC'), Tc = celsiusToK(coldTemperatureC, 'coldTemperatureC');
  const dT = Th - Tc;
  return { temperatureDifferenceK: r(dT), heatFluxWm2: r(k * dT / L), heatRateW: r(k * A * dT / L), thermalResistanceKPerW: r(L / (k * A)), assumptions: ['一维、稳态、常物性、无内热源平板导热 q=kAΔT/L；温差为热面减冷面，正值为热面流向冷面。'] };
}

export function heatConvection({ heatTransferCoeffWm2K, areaM2, surfaceTemperatureC, fluidTemperatureC }) {
  const h = num(heatTransferCoeffWm2K, 'heatTransferCoeffWm2K', { positive: true });
  const A = num(areaM2, 'areaM2', { positive: true });
  const Ts = num(surfaceTemperatureC, 'surfaceTemperatureC'), Tf = num(fluidTemperatureC, 'fluidTemperatureC');
  const dT = Ts - Tf;
  return { temperatureDifferenceK: r(dT), heatFluxWm2: r(h * dT), heatRateW: r(h * A * dT), thermalResistanceKPerW: r(1 / (h * A)), assumptions: ['牛顿冷却定律 q=hA(Ts−T∞)；h 为已给定的膜平均对流系数，本工具不计算 Nu 或 h。', '正值为表面向流体散热。'] };
}

export function heatRadiation({ emissivity, areaM2, surfaceTemperatureC, surroundingsTemperatureC }) {
  const eps = num(emissivity, 'emissivity', { positive: true, max: 1 });
  const A = num(areaM2, 'areaM2', { positive: true });
  const Ts = celsiusToK(surfaceTemperatureC, 'surfaceTemperatureC'), Tsu = celsiusToK(surroundingsTemperatureC, 'surroundingsTemperatureC');
  const flux = eps * SIGMA * (Math.pow(Ts, 4) - Math.pow(Tsu, 4));
  return { surfaceTemperatureK: r(Ts), surroundingsTemperatureK: r(Tsu), netHeatFluxWm2: r(flux), netHeatRateW: r(flux * A), assumptions: ['灰体漫射、小物体置于大恒温包络中，净辐射 q=εσA(Ts⁴−Tsur⁴)；ε 为半球总发射率且等于吸收率。', '未考虑太阳直射、视角因子、光谱选择性或表面涂层退化。'] };
}

export function idealGasDensity({ pressurePa, temperatureK, molarMassKgMol }) {
  const p = num(pressurePa, 'pressurePa', { positive: true });
  const T = kelvin(temperatureK, 'temperatureK');
  const M = num(molarMassKgMol, 'molarMassKgMol', { positive: true });
  const rho = p * M / (R_UNIVERSAL * T);
  return { densityKgM3: r(rho), specificGasConstantJkgK: r(R_UNIVERSAL / M), specificVolumeM3Kg: r(1 / rho), assumptions: ['理想气体 p=ρ·(Ru/M)·T；适用低压、高温、分子间作用可忽略的近似，不是真实气体/热力学平衡数据库。'] };
}

export function sensibleHeat({ massKg, specificHeatJkgK, deltaTK }) {
  const m = num(massKg, 'massKg', { positive: true });
  const cp = num(specificHeatJkgK, 'specificHeatJkgK', { positive: true });
  const dT = num(deltaTK, 'deltaTK');
  return { heatJ: r(m * cp * dT), heatKJ: r(m * cp * dT / 1000), specificHeatJkgK: cp, assumptions: ['无相变、无化学反应的常比热显热 Q=m·cp·ΔT；ΔT 可正可负（负值表示放热）。'] };
}

export function carnot({ hotTemperatureK, coldTemperatureK }) {
  const Th = kelvin(hotTemperatureK, 'hotTemperatureK'), Tc = kelvin(coldTemperatureK, 'coldTemperatureK');
  if (Th <= Tc) throw new Error('hotTemperatureK 必须大于 coldTemperatureK');
  return { thermalEfficiency: r(1 - Tc / Th), thermalEfficiencyPercent: r((1 - Tc / Th) * 100), copRefrigerator: r(Tc / (Th - Tc)), copHeatPump: r(Th / (Th - Tc)), assumptions: ['卡诺可逆循环极限：η=1−Tc/Th；COP 为可逆制冷/热泵上限，实际循环低于此值。', '温度均为绝对温度 K。'] };
}

export function brayton({ compressorPressureRatio, turbineInletTemperatureK, compressorInletTemperatureK = 288.15, gamma = 1.4, compressorEfficiency = 0.85, turbineEfficiency = 0.9 }) {
  const rp = num(compressorPressureRatio, 'compressorPressureRatio', { min: 1.0001 });
  const T3 = kelvin(turbineInletTemperatureK, 'turbineInletTemperatureK');
  const T1 = kelvin(compressorInletTemperatureK, 'compressorInletTemperatureK');
  const g = num(gamma, 'gamma', { min: 1.01, max: 2 });
  const ec = num(compressorEfficiency, 'compressorEfficiency', { positive: true, max: 1 });
  const et = num(turbineEfficiency, 'turbineEfficiency', { positive: true, max: 1 });
  if (T3 <= T1) throw new Error('turbineInletTemperatureK 必须高于 compressorInletTemperatureK');
  const cp = R_AIR * g / (g - 1), a = (g - 1) / g;
  const T2s = T1 * Math.pow(rp, a), T2 = T1 + (T2s - T1) / ec;
  if (T3 <= T2) throw new Error('在给定压比和压缩机效率下 T3 必须高于 T2；否则无法构成加热循环');
  const T4s = T3 / Math.pow(rp, a), T4 = T3 - et * (T3 - T4s);
  const wc = cp * (T2 - T1), wt = cp * (T3 - T4);
  const qin = cp * (T3 - T2), wnet = wt - wc;
  const eta = wnet / qin;
  return {
    specificHeatCpJkgK: r(cp), T2sK: r(T2s), T2K: r(T2), T3K: r(T3), T4sK: r(T4s), T4K: r(T4),
    compressionWorkJkgK: r(wc), turbineWorkJkgK: r(wt), netSpecificWorkJkgK: r(wnet), heatAddedJkgK: r(qin),
    backWorkRatio: r(wc / wt), thermalEfficiency: r(eta), thermalEfficiencyPercent: r(eta * 100),
    assumptions: ['标准空气 Brayton 简单循环：理想气体、常 cp=(γ/(γ−1))R，R=287.05287 J/(kg·K)；压气机/涡轮效率给定，忽略压损、燃烧、冷却和变物性。', '若净功为负，说明该压比/温度组合不能自持输出轴功。']
  };
}

export function thermalStress({ elasticModulusGPa, thermalExpansionPerK, deltaTK, constraintFactor = 1 }) {
  const E = num(elasticModulusGPa, 'elasticModulusGPa', { positive: true }) * 1e9;
  const alpha = num(thermalExpansionPerK, 'thermalExpansionPerK', { positive: true });
  const dT = num(deltaTK, 'deltaTK');
  const factor = num(constraintFactor, 'constraintFactor', { min: 0, max: 1 });
  const strain = alpha * dT, stress = factor * E * strain;
  return { freeThermalStrain: r(strain), thermalStressPa: r(stress), thermalStressMPa: r(stress / 1e6), constraintFactor: factor, assumptions: ['线弹性、各向同性、α 和 E 为常数；σ=E·α·ΔT·约束系数（1=完全轴向约束）。', '受热膨胀被约束时一般为压应力（ΔT>0 记正），冷却ΔT<0为拉应力；忽略蠕变、屈服、屈曲与温度梯度。'] };
}
