// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import aeroCompressible from '../plugins/aero-compressible/index.mjs';
import structuralMechanics from '../plugins/structural-mechanics/index.mjs';
import mechanicalControl from '../plugins/mechanical-control/index.mjs';
import flightControl from '../plugins/flight-control/index.mjs';
import telemetrySystems from '../plugins/telemetry-systems/index.mjs';
import rfTelecom from '../plugins/rf-telecom/index.mjs';
import rocketAttitudeControl from '../plugins/rocket-attitude-control/index.mjs';

const captured = [];
for (const plugin of [aeroCompressible, structuralMechanics, mechanicalControl, flightControl, telemetrySystems, rfTelecom, rocketAttitudeControl]) {
  let count = 0;
  plugin({ registerTool(tool) { captured.push(tool); count += 1; } });
  assert.ok(count >= 7);
}
const tools = new Map(captured.map((tool) => [tool.name, tool]));
const call = async (name, args) => {
  const tool = tools.get(name);
  assert.ok(tool, 'missing tool: ' + name);
  return tool.handler(args);
};
function near(actual, expected, label = '') {
  assert.equal(typeof actual, 'number', label + ' expected number, got ' + typeof actual);
  const tol = Math.max(1e-8, Math.abs(expected) * 2e-6);
  assert.ok(Math.abs(actual - expected) <= tol, (label || 'value') + ': ' + actual + ' vs ' + expected);
}

test('expansion registry: seven focused plugins contribute 70 unique new tools and the total tool count is 140', () => {
  assert.equal(captured.length, 70);
  assert.equal(tools.size, 70);
  const prefixes = new Set();
  for (const [name, tool] of tools) {
    assert.equal(typeof tool.handler, 'function', name);
    assert.equal(tool.risk, 'read', name);
    assert.ok(tool.title && tool.description, name);
    assert.equal(tool.parameters.type, 'object', name);
    prefixes.add(name.split('_')[0]);
  }
  assert.deepEqual([...prefixes].sort(), ['aero', 'att', 'fcs', 'mech', 'rf', 'struct', 'telem', 'tvc']);
  // Baseline before this expansion was 70 tools (see README 0.4.14). New tools are additive.
  assert.equal(70 + tools.size, 140);
  const manifestNames = [...tools.keys()];
  for (const required of ['aero_normal_shock','struct_euler_buckling','mech_gear_reducer','fcs_servo_torque_sizing','telem_latency_budget','rf_link_margin','tvc_control_moment','att_quat_to_euler']) assert.ok(manifestNames.includes(required));
});

