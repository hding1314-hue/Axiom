// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../plugins/physics-suite/math.mjs';
import * as F from '../plugins/fluid-mechanics/math.mjs';
import * as T from '../plugins/thermodynamics/math.mjs';
import * as A from '../plugins/aerodynamics/math.mjs';
import { startTestServer } from './helpers.mjs';

function near(actual, expected, rel = 1e-7, msg = '') {
  const eps = Math.max(Math.abs(expected) * rel, 1e-9);
  assert.ok(Math.abs(actual - expected) <= eps, (msg || 'near') + ': ' + actual + ' vs ' + expected);
}

test('物理基础：抛体、牛顿、机械能、碰撞、相对论、振动、冲量、圆周运动', () => {
  let x = P.projectile({ speedMps: 30, angleDeg: 45, initialHeightM: 2 });
  near(x.flightTimeS, 4.418600728, 1e-8); near(x.rangeM, 93.73267615, 1e-8); near(x.maxHeightM, 24.94361479, 1e-8);
  near(x.impactSpeedMps, 30.64680407, 1e-8); assert.ok(x.assumptions.length >= 1);
  assert.throws(() => P.projectile({ speedMps: 0, angleDeg: 45 }), /speedMps/);
  x = P.newtonSecond({ massKg: 2, forceN: 10 }); assert.equal(x.accelerationMps2, 5); near(x.weightAtStandardGravityN, 19.6133, 1e-6);
  x = P.mechanicalEnergy({ massKg: 2, speedMps: 3, heightM: 10 });
  near(x.kineticEnergyJ, 9); near(x.potentialEnergyJ, 196.133); near(x.totalMechanicalEnergyJ, 205.133);
  x = P.elasticCollision1D({ mass1Kg: 2, velocity1Mps: 3, mass2Kg: 1, velocity2Mps: -1 });
  near(x.velocity1FinalMps, 1 / 3); near(x.velocity2FinalMps, 13 / 3); near(x.momentumBeforeKgMps, 5); near(x.kineticEnergyBeforeJ, 9.5); near(x.kineticEnergyAfterJ, 9.5);
  x = P.relativity({ speedMps: 0.6 * P.C0, restMassKg: 1 });
  near(x.beta, 0.6); near(x.lorentzFactor, 1.25); near(x.lengthContractionFactor, 0.8); assert.ok(x.kineticEnergyJ > 0);
  assert.throws(() => P.relativity({ speedMps: P.C0 }), /光速/);
  x = P.springMassFrequency({ massKg: 2, stiffnessNPerM: 200, dampingRatio: 0.1 });
  near(x.naturalAngularFrequencyRadS, 10); near(x.naturalFrequencyHz, 10 / (2 * Math.PI)); near(x.dampedFrequencyHz, 10 * Math.sqrt(0.99) / (2 * Math.PI)); assert.equal(x.dampingState, 'underdamped');
  x = P.impulseForce({ massKg: 100, deltaVMps: 50, burnTimeSec: 5 }); assert.equal(x.impulseNs, 5000); assert.equal(x.averageForceN, 1000); assert.equal(x.averageThrustMagnitudeN, 1000);
  x = P.circularMotion({ radiusM: 0.5, rpm: 600 });
  near(x.angularSpeedRadS, 20 * Math.PI); near(x.tangentialSpeedMps, 10 * Math.PI); near(x.centripetalAccelMps2, 200 * Math.PI * Math.PI); near(x.centripetalAccelG, 200 * Math.PI * Math.PI / 9.80665);
});

