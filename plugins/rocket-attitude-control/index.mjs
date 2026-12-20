// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import * as M from './math.mjs';
const defs = [
  {
    "name": "tvc_control_moment",
    "title": "TVC 摆角侧向力与控制力矩",
    "fn": "tvcControlMoment",
    "description": "推力矢量控制：由推力、万向节摆角、摆心到质心臂长求侧向分力、轴向分力和俯仰/偏航控制力矩。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "thrustN",
        "gimbalDeflectionDeg",
        "gimbalPivotToCgM"
      ],
      "properties": {
        "thrustN": {
          "type": "number",
          "description": "真空/稳态推力 T (N)，>0"
        },
        "gimbalDeflectionDeg": {
          "type": "number",
          "description": "万向节摆角 δ (°)，符号代表摆动方向"
        },
        "gimbalPivotToCgM": {
          "type": "number",
          "description": "万向节枢轴到质心轴向力臂 L (m)，>0"
        }
      }
    }
  },
  {
    "name": "tvc_required_deflection",
    "title": "TVC 所需摆角与权限校核",
    "fn": "tvcRequiredDeflection",
    "description": "由所需控制力矩、推力和力臂反解所需摆角，并判断是否超出几何极限和舵机/作动器限位。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "requiredControlMomentNm",
        "thrustN",
        "gimbalPivotToCgM"
      ],
      "properties": {
        "requiredControlMomentNm": {
          "type": "number",
          "description": "所需控制力矩 (N·m)，可为负"
        },
        "thrustN": {
          "type": "number",
          "description": "推力 T (N)，>0"
        },
        "gimbalPivotToCgM": {
          "type": "number",
          "description": "摆心到质心力臂 L (m)，>0"
        },
        "maxGimbalDeflectionDeg": {
          "type": "number",
          "description": "硬件最大允许摆角 (°)，默认 15"
        }
      }
    }
  },
  {
    "name": "tvc_actuator_force",
    "title": "TVC 作动器所需推力",
    "fn": "tvcActuatorForce",
    "description": "由所需万向节力矩、作动器力臂和机械效率求作动器输出力；可选最大力进行裕度校核。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "requiredGimbalTorqueNm",
        "actuatorMomentArmM"
      ],
      "properties": {
        "requiredGimbalTorqueNm": {
          "type": "number",
          "description": "所需万向节力矩 (N·m)，≥0"
        },
        "actuatorMomentArmM": {
          "type": "number",
          "description": "作动器对摆轴的有效力臂 (m)，>0"
        },
        "mechanicalEfficiency": {
          "type": "number",
          "description": "机械效率 η，默认 0.9，≤1"
        },
        "maxActuatorForceN": {
          "type": "number",
          "description": "可选：作动器最大输出力 (N)，>0"
        }
      }
    }
  },
  {
    "name": "att_rcs_moment",
    "title": "RCS 喷嘴组控制力矩",
    "fn": "rcsMoment",
    "description": "由单个喷嘴推力、同向开启喷嘴数与力臂求总推力及控制力矩。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "forcePerJetN",
        "activeJetCount",
        "momentArmM"
      ],
      "properties": {
        "forcePerJetN": {
          "type": "number",
          "description": "单个喷嘴推力 (N)，≥0"
        },
        "activeJetCount": {
          "type": "number",
          "description": "同向开启喷嘴数（整数），≥1"
        },
        "momentArmM": {
          "type": "number",
          "description": "喷流合力对质心的力臂 (m)，>0"
        }
      }
    }
  },
  {
    "name": "att_rcs_propellant_budget",
    "title": "RCS 推进剂消耗预算",
    "fn": "rcsPropellantBudget",
    "description": "由喷嘴力、数量、力臂、占空比、工作时间、比冲求 RCS 总冲量、平均控制力矩和所需推进剂（含余量）。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "forcePerJetN",
        "jetCount",
        "momentArmM",
        "dutyCycle",
        "durationS",
        "specificImpulseS"
      ],
      "properties": {
        "forcePerJetN": {
          "type": "number",
          "description": "单个喷嘴推力 (N)，≥0"
        },
        "jetCount": {
          "type": "number",
          "description": "同时开启的喷嘴数（整数）"
        },
        "momentArmM": {
          "type": "number",
          "description": "力臂 (m)，>0"
        },
        "dutyCycle": {
          "type": "number",
          "description": "总任务时间内等效占空比 0–1"
        },
        "durationS": {
          "type": "number",
          "description": "任务时间 (s)，≥0"
        },
        "specificImpulseS": {
          "type": "number",
          "description": "推进剂比冲 Isp (s)，>0（请填实际推进剂）"
        },
        "propellantReservePercent": {
          "type": "number",
          "description": "推进剂余量百分比，默认 20"
        }
      }
    }
  },
  {
    "name": "att_quat_to_euler",
    "title": "四元数→ZYX 欧拉角",
    "fn": "quatToEuler",
    "description": "单位/非单位四元数 (w,x,y,z) 转 ZYX 内旋 roll/pitch/yaw（度与弧度），带归一化与万向节锁提示。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "qw",
        "qx",
        "qy",
        "qz"
      ],
      "properties": {
        "qw": {
          "type": "number",
          "description": "标量 w"
        },
        "qx": {
          "type": "number",
          "description": "x 分量"
        },
        "qy": {
          "type": "number",
          "description": "y 分量"
        },
        "qz": {
          "type": "number",
          "description": "z 分量"
        }
      }
    }
  },
  {
    "name": "att_euler_to_quat",
    "title": "ZYX 欧拉角→四元数",
    "fn": "eulerToQuat",
    "description": "输入 roll/pitch/yaw 度数，输出 Hamilton 四元数 (w,x,y,z)，约定与 ZYX 内旋逆映射匹配。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "rollDeg",
        "pitchDeg",
        "yawDeg"
      ],
      "properties": {
        "rollDeg": {
          "type": "number",
          "description": "滚转角 roll (°)"
        },
        "pitchDeg": {
          "type": "number",
          "description": "俯仰角 pitch (°)"
        },
        "yawDeg": {
          "type": "number",
          "description": "偏航角 yaw (°)"
        }
      }
    }
  },
  {
    "name": "att_wind_disturbance_moment",
    "title": "阵风/侧风气动力矩估算",
    "fn": "windDisturbanceMoment",
    "description": "由动压、参考面积、横向力系数和力臂估侧向风扰力与力矩。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "dynamicPressurePa",
        "referenceAreaM2",
        "lateralForceCoefficient",
        "momentArmM"
      ],
      "properties": {
        "dynamicPressurePa": {
          "type": "number",
          "description": "动压 q (Pa)，>0"
        },
        "referenceAreaM2": {
          "type": "number",
          "description": "参考面积 S (m²)，>0"
        },
        "lateralForceCoefficient": {
          "type": "number",
          "description": "横向力系数 C（按 S 与 q 定义，含符号）"
        },
        "momentArmM": {
          "type": "number",
          "description": "力臂 (m)，>0"
        }
      }
    }
  },
  {
    "name": "att_angular_accel",
    "title": "姿态轴角加速度/角速率/转角",
    "fn": "attitudeAngularAccel",
    "description": "定力矩、定惯量细长刚体：由净力矩、惯量、初角速度和时间求角加速度、末角速度与转角。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "appliedMomentNm",
        "inertiaKgM2",
        "durationS"
      ],
      "properties": {
        "appliedMomentNm": {
          "type": "number",
          "description": "净控制力矩 (N·m)"
        },
        "inertiaKgM2": {
          "type": "number",
          "description": "该轴转动惯量 (kg·m²)，>0"
        },
        "durationS": {
          "type": "number",
          "description": "持续时间 (s)，≥0"
        },
        "initialAngularRateDegS": {
          "type": "number",
          "description": "初始角速度 (°/s)，默认 0"
        }
      }
    }
  },
  {
    "name": "att_control_authority_margin",
    "title": "控制权限/扰动裕度",
    "fn": "controlAuthorityMargin",
    "description": "比较可用控制力矩与扰动力矩，输出权限比、要求力矩和额外权限。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "availableControlMomentNm",
        "disturbanceMomentNm"
      ],
      "properties": {
        "availableControlMomentNm": {
          "type": "number",
          "description": "可用最大控制力矩 (N·m)，>0"
        },
        "disturbanceMomentNm": {
          "type": "number",
          "description": "最大扰动力矩 (N·m)，>0"
        },
        "requiredMarginFactor": {
          "type": "number",
          "description": "要求权限倍率 k，默认 2"
        }
      }
    }
  },
  {
    "name": "att_cylinder_inertia",
    "title": "均质圆柱惯量（火箭一级近似）",
    "fn": "cylinderInertia",
    "description": "均质实心圆柱绕纵轴与横向主轴的转动惯量：Iz=½mR²，Ix=Iy=m(3R²+L²)/12。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "massKg",
        "radiusM",
        "lengthM"
      ],
      "properties": {
        "massKg": {
          "type": "number",
          "description": "质量 m (kg)，>0"
        },
        "radiusM": {
          "type": "number",
          "description": "半径 R (m)，>0"
        },
        "lengthM": {
          "type": "number",
          "description": "长度 L (m)，>0"
        }
      }
    }
  },
  {
    "name": "att_quat_rotate_vector",
    "title": "四元数旋转三维矢量",
    "fn": "quatRotateVector",
    "description": "用 Hamilton 四元数 q 主动旋转向量 v（v′=qvq*），输入机体系分量输出惯性系/目标系分量。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "qw",
        "qx",
        "qy",
        "qz",
        "vectorX",
        "vectorY",
        "vectorZ"
      ],
      "properties": {
        "qw": {
          "type": "number",
          "description": "标量 w"
        },
        "qx": {
          "type": "number",
          "description": "x 分量"
        },
        "qy": {
          "type": "number",
          "description": "y 分量"
        },
        "qz": {
          "type": "number",
          "description": "z 分量"
        },
        "vectorX": {
          "type": "number",
          "description": "向量 x"
        },
        "vectorY": {
          "type": "number",
          "description": "向量 y"
        },
        "vectorZ": {
          "type": "number",
          "description": "向量 z"
        }
      }
    }
  }
];
export default function register(api) { for (const d of defs) api.registerTool({ ...d, category: '火箭姿态控制', risk: 'read', handler: (args) => M[d.fn](args) }); }