test('aero-compressible: 8 tools cover shocks, expansion, pitot, heating, stability, drag trajectory, fin hinge', async () => {
  const ns = await call('aero_normal_shock', { upstreamMachNumber: 2 });
  near(ns.downstreamMachNumber, 0.5773502692); near(ns.staticPressureRatio, 4.5); near(ns.staticTemperatureRatio, 1.6875); near(ns.densityRatio, 2.666666667); near(ns.totalPressureRatio, 0.7208738615); near(ns.totalPressureLossFraction, 0.2791261385);
  const ob = await call('aero_oblique_shock', { upstreamMachNumber: 2, deflectionDeg: 10 });
  near(ob.maxDeflectionDeg, 22.97352839); near(ob.weakShockAngleDeg, 39.31393184); near(ob.weakDownstreamMachNumber, 1.640522229); near(ob.weakPressureRatio, 1.706578604); near(ob.strongShockAngleDeg, 83.70008038); assert.ok(ob.weakShockAngleDeg < ob.strongShockAngleDeg);
  assert.throws(() => tools.get('aero_normal_shock').handler({ upstreamMachNumber: 0.8 }));
  assert.throws(() => tools.get('aero_oblique_shock').handler({ upstreamMachNumber: 2, deflectionDeg: 40 }));
  const pm = await call('aero_prandtl_meyer_fan', { upstreamMachNumber: 2, turnAngleDeg: 5 });
  near(pm.downstreamMachNumber, 2.186428087); near(pm.upstreamPrandtlMeyerDeg, 26.37976081); near(pm.pressureRatio, 0.7474636709); near(pm.temperatureRatio, 0.9202013852); near(pm.densityRatio, 0.8122827056);
  const rp = await call('aero_rayleigh_pitot', { upstreamMachNumber: 2 });
  near(rp.pitotToStaticPressureRatio, 5.640440813); near(rp.isentropicStagnationRatio, 7.824449067); assert.ok(rp.isentropicStagnationRatio > rp.pitotToStaticPressureRatio);
  const heat = await call('aero_stagnation_heating', { speedMps: 2000, staticTemperatureK: 220, densityKgM3: 0.4, noseRadiusM: 0.05 });
  near(heat.mach, 6.72626062); near(heat.speedOfSoundMps, 297.3420319); near(heat.totalTemperatureK, 2210.673605); near(heat.recoveryTemperatureK, 1912.072564); near(heat.recoveryTemperatureC, 1638.922564); near(heat.stagnationPointHeatFluxWm2, 3940564.67);
  const sm = await call('aero_static_margin', { centerOfPressureM: 1.3, centerOfMassM: 0.9, referenceDiameterM: 0.2, normalForceSlopePerRad: 3 });
  near(sm.staticMarginM, 0.4); near(sm.staticMarginCalibers, 2); near(sm.stabilityCoefficientPerRad, 6); assert.equal(sm.isStaticallyStable, true);
  const unstable = await call('aero_static_margin', { centerOfPressureM: 0.8, centerOfMassM: 0.9, referenceDiameterM: 0.2, normalForceSlopePerRad: 3 }); assert.equal(unstable.isStaticallyStable, false); near(unstable.staticMarginM, -0.1);
  const tr = await call('aero_drag_trajectory', { massKg: 10, dragCoefficient: 0.5, referenceAreaM2: 0.01, launchSpeedMps: 100, launchAngleDeg: 45 });
  near(tr.rangeM, 826.4492154); near(tr.maxAltitudeM, 226.6638031); near(tr.flightTimeS, 13.58813101); near(tr.impactSpeedMps, 82.26006536); near(tr.impactAngleDeg, 50.31843908); near(tr.finalHorizontalSpeedMps, 52.52471127); near(tr.finalVerticalSpeedMps, -63.30776461); assert.equal(tr.method, 'RK4');
  const fin = await call('aero_fin_hinge_moment', { dynamicPressurePa: 2000, finAreaM2: 0.02, meanChordM: 0.1, hingeMomentCoefficient: 0.3 });
  near(fin.hingeMomentNm, 1.2); near(fin.hingeMomentNmm, 1200); near(fin.absoluteHingeMomentCoefficient, 0.3);
});

