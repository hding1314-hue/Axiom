// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../plugins/flight-control-advanced/math.mjs';
import register, { defs } from '../plugins/flight-control-advanced/index.mjs';

function near(actual, expected, label = '') {
  assert.equal(typeof actual, 'number', label + ' expected number');
  const tol = Math.max(1e-8, Math.abs(expected) * 2e-6);
  assert.ok(Math.abs(actual - expected) <= tol, (label || 'value') + ': ' + actual + ' vs ' + expected);
}

test('flight-control-advanced registry: 10 fcx risk-read tools, unique names and JSON schemas', () => {
  const got = [];
  register({ registerTool(t) { got.push(t); } });
  assert.equal(got.length, 10);
  assert.equal(defs.length, 10);
  assert.equal(new Set(got.map(x => x.name)).size, 10);
  for (const t of got) {
    assert.ok(t.name.startsWith('fcx_'));
    assert.equal(t.risk, 'read');
    assert.equal(t.category, '飞行控制');
    assert.equal(typeof t.handler, 'function');
    assert.ok(t.title && t.description && t.description.length > 30);
    assert.equal(t.parameters.type, 'object');
    assert.equal(t.parameters.additionalProperties, false);
    assert.ok(Array.isArray(t.parameters.required) && t.parameters.required.length >= 1);
  }
  const names = got.map(x => x.name).sort();
  assert.deepEqual(names, ['fcx_attitude_error_budget_rss','fcx_lead_compensator','fcx_loop_margins','fcx_mode_separation','fcx_rcs_pulse_step','fcx_sample_period_budget','fcx_saturation_equivalent_gain','fcx_slosh_mode','fcx_thrust_offset_trim','fcx_tvc_rate_authority']);
});

test('loopMargins: classic second-order integrator loop has analytic PM 51.827 deg at 0.12512 Hz', async () => {
  const o = await M.loopMargins({ numeratorCoefficients: [1], denominatorCoefficients: [0, 1, 1] });
  near(o.gainCrossoverFrequenciesHz[0], 0.1251198778);
  near(o.phaseMarginsDeg[0], 51.82729237);
  assert.equal(o.gainCrossoverFrequenciesHz.length, 1);
  assert.equal(o.phaseCrossoverFrequenciesHz.length, 0);
  assert.equal(o.gainMarginsDb.length, 0);
  assert.equal(o.minimumGainMarginDb, null);
});

test('loopMargins: third-order loop finds -180deg phase crossover and gain margin (both stable and gain-too-high cases)', async () => {
  const one = await M.loopMargins({ numeratorCoefficients: [1], denominatorCoefficients: [0, 2, 3, 1] });
  near(one.gainCrossoverFrequenciesHz[0], 0.07094299115);
  near(one.phaseMarginsDeg[0], 53.41078618);
  near(one.phaseCrossoverFrequenciesHz[0], Math.SQRT2 / (2 * Math.PI));
  near(one.gainMarginsDb[0], 20 * Math.log10(6));
  near(one.minimumGainMarginDb, 15.56302501);
  const high = await M.loopMargins({ numeratorCoefficients: [10], denominatorCoefficients: [0, 2, 3, 1] });
  near(high.gainCrossoverFrequenciesHz[0], 0.2868295644);
  near(high.phaseMarginsDeg[0], -12.99720802);
  near(high.gainMarginsDb[0], 20 * Math.log10(6 / 10));
  assert.ok(high.phaseMarginsDeg[0] < 0 && high.gainMarginsDb[0] < 0);
  const integ = await M.loopMargins({ numeratorCoefficients: [1], denominatorCoefficients: [0, 1] });
  near(integ.gainCrossoverFrequenciesHz[0], 1 / (2 * Math.PI));
  near(integ.phaseMarginsDeg[0], 90);
  assert.equal(integ.phaseCrossoverFrequenciesHz.length, 0);
  assert.equal(integ.minimumGainMarginDb, null);
});

