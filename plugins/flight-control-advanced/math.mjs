// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom flight-control-advanced: 频域裕度、TVC 权限、晃振、采样、RCS 脉冲、误差预算与超前校正。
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
function int(v, name, min, max) {
  const x = Number(v);
  if (!Number.isInteger(x) || x < min || x > max) throw new Error(name + ' 必须是 ' + min + '–' + max + ' 的整数');
  return x;
}
function trimCoeffs(v, name) {
  if (!Array.isArray(v) || v.length < 1 || v.length > 32) throw new Error(name + ' 必须是 1–32 个升幂系数的数组');
  const a = v.map((x, i) => num(x, name + '[' + i + ']'));
  while (a.length > 1 && a[a.length - 1] === 0) a.pop();
  if (a.every((x) => x === 0)) throw new Error(name + ' 不能全为 0');
  return a;
}
function polyAt(coeffs, w) {
  let re = coeffs[coeffs.length - 1], im = 0;
  for (let k = coeffs.length - 2; k >= 0; k--) {
    const nr = coeffs[k] - im * w, ni = re * w;
    re = nr; im = ni;
  }
  return [re, im];
}
function responseAt(nc, dc, f) {
  const w = 2 * pi * f;
  const n = polyAt(nc, w), d = polyAt(dc, w);
  const nm = Math.hypot(n[0], n[1]), dm = Math.hypot(d[0], d[1]);
  const db = 20 * Math.log10(Math.max(nm, 1e-300)) - 20 * Math.log10(Math.max(dm, 1e-300));
  const phase = Math.atan2(n[1], n[0]) - Math.atan2(d[1], d[0]);
  return { db, phase };
}
function bisect(fn, a, b) {
  let fa = fn(a);
  for (let i = 0; i < 64; i++) {
    const m = (a + b) / 2, fm = fn(m);
    if (fm === 0) return m;
    if ((fa < 0) === (fm < 0)) { a = m; fa = fm; } else b = m;
  }
  return (a + b) / 2;
}

