// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom aerospace-core 的确定性工程计算。所有函数为纯函数，输入不合法时抛错。
export const G0 = 9.80665;
export const EARTH_RADIUS_KM = 6378.137;
export const EARTH_MU_KM3S2 = 398600.4418;
export const R_STAR = 8.31432;

function num(v, name, { min = -Infinity, max = Infinity, positive = false } = {}) {
  const x = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(x)) throw new Error(name + ' 必须是有限数值');
  if (positive && x <= 0) throw new Error(name + ' 必须大于 0');
  if (x < min || x > max) throw new Error(name + ' 超出允许范围 [' + min + ', ' + max + ']');
  return x;
}
function round(x, p = 6) { const k = Math.pow(10, p); return Math.round(x * k) / k; }

export function rocketEquation({ stages, payloadMassKg }) {
  if (!Array.isArray(stages) || stages.length === 0) throw new Error('stages 至少需要一个子级');
  const payload = num(payloadMassKg, 'payloadMassKg', { min: 0 });
  let currentUpperMass = payload;
  const perStage = new Array(stages.length);
  for (let i = stages.length - 1; i >= 0; i--) {
    const s = stages[i] || {};
    const dry = num(s.dryMassKg, 'stages[' + i + '].dryMassKg', { positive: true });
    const prop = num(s.propellantMassKg, 'stages[' + i + '].propellantMassKg', { positive: true });
    const isp = num(s.ispSec, 'stages[' + i + '].ispSec', { positive: true });
    const ve = isp * G0;
    const initialMass = currentUpperMass + dry + prop;
    const finalMass = currentUpperMass + dry;
    const massRatio = initialMass / finalMass;
    const dv = ve * Math.log(massRatio);
    perStage[i] = {
      stage: i + 1, name: typeof s.name === 'string' && s.name ? s.name : ('第 ' + (i + 1) + ' 级'),
      dryMassKg: dry, propellantMassKg: prop, ispSec: isp,
      exhaustVelocityMS: round(ve, 3), initialMassKg: round(initialMass, 4), finalMassKg: round(finalMass, 4),
      massRatio: round(massRatio, 5), deltaVMS: round(dv, 3)
    };
    currentUpperMass = initialMass;
  }
  const totalDv = perStage.reduce((a, s) => a + s.deltaVMS, 0);
  return {
    totalDeltaVMS: round(totalDv, 2), totalDeltaVKMS: round(totalDv / 1000, 5), totalInitialMassKg: round(currentUpperMass, 3),
    payloadMassKg: payload, payloadFraction: round(payload / currentUpperMass, 5),
    stages: perStage,
    assumptions: ['理想齐奥尔科夫斯基方程：无气动阻力、无重力损失、无残压/推力矢量损失；每一级在燃尽后立即丢弃其干质量。', 'g0 取 9.80665 m/s²，比冲为海平面秒定义等效值；真空比冲需按实测/手册真空值替换。']
  };
}

export function orbitCircular({ altitudeKm, bodyRadiusKm = EARTH_RADIUS_KM, muKm3S2 = EARTH_MU_KM3S2 }) {
  const h = num(altitudeKm, 'altitudeKm', { min: 0 });
  const R = num(bodyRadiusKm, 'bodyRadiusKm', { positive: true });
  const mu = num(muKm3S2, 'muKm3S2', { positive: true });
  const r = R + h;
  const v = Math.sqrt(mu / r);
  const T = 2 * Math.PI * Math.sqrt(r * r * r / mu);
  return {
    radiusKm: round(r, 5), speedKmS: round(v, 6), periodMin: round(T / 60, 4), periodHours: round(T / 3600, 5),
    escapeSpeedKmS: round(Math.sqrt(2 * mu / r), 6), escapeDeltaVKmS: round(v * (Math.SQRT2 - 1), 6)
  };
}