test('structural-mechanics: 12 tools cover stress, beam, buckling, vessel, vibration, joint and tube section', async () => {
  const ax = await call('struct_axial_stress_strain', { forceN: 10000, areaM2: 0.0005, lengthM: 2, youngModulusGPa: 70 });
  near(ax.axialStressMPa, 20); near(ax.axialStrain, 0.0002857142857); near(ax.elongationMm, 0.5714285714); near(ax.strainEnergyJ, 2.857142857);
  const pl = await call('struct_plane_stress_principal', { sigmaXMPa: 100, sigmaYMPa: 40, tauXYMPa: 30 }); near(pl.principalStress1MPa, 112.4264069); near(pl.principalStress2MPa, 27.57359313); near(pl.maxInPlaneShearMPa, 42.42640687); near(pl.absoluteMaxShearMPa, 56.21320344); near(pl.vonMisesStressMPa, 101.4889157); near(pl.principalAngleDeg, 22.5); near(pl.meanStressMPa, 70);
  const vm = await call('struct_von_mises_principal', { principalStress1MPa: 100, principalStress2MPa: 30, principalStress3MPa: -20 }); near(vm.vonMisesStressMPa, 104.4030651); near(vm.maxShearStressMPa, 60); near(vm.hydrostaticStressMPa, 36.66666667); near(vm.stressTriaxiality, 0.3512029712);
  const ct = await call('struct_beam_cantilever_point_load', { loadN: 1000, lengthM: 2, youngModulusGPa: 200, secondMomentM4: 8.333333333e-7, extremeFiberDistanceM: 0.025 }); near(ct.maxMomentNm, 2000); near(ct.maxBendingStressMPa, 60); near(ct.tipDeflectionMm, 16); near(ct.tipSlopeRad, 0.012); near(ct.strainEnergyJ, 8);
  const su = await call('struct_beam_simply_supported_udl', { distributedLoadNPerM: 1000, lengthM: 4, youngModulusGPa: 200, secondMomentM4: 1e-5, extremeFiberDistanceM: 0.05 }); near(su.maxMomentNm, 2000); near(su.maxBendingStressMPa, 10); near(su.midspanDeflectionMm, 1.666666667); near(su.reactionEachN, 2000); near(su.endSlopeRad, 0.001333333333);
  const eu = await call('struct_euler_buckling', { youngModulusGPa: 200, secondMomentM4: 1e-5, lengthM: 2, crossSectionAreaM2: 0.002, yieldStrengthMPa: 250 }); near(eu.criticalBucklingLoadN, 4934802.201); near(eu.criticalBucklingLoadKN, 4934.802201); near(eu.criticalStressMPa, 2467.4011); near(eu.slendernessRatio, 28.28427125); near(eu.radiusOfGyrationMm, 70.71067812); assert.equal(eu.eulerElasticRange, false);
  const pb = await call('struct_plate_buckling', { youngModulusGPa: 70, poissonRatio: 0.33, thicknessM: 0.002, widthM: 0.2, bucklingCoefficient: 4 }); near(pb.plateBendingRigidityNm, 52.3697303); near(pb.criticalStressMPa, 25.84342603); near(pb.criticalLoadPerWidthNPerM, 51686.85206);
  const vs = await call('struct_thin_wall_pressure_vessel', { internalPressureMPa: 1, radiusM: 0.5, wallThicknessM: 0.005 }); near(vs.hoopStressMPa, 100); near(vs.longitudinalStressMPa, 50); near(vs.vonMisesStressMPa, 86.60254038); near(vs.maxInPlaneShearMPa, 25); assert.equal(vs.thinWallValid, true);
  const bf = await call('struct_beam_natural_frequency', { youngModulusGPa: 200, secondMomentM4: 1e-5, linearDensityKgM: 1.2, lengthM: 1.5 }); near(bf.naturalFrequencyHz, 321.0795967); near(bf.angularFrequencyRadS, 2017.402605); near(bf.periodS, 0.003114492513);
  const pf = await call('struct_plate_natural_frequency', { youngModulusGPa: 70, poissonRatio: 0.33, densityKgM3: 2700, thicknessM: 0.002, plateLengthM: 0.5, plateWidthM: 0.4 }); near(pf.naturalFrequencyHz, 50.1403119); near(pf.angularFrequencyRadS, 315.040871); near(pf.plateBendingRigidityNm, 52.3697303); near(pf.massPerAreaKgM2, 5.4);
  const bt = await call('struct_bolted_joint_strength', { boltDiameterM: 0.006, plateThicknessM: 0.003, boltCount: 4, appliedLoadN: 5000, allowableShearStrengthMPa: 200, allowableBearingStrengthMPa: 300 }); near(bt.perBoltLoadN, 1250); near(bt.shearStressMPa, 44.20970641); near(bt.bearingStressMPa, 69.44444444); near(bt.minimumSafetyFactor, 4.32); assert.equal(bt.passesStaticAllowables, true);
  const tu = await call('struct_tube_section_properties', { outerDiameterM: 0.05, wallThicknessM: 0.002, lengthM: 1, densityKgM3: 2700 }); near(tu.innerDiameterM, 0.046); near(tu.crossSectionAreaM2, 0.0003015928947); near(tu.secondMomentM4, 8.700955013e-8); near(tu.polarSecondMomentM4, 1.740191003e-7); near(tu.sectionModulusM3, 0.000003480382005); near(tu.massKg, 0.8143008158);
  assert.throws(() => tools.get('struct_tube_section_properties').handler({ outerDiameterM: 0.05, wallThicknessM: 0.03, lengthM: 1, densityKgM3: 2700 }));
});

