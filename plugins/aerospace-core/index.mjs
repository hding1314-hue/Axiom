// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import * as M from './math.mjs';

const number = (description, extra = {}) => ({ type: 'number', description, ...extra });

export default function register(api) {
  api.registerTool({
    name: 'aero_rocket_equation', title: '齐奥尔科夫斯基火箭方程', category: '推进', risk: 'read',
    description: '按理想齐奥尔科夫斯基公式计算单级或多级火箭的总速度增量与逐级质量。用于 Δv 预算初算；不包含气动阻力、重力损失与有限推力效应。参数按飞行顺序（第一级在前）。',
    parameters: { type: 'object', additionalProperties: false, required: ['stages', 'payloadMassKg'], properties: {
      payloadMassKg: number('最终有效载荷质量 (kg)，可为 0', { minimum: 0 }),
      stages: { type: 'array', minItems: 1, description: '从第一级到最末级（上面级）排列', items: { type: 'object', additionalProperties: false, required: ['dryMassKg', 'propellantMassKg', 'ispSec'], properties: {
        name: { type: 'string', description: '级名' }, dryMassKg: number('该级干质量 (kg)，不含推进剂与上面级'), propellantMassKg: number('该级可用推进剂质量 (kg)'), ispSec: number('该级等效比冲 (s)') } } }
    } }, handler: (args) => M.rocketEquation(args)
  });
  api.registerTool({
    name: 'aero_orbit_circular', title: '圆轨道参数', category: '轨道', risk: 'read',
    description: '由圆轨道高度计算中心半径、环绕速度、轨道周期、逃逸速度及逃逸所需 Δv。默认地球常数；支持自定义中心天体半径与 μ。',
    parameters: { type: 'object', additionalProperties: false, required: ['altitudeKm'], properties: { altitudeKm: number('距参考球面的高度 (km)', { minimum: 0 }), bodyRadiusKm: number('中心天体参考半径 (km)，默认 6378.137'), muKm3S2: number('引力参数 (km³/s²)，默认 398600.4418') } }, handler: (args) => M.orbitCircular(args)
  });
  api.registerTool({
    name: 'aero_hohmann_transfer', title: '霍曼转移预算', category: '轨道', risk: 'read',
    description: '计算两个共面圆轨道之间的理想霍曼转移：两次切向速度脉冲、总 Δv、转移时间与出发时目标领先角。默认地球，输入的是高度（km）。',
    parameters: { type: 'object', additionalProperties: false, required: ['startAltitudeKm', 'targetAltitudeKm'], properties: { startAltitudeKm: number('起始圆轨道高度 (km)', { minimum: 0 }), targetAltitudeKm: number('目标圆轨道高度 (km)', { minimum: 0 }), bodyRadiusKm: number('中心天体半径 (km)，默认地球'), muKm3S2: number('引力参数 (km³/s²)，默认地球') } }, handler: (args) => M.hohmannTransfer(args)
  });
  api.registerTool({
    name: 'aero_orbit_elements', title: '状态向量转轨道根数', category: '轨道', risk: 'read',
    description: '把惯性系下的位置、速度矢量 (km, km/s) 转为经典轨道根数：半长轴、偏心率、倾角、RAAN、近地点幅角、真近点角、周期等。默认地球 μ。',
    parameters: { type: 'object', additionalProperties: false, required: ['positionKm', 'velocityKmS'], properties: { positionKm: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description: '[x,y,z] km' }, velocityKmS: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description: '[vx,vy,vz] km/s' }, muKm3S2: number('引力参数 (km³/s²)，默认地球') } }, handler: (args) => M.orbitElementsFromState(args)
  });
  api.registerTool({
    name: 'aero_isa_atmosphere', title: '标准大气 ISA', category: '大气', risk: 'read',
    description: 'U.S. Standard Atmosphere 1976 0–86 km：输入几何高度 (m) 得温度、压强、密度、声速与动力黏度。输入按几何高度，内部换算为位势高度。',
    parameters: { type: 'object', additionalProperties: false, required: ['altitudeM'], properties: { altitudeM: number('几何高度 (m)，0–86000', { minimum: 0, maximum: 86000 }) } }, handler: (args) => M.isaAtmosphere(args)
  });
  api.registerTool({
    name: 'aero_isentropic_flow', title: '等熵可压缩流', category: '气动', risk: 'read',
    description: '给定马赫数与比热比，返回总静温度/压力/密度比、A/A*、临界比；可选输入静温得声速与速度。等熵理想气体假设。',
    parameters: { type: 'object', additionalProperties: false, required: ['mach'], properties: { mach: number('马赫数 0–20', { minimum: 0, maximum: 20 }), gamma: number('比热比，默认 1.4'), staticTemperatureK: number('可选：静温 (K)') } }, handler: (args) => M.isentropicFlow(args)
  });
  api.registerTool({
    name: 'aero_rocket_nozzle', title: '一维等熵喷管估算', category: '推进', risk: 'read',
    description: '一维等熵定比热理想喷管：由燃烧室总压/总温、推力室喉部面积、喷管面积比与环境压力，求出口马赫数、出口状态、质量流量、推力与比冲。用于概念级估算，不替代热化学平衡计算或试验。',
    parameters: { type: 'object', additionalProperties: false, required: ['chamberPressurePa', 'chamberTemperatureK', 'throatAreaM2'], properties: { chamberPressurePa: number('燃烧室总压 (Pa)'), chamberTemperatureK: number('燃烧室总温 (K)'), gamma: number('比热比，默认 1.2'), molarMassKgPerMol: number('燃气摩尔质量 (kg/mol)，默认 0.022'), throatAreaM2: number('喉部面积 (m²)'), exitAreaRatio: number('出口/喉部面积比 Ae/At，默认 10'), ambientPressurePa: number('环境压力 (Pa)，默认 101325；真空填 0') } }, handler: (args) => M.rocketNozzle(args)
  });
  api.registerTool({
    name: 'aero_unit_convert', title: '工程单位换算', category: '通用', risk: 'read',
    description: '换算常用航空工程单位。长度 m/km/cm/mm/in/ft/nmi/mi；质量 kg/g/t/lb/oz；力 N/kN/lbf/kgf；压力 Pa/kPa/MPa/GPa/bar/atm/psi/torr；速度 m/s/km/s/km/h/ft/s/mph/knot；密度 kg/m3/g/cm3/lb/ft3；能量 J/kJ/MJ/Wh/kWh；功率 W/kW/MW/hp；时间 s/ms/min/h/day；角度 rad/deg/arcmin/arcsec；面积 m2/cm2/km2/in2/ft2；温度 K/degC/degF。',
    parameters: { type: 'object', additionalProperties: false, required: ['value', 'from', 'to'], properties: { value: number('待换算数值'), from: { type: 'string', description: '源单位名称，如 kPa' }, to: { type: 'string', description: '目标单位名称，如 psi' } } }, handler: (args) => M.unitConvert(args)
  });
  api.registerTool({
    name: 'aero_mass_budget', title: '质量预算表', category: '系统', risk: 'read',
    description: '按条目汇总质量预算（质量×数量×(1+余量%)），可给目标质量判断是否超重。返回分项小计、总余量与目标占用率。',
    parameters: { type: 'object', additionalProperties: false, required: ['items'], properties: { targetMassKg: number('可选：目标质量 (kg)'), items: { type: 'array', minItems: 1, items: { type: 'object', additionalProperties: false, required: ['name', 'massKg'], properties: { name: { type: 'string' }, massKg: number('单件质量 kg'), quantity: number('数量，默认 1'), marginPct: number('该项余量百分比，例如 20 表示 +20%') } } } } }, handler: (args) => M.massBudget(args)
  });
  api.registerTool({
    name: 'aero_link_budget', title: '无线链路预算', category: '测控通信', risk: 'read',
    description: '点对点自由空间链路预算：FSPL、EIRP、接收功率、C/N0、Eb/N0（给系统噪声温度与数据率）。不计雨衰、极化与实现损失。',
    parameters: { type: 'object', additionalProperties: false, required: ['frequencyMHz', 'distanceKm', 'txPowerW'], properties: { frequencyMHz: number('载波频率 (MHz)'), distanceKm: number('链路距离 (km)'), txPowerW: number('发射功率 (W)'), txAntennaGainDbi: number('发射天线增益 (dBi)，默认 0'), rxAntennaGainDbi: number('接收天线增益 (dBi)，默认 0'), otherLossDb: number('其它损耗 (dB)，默认 0'), systemNoiseTemperatureK: number('系统噪声温度 (K)，默认 300'), dataRateKbps: number('数据率 (kbps)，默认 1000') } }, handler: (args) => M.linkBudget(args)
  });
}