test('流体力学：雷诺数、圆管阻力、文丘里、阻力、终端速度、边界层、孔口、水力功率', () => {
  let x = F.reynoldsNumber({ densityKgM3: 1000, speedMps: 2, lengthM: 0.05, dynamicViscosityPaS: 0.001 });
  assert.equal(x.reynoldsNumber, 100000); near(x.kinematicViscosityM2S, 1e-6);
  x = F.pipeDarcy({ densityKgM3: 1000, dynamicViscosityPaS: 0.001, diameterM: 0.05, lengthM: 100, roughnessM: 0.000045, flowRateM3S: 0.002 });
  near(x.reynoldsNumber, 50929.58179, 1e-7); near(x.frictionFactor, 0.02382553002, 1e-7); near(x.majorHeadLossM, 2.520705485, 1e-7); near(x.pressureDropMajorPa, 24719.67645, 1e-7); near(x.flowRateLpm, 120);
  const lam = F.pipeDarcy({ densityKgM3: 1000, dynamicViscosityPaS: 0.001, diameterM: 0.05, lengthM: 1, roughnessM: 0, flowRateM3S: 0.00002 });
  assert.ok(lam.reynoldsNumber < 2300); near(lam.frictionFactor, 64 / lam.reynoldsNumber, 1e-6); assert.match(lam.flowRegime, /层流/);
  x = F.venturi({ upstreamDiameterM: 0.1, throatDiameterM: 0.05, flowRateM3S: 0.01, densityKgM3: 1000 });
  near(x.throatVelocityMps, 0.01 / (Math.PI * 0.05 * 0.05 / 4)); near(x.pressureDropPa, 0.5 * 1000 * (x.throatVelocityMps ** 2 - x.upstreamVelocityMps ** 2));
  assert.throws(() => F.venturi({ upstreamDiameterM: 0.05, throatDiameterM: 0.1, flowRateM3S: 0.01, densityKgM3: 1000 }), /收缩段/);
  x = F.fluidDrag({ densityKgM3: 1.225, speedMps: 40, dragCoefficient: 0.3, referenceAreaM2: 2 }); near(x.dragN, 588); near(x.dragPowerW, 23520); near(x.dynamicPressurePa, 980);
  x = F.terminalVelocity({ massKg: 80, dragCoefficient: 1, referenceAreaM2: 0.5, densityKgM3: 1.225 });
  near(x.terminalVelocityMps, Math.sqrt(2 * 80 * 9.80665 / (1.225 * 0.5)), 1e-9);
  x = F.boundaryLayerFlatPlate({ densityKgM3: 1.225, velocityMps: 30, lengthM: 1, dynamicViscosityPaS: 1.789e-5 });
  assert.ok(x.reynoldsNumberAtEnd > 5e5); assert.match(x.regime, /湍流/); near(x.averageSkinFrictionCoeff, 0.074 / (x.reynoldsNumberAtEnd ** 0.2), 1e-6);
  const lf = F.boundaryLayerFlatPlate({ densityKgM3: 1.225, velocityMps: 1, lengthM: 0.1, dynamicViscosityPaS: 1.789e-5 });
  assert.match(lf.regime, /层流/); near(lf.averageSkinFrictionCoeff, 1.328 / Math.sqrt(lf.reynoldsNumberAtEnd), 1e-7);
  x = F.orificeFlow({ diameterM: 0.01, pressureDropPa: 10000, densityKgM3: 1000 });
  near(x.flowRateM3S, 0.61 * Math.PI * 0.01 * 0.01 / 4 * Math.sqrt(20), 1e-8); assert.throws(() => F.orificeFlow({ diameterM: 0.01, pressureDropPa: -1, densityKgM3: 1000 }), /不能小于/);
  x = F.hydraulicPower({ flowRateM3S: 0.01, densityKgM3: 1000, headM: 10, efficiency: 0.8 });
  near(x.hydraulicPowerW, 980.665, 1e-9); near(x.shaftPowerRequiredW, 1225.83125, 1e-8); near(x.shaftPowerRequiredKw, 1.22583125, 1e-8);
});