export function loopMargins({ numeratorCoefficients, denominatorCoefficients, minFrequencyHz = 1e-4, maxFrequencyHz = 1e5 }) {
  const nc = trimCoeffs(numeratorCoefficients, 'numeratorCoefficients');
  const dc = trimCoeffs(denominatorCoefficients, 'denominatorCoefficients');
  const fmin = num(minFrequencyHz, 'minFrequencyHz', { positive: true });
  const fmax = num(maxFrequencyHz, 'maxFrequencyHz', { positive: true });
  if (!(fmax > fmin)) throw new Error('maxFrequencyHz 必须大于 minFrequencyHz');
  const N = 4000, fs = [], db = [], ph = [];
  const lr = Math.log(fmax / fmin);
  for (let i = 0; i < N; i++) {
    const f = fmin * Math.exp(lr * i / (N - 1));
    const q = responseAt(nc, dc, f);
    if (q.db > 500) throw new Error('扫频范围内出现极点：分母在 ' + f + ' Hz 近似为 0；当前工具不处理无阻尼/临界极点，请使用带阻尼模型或检查扫频范围');
    if (q.db < -500) throw new Error('扫频范围内出现精确零点：分子在 ' + f + ' Hz 近似为 0，相位不连续；请检查系数或扫频范围');
    fs.push(f); db.push(q.db);
    ph.push(i === 0 ? q.phase : q.phase + 2 * pi * Math.round((ph[i - 1] - q.phase) / (2 * pi)));
  }
  const unwrapAt = (f, ref) => {
    const q = responseAt(nc, dc, f); const raw = q.phase;
    return { db: q.db, phase: raw + 2 * pi * Math.round((ref - raw) / (2 * pi)) };
  };
  const gc = [];
  for (let i = 1; i < N; i++) {
    if ((db[i - 1] <= 0 && db[i] > 0) || (db[i - 1] >= 0 && db[i] < 0) || db[i - 1] === 0) {
      const f0 = db[i - 1] === 0 ? fs[i - 1] : bisect((f) => responseAt(nc, dc, f).db, fs[i - 1], fs[i]);
      if (gc.length && Math.abs(gc[gc.length - 1].frequencyHz - f0) < 1e-9) continue;
      const q = unwrapAt(f0, (ph[i - 1] + ph[i]) / 2);
      gc.push({ frequencyHz: f0, phaseRad: q.phase, phaseMarginDeg: 180 + q.phase * 180 / pi, magnitudeDb: q.db });
    }
  }
  const lo = Math.min(...ph), hi = Math.max(...ph); const pc = [];
  // Targets are -pi + 2*pi*k and must lie in [lo, hi]: k >= (lo+pi)/(2*pi), k <= (hi+pi)/(2*pi).
  const kLo = Math.ceil((lo + pi) / (2 * pi)), kHi = Math.floor((hi + pi) / (2 * pi));
  for (let k = kLo; k <= kHi; k++) {
    const target = -pi + 2 * pi * k;
    for (let i = 1; i < N; i++) {
      if ((ph[i - 1] - target === 0) || ((ph[i - 1] - target) * (ph[i] - target) < 0)) {
        const f0 = ph[i - 1] === target ? fs[i - 1] : bisect((f) => { const q = responseAt(nc, dc, f); return q.phase + 2 * pi * Math.round((target - q.phase) / (2 * pi)) - target; }, fs[i - 1], fs[i]);
        const q = responseAt(nc, dc, f0);
        if (pc.length && Math.abs(pc[pc.length - 1].frequencyHz - f0) < 1e-9) continue;
        pc.push({ frequencyHz: f0, targetPhaseDeg: target * 180 / pi, magnitudeDb: q.db, gainMarginDb: -q.db });
      }
    }
  }
  const pm = gc.map(x => r(x.phaseMarginDeg)), gm = pc.map(x => r(x.gainMarginDb));
  return {
    gainCrossoverFrequenciesHz: gc.map(x => r(x.frequencyHz)),
    phaseMarginsDeg: pm,
    phaseCrossoverFrequenciesHz: pc.map(x => r(x.frequencyHz)),
    gainMarginsDb: gm,
    minimumPhaseMarginDeg: pm.length ? Math.min(...pm) : null,
    minimumGainMarginDb: gm.length ? Math.min(...gm) : null,
    evaluatedFrequencyRangeHz: [r(fmin), r(fmax)],
    assumptions: [
      '输入为连续时间开环传递函数 L(s)=N(s)/D(s)，系数数组均为升幂（a0 + a1*s + a2*s^2 + ...）；工具在 4000 个对数频率点上展开相位、找 0 dB 与 -180°（含每 360° 相位穿越）并用二分细化。',
      '相位裕度 = 180° + 穿越处连续展开相位；增益裕度 = -20log10|L(jω)|（在相位穿越处）。相位裕度正、增益裕度正只是频率裕度指标，不等于闭环必然稳定或有鲁棒性。',
      '仅线性时不变频域分析；不自动处理右半平面极点/零点的闭环稳定性判决，也不包含未建模的延迟/采样/执行器饱和、结构模态、参数不确定性与限幅非线性。须确认模型、单位与增益/相位方向；窄的高 Q 共振可能落在采样点之间，须用更密集扫频或解析交叉校核。'
    ]
  };
}

export function sloshMode({ tankRadiusM, fillHeightM, axialAccelerationMps2, modeNumber = 1, controlCrossoverHz }) {
  const R = num(tankRadiusM, 'tankRadiusM', { positive: true }), h = num(fillHeightM, 'fillHeightM', { positive: true });
  const g = num(axialAccelerationMps2, 'axialAccelerationMps2', { positive: true }); const m = int(modeNumber, 'modeNumber', 1, 3);
  const lam = [1.8412, 5.3314, 8.5363][m - 1];
  const omega = Math.sqrt(lam * g / R * Math.tanh(lam * h / R)), f = omega / (2 * pi);
  let cp = null, ratio = null;
  if (controlCrossoverHz !== undefined && controlCrossoverHz !== null) { cp = num(controlCrossoverHz, 'controlCrossoverHz', { positive: true }); ratio = f / cp; }
  return { modeNumber: m, lambda: lam, sloshFrequencyRadS: r(omega), sloshFrequencyHz: r(f), sloshPeriodS: r(1 / f), effectiveAxialAccelerationMps2: r(g), sloshToControlRatio: ratio === null ? null : r(ratio),
    assumptions: [
      '直立圆柱贮箱、不可压无粘液体、小振幅自由液面、无隔板/防晃装置，第一类柱贝塞尔零点 λ=[1.8412,5.3314,8.5363]（m=1..3）；ω²=(λ·g_eff/R)·tanh(λ·h/R)。',
      'axialAccelerationMps2 必须填贮箱内液体的有效轴向加速度（含推力/重力投影与几何换算），不是单纯的“过载 g 数”；形状不是圆柱、带隔板、强非线性大幅晃振或旋转时必须改用专门模型/试验。该频率仅用于初步布置陷波/低通与晃振耦合审查，不替代晃动阻尼、阻尼比、模态参与因子测量。'
    ] };
}