export function hohmannTransfer({ startAltitudeKm, targetAltitudeKm, bodyRadiusKm = EARTH_RADIUS_KM, muKm3S2 = EARTH_MU_KM3S2 }) {
  const h1 = num(startAltitudeKm, 'startAltitudeKm', { min: 0 });
  const h2 = num(targetAltitudeKm, 'targetAltitudeKm', { min: 0 });
  const R = num(bodyRadiusKm, 'bodyRadiusKm', { positive: true });
  const mu = num(muKm3S2, 'muKm3S2', { positive: true });
  const r1 = R + h1, r2 = R + h2;
  if (Math.abs(r1 - r2) < 1e-6) throw new Error('起始与目标轨道半径相同，无需霍曼转移');
  const a = (r1 + r2) / 2;
  const v1 = Math.sqrt(mu / r1), v2 = Math.sqrt(mu / r2);
  const vp = Math.sqrt(mu * (2 / r1 - 1 / a));
  const va = Math.sqrt(mu * (2 / r2 - 1 / a));
  const dv1 = Math.abs(vp - v1), dv2 = Math.abs(v2 - va);
  const tof = Math.PI * Math.sqrt(a * a * a / mu);
  const phaseAngleDeg = 180 - 180 * Math.pow(a / r2, 1.5);
  return {
    direction: r2 > r1 ? 'outward' : 'inward',
    startRadiusKm: round(r1, 5), targetRadiusKm: round(r2, 5), semiMajorAxisKm: round(a, 3),
    startCircularSpeedKmS: round(v1, 6), targetCircularSpeedKmS: round(v2, 6),
    deltaV1MS: round(dv1 * 1000, 2), deltaV2MS: round(dv2 * 1000, 2), totalDeltaVMS: round((dv1 + dv2) * 1000, 2),
    transferTimeHours: round(tof / 3600, 4), transferTimeMinutes: round(tof / 60, 2),
    phaseAngleDegAtFirstBurn: round(phaseAngleDeg, 3),
    assumptions: ['两个圆轨道共面；仅两次瞬时切向脉冲；忽略第三体、J2 摄动、气动力与有限推力损失。', 'deltaV 为速度增量大小；下降转移时两次均为减速。phaseAngleDeg 为出发时目标相对出发点的领先角（度），仅对椭圆转移的经典近似。']
  };
}