test('工程热力学：导热、对流、辐射、理想气体、显热、卡诺、布雷顿、热应力', () => {
  let x = T.heatConduction({ thermalConductivityWmK: 0.5, areaM2: 2, thicknessM: 0.05, hotTemperatureC: 100, coldTemperatureC: 20 });
  assert.equal(x.heatFluxWm2, 800); assert.equal(x.heatRateW, 1600); near(x.thermalResistanceKPerW, 0.05);
  x = T.heatConvection({ heatTransferCoeffWm2K: 10, areaM2: 2, surfaceTemperatureC: 80, fluidTemperatureC: 20 }); assert.equal(x.heatRateW, 1200); assert.equal(x.temperatureDifferenceK, 60);
  x = T.heatRadiation({ emissivity: 0.8, areaM2: 1, surfaceTemperatureC: 100, surroundingsTemperatureC: 20 });
  near(x.netHeatRateW, 0.8 * T.SIGMA * (373.15 ** 4 - 293.15 ** 4), 1e-7); near(x.surfaceTemperatureK, 373.15);
  assert.throws(() => T.heatRadiation({ emissivity: 1.2, areaM2: 1, surfaceTemperatureC: 100, surroundingsTemperatureC: 20 }), /emissivity/);
  x = T.idealGasDensity({ pressurePa: 101325, temperatureK: 288.15, molarMassKgMol: 0.02897 });
  near(x.densityKgM3, 101325 * 0.02897 / (T.R_UNIVERSAL * 288.15), 1e-8); near(x.specificGasConstantJkgK, T.R_UNIVERSAL / 0.02897, 1e-8);
  x = T.sensibleHeat({ massKg: 2, specificHeatJkgK: 4182, deltaTK: 10 }); assert.equal(x.heatJ, 83640); assert.equal(x.heatKJ, 83.64);
  x = T.carnot({ hotTemperatureK: 800, coldTemperatureK: 300 }); assert.equal(x.thermalEfficiency, 0.625); near(x.copRefrigerator, 0.6); near(x.copHeatPump, 1.6);
  assert.throws(() => T.carnot({ hotTemperatureK: 300, coldTemperatureK: 300 }), /必须大于/);
  x = T.brayton({ compressorPressureRatio: 12, turbineInletTemperatureK: 1500 });
  near(x.T2sK, 586.0789494, 1e-7); near(x.T2K, 638.6546463, 1e-7); near(x.T4K, 813.7373692, 1e-7); near(x.thermalEfficiency, 0.3898064615, 1e-7); near(x.backWorkRatio, 0.5107441825, 1e-7);
  assert.throws(() => T.brayton({ compressorPressureRatio: 30, turbineInletTemperatureK: 400 }), /T3 必须高于 T2/);
  x = T.thermalStress({ elasticModulusGPa: 210, thermalExpansionPerK: 1.2e-5, deltaTK: 100 }); near(x.freeThermalStrain, 0.0012); near(x.thermalStressMPa, 252);
  x = T.thermalStress({ elasticModulusGPa: 210, thermalExpansionPerK: 1.2e-5, deltaTK: -100, constraintFactor: 0.5 }); assert.ok(x.thermalStressMPa < 0);
});