export function rcsPulseStep({ thrustN, pulseWidthS, momentArmM, inertiaKgM2, pulseCount = 1, vehicleMassKg }) {
  const F = num(thrustN, 'thrustN', { positive: true }), pw = num(pulseWidthS, 'pulseWidthS', { positive: true });
  const arm = num(momentArmM, 'momentArmM', { positive: true }), I = num(inertiaKgM2, 'inertiaKgM2', { positive: true }), n = int(pulseCount, 'pulseCount', 1, 100);
  let mass = null; if (vehicleMassKg !== undefined && vehicleMassKg !== null) mass = num(vehicleMassKg, 'vehicleMassKg', { positive: true });
  const totalImpulse = n * F * pw, angImpulse = totalImpulse * arm, alpha = n * F * arm / I;
  const dOmega = angImpulse / I, angleDeg = 0.5 * alpha * pw * pw * 180 / pi;
  return { totalImpulseNs: r(totalImpulse), angularImpulseNms: r(angImpulse), angularAccelerationRadS2: r(alpha), deltaOmegaRadS: r(dOmega), deltaOmegaDegS: r(dOmega * 180 / pi), angleDuringPulseDeg: r(angleDeg), deltaVMps: mass === null ? null : r(totalImpulse / mass),
    assumptions: [
      'pulseCount 个同向喷管推力相同、同时作用，力矩臂 momentArmM 垂直于推力且为常数；忽略喷流建立/拖尾、推进剂消耗导致的质心与惯量变化、姿控耦合、气动力矩。',
      '刚体角冲量 Δω=F·arm·t_pulse·N/J；若脉冲从静止起，脉冲期间转角 θ=½α t²（仅用于最小脉冲分辨率/死区估算）。实际 RCS 喷流有上升/衰减、最小脉冲宽度、频率限制与安装误差，需台架测力并验证。'
    ] };
}

export function thrustOffsetTrim({ thrustN, lateralOffsetM, tvcMomentArmM, inertiaKgM2, maxGimbalAngleDeg }) {
  const F = num(thrustN, 'thrustN', { positive: true }), e = num(lateralOffsetM, 'lateralOffsetM', { nonnegative: true });
  const L = num(tvcMomentArmM, 'tvcMomentArmM', { positive: true }); const M = F * e;
  let I = null, alpha = null; if (inertiaKgM2 !== undefined && inertiaKgM2 !== null) { I = num(inertiaKgM2, 'inertiaKgM2', { positive: true }); alpha = M / I; }
  let maxDeg = null; if (maxGimbalAngleDeg !== undefined && maxGimbalAngleDeg !== null) maxDeg = num(maxGimbalAngleDeg, 'maxGimbalAngleDeg', { positive: true, max: 89 });
  const ratio = e / L; const warnings = []; let trimDeg = null, within = null;
  if (ratio <= 1) { trimDeg = Math.asin(ratio) * 180 / pi; if (maxDeg !== null) within = trimDeg <= maxDeg; }
  else warnings.push('横向偏移产生的干扰力矩超过 TVC 以该力臂可提供的最大力矩（e/L>1），TVC 无法配平；需降低偏心/更换力臂或增加其他控制力矩。');
  if (trimDeg !== null && maxDeg !== null && trimDeg > maxDeg) warnings.push('所需配平偏角超过可用最大偏角，不能用 TVC 单独配平。');
  return { disturbanceTorqueNm: r(M), lateralOffsetM: r(e), normalizedOffsetRatio: r(ratio), requiredGimbalAngleDeg: trimDeg === null ? null : r(trimDeg), withinMaxGimbalAngle: within, tvcMomentArmM: r(L), angularAccelerationFromOffsetRadS2: alpha === null ? null : r(alpha), warnings,
    assumptions: [
      '推力线平行于箭体纵轴但与质心横向偏心 e，产生常值干扰力矩 M=F·e；TVC 在力臂 L 处产生侧向力 F sinδ，使配平角 δ=asin(M/(F·L))=asin(e/L)（小角时为 e/L）。',
      '准静态配平、单轴小角、刚体、力臂与推力在偏转时不变化；未含气动/晃振/摆动、喷口偏斜、多轴耦合、结构柔性与摩擦。e 取垂直于推力线的实际偏心；若 e≥L 或 requiredGimbalAngleDeg>maxGimbalAngleDeg 时必须视为控制权限不足。'
    ] };
}

