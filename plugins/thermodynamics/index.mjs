// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import * as M from './math.mjs';
const n = (description, extra = {}) => ({ type: 'number', description, ...extra });
export default function register(api) {
  api.registerTool({
    name: 'thermo_conduction', title: '一维稳态导热', category: '热力学', risk: 'read',
    description: '平板一维稳态导热：由导热系数、面积、厚度与两侧温度求热流密度、热流率与热阻。常物性、无内热源。',
    parameters: { type: 'object', additionalProperties: false, required: ['thermalConductivityWmK', 'areaM2', 'thicknessM', 'hotTemperatureC', 'coldTemperatureC'], properties: {
      thermalConductivityWmK: n('导热系数 k (W/(m·K))，>0'), areaM2: n('垂直于热流面积 (m²)，>0'), thicknessM: n('厚度 (m)，>0'), hotTemperatureC: n('热面温度 (°C)'), coldTemperatureC: n('冷面温度 (°C)')
    } }, handler: (args) => M.heatConduction(args)
  });
  api.registerTool({
    name: 'thermo_convection', title: '牛顿冷却散热', category: '热力学', risk: 'read',
    description: '牛顿冷却定律 q=hA(Ts−T∞)：给定对流换热系数求热流密度与换热量。h 须由实验或 Nu 关联式事先获得。',
    parameters: { type: 'object', additionalProperties: false, required: ['heatTransferCoeffWm2K', 'areaM2', 'surfaceTemperatureC', 'fluidTemperatureC'], properties: {
      heatTransferCoeffWm2K: n('对流换热系数 h (W/(m²·K))，>0'), areaM2: n('换热面积 (m²)，>0'), surfaceTemperatureC: n('表面温度 (°C)'), fluidTemperatureC: n('流体主流温度 (°C)')
    } }, handler: (args) => M.heatConvection(args)
  });
  api.registerTool({
    name: 'thermo_radiation', title: '灰体净辐射', category: '热力学', risk: 'read',
    description: '灰体漫射小物体向大恒温包络的净辐射 q=εσA(Ts⁴−Tsur⁴)，温度输入为摄氏但内部换 K。不含太阳直射与光谱效应。',
    parameters: { type: 'object', additionalProperties: false, required: ['emissivity', 'areaM2', 'surfaceTemperatureC', 'surroundingsTemperatureC'], properties: {
      emissivity: n('发射率 ε，0–1', { minimum: 0, maximum: 1 }), areaM2: n('表面积 (m²)，>0'), surfaceTemperatureC: n('表面温度 (°C)'), surroundingsTemperatureC: n('包络/环境温度 (°C)')
    } }, handler: (args) => M.heatRadiation(args)
  });
  api.registerTool({
    name: 'thermo_ideal_gas_density', title: '理想气体密度', category: '热力学', risk: 'read',
    description: '理想气体状态方程求密度 ρ=pM/(RuT)、气体常数与比容。低压/高温气体近似，不替代真实气体物性库。',
    parameters: { type: 'object', additionalProperties: false, required: ['pressurePa', 'temperatureK', 'molarMassKgMol'], properties: {
      pressurePa: n('绝对压力 (Pa)，>0'), temperatureK: n('绝对温度 (K)，>0'), molarMassKgMol: n('摩尔质量 (kg/mol)，>0，例如空气 0.02897')
    } }, handler: (args) => M.idealGasDensity(args)
  });
  api.registerTool({
    name: 'thermo_sensible_heat', title: '显热计算', category: '热力学', risk: 'read',
    description: '常比热、无相变、无反应：Q=m·cp·ΔT。返回热量 (J 与 kJ)，ΔT 可负。',
    parameters: { type: 'object', additionalProperties: false, required: ['massKg', 'specificHeatJkgK', 'deltaTK'], properties: { massKg: n('质量 (kg)，>0'), specificHeatJkgK: n('定压/定容比热 (J/(kg·K))，>0'), deltaTK: n('温升 ΔT (K)，可负') } }, handler: (args) => M.sensibleHeat(args)
  });
  api.registerTool({
    name: 'thermo_carnot', title: '卡诺循环上限', category: '热力学', risk: 'read',
    description: '由高低温热源绝对温度求可逆卡诺热机效率、可逆制冷与热泵 COP 上限。仅理论极限。',
    parameters: { type: 'object', additionalProperties: false, required: ['hotTemperatureK', 'coldTemperatureK'], properties: { hotTemperatureK: n('高温热源温度 (K)，>0'), coldTemperatureK: n('低温热源温度 (K)，>0，且低于高温') } }, handler: (args) => M.carnot(args)
  });
  api.registerTool({
    name: 'thermo_brayton', title: '简单布雷顿循环', category: '热力学', risk: 'read',
    description: '标准空气布雷顿简单循环：给定压比、涡轮入口温度、压气机入口温度和等熵效率，求各状态温度、比功、背功比和热效率。常比热，忽略压损和冷却。',
    parameters: { type: 'object', additionalProperties: false, required: ['compressorPressureRatio', 'turbineInletTemperatureK'], properties: {
      compressorPressureRatio: n('压气机压比，>1'), turbineInletTemperatureK: n('涡轮入口总温 T3 (K)'),
      compressorInletTemperatureK: n('压气机入口 T1 (K)，默认 288.15'), gamma: n('比热比 γ，默认 1.4'),
      compressorEfficiency: n('压气机等熵效率，默认 0.85'), turbineEfficiency: n('涡轮等熵效率，默认 0.90')
    } }, handler: (args) => M.brayton(args)
  });
  api.registerTool({
    name: 'thermo_thermal_stress', title: '约束热应力', category: '热力学', risk: 'read',
    description: '线弹性材料受约束热膨胀：σ=E·α·ΔT·约束系数（默认完全约束），返回自由热应变和热应力 MPa。忽略屈服、蠕变和屈曲。',
    parameters: { type: 'object', additionalProperties: false, required: ['elasticModulusGPa', 'thermalExpansionPerK', 'deltaTK'], properties: {
      elasticModulusGPa: n('弹性模量 E (GPa)，>0'), thermalExpansionPerK: n('线热膨胀系数 α (1/K)，>0'), deltaTK: n('温差 ΔT (K)，可负'), constraintFactor: n('约束系数 0–1，默认 1（完全约束）', { minimum: 0, maximum: 1 })
    } }, handler: (args) => M.thermalStress(args)
  });
}
