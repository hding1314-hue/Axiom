// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom rocket-attitude-control: TVC 力矩/摆角/作动、RCS、四元数/欧拉角、风扰、角加速与惯量。
const r = (x) => Number(Number(x).toPrecision(10));
const pi = Math.PI, g0 = 9.80665;
function num(v, name, { positive = false, nonnegative = false, min = -Infinity, max = Infinity } = {}) {
  const x = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(x)) throw new Error(name + ' 必须是有限数值');
  if (positive && x <= 0) throw new Error(name + ' 必须大于 0');
  if (nonnegative && x < 0) throw new Error(name + ' 不能小于 0');
  if (x < min || x > max) throw new Error(name + ' 超出允许范围 [' + min + ', ' + max + ']');
  return x;
}
function posInt(v, name) { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new Error(name + ' 必须是整数且 ≥1'); return n; }
export function tvcControlMoment({ thrustN, gimbalDeflectionDeg, gimbalPivotToCgM }) {
  const T = num(thrustN, 'thrustN', { positive: true }), d = num(gimbalDeflectionDeg, 'gimbalDeflectionDeg', { min: -80, max: 80 }), L = num(gimbalPivotToCgM, 'gimbalPivotToCgM', { positive: true });
  const a = d * pi / 180, Fs = T * Math.sin(a), Fa = T * Math.cos(a);
  return { sideForceN: r(Fs), axialForceN: r(Fa), resultantThrustN: r(T), controlMomentNm: r(Fs * L), gimbalDeflectionDeg: r(d), effectiveMomentArmM: r(L),
    assumptions: ['TVC 小/中等摆角几何：推力线绕万向节枢轴偏转 δ，侧向力 F=T sinδ，对质心控制力矩 M=T sinδ·L，L 为万向节枢轴到质心的轴向距离；轴向分力 T cosδ 过轴心不产生俯仰力矩。', '假定刚体、无安装偏斜、摆心在推力作用线、L 不随摆角变化；未含关节摩擦、推力脉动、质心移动、气动/结构耦合与伺服动态。'] };
}
export function tvcRequiredDeflection({ requiredControlMomentNm, thrustN, gimbalPivotToCgM, maxGimbalDeflectionDeg = 15 }) {
  const M = num(requiredControlMomentNm, 'requiredControlMomentNm'), T = num(thrustN, 'thrustN', { positive: true }), L = num(gimbalPivotToCgM, 'gimbalPivotToCgM', { positive: true }), maxD = num(maxGimbalDeflectionDeg, 'maxGimbalDeflectionDeg', { positive: true, max: 80 });
  const Mmax = T * L, ratio = M / Mmax, attainable = Math.abs(ratio) <= 1;
  const deg = attainable ? Math.asin(ratio) * 180 / pi : null;
  return { requiredDeflectionDeg: deg === null ? null : r(deg), withinGimbalLimit: deg !== null && Math.abs(deg) <= maxD, attainable, maximumMomentNm: r(Mmax), momentUtilizationFraction: r(ratio), maxGimbalDeflectionDeg: r(maxD), assumptions: ['由 M=T sinδ·L 反解 δ=asin(M/(TL))；|M|>TL 时 hardware 可达的几何上限被超过（requiredDeflectionDeg=null, attainable=false），不应把 null 当 0。', '检查 maxGimbalDeflectionDeg 是几何可解后的附加硬件限位判断；实际所需摆角还需考虑控制分配、执行器滞后、气动扰动与稳定裕度，不能只按所需力矩开环定角度。'] };
}
export function tvcActuatorForce({ requiredGimbalTorqueNm, actuatorMomentArmM, mechanicalEfficiency = 0.9, maxActuatorForceN }) {
  const M = num(requiredGimbalTorqueNm, 'requiredGimbalTorqueNm', { nonnegative: true }), arm = num(actuatorMomentArmM, 'actuatorMomentArmM', { positive: true }), eta = num(mechanicalEfficiency, 'mechanicalEfficiency', { positive: true, max: 1 });
  let lim = null; if (maxActuatorForceN !== undefined && maxActuatorForceN !== null) lim = num(maxActuatorForceN, 'maxActuatorForceN', { positive: true });
  const need = M / (arm * eta);
  return { requiredActuatorForceN: r(need), requiredGimbalTorqueNm: r(M), actuatorMomentArmM: r(arm), mechanicalEfficiency: r(eta), maxActuatorForceN: lim, forceMarginRatio: lim === null ? null : r(lim / need), passes: lim === null ? null : lim >= need,
    assumptions: ['作动器推力垂直于力臂的理想几何：F=M/(r_act·η)，η 为连杆/关节机械效率（0<η≤1），所需推力未含加速与摩擦。', '未含作动器速度/行程非线性、安装角变化、背隙、刚度/谐振、热降额与失效卡阻；应做运动学行程和力限幅校核并台架验证。'] };
}
export function rcsMoment({ forcePerJetN, activeJetCount, momentArmM }) {
  const F = num(forcePerJetN, 'forcePerJetN', { nonnegative: true }), n = posInt(activeJetCount, 'activeJetCount'), arm = num(momentArmM, 'momentArmM', { positive: true });
  return { totalRcsThrustN: r(F * n), controlMomentNm: r(F * n * arm), activeJetCount: n, momentArmM: r(arm), assumptions: ['所有被计数的喷嘴方向一致、力垂直于同一力臂且全开：总推力=n·F_jet，M=n·F_jet·arm。若成对反推或部分开启，应只计净等效推力与净力臂。', '未含喷流干扰、推力爬升/尾迹、姿态耦合、压力衰减、质心移动与机械安装偏差；不适用于多轴分配（每轴需单独计算）。'] };
}
export function rcsPropellantBudget({ forcePerJetN, jetCount, momentArmM, dutyCycle, durationS, specificImpulseS, propellantReservePercent = 20 }) {
  const F = num(forcePerJetN, 'forcePerJetN', { nonnegative: true }), n = posInt(jetCount, 'jetCount'), arm = num(momentArmM, 'momentArmM', { positive: true }), duty = num(dutyCycle, 'dutyCycle', { min: 0, max: 1 });
  const t = num(durationS, 'durationS', { nonnegative: true }), isp = num(specificImpulseS, 'specificImpulseS', { positive: true }), res = num(propellantReservePercent, 'propellantReservePercent', { nonnegative: true, max: 500 });
  const totalF = F * n, impulse = totalF * duty * t, used = impulse / (isp * g0), withRes = used * (1 + res / 100);
  return { totalRcsThrustN: r(totalF), averageRcsForceN: r(totalF * duty), averageControlMomentNm: r(totalF * duty * arm), totalImpulseNs: r(impulse), propellantUsedKg: r(used), propellantWithReserveKg: r(withRes), averageMassFlowKgS: t > 0 ? r(used / t) : null,
    assumptions: ['同一组喷嘴全部同向开启，总推力 n·F_jet，占空比 dutyCycle 为时间平均开启比例；总冲量 J=nF·duty·t，推进剂 m=J/(Isp·g0) 加 reserve%。Isp 默认不设，必须由你填实际推进剂/喷管数据。', '占空比平均会隐藏脉冲细节；未含脉冲最小冲量、阀门死区、贮箱增压/温度变化、推力随压力衰减和姿控耦合；小贮箱必须做热力学与混合比余量校核。'] };
}
export function quatToEuler({ qw, qx, qy, qz }) {
  const w0 = num(qw, 'qw'), x0 = num(qx, 'qx'), y0 = num(qy, 'qy'), z0 = num(qz, 'qz'); const norm = Math.hypot(w0, x0, y0, z0); if (norm < 1e-15) throw new Error('四元数范数不能为 0');
  const w = w0 / norm, x = x0 / norm, y = y0 / norm, z = z0 / norm;
  const sinp = Math.max(-1, Math.min(1, 2 * (w * y - z * x))), pitch = Math.asin(sinp);
  const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)), yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
  return { rollRad: r(roll), pitchRad: r(pitch), yawRad: r(yaw), rollDeg: r(roll * 180 / pi), pitchDeg: r(pitch * 180 / pi), yawDeg: r(yaw * 180 / pi), normalizedQuaternion: { qw: r(w), qx: r(x), qy: r(y), qz: r(z) }, gimbalLockNear: Math.abs(sinp) > 0.999999,
    assumptions: ['Hamilton 单位四元数（标量在前 w,x,y,z），主动旋转体→世界；欧拉角采用 ZYX 内旋（先 yaw 绕 z、再 pitch 绕新 y、再 roll 绕新 x）。', '非单位四元数会先归一化；pitch=±90° 附近万向节锁，roll/yaw 不唯一（已标记 gimbalLockNear）。角度在主值区间；不能把大姿态错误当作线性小角度。'] };
}
export function eulerToQuat({ rollDeg, pitchDeg, yawDeg }) {
  const rr = num(rollDeg, 'rollDeg') * pi / 360, pp = num(pitchDeg, 'pitchDeg') * pi / 360, yy = num(yawDeg, 'yawDeg') * pi / 360;
  const cr = Math.cos(rr), sr = Math.sin(rr), cp = Math.cos(pp), sp = Math.sin(pp), cy = Math.cos(yy), sy = Math.sin(yy);
  const w = cr * cp * cy + sr * sp * sy, x = sr * cp * cy - cr * sp * sy, y = cr * sp * cy + sr * cp * sy, z = cr * cp * sy - sr * sp * cy;
  return { qw: r(w), qx: r(x), qy: r(y), qz: r(z), quaternionNorm: r(Math.hypot(w, x, y, z)), assumptions: ['角度输入为度，ZYX 内旋：q=q_z(yaw)·q_y(pitch)·q_x(roll)（Hamilton，标量在前）。与 att_quat_to_euler 的约定互为逆映射（除 ±q 同旋转及万向节锁奇点）。', '输入角度不在小角度假设内；q 与 −q 表示同一旋转，插值时需选择同半球并归一化。'] };
}
export function windDisturbanceMoment({ dynamicPressurePa, referenceAreaM2, lateralForceCoefficient, momentArmM }) {
  const q = num(dynamicPressurePa, 'dynamicPressurePa', { positive: true }), S = num(referenceAreaM2, 'referenceAreaM2', { positive: true }), C = num(lateralForceCoefficient, 'lateralForceCoefficient'), arm = num(momentArmM, 'momentArmM', { positive: true });
  return { lateralForceN: r(q * S * C), windDisturbanceMomentNm: r(q * S * C * arm), dynamicPressurePa: r(q), lateralForceCoefficient: r(C), momentArmM: r(arm), assumptions: ['阵风风扰简化为恒动压 q、参考面积 S、横向力系数 C 的侧力作用在力臂 arm 处：F_lat=q·S·C，M=F_lat·arm（带符号）。', 'C 需结合攻角/侧滑角、马赫数和构型得到；未含风切变、湍流功率谱、气动导数变化、弹体升力分布与结构弹性；不能作为真实风载保证。'] };
}
export function attitudeAngularAccel({ appliedMomentNm, inertiaKgM2, durationS, initialAngularRateDegS = 0 }) {
  const M = num(appliedMomentNm, 'appliedMomentNm'), J = num(inertiaKgM2, 'inertiaKgM2', { positive: true }), t = num(durationS, 'durationS', { nonnegative: true }), w0 = num(initialAngularRateDegS, 'initialAngularRateDegS') * pi / 180;
  const alpha = M / J, w = w0 + alpha * t, th = w0 * t + 0.5 * alpha * t * t;
  return { angularAccelerationRadS2: r(alpha), angularAccelerationDegS2: r(alpha * 180 / pi), finalAngularRateRadS: r(w), finalAngularRateDegS: r(w * 180 / pi), angleTurnedRad: r(th), angleTurnedDeg: r(th * 180 / pi),
    assumptions: ['单一主轴上固定转动惯量 J、净力矩 M 恒定：α=M/J，ω=ω0+αt，θ=ω0t+½αt²；appliedMomentNm 为净控制力矩（扰动力矩应单独扣除）。', '忽略姿态相关的惯量耦合、陀螺项、推力方向旋转导致的时变、气动阻尼/恢复力矩和结构柔性；大角度不能用平面线性的 θ 直接累加，须做完整六自由度仿真。'] };
}
export function controlAuthorityMargin({ availableControlMomentNm, disturbanceMomentNm, requiredMarginFactor = 2 }) {
  const A = num(availableControlMomentNm, 'availableControlMomentNm', { positive: true }), D = num(disturbanceMomentNm, 'disturbanceMomentNm', { positive: true }), k = num(requiredMarginFactor, 'requiredMarginFactor', { positive: true });
  const ratio = A / D, req = D * k;
  return { authorityToDisturbanceRatio: r(ratio), requiredControlMomentNm: r(req), extraAuthorityNm: r(A - req), meetsRequiredMargin: A >= req,
    assumptions: ['稳态控制权限估算：控制力矩上限 A / 扰动 D = 权限比；要求 A≥k·D（k=requiredMarginFactor，默认2）。', '只是准静态必要检查；实际稳定性还需相位裕度、延迟、执行器速率、饱和与气动稳定性，A/D>1 不代表一定可控或稳定。'] };
}
export function cylinderInertia({ massKg, radiusM, lengthM }) {
  const m = num(massKg, 'massKg', { positive: true }), R = num(radiusM, 'radiusM', { positive: true }), L = num(lengthM, 'lengthM', { positive: true });
  const Iz = 0.5 * m * R * R, It = m * (3 * R * R + L * L) / 12;
  return { axialInertiaKgM2: r(Iz), transverseInertiaKgM2: r(It), principalAxesNote: '均匀实心圆柱：绕对称轴 Iz=½mR²，绕过质心的横向主轴 Ix=Iy=m(3R²+L²)/12。', assumptions: ['均质实心圆柱体、绕质心主轴：长轴方向 Iz=½mR²；横向 Ix=Iy=m(3R²+L²)/12。', '真实飞行器内部质量分布不均，需分段/称重/摆锤或 CAD 惯量；此值只能作为初始量级估算，不能替代质量特性测量。'] };
}
export function quatRotateVector({ qw, qx, qy, qz, vectorX, vectorY, vectorZ }) {
  const w0 = num(qw, 'qw'), x0 = num(qx, 'qx'), y0 = num(qy, 'qy'), z0 = num(qz, 'qz'); const vx = num(vectorX, 'vectorX'), vy = num(vectorY, 'vectorY'), vz = num(vectorZ, 'vectorZ'); const norm = Math.hypot(w0, x0, y0, z0); if (norm < 1e-15) throw new Error('四元数范数不能为 0');
  const w = w0 / norm, x = x0 / norm, y = y0 / norm, z = z0 / norm;
  const rx = (1 - 2 * (y * y + z * z)) * vx + 2 * (x * y - w * z) * vy + 2 * (x * z + w * y) * vz;
  const ry = 2 * (x * y + w * z) * vx + (1 - 2 * (x * x + z * z)) * vy + 2 * (y * z - w * x) * vz;
  const rz = 2 * (x * z - w * y) * vx + 2 * (y * z + w * x) * vy + (1 - 2 * (x * x + y * y)) * vz;
  return { rotatedX: r(rx), rotatedY: r(ry), rotatedZ: r(rz), inputNorm: r(Math.hypot(vx, vy, vz)), outputNorm: r(Math.hypot(rx, ry, rz)),
    assumptions: ['Hamilton 单位四元数（w,x,y,z；先归一化）主动旋转向量 v：v′=q v q*，使用标准旋转矩阵。适合将机体系推力/矢量旋转至惯性系。', '纯几何旋转，不含平移、时间、角速度积分或数值归一化漂移；长时间姿态传播需重归一化/双精度，且注意主动/被动与四元数顺序约定。'] };
}