test('loopMargins: input validation and notes on limits', async () => {
  assert.throws(() => M.loopMargins({ numeratorCoefficients: [0, 0], denominatorCoefficients: [1, 1] }), /不能全为 0/);
  assert.throws(() => M.loopMargins({ numeratorCoefficients: [1], denominatorCoefficients: [1, 1], minFrequencyHz: 2, maxFrequencyHz: 1 }), /必须大于/);
  assert.throws(() => M.loopMargins({ numeratorCoefficients: [1], denominatorCoefficients: [1, 1], minFrequencyHz: -1 }), /必须大于 0/);
  assert.throws(() => M.loopMargins({ numeratorCoefficients: [1], denominatorCoefficients: [4 * Math.PI * Math.PI, 0, 1], minFrequencyHz: 1, maxFrequencyHz: 10 }), /扫频范围内出现极点/);
  const o = await M.loopMargins({ numeratorCoefficients: [1], denominatorCoefficients: [0, 1], maxFrequencyHz: 10 });
  assert.ok(o.assumptions.some(s => s.includes('不自动处理右半平面极点')));
  assert.deepEqual(o.evaluatedFrequencyRangeHz, [0.0001, 10]);
});

test('sloshMode: analytic cylindrical first three modes and mode/option validation', async () => {
  const a = await M.sloshMode({ tankRadiusM: 1, fillHeightM: 1, axialAccelerationMps2: 9.80665, modeNumber: 1, controlCrossoverHz: 1 });
  const lam = 1.8412, R = 1, h = 1, g = 9.80665;
  const omega = Math.sqrt(lam * g / R * Math.tanh(lam * h / R));
  near(a.sloshFrequencyRadS, omega); near(a.sloshFrequencyHz, omega / (2 * Math.PI)); near(a.sloshPeriodS, 2 * Math.PI / omega);
  near(a.sloshToControlRatio, (omega / (2 * Math.PI)) / 1);
  assert.equal(a.modeNumber, 1); near(a.lambda, 1.8412);
  assert.equal(a.effectiveAxialAccelerationMps2, g);
  assert.ok(Array.isArray(a.assumptions) && a.assumptions.length === 2);
  const b = await M.sloshMode({ tankRadiusM: 0.6, fillHeightM: 2.1, axialAccelerationMps2: 20, modeNumber: 2 });
  const w2 = Math.sqrt(5.3314 * 20 / 0.6 * Math.tanh(5.3314 * 2.1 / 0.6));
  near(b.sloshFrequencyRadS, w2); assert.equal(b.sloshToControlRatio, null);
  assert.throws(() => M.sloshMode({ tankRadiusM: 1, fillHeightM: 1, axialAccelerationMps2: 9.81, modeNumber: 4 }));
  assert.throws(() => M.sloshMode({ tankRadiusM: -1, fillHeightM: 1, axialAccelerationMps2: 9.81 }));
});

test('rcsPulseStep: impulse, angular step, pulse-count scaling and optional mass delta-v', async () => {
  const o = await M.rcsPulseStep({ thrustN: 100, pulseWidthS: 0.05, momentArmM: 1.5, inertiaKgM2: 500, pulseCount: 4, vehicleMassKg: 2000 });
  near(o.totalImpulseNs, 20); near(o.angularImpulseNms, 30); near(o.angularAccelerationRadS2, 1.2);
  near(o.deltaOmegaRadS, 0.06); near(o.deltaOmegaDegS, 3.437746771); near(o.angleDuringPulseDeg, 0.08594366927); near(o.deltaVMps, 0.01);
  const bare = await M.rcsPulseStep({ thrustN: 100, pulseWidthS: 0.05, momentArmM: 1.5, inertiaKgM2: 500 });
  assert.equal(bare.deltaVMps, null); near(bare.angularImpulseNms, 7.5);
  assert.throws(() => M.rcsPulseStep({ thrustN: 100, pulseWidthS: 0.05, momentArmM: 1.5, inertiaKgM2: 500, pulseCount: 1.5 }));
});