export function orbitElementsFromState({ positionKm, velocityKmS, muKm3S2 = EARTH_MU_KM3S2 }) {
  if (!Array.isArray(positionKm) || positionKm.length !== 3 || !Array.isArray(velocityKmS) || velocityKmS.length !== 3) throw new Error('positionKm 和 velocityKmS 必须是三维数组');
  const rv = positionKm.map(Number), vv = velocityKmS.map(Number);
  if (!rv.every(Number.isFinite) || !vv.every(Number.isFinite)) throw new Error('状态向量必须全为有限数值');
  const mu = num(muKm3S2, 'muKm3S2', { positive: true });
  const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const norm = a => Math.sqrt(dot(a, a));
  const r = norm(rv), v = norm(vv);
  if (r === 0) throw new Error('位置向量不能为零');
  const h = cross(rv, vv), hm = norm(h);
  if (hm < 1e-12) throw new Error('状态向量不构成有效轨道（角动量为零）');
  const evec = rv.map((x, i) => ((v*v - mu/r) * x - dot(rv, vv) * vv[i]) / mu);
  const e = norm(evec);
  const energy = v*v/2 - mu/r;
  const a = Math.abs(energy) < 1e-14 ? Infinity : -mu / (2 * energy);
  const n = [-h[1], h[0], 0]; const nm = norm(n);
  const deg = x => x * 180 / Math.PI; const clamp = x => Math.max(-1, Math.min(1, x));
  const inc = Math.acos(clamp(h[2] / hm));
  let raan = 0, argp = 0, nu = 0;
  if (nm > 1e-10) {
    raan = Math.atan2(n[1], n[0]);
    if (e > 1e-10) argp = Math.acos(clamp(dot(n, evec) / (nm * e)));
    if (e > 1e-10 && evec[2] < 0) argp = 2 * Math.PI - argp;
    if (e > 1e-10) nu = Math.acos(clamp(dot(evec, rv) / (e * r)));
    if (e > 1e-10 && dot(rv, vv) < 0) nu = 2 * Math.PI - nu;
  } else if (e > 1e-10) {
    argp = Math.atan2(evec[1], evec[0]);
    nu = Math.acos(clamp(dot(evec, rv) / (e * r)));
    if (dot(rv, vv) < 0) nu = 2 * Math.PI - nu;
  }
  const out = {
    semiMajorAxisKm: Number.isFinite(a) ? round(a, 4) : null,
    eccentricity: round(e, 6), inclinationDeg: round(deg(inc), 4),
    raanDeg: round(((deg(raan) % 360) + 360) % 360, 4),
    argumentOfPeriapsisDeg: round(((deg(argp) % 360) + 360) % 360, 4),
    trueAnomalyDeg: round(((deg(nu) % 360) + 360) % 360, 4),
    specificOrbitalEnergyKm2S2: round(energy, 5),
    periodMin: e < 1 && a > 0 ? round(2 * Math.PI * Math.sqrt(a*a*a/mu) / 60, 4) : null,
    periapsisRadiusKm: e < 1 ? round(a * (1 - e), 4) : null,
    apoapsisRadiusKm: e < 1 ? round(a * (1 + e), 4) : null,
    notes: ['角度奇异时（近圆 e≈0 或赤道 i≈0），升交点/近地点幅角按数值约定取值，方向信息应结合状态矢量人工确认。']
  };
  return out;
}

const ISA_LAYERS = [
  { h: 0, T: 288.15, p: 101325, L: -0.0065 },
  { h: 11000, T: 216.65, p: 22632.06, L: 0 },
  { h: 20000, T: 216.65, p: 5474.889, L: 0.001 },
  { h: 32000, T: 228.65, p: 868.0187, L: 0.0028 },
  { h: 47000, T: 270.65, p: 110.9063, L: 0 },
  { h: 51000, T: 270.65, p: 66.93887, L: -0.0028 },
  { h: 71000, T: 214.65, p: 3.95642, L: -0.002 },
  { h: 84852, T: 186.946, p: 0.3734, L: 0 }
];
export function isaAtmosphere({ altitudeM }) {
  const z = num(altitudeM, 'altitudeM', { min: 0, max: 86000 });
  const H = 6356766 * z / (6356766 + z);
  let layer = ISA_LAYERS[0];
  for (let i = 0; i < ISA_LAYERS.length; i++) { if (H >= ISA_LAYERS[i].h) layer = ISA_LAYERS[i]; }
  const M = 0.0289644, R = R_STAR / M, gamma = 1.4, g = 9.80665;
  const dh = H - layer.h;
  let T, p;
  if (Math.abs(layer.L) < 1e-12) {
    T = layer.T;
    p = layer.p * Math.exp(-g * M * dh / (R_STAR * T));
  } else {
    T = layer.T + layer.L * dh;
    p = layer.p * Math.pow(layer.T / T, g * M / (R_STAR * layer.L));
  }
  const rho = p / (R * T);
  const a = Math.sqrt(gamma * R * T);
  return {
    altitudeGeometricM: z, altitudeGeopotentialM: round(H, 3), temperatureK: round(T, 4), temperatureC: round(T - 273.15, 3),
    pressurePa: round(p, 6), pressureHPa: round(p / 100, 6), densityKgM3: round(rho, 9),
    speedOfSoundMS: round(a, 4), viscositySutherlandPaS: round(1.458e-6 * Math.pow(T, 1.5) / (T + 110.4), 12),
    layerBaseGeopotentialM: layer.h,
    model: 'U.S. Standard Atmosphere 1976（干空气，几何高度 0–86 km）；>84.852 km 段按等温 186.946 K 延拓。'
  };
}