export function tvcRateAuthority({ thrustN, momentArmM, inertiaKgM2, maxDeflectionDeg, maxSlewRateDegPerS }) {
  const F = num(thrustN, 'thrustN', { positive: true }), L = num(momentArmM, 'momentArmM', { positive: true }), I = num(inertiaKgM2, 'inertiaKgM2', { positive: true });
  const D = num(maxDeflectionDeg, 'maxDeflectionDeg', { positive: true, max: 80 }), rdeg = num(maxSlewRateDegPerS, 'maxSlewRateDegPerS', { positive: true });
  const dr = D * pi / 180, rr = rdeg * pi / 180, Fs = F * Math.sin(dr), M = Fs * L, a = M / I;
  const loss = F * (1 - Math.cos(dr));
  return { maxLateralForceN: r(Fs), maxControlMomentNm: r(M), maxAngularAccelerationRadS2: r(a), timeToMaxDeflectionS: r(D / rdeg), maxAngularJerkRadS3: r(F * L * Math.cos(dr) * rr / I), thrustAxialLossN: r(loss), thrustCosineLossPercent: r(loss / F * 100), maxSlewRateDegPerS: r(rdeg),
    assumptions: [
      '绕单个摆动轴、力臂 L 与惯量 I 为常值；TVC 最大侧向力 F sinδ_max，最大力矩 F L sinδ_max，最大角加速度 F L sinδ_max/I；从零偏到 δ_max 的线性斜坡时间 δ_max/δdot_max。',
      '角 jerk=F L cosδ·δdot/I 仅在最大偏角处取值（随 δ 变化）；未含连杆非线性、作动器压力/温度降额、反向间隙、弹塑性弯曲、安装角限制与多个作动器同步误差。必须保留作动器实际可达幅值/速率和结构载荷限制，不能只按本式宣称控制权限足够。'
    ] };
}

export function modeSeparation({ controlCrossoverHz, firstBendingModeHz, actuatorBandwidthHz }) {
  const fc = num(controlCrossoverHz, 'controlCrossoverHz', { positive: true }), fb = num(firstBendingModeHz, 'firstBendingModeHz', { positive: true });
  let fa = null, ar = null, az = null;
  if (actuatorBandwidthHz !== undefined && actuatorBandwidthHz !== null) { fa = num(actuatorBandwidthHz, 'actuatorBandwidthHz', { positive: true }); ar = fa / fc; az = ar < 2 ? 'tight' : (ar < 4 ? 'marginal' : 'more-separated'); }
  const sr = fb / fc, sz = sr < 2 ? 'tight' : (sr < 4 ? 'marginal' : 'more-separated'), warnings = [];
  if (sz === 'tight') warnings.push('结构频率与控制穿越频率接近（<2×）；需要模态参与因子/传感器-作动器传递函数与试验支撑的稳定裕度复核，不能只看频率比。');
  if (sz === 'marginal') warnings.push('结构频率/控制穿越为 2–4×：属于需用陷波滤波、增益稳定或降低带宽中的一种进行详细复核的区间。');
  if (az === 'tight') warnings.push('执行器带宽/控制穿越 <2×：作动器相位与速率会大幅吃掉裕度，请用含执行器模型的开环频响复核。');
  return { controlCrossoverHz: r(fc), firstBendingModeHz: r(fb), structuralFrequencyRatio: r(sr), structuralZone: sz, actuatorBandwidthHz: fa === null ? null : r(fa), actuatorFrequencyRatio: ar === null ? null : r(ar), actuatorZone: az, warnings,
    assumptions: [
      '分离比只是工程筛查：structuralFrequencyRatio=一弯模态频率/控制穿越频率，actuatorFrequencyRatio=执行器小信号带宽/控制穿越频率；2×/4× 分档是常见初步经验起点，不是适航/航天标准，也不是闭环稳定判据。',
      '真正稳定取决于模态在陀螺/敏感器与作动器处的参与因子、阻尼、增益与相位，陷波器的频率不确定性和高频未建模模态。必须用含执行器/滤波器/延迟/多轴耦合的开环频响与模态试验复核；窄带宽执行器还要校核大信号速率与饱和。'
    ] };
}