test('mechanical-control: 10 tools cover gearing, screw, inertia, spring response, springs, bearings, shafts, vibration and PID', async () => {
  const gr = await call('mech_gear_reducer', { teethIn: 20, teethOut: 60, inputTorqueNm: 10, inputSpeedRpm: 1500, efficiency: 0.9 }); near(gr.gearRatio, 3); near(gr.outputSpeedRpm, 500); near(gr.outputTorqueNm, 27); near(gr.inputPowerW, 1570.796327); near(gr.outputPowerW, 1413.716694);
  const ls = await call('mech_lead_screw', { axialLoadN: 1000, leadM: 0.01, inputSpeedRpm: 600, travelLengthM: 0.5, efficiency: 0.8 }); near(ls.driveTorqueNm, 1.989436789); near(ls.linearSpeedMps, 0.1); near(ls.outputPowerW, 100); near(ls.inputPowerW, 125); near(ls.travelTimeS, 5);
  const rd = await call('mech_rotational_dynamics', { torqueNm: 2, inertiaKgM2: 0.5, durationS: 2, initialOmegaRadS: 3 }); near(rd.angularAccelerationRadS2, 4); near(rd.finalAngularSpeedRadS, 11); near(rd.angleRad, 14); near(rd.initialKineticEnergyJ, 2.25); near(rd.finalKineticEnergyJ, 30.25); near(rd.energyChangeJ, 28);
  const sd = await call('mech_spring_damper_response', { massKg: 1, stiffnessNPerM: 100, dampingNsPerM: 2, initialDisplacementM: 0.1, timeS: 0.1 }); near(sd.naturalFrequencyRadS, 10); near(sd.dampingRatio, 0.1); near(sd.dampedFrequencyRadS, 9.949874371); assert.equal(sd.regime, 'underdamped'); near(sd.displacementM, 0.05689718909); near(sd.velocityMps, -0.7627576785);
  const crit = await call('mech_spring_damper_response', { massKg: 1, stiffnessNPerM: 100, dampingNsPerM: 20, initialDisplacementM: 0.1, timeS: 0.1 }); near(crit.displacementM, 0.07357588823); near(crit.velocityMps, -0.3678794412); assert.equal(crit.regime, 'critically-damped');
  const hs = await call('mech_helical_spring', { wireDiameterM: 0.002, coilDiameterM: 0.02, activeCoils: 8, shearModulusGPa: 79.3, axialLoadN: 100 }); near(hs.springIndex, 10); near(hs.wahlStressFactor, 1.144833333); near(hs.springRateNPerM, 2478.125); near(hs.deflectionM, 0.04035308953); near(hs.correctedShearStressMPa, 728.8235361); near(hs.uncorrectedShearStressMPa, 636.6197724); assert.equal(hs.indexInRecommendedRange, true);
  const bl = await call('mech_bearing_life', { dynamicLoadRatingN: 50000, equivalentLoadN: 5000, speedRpm: 3000, desiredLifeHours: 10000 }); near(bl.ratingLifeMillionRevolutions, 1000); near(bl.ratingLifeHours, 5555.555556); near(bl.desiredLifeCRequiredN, 60822.01996); near(bl.exponentUsed, 3);
  const st = await call('mech_shaft_torsion', { torqueNm: 100, lengthM: 1, diameterM: 0.02, shearModulusGPa: 79.3 }); near(st.polarSecondMomentM4, 1.570796327e-8); near(st.maxShearStressMPa, 63.66197724); near(st.twistAngleRad, 0.08027992085); near(st.twistAngleDeg, 4.599700645); near(st.torsionalStiffnessNmPerRad, 1245.641487); near(st.strainEnergyJ, 4.013996043);
  const st0 = await call('mech_shaft_torsion', { torqueNm: 0, lengthM: 1, diameterM: 0.02, shearModulusGPa: 79.3 }); assert.equal(Number.isFinite(st0.torsionalStiffnessNmPerRad), true); near(st0.torsionalStiffnessNmPerRad, 1245.641487); near(st0.twistAngleRad, 0);
  const ri = await call('mech_reflected_inertia', { loadMassKg: 10, radiusM: 0.05, gearRatio: 10, motorInertiaKgM2: 1e-4, loadTorqueNm: 2, gearEfficiency: 0.9 }); near(ri.loadInertiaKgM2, 0.025); near(ri.equivalentLoadInertiaAtMotorKgM2, 0.00025); near(ri.totalInertiaAtMotorKgM2, 0.00035); near(ri.inertiaRatioLoadToMotor, 2.5); near(ri.reflectedLoadTorqueNm, 0.2222222222); near(ri.motorTorqueForUnitLoadAccelerationNm, 0.0035); assert.equal('torqueToAccelerateAtLoadNm' in ri, false);
  const vt = await call('mech_vibration_transmissibility', { baseExcitationFrequencyHz: 12, naturalFrequencyHz: 10, dampingRatio: 0.1, baseAmplitudeM: 0.001 }); near(vt.frequencyRatio, 1.2); near(vt.transmissibility, 2.051875016); near(vt.transmissibilityDb, 6.243018071); near(vt.phaseLagDeg, 151.3895403); near(vt.absoluteDisplacementAmplitudeM, 0.002051875016); assert.equal(vt.doesAttenuate, false);
  const pid = await call('mech_pid_ziegler_nichols', { ultimateGain: 2, ultimatePeriodS: 4 }); assert.equal(pid.controllerType, 'PID'); near(pid.kp, 1.2); near(pid.integralTimeS, 2); near(pid.derivativeTimeS, 0.5); near(pid.ki, 0.6); near(pid.kd, 0.6);
  assert.throws(() => tools.get('mech_helical_spring').handler({ wireDiameterM: -0.002, coilDiameterM: 0.02, activeCoils: 8, shearModulusGPa: 79.3, axialLoadN: 100 }));
});

