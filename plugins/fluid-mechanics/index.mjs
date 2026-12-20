// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import * as M from './math.mjs';
const n = (description, extra = {}) => ({ type: 'number', description, ...extra });
export default function register(api) {
  api.registerTool({
    name: 'fluid_reynolds_number', title: '雷诺数', category: '流体力学', risk: 'read',
    description: '由密度、速度、特征长度与动力黏度求雷诺数和运动黏度。本工具不自动判定流态（临界值取决于几何）。',
    parameters: { type: 'object', additionalProperties: false, required: ['densityKgM3', 'speedMps', 'lengthM', 'dynamicViscosityPaS'], properties: {
      densityKgM3: n('流体密度 (kg/m³)，>0'), speedMps: n('特征速度 (m/s)，≥0'), lengthM: n('特征长度 (m)，如管径/弦长/板长，>0'), dynamicViscosityPaS: n('动力黏度 (Pa·s)，>0')
    } }, handler: (args) => M.reynoldsNumber(args)
  });
  api.registerTool({
    name: 'fluid_pipe_darcy', title: '圆管达西阻力', category: '流体力学', risk: 'read',
    description: '不可压缩圆管充分发展流：由流量、管径、长度、粗糙度和物性求 Re、达西摩擦因子、沿程损失、压降与泵功率。忽略局部损失。',
    parameters: { type: 'object', additionalProperties: false, required: ['densityKgM3', 'dynamicViscosityPaS', 'diameterM', 'lengthM', 'roughnessM', 'flowRateM3S'], properties: {
      densityKgM3: n('密度 (kg/m³)，>0'), dynamicViscosityPaS: n('动力黏度 (Pa·s)，>0'), diameterM: n('管内径 (m)，>0'), lengthM: n('管长 (m)，>0'), roughnessM: n('绝对粗糙度 (m)，≥0'),
      flowRateM3S: n('体积流量 (m³/s)，>0'), elevationRiseM: n('出口相对入口高差 (m)，默认 0，可负')
    } }, handler: (args) => M.pipeDarcy(args)
  });
  api.registerTool({
    name: 'fluid_venturi', title: '文丘里压差', category: '流体力学', risk: 'read',
    description: '不可压缩理想一维文丘里管：由上下游直径与流量求流速、直径比与理论收缩段压差。无损失，实际需 Cd 标定。',
    parameters: { type: 'object', additionalProperties: false, required: ['upstreamDiameterM', 'throatDiameterM', 'flowRateM3S', 'densityKgM3'], properties: {
      upstreamDiameterM: n('上游直径 (m)，>0'), throatDiameterM: n('喉部直径 (m)，必须小于上游直径'), flowRateM3S: n('体积流量 (m³/s)，>0'), densityKgM3: n('密度 (kg/m³)，>0')
    } }, handler: (args) => M.venturi(args)
  });
  api.registerTool({
    name: 'fluid_drag', title: '气动阻力与功率', category: '流体力学', risk: 'read',
    description: '由密度、速度、阻力系数和参考面积求动压、阻力 D=q·Cd·A 与阻力功率。Cd 与参考面积须同一口径。',
    parameters: { type: 'object', additionalProperties: false, required: ['densityKgM3', 'speedMps', 'dragCoefficient', 'referenceAreaM2'], properties: {
      densityKgM3: n('密度 (kg/m³)，>0'), speedMps: n('相对速度 (m/s)，≥0'), dragCoefficient: n('阻力系数 Cd，>0'), referenceAreaM2: n('参考面积 A (m²)，>0')
    } }, handler: (args) => M.fluidDrag(args)
  });
  api.registerTool({
    name: 'fluid_terminal_velocity', title: '终端速度', category: '流体力学', risk: 'read',
    description: '常 Cd、零浮力假设下，由质量、阻力系数、迎风面积与密度求重力-二次阻力平衡的终端速度。',
    parameters: { type: 'object', additionalProperties: false, required: ['massKg', 'dragCoefficient', 'referenceAreaM2', 'densityKgM3'], properties: {
      massKg: n('质量 (kg)，>0'), dragCoefficient: n('阻力系数 Cd，>0'), referenceAreaM2: n('参考面积 (m²)，>0'), densityKgM3: n('密度 (kg/m³)，>0'), gravityMps2: n('重力加速度 (m/s²)，默认 9.80665')
    } }, handler: (args) => M.terminalVelocity(args)
  });
  api.registerTool({
    name: 'fluid_flat_plate', title: '平板边界层估算', category: '流体力学', risk: 'read',
    description: '光滑零压力梯度平板：由 Re 判层流（Blasius）或湍流幂律近似，求末端边界层厚度、平均/局部摩擦系数与单位宽度摩阻。不积分转捩区。',
    parameters: { type: 'object', additionalProperties: false, required: ['densityKgM3', 'velocityMps', 'lengthM', 'dynamicViscosityPaS'], properties: {
      densityKgM3: n('密度 (kg/m³)，>0'), velocityMps: n('来流速度 (m/s)，>0'), lengthM: n('平板长度 (m)，>0'), dynamicViscosityPaS: n('动力黏度 (Pa·s)，>0'), transitionReynolds: n('转捩判定 Re（默认 500000）')
    } }, handler: (args) => M.boundaryLayerFlatPlate(args)
  });
  api.registerTool({
    name: 'fluid_orifice_flow', title: '孔口出流', category: '流体力学', risk: 'read',
    description: '不可压缩薄壁小孔出流：Q=Cd·A·√(2Δp/ρ)，返回流量和质量流量。Cd 需按孔型与 Re 标定。',
    parameters: { type: 'object', additionalProperties: false, required: ['diameterM', 'pressureDropPa', 'densityKgM3'], properties: {
      diameterM: n('孔口直径 (m)，>0'), pressureDropPa: n('孔口前后压差 (Pa)，≥0'), densityKgM3: n('密度 (kg/m³)，>0'), dischargeCoefficient: n('流量系数 Cd，0–1，默认 0.61', { minimum: 0, maximum: 1 })
    } }, handler: (args) => M.orificeFlow(args)
  });
  api.registerTool({
    name: 'fluid_hydraulic_power', title: '水力功率与轴功率', category: '流体力学', risk: 'read',
    description: 'P_hyd=ρgQH 求水力功率，并按效率求泵/压缩机轴功率（不可压缩近似）。',
    parameters: { type: 'object', additionalProperties: false, required: ['flowRateM3S', 'densityKgM3', 'headM'], properties: {
      flowRateM3S: n('体积流量 (m³/s)，>0'), densityKgM3: n('密度 (kg/m³)，>0'), headM: n('扬程 (m)，>0'), efficiency: n('总效率 (0–1]，默认 1', { minimum: 0, maximum: 1 })
    } }, handler: (args) => M.hydraulicPower(args)
  });
}
