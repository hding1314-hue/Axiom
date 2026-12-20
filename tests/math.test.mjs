// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../plugins/aerospace-core/math.mjs';
import { validateSchema } from '../server/validate.mjs';

const near = (actual, expected, eps, label) => assert.ok(Math.abs(actual - expected) <= eps, (label || '') + ' 期望 ' + expected + '，实际 ' + actual);

test('圆轨道：数值与量纲正确（200 km / 500 km）', () => {
  const o = M.orbitCircular({ altitudeKm: 200 });
  near(o.radiusKm, 6578.137, 1e-3);
  near(o.speedKmS, 7.784262, 1e-6);
  near(o.periodMin, 88.4941, 1e-3);
  near(o.escapeSpeedKmS, 11.008609, 1e-6);
  near(o.escapeDeltaVKmS, 3.224347, 1e-6);
  const o2 = M.orbitCircular({ altitudeKm: 500 });
  near(o2.speedKmS, 7.612608, 1e-6);
  near(o2.periodMin, 94.6163, 1e-3);
  assert.ok(o2.speedKmS < o.speedKmS);
});

test('霍曼转移、标准大气、等熵流、喷管与火箭方程基准', () => {
  const h = M.hohmannTransfer({ startAltitudeKm: 200, targetAltitudeKm: 35786 });
  near(h.deltaV1MS, 2454.59, 0.02);
  near(h.deltaV2MS, 1477.27, 0.02);
  near(h.totalDeltaVMS, 3931.86, 0.02);
  near(h.transferTimeHours, 5.2589, 0.001);
  const isa = M.isaAtmosphere({ altitudeM: 10000 });
  near(isa.temperatureK, 223.2521, 0.01);
  near(isa.pressurePa, 26499.898139, 0.1);
  near(isa.densityKgM3, 0.413510429, 1e-6);
  const s = M.isentropicFlow({ mach: 2 });
  near(s.stagnationToStaticTemperature, 1.8, 1e-9);
  near(s.stagnationToStaticPressure, 7.82445, 1e-5);
  near(s.areaRatioAOverAStar, 1.6875, 1e-9);
  const n = M.rocketNozzle({ chamberPressurePa: 7000000, chamberTemperatureK: 3500, throatAreaM2: 0.05 });
  near(n.thrustN, 559145.12, 0.05);
  near(n.specificImpulseVacuumSec, 315.072, 0.01);
  const r = M.rocketEquation({ payloadMassKg: 100, stages: [{ dryMassKg: 500, propellantMassKg: 3000, ispSec: 290 }] });
  near(r.totalDeltaVMS, 5095.64, 0.02);
  near(r.totalInitialMassKg, 3600, 1e-9);
  near(r.payloadFraction, 0.02778, 1e-5);
});

test('质量预算、单位换算、链路预算、轨道根数与边界检查', () => {
  const mb = M.massBudget({ targetMassKg: 65, items: [{ name: '载荷', massKg: 2, quantity: 1, marginPct: 5 }, { name: '航电', massKg: 1.2, quantity: 1, marginPct: 10 }] });
  near(mb.totalNominalMassKg, 3.2, 1e-9);
  near(mb.totalWithMarginKg, 3.42, 1e-9);
  assert.equal(mb.withinTarget, true);
  const u = M.unitConvert({ value: 1, from: 'MPa', to: 'psi' });
  near(u.output.value, 145.03773773, 1e-8);
  const l = M.linkBudget({ frequencyMHz: 2400, distanceKm: 100, txPowerW: 10 });
  near(l.freeSpacePathLossDb, 140.052, 0.002);
  near(l.ebnoDb, 13.778, 0.01);
  const oe = M.orbitElementsFromState({ positionKm: [7000, 0, 0], velocityKmS: [0, 7.55, 0.8], muKm3S2: 398600.4418 });
  assert.ok(oe.semiMajorAxisKm > 6000 && oe.semiMajorAxisKm < 10000);
  assert.ok(oe.eccentricity > 0 && oe.eccentricity < 1);
  assert.throws(() => M.isaAtmosphere({ altitudeM: -1 }));
  assert.throws(() => M.isaAtmosphere({ altitudeM: 90000 }));
  assert.throws(() => M.isentropicFlow({ mach: 25 }));
});

test('JSON Schema 校验器覆盖必填、类型、范围、枚举与额外字段', () => {
  const schema = { type: 'object', additionalProperties: false, required: ['n', 'arr'], properties: { n: { type: 'number', minimum: 0, maximum: 10 }, arr: { type: 'array', items: { type: 'string' }, minItems: 1 }, mode: { type: 'string', enum: ['a', 'b'] } } };
  assert.deepEqual(validateSchema(schema, { n: 2, arr: ['x'] }), []);
  const errs = validateSchema(schema, { n: 12, arr: [], mode: 'c', extra: true });
  assert.ok(errs.some(e => e.includes('必须 ≤ 10')));
  assert.ok(errs.some(e => e.includes('至少需要 1 项')));
  assert.ok(errs.some(e => e.includes('枚举')));
  assert.ok(errs.some(e => e.includes('未声明字段')));
  assert.ok(validateSchema(schema, { arr: [] }).some(e => e.includes('缺少必填字段 n')));
  assert.ok(validateSchema(schema, { n: NaN, arr: ['x'] }).some(e => e.includes('类型应为 number')));
});