test('flight-control: 8 tools cover PD gains, delay margin, PWM, slew, fin sizing, torque, gyro noise and bandwidth', async () => {
  const pd = await call('fcs_pd_gains_from_dynamics', { inertiaKgM2: 0.5, naturalFrequencyRadS: 4, dampingRatio: 0.7 }); near(pd.kpNmPerRad, 8); near(pd.kdNmPerRadPerS, 2.8); near(pd.settlingTime2PercentS, 1.428571429); near(pd.closedLoopBandwidthHz, 0.6430174788);
  const dl = await call('fcs_delay_phase_margin', { crossoverFrequencyHz: 5, transportDelayS: 0.02, baselinePhaseMarginDeg: 60, requiredPhaseMarginDeg: 45 }); near(dl.delayPhaseLagDeg, 36); near(dl.resultingPhaseMarginDeg, 24); assert.equal(dl.meetsRequiredMargin, false); near(dl.maxTransportDelayS, 0.008333333333); near(dl.phaseBudgetForRequirementDeg, 15);
  const pwm = await call('fcs_servo_pwm_map', { angleDeg: 15, trimUs: 10 }); near(pwm.pwmUs, 1760); near(pwm.normalizedFraction, 0.75); near(pwm.usPerDeg, 16.66666667); assert.equal(pwm.clamped, false); near(pwm.clampedAngleDeg, 15);
  const pwmc = await call('fcs_servo_pwm_map', { angleDeg: 40, trimUs: 10 }); near(pwmc.pwmUs, 2010); assert.equal(pwmc.clamped, true); assert.equal(pwmc.saturatedHigh, true); near(pwmc.clampedAngleDeg, 30);
  const sl = await call('fcs_servo_slew_time', { angleChangeDeg: -60, maxSlewRateDegPerS: 120, servoDeadTimeS: 0.05 }); near(sl.slewTimeS, 0.5); near(sl.deadTimeS, 0.05); near(sl.totalTimeS, 0.55); near(sl.totalTimeMs, 550); near(sl.averageSlewRateDegPerS, 109.0909091);
  const fa = await call('fcs_fin_area_requirement', { dynamicPressurePa: 2000, requiredControlMomentNm: 12, momentArmM: 0.5, normalForceCoefficient: 1.5, finCount: 4 }); near(fa.requiredNormalForceN, 24); near(fa.totalReferenceAreaM2, 0.008); near(fa.areaPerFinM2, 0.002); near(fa.areaPerFinMm2, 2000);
  const tq = await call('fcs_servo_torque_sizing', { hingeMomentNm: 3, safetyFactor: 1.5, linkageRatio: 1.2, servoTorqueLimitNm: 5 }); near(tq.requiredServoTorqueNm, 3.75); near(tq.torqueMarginRatio, 1.333333333); assert.equal(tq.passes, true);
  const gy = await call('fcs_gyro_angle_noise', { angleRandomWalkDegPerSqrtHr: 0.3, integrationTimeS: 3600 }); near(gy.angleRandomWalkDeg, 0.3); near(gy.angleRandomWalkArcsec, 1080); near(gy.angleRandomWalkRad, 0.005235987756); near(gy.rateNoiseDensityDegPerSqrtS, 0.005);
  const rt = await call('fcs_rise_time_bandwidth', { riseTimeS: 0.1 }); near(rt.estimatedBandwidthHz, 3.496991526); near(rt.estimatedAngularBandwidthRadS, 21.97224577); near(rt.timeConstantS, 0.04551196133); near(rt.settlingTime2PercentS, 0.1820478453);
  assert.throws(() => tools.get('fcs_rise_time_bandwidth').handler({ riseTimeS: 0 }));
});