test('空气动力学：升阻力、极曲线、失速、有限翼展、滑翔、马赫数、弹道系数、翼载', () => {
  let x = A.liftDrag({ densityKgM3: 1.225, speedMps: 50, wingAreaM2: 20, liftCoefficient: 0.8, dragCoefficient: 0.03 });
  near(x.dynamicPressurePa, 1531.25); near(x.liftN, 24500); near(x.dragN, 918.75); near(x.liftToDragRatio, 0.8 / 0.03); near(x.dragPowerW, 45937.5);
  x = A.dragPolar({ zeroLiftDragCoefficient: 0.02, inducedDragFactor: 0.05, liftCoefficient: 1 });
  near(x.inducedDragCoefficient, 0.05); near(x.totalDragCoefficient, 0.07); near(x.liftToDragRatio, 1 / 0.07); near(x.minimumDragLiftCoefficient, Math.sqrt(0.4)); near(x.minimumDragCoefficient, 0.04);
  x = A.stallSpeed({ massKg: 1200, wingAreaM2: 16, maxLiftCoefficient: 1.5 });
  near(x.stallSpeedMps, 28.29386607, 1e-7); near(x.stallSpeedKmh, 101.8579178, 1e-7); near(x.wingLoadingNm2, 735.49875, 1e-8);
  x = A.finiteWingInducedDrag({ spanM: 10, wingAreaM2: 16, oswaldEfficiency: 0.8, liftCoefficient: 0.5 });
  near(x.aspectRatio, 6.25); near(x.inducedDragFactor, 1 / (Math.PI * 0.8 * 6.25)); near(x.inducedDragCoefficient, 0.01591549431, 1e-7);
  x = A.glidePerformance({ liftToDragRatio: 15, altitudeM: 1000, speedMps: 30 });
  near(x.stillAirRangeM, 15000); near(x.glideAngleDeg, Math.atan(1 / 15) * 180 / Math.PI); near(x.sinkRateMps, 30 * Math.sin(Math.atan(1 / 15))); near(x.glideEnduranceMin, 8.351831321, 1e-7);
  x = A.machFromTas({ trueAirspeedMps: 340, staticTemperatureK: 288.15 });
  near(x.speedOfSoundMps, Math.sqrt(1.4 * A.R_AIR * 288.15), 1e-8); near(x.mach, 340 / Math.sqrt(1.4 * A.R_AIR * 288.15), 1e-8);
  x = A.ballisticCoefficient({ massKg: 10, dragCoefficient: 0.3, crossSectionAreaM2: 0.01 }); near(x.ballisticCoefficientKgM2, 3333.333333, 1e-7); near(x.sectionalDensityKgM2, 1000);
  x = A.wingLoading({ massKg: 1200, wingAreaM2: 16 }); near(x.wingLoadingKgM2, 75); near(x.wingLoadingNm2, 735.49875, 1e-8);
});

test('新学科计算器 HTTP：四类前缀全部可运行并可被校验', async () => {
  const s = await startTestServer();
  try {
    let r = await s.call('/api/calculators/phys_projectile/run', { method: 'POST', body: { args: { speedMps: 30, angleDeg: 45, initialHeightM: 2 } } });
    assert.equal(r.status, 200); assert.equal(r.data.ok, true); near(r.data.result.rangeM, 93.73267615, 1e-8);
    r = await s.call('/api/calculators/fluid_drag/run', { method: 'POST', body: { args: { densityKgM3: 1.225, speedMps: 40, dragCoefficient: 0.3, referenceAreaM2: 2 } } });
    assert.equal(r.status, 200); near(r.data.result.dragN, 588);
    r = await s.call('/api/calculators/thermo_carnot/run', { method: 'POST', body: { args: { hotTemperatureK: 800, coldTemperatureK: 300 } } });
    assert.equal(r.status, 200); assert.equal(r.data.result.thermalEfficiency, 0.625);
    r = await s.call('/api/calculators/aero_stall_speed/run', { method: 'POST', body: { args: { massKg: 1200, wingAreaM2: 16, maxLiftCoefficient: 1.5 } } });
    assert.equal(r.status, 200); near(r.data.result.stallSpeedMps, 28.29386607, 1e-7);
    r = await s.call('/api/calculators/phys_projectile/run', { method: 'POST', body: { args: { speedMps: 30 } } });
    assert.equal(r.status, 400); assert.equal(r.data.code, 'invalid_arguments');
    r = await s.call('/api/calculators/thermo_carnot/run', { method: 'POST', body: { args: { hotTemperatureK: 300, coldTemperatureK: 800 } } });
    assert.equal(r.status, 400); assert.equal(r.data.code, 'calc_failed');
    r = await s.call('/api/calculators/phys_nope/run', { method: 'POST', body: { args: {} } });
    assert.equal(r.status, 404);
    r = await s.call('/api/calculators/read_file/run', { method: 'POST', body: { args: {} } });
    assert.equal(r.status, 403);
  } finally { await s.close(); }
});