test('thrustOffsetTrim and tvcRateAuthority: eccentricity trim, null case and TVC force/moment/rate limits', async () => {
  const tr = await M.thrustOffsetTrim({ thrustN: 50000, lateralOffsetM: 0.01, tvcMomentArmM: 1.5, inertiaKgM2: 5000, maxGimbalAngleDeg: 6 });
  near(tr.disturbanceTorqueNm, 500); near(tr.normalizedOffsetRatio, 0.01 / 1.5); near(tr.requiredGimbalAngleDeg, Math.asin(0.01 / 1.5) * 180 / Math.PI); near(tr.angularAccelerationFromOffsetRadS2, 0.1); assert.equal(tr.withinMaxGimbalAngle, true); assert.equal(tr.warnings.length, 0);
  const bad = await M.thrustOffsetTrim({ thrustN: 50000, lateralOffsetM: 2, tvcMomentArmM: 1.5, maxGimbalAngleDeg: 6 });
  assert.equal(bad.requiredGimbalAngleDeg, null); assert.ok(bad.warnings[0].includes('无法配平'));
  const cap = await M.thrustOffsetTrim({ thrustN: 1000, lateralOffsetM: 0.5, tvcMomentArmM: 1.5, maxGimbalAngleDeg: 5 });
  assert.equal(cap.withinMaxGimbalAngle, false); assert.ok(cap.warnings.some(s => s.includes('超过')));
  const tv = await M.tvcRateAuthority({ thrustN: 50000, momentArmM: 1.5, inertiaKgM2: 5000, maxDeflectionDeg: 5, maxSlewRateDegPerS: 30 });
  const d = 5 * Math.PI / 180, wdot = 30 * Math.PI / 180;
  near(tv.maxLateralForceN, 50000 * Math.sin(d)); near(tv.maxControlMomentNm, 50000 * Math.sin(d) * 1.5);
  near(tv.maxAngularAccelerationRadS2, 50000 * Math.sin(d) * 1.5 / 5000); near(tv.timeToMaxDeflectionS, 5 / 30);
  near(tv.maxAngularJerkRadS3, 50000 * 1.5 * Math.cos(d) * wdot / 5000); near(tv.thrustCosineLossPercent, 100 * (1 - Math.cos(d)));
  assert.throws(() => M.tvcRateAuthority({ thrustN: 0, momentArmM: 1, inertiaKgM2: 1, maxDeflectionDeg: 5, maxSlewRateDegPerS: 30 }));
  assert.throws(() => M.tvcRateAuthority({ thrustN: 1, momentArmM: 1, inertiaKgM2: 1, maxDeflectionDeg: 85, maxSlewRateDegPerS: 30 }));
});

test('modeSeparation: heuristic zones at 2x/4x boundaries and warnings', async () => {
  assert.equal((await M.modeSeparation({ controlCrossoverHz: 1, firstBendingModeHz: 1.99 })).structuralZone, 'tight');
  assert.equal((await M.modeSeparation({ controlCrossoverHz: 1, firstBendingModeHz: 2 })).structuralZone, 'marginal');
  const far = await M.modeSeparation({ controlCrossoverHz: 0.5, firstBendingModeHz: 5, actuatorBandwidthHz: 10 });
  assert.equal(far.structuralZone, 'more-separated'); assert.equal(far.actuatorZone, 'more-separated'); near(far.structuralFrequencyRatio, 10); near(far.actuatorFrequencyRatio, 20);
  const tight = await M.modeSeparation({ controlCrossoverHz: 1, firstBendingModeHz: 1.5, actuatorBandwidthHz: 1.2 });
  assert.equal(tight.structuralZone, 'tight'); assert.equal(tight.actuatorZone, 'tight'); assert.ok(tight.warnings.length >= 2);
  assert.ok(far.assumptions.some(s => s.includes('不是闭环稳定判据')));
});

test('saturationEquivalentGain: linear below clip, describing function and dB reduction above clip', async () => {
  const lin = await M.saturationEquivalentGain({ inputAmplitudeRatio: 1 }); assert.equal(lin.inSaturation, false); near(lin.equivalentGainN, 1); near(lin.gainReductionDb, 0); near(lin.fundamentalToInputRatio, 1);
  const a = await M.saturationEquivalentGain({ inputAmplitudeRatio: 2 }); near(a.equivalentGainN, 0.608997781); near(a.gainReductionDb, -4.307685795); near(a.fundamentalToInputRatio, 2 / Math.PI); assert.equal(a.inSaturation, true);
  const b = await M.saturationEquivalentGain({ inputAmplitudeRatio: 4 }); const N = (2 / Math.PI) * (Math.asin(0.25) + 0.25 * Math.sqrt(1 - 0.25 * 0.25)); near(b.equivalentGainN, N); near(b.gainReductionDb, 20 * Math.log10(N));
  assert.throws(() => M.saturationEquivalentGain({ inputAmplitudeRatio: 0 }));
});