test('telemetry-systems: 7 tools cover bitrate, storage, capacity, packet error, ADC, latency and retry', async () => {
  const br = await call('telem_bitrate_budget', { sampleRateHz: 100, channelCount: 8, bitsPerSample: 16, overheadPercent: 20 }); near(br.rawBitsPerSecond, 12800); near(br.totalBitsPerSecond, 15360); near(br.totalBytesPerSecond, 1920); near(br.bytesPerMinute, 115200); near(br.bytesPerHour, 6912000); near(br.bitsPerSampleFrame, 128);
  const sr = await call('telem_storage_requirement', { dataRateBytesPerSec: 1000, durationS: 3600, filesystemOverheadPercent: 10 }); near(sr.rawDataBytes, 3600000); near(sr.requiredStorageBytes, 3960000); near(sr.requiredStorageMiB, 3.776550293); near(sr.requiredStorageGiB, 0.003688037395); near(sr.requiredStorageGB, 0.00396); near(sr.overheadBytes, 360000);
  const sh = await call('telem_shannon_capacity', { bandwidthHz: 1e6, snrDb: 10 }); near(sh.linearSnr, 10); near(sh.channelCapacityBitsPerS, 3459431.619); near(sh.spectralEfficiencyBitsPerSHz, 3.459431619);
  const pk = await call('telem_packet_error_probability', { bitErrorRate: 1e-4, packetBits: 1000 }); near(pk.packetSuccessProbability, 0.9048328936); near(pk.packetErrorProbability, 0.09516710644); near(pk.expectedBitErrorsPerPacket, 0.1);
  const pk1 = await call('telem_packet_error_probability', { bitErrorRate: 1, packetBits: 100 }); near(pk1.packetSuccessProbability, 0); near(pk1.packetErrorProbability, 1); near(pk1.expectedBitErrorsPerPacket, 100);
  const ad = await call('telem_adc_quantization', { resolutionBits: 12, fullScaleRangeV: 3.3 }); near(ad.levels, 4096); near(ad.lsbVolts, 0.0008056640625); near(ad.lsbMicrovolts, 805.6640625); near(ad.idealSinusoidSnrDb, 74); near(ad.idealEnobBits, 12);
  const la = await call('telem_latency_budget', { samplingPeriodS: 0.01, processingTimeS: 0.002, queueingTimeS: 0.001, serializationTimeS: 0.0005, propagationDistanceM: 1000, propagationSpeedMps: 2e8, ackProcessingTimeS: 0.0001 }); near(la.propagationTimeS, 0.000005); near(la.oneWayLatencyS, 0.013505); near(la.oneWayLatencyMs, 13.505); near(la.estimatedRoundTripS, 0.02711); near(la.estimatedRoundTripMs, 27.11);
  const re = await call('telem_retry_success_probability', { singleAttemptSuccessProbability: 0.7, maxRetries: 2, attemptTimeoutS: 0.1 }); near(re.deliverySuccessProbability, 0.973); near(re.allAttemptsFailProbability, 0.027); near(re.expectedTransmissions, 1.39); near(re.expectedDeliveryTimeS, 0.139); near(re.attemptsAllowed, 3);
  const re0 = await call('telem_retry_success_probability', { singleAttemptSuccessProbability: 0, maxRetries: 2, attemptTimeoutS: 0.1 }); near(re0.deliverySuccessProbability, 0); near(re0.expectedTransmissions, 3); near(re0.expectedDeliveryTimeS, 0.3);
  assert.throws(() => tools.get('telem_shannon_capacity').handler({ bandwidthHz: 0, snrDb: 10 }));
});

