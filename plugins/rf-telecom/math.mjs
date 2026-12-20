// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom rf-telecom: 功率/天线/自由空间链路/菲涅耳区/多普勒/噪声/灵敏度与 VSWR。
const r = (x) => Number(Number(x).toPrecision(10));
const C0 = 299792458, K_B = 1.380649e-23, T0 = 290;
function num(v, name, { positive = false, nonnegative = false, min = -Infinity, max = Infinity } = {}) {
  const x = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(x)) throw new Error(name + ' 必须是有限数值');
  if (positive && x <= 0) throw new Error(name + ' 必须大于 0');
  if (nonnegative && x < 0) throw new Error(name + ' 不能小于 0');
  if (x < min || x > max) throw new Error(name + ' 超出允许范围 [' + min + ', ' + max + ']');
  return x;
}
function fsplDbOf(distanceKm, frequencyMHz) { const d = distanceKm * 1000, f = frequencyMHz * 1e6; return 20 * Math.log10(4 * Math.PI * d * f / C0); }
export function dbmToWatts({ powerDbm, impedanceOhm = 50 }) {
  const p = num(powerDbm, 'powerDbm'), z = num(impedanceOhm, 'impedanceOhm', { positive: true }), w = 10 ** (p / 10) / 1000;
  return { watts: r(w), milliwatts: r(w * 1000), rmsVoltageVolts: r(Math.sqrt(z * w)), rmsVoltageMillivolts: r(Math.sqrt(z * w) * 1000), impedanceOhm: r(z),
    assumptions: ['P[mW]=10^(P[dBm]/10)，P[W]=P[mW]/1000；R=50Ω 时正弦有效值 Vrms=√(R·P)。dBm 以 1mW 为参考。', '仅功率与电压换算，不代表设备能承受该功率；请勿超出发射/接收前端额定值。'] };
}
export function wattsToDbm({ powerWatts }) {
  const w = num(powerWatts, 'powerWatts', { positive: true });
  return { powerDbm: r(10 * Math.log10(w * 1000)), powerMilliwatts: r(w * 1000), powerWatts: r(w), assumptions: ['P[dBm]=10log10(P[W]/1mW)=10log10(P[W]×1000)。', '输入功率必须 >0 W；0W 对应 −∞ dBm，不能用于链路预算。'] };
}
export function freeSpacePathLoss({ distanceKm, frequencyMHz }) {
  const d = num(distanceKm, 'distanceKm', { positive: true }), f = num(frequencyMHz, 'frequencyMHz', { positive: true }), lambda = C0 / (f * 1e6), db = 20 * Math.log10(4 * Math.PI * d * 1000 * f * 1e6 / C0);
  return { pathLossDb: r(db), wavelengthM: r(lambda), frequencyMHz: r(f), distanceKm: r(d), assumptions: ['自由空间、远场、各向同性天线、无遮挡/反射/大气衰减：FSPL=(4πd/λ)²=(4πdf/c)²；常用 dB 式 32.45+20log10(d_km)+20log10(f_MHz)。', '实际链路需叠加天线增益、馈线损耗、大气/雨衰、极化与多径；近地或遮挡链路不适用视距自由空间单一模型。'] };
}
export function friisReceivedPower({ txPowerDbm, txAntennaGainDbi = 0, rxAntennaGainDbi = 0, distanceKm, frequencyMHz, otherLossesDb = 0, receiverSensitivityDbm }) {
  const p = num(txPowerDbm, 'txPowerDbm'), gt = num(txAntennaGainDbi, 'txAntennaGainDbi'), gr = num(rxAntennaGainDbi, 'rxAntennaGainDbi'), d = num(distanceKm, 'distanceKm', { positive: true }), f = num(frequencyMHz, 'frequencyMHz', { positive: true }), lo = num(otherLossesDb, 'otherLossesDb', { nonnegative: true });
  let sens = null; if (receiverSensitivityDbm !== undefined && receiverSensitivityDbm !== null) sens = num(receiverSensitivityDbm, 'receiverSensitivityDbm');
  const fspl = fsplDbOf(d, f), rx = p + gt + gr - fspl - lo, margin = sens === null ? null : rx - sens;
  return { eirpDbm: r(p + gt), pathLossDb: r(fspl), receivedPowerDbm: r(rx), receivedPowerWatts: r(10 ** (rx / 10) / 1000), receiverSensitivityDbm: sens, linkMarginDb: margin === null ? null : r(margin), linkClosed: margin === null ? null : margin >= 0,
    assumptions: ['Friis 自由空间：Pr[dBm]=Pt+Gt+Gr−FSPL−其他损耗；链路余量=Pr−接收灵敏度。默认全向 0 dBi；otherLossesDb 汇总馈线/极化/大气等。', '仅理想视距点对点。实际需连接预算、衰落/雨衰/多径余量、干扰与天线指向误差；接收灵敏度需按目标误码率/带宽/调制查数据手册。'] };
}
export function parabolicAntenna({ diameterM, frequencyMHz, efficiency = 0.55 }) {
  const D = num(diameterM, 'diameterM', { positive: true }), f = num(frequencyMHz, 'frequencyMHz', { positive: true }), eta = num(efficiency, 'efficiency', { positive: true, max: 1 });
  const lambda = C0 / (f * 1e6), area = Math.PI * D * D / 4, ae = eta * area, gainLin = 4 * Math.PI * ae / (lambda * lambda), gdb = 10 * Math.log10(gainLin), beam = 70 * lambda / D;
  return { wavelengthM: r(lambda), physicalApertureAreaM2: r(area), effectiveApertureAreaM2: r(ae), antennaGainDbi: r(gdb), antennaGainLinear: r(gainLin), halfPowerBeamwidthDeg: r(beam),
    assumptions: ['理想抛物面、均匀口径近似：Ae=ηπD²/4，G=4πAe/λ²=η(πD/λ)²；3dB 波束宽度估算 θ3dB≈70λ/D (deg)。', '效率 η 默认 0.55 为常用估值，实际含溢流/遮挡/表面误差/交叉极化损失；旁瓣、极化、指向误差与近场不包含在估算内。'] };
}
export function wavelengthAntenna({ frequencyMHz }) {
  const f = num(frequencyMHz, 'frequencyMHz', { positive: true }), lambda = C0 / (f * 1e6);
  return { wavelengthM: r(lambda), quarterWaveMonopoleLengthM: r(lambda / 4), halfWaveDipoleLengthM: r(lambda / 2), fullWaveLoopPerimeterM: r(lambda), fiveEighthWaveWhipLengthM: r(lambda * 5 / 8),
    assumptions: ['理想自由空间波长 λ=c/f；半波偶极子总长约 λ/2、四分之一波长单极子约 λ/4（理想细导线，需镜像地平面），5/8λ 鞭状为常用近似。实际需缩短系数、线径、地网与环境修正。', '天线尺寸估算不保证增益/带宽/驻波满足要求；必须用仿真/矢量网络分析仪调谐，不可直接按长度下料作为成品天线。'] };
}
export function fresnelZone({ distanceKm, frequencyMHz, pointFraction = 0.5 }) {
  const d = num(distanceKm, 'distanceKm', { positive: true }) * 1000, f = num(frequencyMHz, 'frequencyMHz', { positive: true }), x = num(pointFraction, 'pointFraction', { positive: true, max: 1 });
  if (x >= 1) throw new Error('pointFraction 必须小于 1（0 到 1 之间）');
  const lambda = C0 / (f * 1e6), d1 = d * x, d2 = d - d1, radius = Math.sqrt(lambda * d1 * d2 / (d1 + d2)), mid = Math.sqrt(lambda * d / 4);
  return { firstFresnelRadiusM: r(radius), recommendedClearanceM: r(0.6 * radius), midpointFirstFresnelRadiusM: r(mid), distanceFromTxKm: r(d1 / 1000), wavelengthM: r(lambda), assumptions: ['光滑球面/平面近似第一菲涅耳区：r1=√(λd1d2/(d1+d2))，d1为路径上考察点至发射端距离；通常建议障碍物净空至少 0.6×r1（60% 净空）。', '不考虑地球曲率/地形/植被/多径；长距离需用带地球曲率的剖面/射线追踪或现场链路测试。'] };
}
export function radioHorizon({ txHeightM, rxHeightM, effectiveEarthRadiusFactor = 4 / 3, earthRadiusM = 6371000 }) {
  const h1 = num(txHeightM, 'txHeightM', { nonnegative: true }), h2 = num(rxHeightM, 'rxHeightM', { nonnegative: true }), k = num(effectiveEarthRadiusFactor, 'effectiveEarthRadiusFactor', { positive: true, max: 20 }), Re = num(earthRadiusM, 'earthRadiusM', { positive: true });
  const d1 = Math.sqrt(2 * k * Re * Math.max(h1, 0)) / 1000, d2 = Math.sqrt(2 * k * Re * Math.max(h2, 0)) / 1000;
  return { txHorizonKm: r(d1), rxHorizonKm: r(d2), totalRadioHorizonKm: r(d1 + d2), totalRadioHorizonM: r((d1 + d2) * 1000), effectiveEarthRadiusFactor: r(k), assumptions: ['光滑地球、接收/发射天线高度为距地高度，几何无线电视距 d≈√(2kR h1)+√(2kR h2)；默认 k=4/3 标准折射、R=6371km，h 单位 m。', '这是几何视线极限，不保证有可用信号；实际覆盖受功率、频率、雨衰、地形、障碍、大气波导、绕射与地形粗糙度影响，还需链路预算和现场测试。'] };
}
export function dopplerShift({ frequencyMHz, relativeVelocityMps, angleDeg = 0 }) {
  const f = num(frequencyMHz, 'frequencyMHz', { positive: true }), v = num(relativeVelocityMps, 'relativeVelocityMps'), ang = num(angleDeg, 'angleDeg', { min: -360, max: 360 });
  const shift = f * 1e6 * v * Math.cos(ang * Math.PI / 180) / C0;
  return { dopplerShiftHz: r(shift), observedFrequencyMHz: r(f + shift / 1e6), rangeRateMps: r(v * Math.cos(ang * Math.PI / 180)), relativeVelocityMps: r(v),
    assumptions: ['非相对论近似（v≪c）：多普勒频移 Δf=f0·v·cosθ/c，θ 为速度矢量与视距方向夹角，θ=0 且 v>0 定义为接近（接收频率升高）；相对速度 v 为标量，角度可为 0–360°。', '不含相对论、加速度、多普勒变化率与收发频标误差；对于卫星/火箭高速链路需做精确时空轨道与频率捕获带宽预算。'] };
}
export function twoStageNoiseFigure({ firstStageGainDb, firstStageNoiseFigureDb, secondStageNoiseFigureDb }) {
  const Gdb = num(firstStageGainDb, 'firstStageGainDb'), n1 = num(firstStageNoiseFigureDb, 'firstStageNoiseFigureDb', { nonnegative: true }), n2 = num(secondStageNoiseFigureDb, 'secondStageNoiseFigureDb', { nonnegative: true });
  const G = 10 ** (Gdb / 10), F1 = 10 ** (n1 / 10), F2 = 10 ** (n2 / 10), F = F1 + (F2 - 1) / G, Te = (F - 1) * T0;
  return { totalNoiseFactor: r(F), totalNoiseFigureDb: r(10 * Math.log10(F)), firstStageGainLinear: r(G), equivalentNoiseTemperatureK: r(Te), contributionOfSecondStageToNF: r(10 * Math.log10(F / F1)),
    assumptions: ['Friis 两级级联：F=F1+(F2−1)/G1，NF=10log10F，等效输入噪声温度 Te=(F−1)T0，T0=290K；G1 为第一级线性功率增益（由 dB 换算），各 NF 为频谱测量点/线性噪声系数。', '需级间匹配、各级噪声系数/增益按同一源阻抗和温度定义；混频器镜像响应、LO 噪声、相关噪声与多级系统需扩增级数。'] };
}
export function receiverSensitivity({ bandwidthHz, noiseFigureDb, requiredSnrDb, temperatureK = 290 }) {
  const B = num(bandwidthHz, 'bandwidthHz', { positive: true }), nf = num(noiseFigureDb, 'noiseFigureDb', { nonnegative: true }), snr = num(requiredSnrDb, 'requiredSnrDb'), T = num(temperatureK, 'temperatureK', { positive: true });
  const ktbDbm = 10 * Math.log10(K_B * T * B / 1e-3), floor = ktbDbm + nf, sens = floor + snr;
  return { thermalNoiseFloorDbm: r(ktbDbm), noiseFloorPlusNfDbm: r(floor), receiverSensitivityDbm: r(sens), receiverSensitivityWatts: r(10 ** (sens / 10) / 1000), assumptions: ['热噪声底 kTB（输入 50Ω 匹配、有效噪声温度 T），参考热噪声密度 −174dBm/Hz @290K；灵敏度≈−174+10log10(B)+NF+所需SNR（dB）；此处采用单边带等效噪声带宽。', '所需 SNR 取决于调制编码、目标 BER/FER 与实现损失（未含），必须按数据手册/仿真取值；未含干扰、阻塞、天线噪声温度和馈线损耗。'] };
}
export function vswrMismatch({ vswr }) {
  const s = num(vswr, 'vswr', { min: 1 }), g = Math.abs((s - 1) / (s + 1)), refl = g * g, mismatch = -10 * Math.log10(1 - refl);
  return { reflectionCoefficientMagnitude: r(g), reflectedPowerFraction: r(refl), returnLossDb: g === 0 ? null : r(-20 * Math.log10(g)), mismatchLossDb: r(mismatch), transmissionCoefficientPowerFraction: r(1 - refl), vswr: r(s),
    assumptions: ['纯电阻失配、无耗无相移的等效反射：|Γ|=(VSWR−1)/(VSWR+1)，回波损耗=−20log10|Γ|，失配损耗=−10log10(1−|Γ|²)。', '理想情形；实际天线/馈线的分布参数、线损与复数阻抗需 VNA 实测。高 VSWR 可能损坏发射机，请勿仅依赖计算；VSWR=1 时回波损耗定义为 null（无穷大）。'] };
}
export function rfLinkMargin({ txPowerDbm, txAntennaGainDbi = 0, rxAntennaGainDbi = 0, frequencyMHz, distanceKm, receiverSensitivityDbm, otherLossesDb = 0 }) {
  const p = num(txPowerDbm, 'txPowerDbm'), gt = num(txAntennaGainDbi, 'txAntennaGainDbi'), gr = num(rxAntennaGainDbi, 'rxAntennaGainDbi'), f = num(frequencyMHz, 'frequencyMHz', { positive: true }), d = num(distanceKm, 'distanceKm', { positive: true }), sens = num(receiverSensitivityDbm, 'receiverSensitivityDbm'), loss = num(otherLossesDb, 'otherLossesDb', { nonnegative: true });
  const fspl = fsplDbOf(d, f), rx = p + gt + gr - fspl - loss, margin = rx - sens;
  return { pathLossDb: r(fspl), eirpDbm: r(p + gt), receivedPowerDbm: r(rx), receiverSensitivityDbm: r(sens), linkMarginDb: r(margin), linkClosed: margin >= 0, requiredExtraMarginNote: 'linkMarginDb≥0 仅表示到达接收灵敏度阈值；工程通常还需保留额外衰落/指向/极化余量。',
    assumptions: ['自由空间单程视距：Pr=Pt+Gt+Gr−FSPL−其他损耗；linkMargin=Pr−接收灵敏度。未含雨衰、多径、干扰、极化/指向误差，也未把工程要求余量从 linkMargin 中扣除。', '天线增益按 dBi、功率按 dBm、距离 km、频率 MHz；FSPL 用 4πdf/c。请按调制/FEC 与目标 PER 获取 receiverSensitivityDbm，不能把本结果当作实际通信保证。'] };
}