export function isentropicFlow({ mach, gamma = 1.4, staticTemperatureK = null }) {
  const m = num(mach, 'mach', { min: 0, max: 20 });
  const g = num(gamma, 'gamma', { min: 1.0001, max: 1.67 });
  const tRatio = 1 + (g - 1) / 2 * m * m;
  const pRatio = Math.pow(tRatio, g / (g - 1));
  const rRatio = Math.pow(tRatio, 1 / (g - 1));
  let areaRatio = null;
  if (m > 1e-10) areaRatio = (1 / m) * Math.pow((2 / (g + 1)) * (1 + (g - 1) / 2 * m * m), (g + 1) / (2 * (g - 1)));
  const out = {
    mach: m, gamma: g, stagnationToStaticTemperature: round(tRatio, 5), stagnationToStaticPressure: round(pRatio, 5),
    stagnationToStaticDensity: round(rRatio, 5), areaRatioAOverAStar: areaRatio == null ? null : round(areaRatio, 5),
    criticalTemperatureRatioTstarOverT0: round(2 / (g + 1), 5),
    criticalPressureRatioPstarOverP0: round(Math.pow(2 / (g + 1), g / (g - 1)), 5),
    dynamicPressureCoefficientQOverP: round(g / 2 * m * m, 5)
  };
  if (staticTemperatureK != null) {
    const T = num(staticTemperatureK, 'staticTemperatureK', { positive: true });
    const R = 287.052874;
    out.staticSpeedOfSoundMS = round(Math.sqrt(g * R * T), 3);
    out.velocityMS = round(m * Math.sqrt(g * R * T), 3);
  }
  out.note = '等熵、量热完全气体、定比热假设；areaRatio 对给定马赫数只有一个分支（M<1 为亚声速解，M>1 为超声速解）。';
  return out;
}

