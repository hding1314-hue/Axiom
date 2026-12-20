// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom structural-mechanics: 杆/梁/板/壳/连接件线弹性或经典屈曲估算（SI）。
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
function int(v, name, min = 1) { const x = Number(v); if (!Number.isInteger(x) || x < min) throw new Error(name + ' 必须是整数且 ≥' + min); return x; }
export function axialStressStrain({ forceN, areaM2, lengthM, youngModulusGPa }) {
  const F = num(forceN, 'forceN'); const A = num(areaM2, 'areaM2', { positive: true }); const L = num(lengthM, 'lengthM', { positive: true }); const E = num(youngModulusGPa, 'youngModulusGPa', { positive: true }) * 1e9;
  const stress = F / A, strain = stress / E;
  return { axialStressMPa: r(stress / 1e6), axialStrain: r(strain), elongationMm: r(strain * L * 1000), strainEnergyJ: r(0.5 * stress * strain * A * L), areaM2: r(A), youngModulusGPa: r(E / 1e9),
    assumptions: ['均质线弹性、单轴拉压、小变形、轴力沿截面均匀；E 为拉伸/压缩弹性模量。', '未含屈曲、应力集中、疲劳与温度效应。'] };
}
export function planeStressPrincipal({ sigmaXMPa, sigmaYMPa, tauXYMPa }) {
  const sx = num(sigmaXMPa, 'sigmaXMPa'), sy = num(sigmaYMPa, 'sigmaYMPa'), t = num(tauXYMPa, 'tauXYMPa');
  const center = (sx + sy) / 2, radius = Math.hypot((sx - sy) / 2, t);
  const s1 = center + radius, s2 = center - radius;
  const vm = Math.sqrt(sx * sx - sx * sy + sy * sy + 3 * t * t);
  const absMaxShear = Math.max(Math.abs(s1 - s2), Math.abs(s1), Math.abs(s2)) / 2;
  return { principalStress1MPa: r(s1), principalStress2MPa: r(s2), maxInPlaneShearMPa: r(radius), absoluteMaxShearMPa: r(absMaxShear), vonMisesStressMPa: r(vm), principalAngleDeg: r(0.5 * Math.atan2(2 * t, sx - sy) * 180 / pi), meanStressMPa: r(center),
    assumptions: ['平面应力状态（σz=τxz=τyz=0）；σ1,2=σavg±√(((σx-σy)/2)²+τxy²)，von Mises=√(σx²-σxσy+σy²+3τxy²)。', '第三主应力取 0；主方向角度为从 x 轴逆时针到 σ1 的方向，范围(-90°,90°]；未含应力集中、残余应力与疲劳。'] };
}
export function vonMisesPrincipal({ principalStress1MPa, principalStress2MPa, principalStress3MPa }) {
  const a = num(principalStress1MPa, 'principalStress1MPa'), b = num(principalStress2MPa, 'principalStress2MPa'), c = num(principalStress3MPa, 'principalStress3MPa');
  const vm = Math.sqrt(0.5 * ((a - b) ** 2 + (b - c) ** 2 + (c - a) ** 2));
  const sd = Math.max(a, b, c) - Math.min(a, b, c);
  return { vonMisesStressMPa: r(vm), maxShearStressMPa: r(sd / 2), hydrostaticStressMPa: r((a + b + c) / 3), stressTriaxiality: r((a + b + c) / 3 / (vm || 1e-300)),
    assumptions: ['给定三个主应力（MPa，含符号）；von Mises=√(1/2[(σ1-σ2)²+(σ2-σ3)²+(σ3-σ1)²])。', '适用于延性金属屈服初判；脆性材料、复合材料、循环疲劳与高温蠕变不可直接用该准则。'] };
}
export function cantileverPointLoad({ loadN, lengthM, youngModulusGPa, secondMomentM4, extremeFiberDistanceM }) {
  const F = num(loadN, 'loadN', { positive: true }), L = num(lengthM, 'lengthM', { positive: true }), E = num(youngModulusGPa, 'youngModulusGPa', { positive: true }) * 1e9;
  const I = num(secondMomentM4, 'secondMomentM4', { positive: true }), c = num(extremeFiberDistanceM, 'extremeFiberDistanceM', { positive: true });
  const M = F * L, sigma = M * c / I, def = F * L ** 3 / (3 * E * I);
  return { maxMomentNm: r(M), maxBendingStressMPa: r(sigma / 1e6), tipDeflectionMm: r(def * 1000), tipDeflectionM: r(def), tipSlopeRad: r(F * L * L / (2 * E * I)), strainEnergyJ: r(F * F * L ** 3 / (6 * E * I)), bendingStiffnessNm2: r(E * I),
    assumptions: ['Euler–Bernoulli 等截面悬臂梁，端部集中静力 F 垂直梁轴，线弹性小变形；Mmax=FL、δtip=FL³/(3EI)、θtip=FL²/(2EI)、U=F²L³/(6EI)。', '最大弯曲应力 M·c/I 处 c 为中性轴到最外层距离；未含剪切变形、剪切滞后、局部屈曲、初始缺陷与非线性。'] };
}
export function simplySupportedUdl({ distributedLoadNPerM, lengthM, youngModulusGPa, secondMomentM4, extremeFiberDistanceM }) {
  const w = num(distributedLoadNPerM, 'distributedLoadNPerM', { positive: true }), L = num(lengthM, 'lengthM', { positive: true }), E = num(youngModulusGPa, 'youngModulusGPa', { positive: true }) * 1e9;
  const I = num(secondMomentM4, 'secondMomentM4', { positive: true }), c = num(extremeFiberDistanceM, 'extremeFiberDistanceM', { positive: true });
  const M = w * L * L / 8, def = 5 * w * L ** 4 / (384 * E * I);
  return { maxMomentNm: r(M), maxBendingStressMPa: r(M * c / I / 1e6), midspanDeflectionMm: r(def * 1000), midspanDeflectionM: r(def), reactionEachN: r(w * L / 2), endSlopeRad: r(w * L ** 3 / (24 * E * I)), bendingStiffnessNm2: r(E * I),
    assumptions: ['Euler–Bernoulli 等截面简支梁，整跨均布静载 w（N/m），线弹性小变形；Mmax=wL²/8、中点挠度=5wL⁴/(384EI)、支反力 wL/2。', '梁两端为理想简支（挠度与弯矩为 0，可自由转动）；未含剪切变形、局部屈曲与动力放大。'] };
}
export function eulerColumnBuckling({ youngModulusGPa, secondMomentM4, lengthM, effectiveLengthFactor = 1, crossSectionAreaM2, yieldStrengthMPa }) {
  const E = num(youngModulusGPa, 'youngModulusGPa', { positive: true }) * 1e9, I = num(secondMomentM4, 'secondMomentM4', { positive: true }), L = num(lengthM, 'lengthM', { positive: true });
  const K = num(effectiveLengthFactor, 'effectiveLengthFactor', { positive: true, max: 5 }), A = num(crossSectionAreaM2, 'crossSectionAreaM2', { positive: true });
  let yieldMPa = null; if (yieldStrengthMPa !== undefined && yieldStrengthMPa !== null) yieldMPa = num(yieldStrengthMPa, 'yieldStrengthMPa', { positive: true });
  const Pcr = pi * pi * E * I / (K * L) ** 2, rg = Math.sqrt(I / A), sl = K * L / rg, sc = Pcr / A;
  return { criticalBucklingLoadN: r(Pcr), criticalBucklingLoadKN: r(Pcr / 1000), criticalStressMPa: r(sc / 1e6), effectiveLengthM: r(K * L), slendernessRatio: r(sl), radiusOfGyrationMm: r(rg * 1000),
    yieldStrengthMPa: yieldMPa, eulerElasticRange: yieldMPa === null ? null : sc / 1e6 < yieldMPa,
    assumptions: ['理想直杆、铰接端假设（K=1 时两端铰支；K=0.5 固支、K=2 悬臂、K=0.7 一端固支一端铰支为常用有效长度系数），Euler 弹性屈曲 Pcr=π²EI/(KL)²。', 'Euler 仅适用于弹性长柱、临界应力低于比例极限/屈服；若给定 yieldStrengthMPa 会给出是否在弹性范围（粗略判据），否则需用切线模量/非线性屈曲分析并考虑初始缺陷。'] };
}
export function plateBuckling({ youngModulusGPa, poissonRatio, thicknessM, widthM, bucklingCoefficient = 4 }) {
  const E = num(youngModulusGPa, 'youngModulusGPa', { positive: true }) * 1e9, nu = num(poissonRatio, 'poissonRatio', { min: 0, max: 0.49 });
  const t = num(thicknessM, 'thicknessM', { positive: true }), b = num(widthM, 'widthM', { positive: true }), k = num(bucklingCoefficient, 'bucklingCoefficient', { positive: true });
  const D = E * t ** 3 / (12 * (1 - nu * nu));
  const sc = k * pi * pi * D / (b * b * t);
  return { plateBendingRigidityNm: r(D), criticalStressMPa: r(sc / 1e6), criticalLoadPerWidthNPerM: r(sc * t), stressParameter: r(k), assumptions: ['四边简支、单向均匀受压的长矩形薄板：σcr=kπ²E/[12(1-ν²)]·(t/b)²；常用 k=4（简支）；其他边界/k 需按板屈曲手册输入。', '线弹性、无初始缺陷；实际屈曲还受边界条件、加筋、开孔、塑性、组合载荷与后屈曲强度影响。'] };
}
export function thinWallPressureVessel({ internalPressureMPa, radiusM, wallThicknessM }) {
  const p = num(internalPressureMPa, 'internalPressureMPa', { nonnegative: true }), rr = num(radiusM, 'radiusM', { positive: true }), t = num(wallThicknessM, 'wallThicknessM', { positive: true });
  const hoop = p * rr / t, long = hoop / 2, vm = Math.sqrt(hoop * hoop - hoop * long + long * long);
  return { hoopStressMPa: r(hoop), longitudinalStressMPa: r(long), vonMisesStressMPa: r(vm), maxInPlaneShearMPa: r((hoop - long) / 2), radiusToThicknessRatio: r(rr / t), thinWallValid: rr / t >= 10,
    assumptions: ['薄壁闭口圆筒、内压 p、薄壁近似：环向应力 σθ=pr/t、轴向应力 σz=pr/(2t)（两端封闭）、径向应力近似 0；适用于 r/t≥10。', '未含封头局部应力、开孔补强、焊缝/制造缺陷、外压失稳、疲劳与破裂；实际结构按适用压力容器规范设计和验证。'] };
}
export function beamNaturalFrequency({ youngModulusGPa, secondMomentM4, linearDensityKgM, lengthM, modeCoefficient = 1.875104 }) {
  const E = num(youngModulusGPa, 'youngModulusGPa', { positive: true }) * 1e9, I = num(secondMomentM4, 'secondMomentM4', { positive: true }), mu = num(linearDensityKgM, 'linearDensityKgM', { positive: true }), L = num(lengthM, 'lengthM', { positive: true });
  const c = num(modeCoefficient, 'modeCoefficient', { positive: true });
  const w = c * c * Math.sqrt(E * I / mu) / (L * L), f = w / (2 * pi);
  return { naturalFrequencyHz: r(f), angularFrequencyRadS: r(w), periodS: r(1 / f), modeCoefficient: r(c), assumptions: ['Euler–Bernoulli 等截面梁自由振动一阶弯曲：ω=β²√(EI/(μL⁴))，μ 为线密度 kg/m。系数默认悬臂一阶 β=1.875104；简支 π、固支一阶 4.730041、固支-铰支 3.926602。', '线弹性小变形、无阻尼、无轴向力；转动惯量、剪切变形、非均匀截面与附加集中质量会改变结果。'] };
}
export function plateNaturalFrequency({ youngModulusGPa, poissonRatio, densityKgM3, thicknessM, plateLengthM, plateWidthM, modeM = 1, modeN = 1 }) {
  const E = num(youngModulusGPa, 'youngModulusGPa', { positive: true }) * 1e9, nu = num(poissonRatio, 'poissonRatio', { min: 0, max: 0.49 });
  const rho = num(densityKgM3, 'densityKgM3', { positive: true }), t = num(thicknessM, 'thicknessM', { positive: true }), a = num(plateLengthM, 'plateLengthM', { positive: true }), b = num(plateWidthM, 'plateWidthM', { positive: true });
  const m = int(modeM, 'modeM', 1), n = int(modeN, 'modeN', 1);
  const D = E * t ** 3 / (12 * (1 - nu * nu)), mu = rho * t;
  const w = pi * pi * ((m / a) ** 2 + (n / b) ** 2) * Math.sqrt(D / mu), f = w / (2 * pi);
  return { naturalFrequencyHz: r(f), angularFrequencyRadS: r(w), plateBendingRigidityNm: r(D), massPerAreaKgM2: r(mu), assumptions: ['四边简支、等厚度各向同性矩形薄板自由振动：ωmn=π²[(m/a)²+(n/b)²]√(D/(ρt))，D=Et³/[12(1−ν²)]；板长 a 对应振型 m、板宽 b 对应 n。', 'Kirchhoff 薄板线弹性、无面内力、无阻尼；未含剪切变形、附加质量、开孔、加筋与实际边界。'] };
}
export function boltedJointStrength({ boltDiameterM, plateThicknessM, boltCount, appliedLoadN, allowableShearStrengthMPa, allowableBearingStrengthMPa }) {
  const d = num(boltDiameterM, 'boltDiameterM', { positive: true }), t = num(plateThicknessM, 'plateThicknessM', { positive: true }), n = int(boltCount, 'boltCount', 1);
  const F = num(appliedLoadN, 'appliedLoadN', { positive: true }), sax = num(allowableShearStrengthMPa, 'allowableShearStrengthMPa', { positive: true }), bax = num(allowableBearingStrengthMPa, 'allowableBearingStrengthMPa', { positive: true });
  const per = F / n, area = pi * d * d / 4, shear = per / area / 1e6, bearing = per / (d * t) / 1e6;
  const sfS = sax / shear, sfB = bax / bearing;
  return { perBoltLoadN: r(per), boltShearAreaM2: r(area), shearStressMPa: r(shear), bearingStressMPa: r(bearing), shearSafetyFactor: r(sfS), bearingSafetyFactor: r(sfB), minimumSafetyFactor: r(Math.min(sfS, sfB)), passesStaticAllowables: sfS >= 1 && sfB >= 1,
    assumptions: ['单剪、载荷均分到 n 个螺栓，每个螺栓承受 F/n；名义剪应力=F/(n·πd²/4)，承压应力=F/(n·d·t)。', '许用应力是已含安全系数/材料分散系数的 allowable；未含预紧力、摩擦承载、偏心/撬力、边距撕裂、疲劳、振动松脱与热效应。'] };
}
export function tubeSectionProperties({ outerDiameterM, wallThicknessM, lengthM, densityKgM3 }) {
  const D = num(outerDiameterM, 'outerDiameterM', { positive: true }), t = num(wallThicknessM, 'wallThicknessM', { positive: true });
  if (2 * t >= D) throw new Error('wallThicknessM 必须小于外半径（2×壁厚 < 外径）');
  const L = num(lengthM, 'lengthM', { positive: true }), rho = num(densityKgM3, 'densityKgM3', { positive: true });
  const di = D - 2 * t, A = pi / 4 * (D * D - di * di); // area from diameters
  const I = pi / 64 * (D ** 4 - di ** 4), J = 2 * I, W = I / (D / 2), mass = A * L * rho;
  return { innerDiameterM: r(di), crossSectionAreaM2: r(A), secondMomentM4: r(I), polarSecondMomentM4: r(J), sectionModulusM3: r(W), radiusOfGyrationM: r(Math.sqrt(I / A)), massKg: r(mass),
    assumptions: ['同心圆管、均匀壁厚；A=π/4(D²−di²)，I=π/64(D⁴−di⁴)，J=2I，截面模量 W=I/(D/2)，质量=A·L·ρ。', '忽略焊缝、端部接头、局部椭圆度与腐蚀裕量；用于梁/轴/筒段截面估算。'] };
}