export function saturationEquivalentGain({ inputAmplitudeRatio }) {
  const A = num(inputAmplitudeRatio, 'inputAmplitudeRatio', { positive: true });
  if (A <= 1) return { inputAmplitudeRatio: r(A), inSaturation: false, equivalentGainN: 1, gainReductionDb: 0, fundamentalToInputRatio: 1, assumptions: ['单位斜率对称饱和在输入幅度 A≤1（未削顶）时描述函数 N(A)=1；该式只针对正弦基波与无记忆非线性。'] };
  const N = (2 / pi) * (Math.asin(1 / A) + Math.sqrt(1 - 1 / (A * A)) / A);
  return { inputAmplitudeRatio: r(A), inSaturation: true, equivalentGainN: r(N), gainReductionDb: r(20 * Math.log10(N)), fundamentalToInputRatio: r((4 / pi) / A), assumptions: ['单位斜率、对称、无记忆硬饱和；输入 A sin(ωt)，A>1 时 N(A)=(2/π)[asin(1/A)+(1/A)√(1−1/A²)]，基波幅值相对输入=4/(πA)。', '仅用于近似判断等效增益下降/可能极限环的相位条件；高次谐波、迟滞、死区、速率限幅、采样和结构模态未建模。极限环预测需另查相位条件并对真实非线性时域仿真确认。'] };
}

export function samplePeriodBudget({ crossoverFrequencyHz, allowablePhaseLagDeg = 10, extraDelaySamples = 1, samplePeriodS }) {
  const f = num(crossoverFrequencyHz, 'crossoverFrequencyHz', { positive: true }), budget = num(allowablePhaseLagDeg, 'allowablePhaseLagDeg', { positive: true, max: 90 });
  const d = num(extraDelaySamples, 'extraDelaySamples', { nonnegative: true, max: 20 });
  const coeff = 0.5 + d, Tmax = budget / (360 * f * coeff); let T = null, total = null, within = null, remain = null;
  if (samplePeriodS !== undefined && samplePeriodS !== null) { T = num(samplePeriodS, 'samplePeriodS', { positive: true }); total = 360 * f * coeff * T; remain = budget - total; within = total <= budget; }
  return { crossoverFrequencyHz: r(f), allowablePhaseLagDeg: r(budget), extraDelaySamples: d, maxSamplePeriodS: r(Tmax), maxSampleRateHz: r(1 / Tmax), phasePerPeriodDeg: r(360 * f * coeff), samplePeriodS: T === null ? null : r(T), phaseLagAtChosenPeriodDeg: total === null ? null : r(total), remainingPhaseBudgetDeg: remain === null ? null : r(remain), withinBudget: within,
    assumptions: [
      '小相位预算近似：ZOH 等效延迟 T/2、额外计算与传输延迟 d·T，总相位滞后≈360°·f_c·(0.5+d)·T；由此 T_max=允许相位滞后/[360 f_c(0.5+d)]。d 是等效采样周期数，不只是算法计算时间；须按实际任务时序估计。',
      '此式只给出穿越频率处的粗上限，未含抗混叠/重建滤波、抖动、多速率、零阶保持幅值衰减、执行器离散动态和非线性；若预算>30°或穿越上有显著共振/延迟必须直接用离散频响或闭环时域仿真复核。'
    ] };
}