function solveSupersonicMach(areaRatio, g) {
  const f = M => (1 / M) * Math.pow((2 / (g + 1)) * (1 + (g - 1) / 2 * M * M), (g + 1) / (2 * (g - 1))) - areaRatio;
  if (!(areaRatio >= 1)) throw new Error('exitAreaRatio=Ae/At 必须 ≥ 1');
  if (Math.abs(areaRatio - 1) < 1e-12) return 1;
  let lo = 1.000001, hi = 2;
  while (f(hi) < 0 && hi < 100) hi *= 1.5;
  if (f(hi) < 0) throw new Error('无法求出口马赫数，请检查 areaRatio 与 gamma');
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (f(mid) < 0) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

export function rocketNozzle({ chamberPressurePa, chamberTemperatureK, gamma = 1.2, molarMassKgPerMol = 0.022, throatAreaM2, exitAreaRatio = 10, ambientPressurePa = 101325 }) {
  const p0 = num(chamberPressurePa, 'chamberPressurePa', { positive: true });
  const T0 = num(chamberTemperatureK, 'chamberTemperatureK', { positive: true });
  const g = num(gamma, 'gamma', { min: 1.0001, max: 1.67 });
  const Mm = num(molarMassKgPerMol, 'molarMassKgPerMol', { positive: true });
  const At = num(throatAreaM2, 'throatAreaM2', { positive: true });
  const eps = num(exitAreaRatio, 'exitAreaRatio', { min: 1, max: 200 });
  const pa = num(ambientPressurePa, 'ambientPressurePa', { min: 0 });
  const R = R_STAR / Mm;
  const cstar = Math.sqrt(R * T0 / g) * Math.pow((g + 1) / 2, (g + 1) / (2 * (g - 1)));
  const mdot = p0 * At / cstar;
  const Me = solveSupersonicMach(eps, g);
  const tRatio = 1 + (g - 1) / 2 * Me * Me;
  const Te = T0 / tRatio;
  const pe = p0 * Math.pow(tRatio, -g / (g - 1));
  const ve = Me * Math.sqrt(g * R * Te);
  const Ae = At * eps;
  const F = mdot * ve + (pe - pa) * Ae;
  const Fvac = mdot * ve + pe * Ae;
  const warnings = [];
  if (pe < pa) warnings.push('出口压力低于环境压力（过膨胀）；分离/侧向载荷风险未建模，实际喷管特性会偏离一维等熵解。');
  const pressureRatio = p0 / pa;
  if (pressureRatio < 1.8) warnings.push('室内压比偏低，喷管可能未达到壅塞；公式假设喉部壅塞。');
  return {
    exitMach: round(Me, 4), exitPressurePa: round(pe, 4), exitTemperatureK: round(Te, 3), exhaustVelocityMS: round(ve, 3),
    massFlowKgS: round(mdot, 6), characteristicVelocityMS: round(cstar, 3), throatAreaM2: At, exitAreaM2: round(Ae, 6),
    thrustN: round(F, 4), thrustVacuumN: round(Fvac, 4), thrustCoefficient: round(F / (p0 * At), 4),
    vacuumThrustCoefficient: round(Fvac / (p0 * At), 4),
    specificImpulseSeaLevelSec: round(F / (mdot * G0), 3), specificImpulseVacuumSec: round(Fvac / (mdot * G0), 3),
    warnings
  };
}

const UNIT_GROUPS = {
  length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048, nmi: 1852, mi: 1609.344 },
  mass: { kg: 1, g: 0.001, t: 1000, lb: 0.45359237, oz: 0.028349523125 },
  force: { N: 1, kN: 1000, lbf: 4.4482216152605, kgf: 9.80665 },
  pressure: { Pa: 1, kPa: 1000, MPa: 1e6, GPa: 1e9, bar: 1e5, atm: 101325, psi: 6894.757293168, torr: 133.322368421 },
  velocity: { 'm/s': 1, 'km/s': 1000, 'km/h': 1/3.6, 'ft/s': 0.3048, 'mph': 0.44704, knot: 0.5144444444 },
  density: { 'kg/m3': 1, 'g/cm3': 1000, 'lb/ft3': 16.01846337396 },
  energy: { J: 1, kJ: 1000, MJ: 1e6, Wh: 3600, kWh: 3.6e6 },
  power: { W: 1, kW: 1000, MW: 1e6, hp: 745.699871582, 'hp_metric': 735.49875 },
  time: { s: 1, ms: 0.001, min: 60, h: 3600, day: 86400 },
  angle: { rad: 1, deg: Math.PI/180, arcmin: Math.PI/10800, arcsec: Math.PI/648000 },
  area: { 'm2': 1, 'cm2': 1e-4, 'km2': 1e6, 'in2': 0.00064516, 'ft2': 0.09290304 }
};
const TEMP_UNITS = new Set(['K', 'degC', 'degF']);
export function unitConvert({ value, from, to }) {
  const x = num(value, 'value');
  const f = String(from), t = String(to);
  if (TEMP_UNITS.has(f) || TEMP_UNITS.has(t)) {
    if (!TEMP_UNITS.has(f) || !TEMP_UNITS.has(t)) throw new Error('温度单位只能是 K、degC、degF');
    const K = f === 'K' ? x : f === 'degC' ? x + 273.15 : (x - 32) * 5/9 + 273.15;
    const y = t === 'K' ? K : t === 'degC' ? K - 273.15 : (K - 273.15) * 9/5 + 32;
    return { input: { value: x, unit: f }, output: { value: round(y, 4), unit: t }, category: 'temperature' };
  }
  for (const [category, map] of Object.entries(UNIT_GROUPS)) {
    if (f in map && t in map) {
      const out = x * map[f] / map[t];
      return { input: { value: x, unit: f }, output: { value: Number(out.toPrecision(12)), unit: t }, category };
    }
  }
  throw new Error('无法换算：' + f + ' → ' + t + '（请检查单位名与量纲）');
}