test('rf-telecom: 13 tools cover dB conversion, path loss, Friis, antennas, Fresnel, horizon, Doppler, noise, sensitivity, VSWR and margin', async () => {
  const db = await call('rf_dbm_to_watts', { powerDbm: 30 }); near(db.watts, 1); near(db.milliwatts, 1000); near(db.rmsVoltageVolts, 7.071067812); near(db.rmsVoltageMillivolts, 7071.067812);
  const wt = await call('rf_watts_to_dbm', { powerWatts: 1 }); near(wt.powerDbm, 30); near(wt.powerMilliwatts, 1000); near(wt.powerWatts, 1);
  const fs = await call('rf_fspl', { distanceKm: 10, frequencyMHz: 2400 }); near(fs.pathLossDb, 120.0520081); near(fs.wavelengthM, 0.1249135242);
  const fr = await call('rf_friis_received_power', { txPowerDbm: 30, txAntennaGainDbi: 6, rxAntennaGainDbi: 3, distanceKm: 10, frequencyMHz: 2400, otherLossesDb: 2, receiverSensitivityDbm: -100 }); near(fr.eirpDbm, 36); near(fr.receivedPowerDbm, -83.05200806); near(fr.receivedPowerWatts, 4.952211615e-12); near(fr.linkMarginDb, 16.94799194); assert.equal(fr.linkClosed, true);
  const pa = await call('rf_parabolic_antenna', { diameterM: 1, frequencyMHz: 5800, efficiency: 0.6 }); near(pa.wavelengthM, 0.05168835483); near(pa.physicalApertureAreaM2, 0.7853981634); near(pa.effectiveApertureAreaM2, 0.471238898); near(pa.antennaGainDbi, 33.45665577); near(pa.antennaGainLinear, 2216.488983); near(pa.halfPowerBeamwidthDeg, 3.618184838);
  const wa = await call('rf_wavelength_antenna', { frequencyMHz: 145 }); near(wa.wavelengthM, 2.067534193); near(wa.quarterWaveMonopoleLengthM, 0.5168835483); near(wa.halfWaveDipoleLengthM, 1.033767097); near(wa.fullWaveLoopPerimeterM, 2.067534193); near(wa.fiveEighthWaveWhipLengthM, 1.292208871);
  const fz = await call('rf_fresnel_zone', { distanceKm: 1, frequencyMHz: 2400, pointFraction: 0.5 }); near(fz.firstFresnelRadiusM, 5.588235951); near(fz.recommendedClearanceM, 3.35294157); near(fz.midpointFirstFresnelRadiusM, 5.588235951); near(fz.distanceFromTxKm, 0.5);
  const fz2 = await call('rf_fresnel_zone', { distanceKm: 1, frequencyMHz: 2400, pointFraction: 0.2 }); near(fz2.firstFresnelRadiusM, 4.470588761); near(fz2.recommendedClearanceM, 2.682353256); near(fz2.midpointFirstFresnelRadiusM, 5.588235951);
  const rh = await call('rf_radio_horizon', { txHeightM: 10, rxHeightM: 2 }); near(rh.txHorizonKm, 13.03431369); near(rh.rxHorizonKm, 5.82912229); near(rh.totalRadioHorizonKm, 18.86343598); near(rh.totalRadioHorizonM, 18863.43598);
  const dp = await call('rf_doppler_shift', { frequencyMHz: 100, relativeVelocityMps: 100, angleDeg: 60 }); near(dp.dopplerShiftHz, 16.67820476); near(dp.rangeRateMps, 50); near(dp.relativeVelocityMps, 100);
  const nf = await call('rf_two_stage_noise_figure', { firstStageGainDb: 20, firstStageNoiseFigureDb: 1.5, secondStageNoiseFigureDb: 3 }); near(nf.totalNoiseFactor, 1.422490168); near(nf.totalNoiseFigureDb, 1.530492732); near(nf.firstStageGainLinear, 100); near(nf.equivalentNoiseTemperatureK, 122.5221487);
  const se = await call('rf_receiver_sensitivity', { bandwidthHz: 1e6, noiseFigureDb: 3, requiredSnrDb: 10, temperatureK: 290 }); near(se.thermalNoiseFloorDbm, -113.9751872); near(se.noiseFloorPlusNfDbm, -110.9751872); near(se.receiverSensitivityDbm, -100.9751872); near(se.receiverSensitivityWatts, 7.988795068e-14);
  const vw = await call('rf_vswr_mismatch', { vswr: 2 }); near(vw.reflectionCoefficientMagnitude, 0.3333333333); near(vw.reflectedPowerFraction, 0.1111111111); near(vw.returnLossDb, 9.542425094); near(vw.mismatchLossDb, 0.5115252245); near(vw.transmissionCoefficientPowerFraction, 0.8888888889);
  const vw1 = await call('rf_vswr_mismatch', { vswr: 1 }); assert.equal(vw1.returnLossDb, null); near(vw1.mismatchLossDb, 0); near(vw1.reflectionCoefficientMagnitude, 0);
  const lm = await call('rf_link_margin', { txPowerDbm: 30, txAntennaGainDbi: 6, rxAntennaGainDbi: 0, frequencyMHz: 2400, distanceKm: 10, receiverSensitivityDbm: -100, otherLossesDb: 3 }); near(lm.pathLossDb, 120.0520081); near(lm.eirpDbm, 36); near(lm.receivedPowerDbm, -87.05200806); near(lm.linkMarginDb, 12.94799194); assert.equal(lm.linkClosed, true);
  assert.throws(() => tools.get('rf_vswr_mismatch').handler({ vswr: 0.5 }));
});