export function attitudeErrorBudgetRss({ contributions }) {
  if (!Array.isArray(contributions) || contributions.length < 1 || contributions.length > 30) throw new Error('contributions 必须是 1–30 项的数组');
  const arr = contributions.map((c, i) => { if (!c || typeof c !== 'object') throw new Error('contributions[' + i + '] 必须为对象'); const name = String(c.name || '').trim(); if (!name) throw new Error('contributions[' + i + '].name 不能为空'); return { name, s: num(c.oneSigmaDeg, 'contributions[' + i + '].oneSigmaDeg', { nonnegative: true }) }; });
  const sumSq = arr.reduce((a, x) => a + x.s * x.s, 0), rss = Math.sqrt(sumSq), worst = arr.reduce((a, x) => a + x.s, 0);
  const items = arr.map(x => ({ name: x.name, oneSigmaDeg: r(x.s), varianceSharePercent: sumSq > 0 ? r(x.s * x.s / sumSq * 100) : 0 }));
  let dom = arr[0]; for (const x of arr) if (x.s > dom.s) dom = x;
  return { rssOneSigmaDeg: r(rss), worstCaseSumDeg: r(worst), dominantContributor: dom.s > 0 ? dom.name : null, dominantSharePercent: sumSq > 0 ? r(dom.s * dom.s / sumSq * 100) : 0, contributions: items,
    assumptions: ['假设各项为相互独立、零均值、1σ 姿态角误差（单位 deg），RSS=sqrt(Σσ_i²)、最坏代数和=Σσ_i；方差份额=σ_i²/Σσ²。', '相关误差（同一传感器偏置、同一坐标系、温漂）不能直接 RSS；若已知相关需用协方差矩阵/分组计算。乘性误差和角度非线性大时请用蒙特卡洛或完整协方差传播。RSS 是统计预算，不是误差上限，也不是最坏情况保证。'] };
}

export function leadCompensator({ requiredPhaseBoostDeg, centerFrequencyHz, dcGain = 1 }) {
  const phi = num(requiredPhaseBoostDeg, 'requiredPhaseBoostDeg', { positive: true, max: 75 }), fc = num(centerFrequencyHz, 'centerFrequencyHz', { positive: true }), K = num(dcGain, 'dcGain', { positive: true });
  const s = Math.sin(phi * pi / 180), alpha = (1 + s) / (1 - s), wm = 2 * pi * fc, wz = wm / Math.sqrt(alpha), wp = wm * Math.sqrt(alpha);
  return { alpha: r(alpha), zeroFrequencyHz: r(wz / (2 * pi)), poleFrequencyHz: r(wp / (2 * pi)), zeroTimeConstantS: r(1 / wz), poleTimeConstantS: r(1 / wp), centerFrequencyHz: r(fc), dcGain: r(K), gainAtCenterLinear: r(K * Math.sqrt(alpha)), gainAtCenterDb: r(20 * Math.log10(K * Math.sqrt(alpha))), highFrequencyGainLinear: r(K * alpha), highFrequencyGainDb: r(20 * Math.log10(K * alpha)), phaseBoostDeg: r(phi),
    assumptions: ['超前网络 C(s)=K_dc·(s/ω_z+1)/(s/ω_p+1)，α=ω_p/ω_z=(1+sinφ)/(1−sinφ)，ω_z=ω_m/√α，ω_p=ω_m√α，最大相位 φ 在 ω_m=2πf_center；α≤(1+sin75°)/(1−sin75°)≈57.7。', '最大相位点为新零/极点的几何中心，但加入网络后实际增益穿越频率会移动（这里 ω_m 是你希望放最大相位的目标频率，不保证等于新穿越）。未含延迟、采样、执行器/结构的高频动态；K_dc 仅整体缩放、不会改变相对相位形状。需要将网络代入完整开环频响（可用 fcx_loop_margins）迭代。'] };
}