test('samplePeriodBudget: ZOH + delay phase budget and chosen-period decision', async () => {
  const o = await M.samplePeriodBudget({ crossoverFrequencyHz: 1, allowablePhaseLagDeg: 10, extraDelaySamples: 1, samplePeriodS: 0.01 });
  near(o.maxSamplePeriodS, 10 / (360 * 1 * 1.5)); near(o.maxSampleRateHz, 54); near(o.phasePerPeriodDeg, 540); near(o.phaseLagAtChosenPeriodDeg, 5.4); near(o.remainingPhaseBudgetDeg, 4.6); assert.equal(o.withinBudget, true);
  const no = await M.samplePeriodBudget({ crossoverFrequencyHz: 1, allowablePhaseLagDeg: 10, extraDelaySamples: 1, samplePeriodS: 0.02 }); assert.equal(no.withinBudget, false); near(no.remainingPhaseBudgetDeg, -0.8);
  const def = await M.samplePeriodBudget({ crossoverFrequencyHz: 2 }); near(def.maxSamplePeriodS, 10 / (360 * 2 * 1.5)); assert.equal(def.samplePeriodS, null); assert.equal(def.withinBudget, null);
  assert.throws(() => M.samplePeriodBudget({ crossoverFrequencyHz: 1, allowablePhaseLagDeg: 100 }));
});

test('attitudeErrorBudgetRss: RSS / worst-case / variance shares, zero case and validation', async () => {
  const o = await M.attitudeErrorBudgetRss({ contributions: [{ name: 'gyro', oneSigmaDeg: 0.05 }, { name: 'mount', oneSigmaDeg: 0.04 }, { name: 'star', oneSigmaDeg: 0.02 }] });
  near(o.rssOneSigmaDeg, 0.06708203932); near(o.worstCaseSumDeg, 0.11); assert.equal(o.dominantContributor, 'gyro'); near(o.dominantSharePercent, 55.55555556);
  near(o.contributions[0].varianceSharePercent, 55.55555556); near(o.contributions[1].varianceSharePercent, 35.55555556);
  const zero = await M.attitudeErrorBudgetRss({ contributions: [{ name: 'a', oneSigmaDeg: 0 }, { name: 'b', oneSigmaDeg: 0 }] });
  assert.equal(zero.rssOneSigmaDeg, 0); assert.equal(zero.dominantContributor, null); assert.equal(zero.dominantSharePercent, 0);
  assert.throws(() => M.attitudeErrorBudgetRss({ contributions: [] }));
  assert.throws(() => M.attitudeErrorBudgetRss({ contributions: [{ name: 'x', oneSigmaDeg: -0.01 }] }));
  assert.throws(() => M.attitudeErrorBudgetRss({ contributions: [{ name: '', oneSigmaDeg: 0.1 }] }));
});

test('leadCompensator: alpha, zero/pole frequency/time constant and center gain for 30deg at 1Hz', async () => {
  const o = await M.leadCompensator({ requiredPhaseBoostDeg: 30, centerFrequencyHz: 1, dcGain: 1 });
  near(o.alpha, 3); near(o.zeroFrequencyHz, 1 / Math.sqrt(3)); near(o.poleFrequencyHz, Math.sqrt(3));
  near(o.zeroTimeConstantS, 1 / (2 * Math.PI / Math.sqrt(3))); near(o.poleTimeConstantS, 1 / (2 * Math.PI * Math.sqrt(3)));
  near(o.gainAtCenterLinear, Math.sqrt(3)); near(o.highFrequencyGainLinear, 3); near(o.phaseBoostDeg, 30); near(o.gainAtCenterDb, 20 * Math.log10(Math.sqrt(3)));
  assert.throws(() => M.leadCompensator({ requiredPhaseBoostDeg: 76, centerFrequencyHz: 1 }));
  assert.throws(() => M.leadCompensator({ requiredPhaseBoostDeg: 30, centerFrequencyHz: 0 }));
});