test('rocket-attitude-control: 12 tools cover TVC, RCS, quaternion / Euler, wind, angular motion, authority, inertia and rotation', async () => {
  const tc = await call('tvc_control_moment', { thrustN: 1000, gimbalDeflectionDeg: 10, gimbalPivotToCgM: 0.5 }); near(tc.sideForceN, 173.6481777); near(tc.axialForceN, 984.807753); near(tc.resultantThrustN, 1000); near(tc.controlMomentNm, 86.82408883);
  const tr = await call('tvc_required_deflection', { requiredControlMomentNm: 80, thrustN: 1000, gimbalPivotToCgM: 0.5, maxGimbalDeflectionDeg: 15 }); near(tr.requiredDeflectionDeg, 9.206896221); assert.equal(tr.withinGimbalLimit, true); assert.equal(tr.attainable, true); near(tr.maximumMomentNm, 500); near(tr.momentUtilizationFraction, 0.16);
  const tr2 = await call('tvc_required_deflection', { requiredControlMomentNm: 400, thrustN: 1000, gimbalPivotToCgM: 0.5 }); near(tr2.requiredDeflectionDeg, 53.13010235); assert.equal(tr2.withinGimbalLimit, false); assert.equal(tr2.attainable, true); near(tr2.momentUtilizationFraction, 0.8);
  const tr3 = await call('tvc_required_deflection', { requiredControlMomentNm: 600, thrustN: 1000, gimbalPivotToCgM: 0.5 }); assert.equal(tr3.requiredDeflectionDeg, null); assert.equal(tr3.attainable, false); near(tr3.momentUtilizationFraction, 1.2);
  const ac = await call('tvc_actuator_force', { requiredGimbalTorqueNm: 100, actuatorMomentArmM: 0.1, mechanicalEfficiency: 0.9, maxActuatorForceN: 1500 }); near(ac.requiredActuatorForceN, 1111.111111); near(ac.forceMarginRatio, 1.35); assert.equal(ac.passes, true);
  const rm = await call('att_rcs_moment', { forcePerJetN: 20, activeJetCount: 4, momentArmM: 1.5 }); near(rm.totalRcsThrustN, 80); near(rm.controlMomentNm, 120);
  const rb = await call('att_rcs_propellant_budget', { forcePerJetN: 20, jetCount: 4, momentArmM: 1.5, dutyCycle: 0.2, durationS: 60, specificImpulseS: 220 }); near(rb.totalRcsThrustN, 80); near(rb.averageRcsForceN, 16); near(rb.averageControlMomentNm, 24); near(rb.totalImpulseNs, 960); near(rb.propellantUsedKg, 0.4449670748); near(rb.propellantWithReserveKg, 0.5339604897); near(rb.averageMassFlowKgS, 0.007416117913);
  const q = await call('att_euler_to_quat', { rollDeg: 10, pitchDeg: 20, yawDeg: 30 }); near(q.qw, 0.9515485246); near(q.qx, 0.03813457647); near(q.qy, 0.1893078574); near(q.qz, 0.2392983377); near(q.quaternionNorm, 1);
  const e = await call('att_quat_to_euler', { qw: q.qw, qx: q.qx, qy: q.qy, qz: q.qz }); near(e.rollDeg, 10); near(e.pitchDeg, 20); near(e.yawDeg, 30); assert.equal(e.gimbalLockNear, false);
  const wd = await call('att_wind_disturbance_moment', { dynamicPressurePa: 1000, referenceAreaM2: 2, lateralForceCoefficient: 0.1, momentArmM: 0.5 }); near(wd.lateralForceN, 200); near(wd.windDisturbanceMomentNm, 100);
  const aa = await call('att_angular_accel', { appliedMomentNm: 10, inertiaKgM2: 2, durationS: 2 }); near(aa.angularAccelerationRadS2, 5); near(aa.finalAngularRateRadS, 10); near(aa.angleTurnedRad, 10); near(aa.angleTurnedDeg, 572.9577951);
  const au = await call('att_control_authority_margin', { availableControlMomentNm: 100, disturbanceMomentNm: 30 }); near(au.authorityToDisturbanceRatio, 3.333333333); near(au.requiredControlMomentNm, 60); near(au.extraAuthorityNm, 40); assert.equal(au.meetsRequiredMargin, true);
  const cy = await call('att_cylinder_inertia', { massKg: 10, radiusM: 0.2, lengthM: 1 }); near(cy.axialInertiaKgM2, 0.2); near(cy.transverseInertiaKgM2, 0.9333333333);
  const rot = await call('att_quat_rotate_vector', { qw: Math.sqrt(0.5), qx: 0, qy: 0, qz: Math.sqrt(0.5), vectorX: 1, vectorY: 0, vectorZ: 0 }); near(rot.rotatedX, 0); near(rot.rotatedY, 1); near(rot.rotatedZ, 0); near(rot.inputNorm, 1); near(rot.outputNorm, 1);
  assert.throws(() => tools.get('att_cylinder_inertia').handler({ massKg: 0, radiusM: 0.2, lengthM: 1 }));
});