export function massBudget({ items, targetMassKg = null }) {
  if (!Array.isArray(items) || items.length === 0) throw new Error('items 至少包含一项质量条目');
  let nominal = 0, withMargin = 0;
  const rows = items.map((it, i) => {
    const name = String(it.name || ('项目 ' + (i + 1)));
    const mass = num(it.massKg, 'items[' + i + '].massKg', { min: 0 });
    const qty = it.quantity == null ? 1 : num(it.quantity, 'items[' + i + '].quantity', { min: 0 });
    const margin = it.marginPct == null ? 0 : num(it.marginPct, 'items[' + i + '].marginPct', { min: 0, max: 500 });
    const ext = mass * qty; const extM = ext * (1 + margin / 100);
    nominal += ext; withMargin += extM;
    return { name, massKg: mass, quantity: qty, marginPct: margin, nominalMassKg: round(ext, 4), massWithMarginKg: round(extM, 4) };
  });
  const out = { items: rows, totalNominalMassKg: round(nominal, 4), totalWithMarginKg: round(withMargin, 4), totalMarginKg: round(withMargin - nominal, 4), totalMarginPct: nominal > 0 ? round((withMargin - nominal) / nominal * 100, 3) : 0 };
  if (targetMassKg != null) { const target = num(targetMassKg, 'targetMassKg', { positive: true }); out.targetMassKg = target; out.withinTarget = withMargin <= target; out.remainingKg = round(target - withMargin, 4); out.utilizationPct = round(withMargin / target * 100, 2); }
  return out;
}

export function linkBudget({ frequencyMHz, distanceKm, txPowerW, txAntennaGainDbi = 0, rxAntennaGainDbi = 0, otherLossDb = 0, systemNoiseTemperatureK = 300, dataRateKbps = 1000 }) {
  const f = num(frequencyMHz, 'frequencyMHz', { positive: true });
  const d = num(distanceKm, 'distanceKm', { positive: true });
  const ptx = num(txPowerW, 'txPowerW', { positive: true });
  const gt = num(txAntennaGainDbi, 'txAntennaGainDbi'); const gr = num(rxAntennaGainDbi, 'rxAntennaGainDbi');
  const losses = num(otherLossDb, 'otherLossDb', { min: 0 });
  const tn = num(systemNoiseTemperatureK, 'systemNoiseTemperatureK', { positive: true });
  const rb = num(dataRateKbps, 'dataRateKbps', { positive: true });
  const fspl = 20 * Math.log10(d) + 20 * Math.log10(f) + 32.448;
  const eirpDbW = 10 * Math.log10(ptx) + gt;
  const receivedDbW = eirpDbW - fspl + gr - losses;
  const boltzmannDb = -228.601;
  const cn0DbHz = receivedDbW - 10 * Math.log10(tn) - boltzmannDb;
  const rbHz = rb * 1000;
  const ebnoDb = cn0DbHz - 10 * Math.log10(rbHz);
  return { freeSpacePathLossDb: round(fspl, 3), eirpDbW: round(eirpDbW, 3), receivedPowerDbW: round(receivedDbW, 3), receivedPowerDbm: round(receivedDbW + 30, 3), cn0DbHz: round(cn0DbHz, 3), ebnoDb: round(ebnoDb, 3), dataRateBps: rbHz, noiseSpectralDensityDbmHz: round(-174 + 10 * Math.log10(tn / 290), 3), note: '自由空间路径损耗、点对点视距、各向同性参考 dBi；不计大气/雨衰、极化、馈线、多径与实现损失。FSPL=20log10(d_km)+20log10(f_MHz)+32.448。' };
}
