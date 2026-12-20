// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import * as M from './math.mjs';
const n = (description, extra = {}) => ({ type: 'number', description, ...extra });
export default function register(api) {
  api.registerTool({
    name: 'aero_lift_drag', title: '升力、阻力与可用功率', category: '空气动力学', risk: 'read',
    description: '由密度、速度、机翼面积和 CL/CD 求动压、升力、阻力、升阻比和阻力功率。CL/CD 须与参考面积口径一致。',
    parameters: { type: 'object', additionalProperties: false, required: ['densityKgM3', 'speedMps', 'wingAreaM2', 'liftCoefficient', 'dragCoefficient'], properties: {
      densityKgM3: n('密度 (kg/m³)，>0'), speedMps: n('空速 (m/s)，≥0'), wingAreaM2: n('参考面积 S (m²)，>0'), liftCoefficient: n('升力系数 CL'), dragCoefficient: n('阻力系数 CD，>0')
    } }, handler: (args) => M.liftDrag(args)
  });
  api.registerTool({
    name: 'aero_drag_polar', title: '抛物线阻力极曲线', category: '空气动力学', risk: 'read',
    description: 'CD=CD0+k·CL² 的升致阻力分解：总阻力系数、升阻比、最小阻力 CL 与最佳 L/D。未含波阻、分离和配平阻力。',
    parameters: { type: 'object', additionalProperties: false, required: ['zeroLiftDragCoefficient', 'inducedDragFactor', 'liftCoefficient'], properties: {
      zeroLiftDragCoefficient: n('零升阻力系数 CD0，>0'), inducedDragFactor: n('诱导阻力因子 k，>0'), liftCoefficient: n('升力系数 CL')
    } }, handler: (args) => M.dragPolar(args)
  });
  api.registerTool({
    name: 'aero_stall_speed', title: '失速速度估算', category: '空气动力学', risk: 'read',
    description: '由全重、机翼面积、最大升力系数与密度求平飞/给载荷因子下的失速速度与翼载。CLmax 需来自构型试验或手册。',
    parameters: { type: 'object', additionalProperties: false, required: ['massKg', 'wingAreaM2', 'maxLiftCoefficient'], properties: {
      massKg: n('全机质量 (kg)，>0'), wingAreaM2: n('机翼参考面积 (m²)，>0'), maxLiftCoefficient: n('最大升力系数 CLmax，>0'), densityKgM3: n('空气密度 (kg/m³)，默认海平面 ISA 1.225'), loadFactor: n('载荷因子 n，默认 1（平飞）', { minimum: 0 })
    } }, handler: (args) => M.stallSpeed(args)
  });
  api.registerTool({
    name: 'aero_finite_wing_induced_drag', title: '有限翼展诱导阻力', category: '空气动力学', risk: 'read',
    description: '由翼展、面积与 Oswald 效率求展弦比 AR、诱导因子 k=1/(πeAR) 和诱导阻力系数 k·CL²。',
    parameters: { type: 'object', additionalProperties: false, required: ['spanM', 'wingAreaM2', 'liftCoefficient'], properties: {
      spanM: n('翼展 b (m)，>0'), wingAreaM2: n('机翼面积 S (m²)，>0'), oswaldEfficiency: n('Oswald 效率 e，0–1，默认 0.8', { minimum: 0, maximum: 1 }), liftCoefficient: n('升力系数 CL')
    } }, handler: (args) => M.finiteWingInducedDrag(args)
  });
  api.registerTool({
    name: 'aero_glide_performance', title: '无动力滑翔性能', category: '空气动力学', risk: 'read',
    description: '常数 L/D、无风、无动力直线滑翔：由滑翔比、高度与空速求下滑角、下沉率、静风射程与续航时间。',
    parameters: { type: 'object', additionalProperties: false, required: ['liftToDragRatio', 'altitudeM', 'speedMps'], properties: {
      liftToDragRatio: n('升阻比 L/D，>0'), altitudeM: n('可用的相对高度 (m)，>0'), speedMps: n('沿航迹空速 (m/s)，>0')
    } }, handler: (args) => M.glidePerformance(args)
  });
  api.registerTool({
    name: 'aero_mach_from_tas', title: '真空速换算马赫数', category: '空气动力学', risk: 'read',
    description: '理想气体声速 a=√(γRT)，由真空速和远场静温求马赫数。T 必须是静温（K），不是总温。',
    parameters: { type: 'object', additionalProperties: false, required: ['trueAirspeedMps', 'staticTemperatureK'], properties: {
      trueAirspeedMps: n('真空速 TAS (m/s)，≥0'), staticTemperatureK: n('远场静温 (K)，>0'), gamma: n('比热比 γ，默认 1.4'), gasConstantJkgK: n('气体常数 (J/(kg·K))，默认空气 287.05287')
    } }, handler: (args) => M.machFromTas(args)
  });
  api.registerTool({
    name: 'aero_ballistic_coefficient', title: '弹道系数 BC', category: '空气动力学', risk: 'read',
    description: '质量/阻力面积制弹道系数 BC=m/(Cd·A) 与截面密度。不同外弹道软件可能有单位制差异，需核对。',
    parameters: { type: 'object', additionalProperties: false, required: ['massKg', 'dragCoefficient', 'crossSectionAreaM2'], properties: {
      massKg: n('质量 (kg)，>0'), dragCoefficient: n('阻力系数 Cd，>0'), crossSectionAreaM2: n('参考阻力面积 (m²)，>0')
    } }, handler: (args) => M.ballisticCoefficient(args)
  });
  api.registerTool({
    name: 'aero_wing_loading', title: '翼载与全机重量', category: '空气动力学', risk: 'read',
    description: '由质量与机翼面积求标准重力重量、翼载 W/S（N/m² 与 kg/m²）。',
    parameters: { type: 'object', additionalProperties: false, required: ['massKg', 'wingAreaM2'], properties: { massKg: n('全机质量 (kg)，>0'), wingAreaM2: n('机翼参考面积 (m²)，>0') } }, handler: (args) => M.wingLoading(args)
  });
}
