// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import * as M from './math.mjs';
const n = (description, extra = {}) => ({ type: 'number', description, ...extra });
export default function register(api) {
  api.registerTool({
    name: 'phys_projectile', title: '真空抛体运动', category: '物理', risk: 'read',
    description: '由初速度、发射仰角与初始高度，求真空抛体的飞行时间、射程、最大高度和落地速度。忽略空气阻力、地球曲率与自转。',
    parameters: { type: 'object', additionalProperties: false, required: ['speedMps', 'angleDeg'], properties: {
      speedMps: n('初速度大小 (m/s)，>0'), angleDeg: n('相对水平面的仰角 (deg)，0–90', { minimum: 0, maximum: 90 }),
      initialHeightM: n('初始高度 (m)，默认 0', { minimum: 0 }), gravityMps2: n('重力加速度 (m/s²)，默认 9.80665')
    } }, handler: (args) => M.projectile(args)
  });
  api.registerTool({
    name: 'phys_newton_second', title: '牛顿第二定律', category: '物理', risk: 'read',
    description: '由质量与合力求质点加速度（F=ma），同时给出标准重力下的重量。仅惯性系质点模型。',
    parameters: { type: 'object', additionalProperties: false, required: ['massKg', 'forceN'], properties: { massKg: n('质量 (kg)，>0'), forceN: n('合力 (N)，带符号') } }, handler: (args) => M.newtonSecond(args)
  });
  api.registerTool({
    name: 'phys_mechanical_energy', title: '机械能分解', category: '物理', risk: 'read',
    description: '计算质点的动能、相对零势能面的重力势能与总机械能（J）及比能。保守重力场近似。',
    parameters: { type: 'object', additionalProperties: false, required: ['massKg', 'speedMps'], properties: {
      massKg: n('质量 (kg)，>0'), speedMps: n('速度大小 (m/s)'), heightM: n('相对零势能面的高度 (m)，默认 0'), gravityMps2: n('重力加速度 (m/s²)，默认 9.80665')
    } }, handler: (args) => M.mechanicalEnergy(args)
  });
  api.registerTool({
    name: 'phys_elastic_collision', title: '一维弹性碰撞', category: '物理', risk: 'read',
    description: '求两个质点在无外力的完全弹性正碰后的速度，并核对前后动量与动能守恒。一维、常质量。',
    parameters: { type: 'object', additionalProperties: false, required: ['mass1Kg', 'velocity1Mps', 'mass2Kg', 'velocity2Mps'], properties: {
      mass1Kg: n('1号质量 (kg)，>0'), velocity1Mps: n('1号碰前速度 (m/s)，带符号'), mass2Kg: n('2号质量 (kg)，>0'), velocity2Mps: n('2号碰前速度 (m/s)，带符号')
    } }, handler: (args) => M.elasticCollision1D(args)
  });
  api.registerTool({
    name: 'phys_relativity', title: '狭义相对论效应', category: '物理', risk: 'read',
    description: '由惯性系相对速度求 β、洛伦兹因子、时间膨胀/长度收缩比例，以及静能、相对论动能。速度必须小于光速。',
    parameters: { type: 'object', additionalProperties: false, required: ['speedMps'], properties: { speedMps: n('相对速度 (m/s)，0≤v<c'), restMassKg: n('静质量 (kg)，默认 1', { minimum: 0 }) } }, handler: (args) => M.relativity(args)
  });
  api.registerTool({
    name: 'phys_spring_mass_frequency', title: '弹簧质量固有频率', category: '物理', risk: 'read',
    description: '单自由度无阻尼/欠阻尼弹簧-质量系统的固有频率、周期与阻尼频率。用于振动物理初估，不含模态分析。',
    parameters: { type: 'object', additionalProperties: false, required: ['massKg', 'stiffnessNPerM'], properties: {
      massKg: n('质量 (kg)，>0'), stiffnessNPerM: n('弹簧刚度 (N/m)，>0'), dampingRatio: n('阻尼比 ζ，0–1，默认 0', { minimum: 0, maximum: 1 })
    } }, handler: (args) => M.springMassFrequency(args)
  });
  api.registerTool({
    name: 'phys_impulse_force', title: '冲量与平均推力', category: '物理', risk: 'read',
    description: '由质量、速度增量与作用时间，按 Δp=mΔv 求冲量和恒力假设下的平均力/平均推力大小。',
    parameters: { type: 'object', additionalProperties: false, required: ['massKg', 'deltaVMps', 'burnTimeSec'], properties: { massKg: n('质量 (kg)，>0'), deltaVMps: n('速度增量 (m/s)，带符号'), burnTimeSec: n('作用时间 (s)，>0') } }, handler: (args) => M.impulseForce(args)
  });
  api.registerTool({
    name: 'phys_circular_motion', title: '匀速圆周运动', category: '物理', risk: 'read',
    description: '由半径与转速求角速度、线速度、向心加速度（m/s² 与 g）、周期。用于离心/旋转部件基础核算。',
    parameters: { type: 'object', additionalProperties: false, required: ['radiusM', 'rpm'], properties: { radiusM: n('旋转半径 (m)，>0'), rpm: n('转速 (rpm)，>0') } }, handler: (args) => M.circularMotion(args)
  });
}
