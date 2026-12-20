// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import * as M from './math.mjs';
const defs = [
  {
    "name": "rf_dbm_to_watts",
    "title": "dBm 转瓦特/毫瓦/有效值电压",
    "fn": "dbmToWatts",
    "description": "由 dBm 功率求瓦特、毫瓦和给定负载阻抗下的正弦有效值电压。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "powerDbm"
      ],
      "properties": {
        "powerDbm": {
          "type": "number",
          "description": "功率 (dBm)，以 1mW 为参考"
        },
        "impedanceOhm": {
          "type": "number",
          "description": "负载阻抗 (Ω)，默认 50"
        }
      }
    }
  },
  {
    "name": "rf_watts_to_dbm",
    "title": "瓦特转 dBm",
    "fn": "wattsToDbm",
    "description": "由正功率 W 求 dBm 和 mW。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "powerWatts"
      ],
      "properties": {
        "powerWatts": {
          "type": "number",
          "description": "功率 (W)，>0"
        }
      }
    }
  },
  {
    "name": "rf_fspl",
    "title": "自由空间路径损耗 FSPL",
    "fn": "freeSpacePathLoss",
    "description": "由距离 (km)、频率 (MHz) 计算自由空间路径损耗 dB、波长。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "distanceKm",
        "frequencyMHz"
      ],
      "properties": {
        "distanceKm": {
          "type": "number",
          "description": "视距距离 (km)，>0"
        },
        "frequencyMHz": {
          "type": "number",
          "description": "频率 (MHz)，>0"
        }
      }
    }
  },
  {
    "name": "rf_friis_received_power",
    "title": "Friis 接收功率与链路余量",
    "fn": "friisReceivedPower",
    "description": "由发射功率、双端天线增益、距离、频率、其他损耗与可选接收灵敏度求接收功率和链路余量。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "txPowerDbm",
        "distanceKm",
        "frequencyMHz"
      ],
      "properties": {
        "txPowerDbm": {
          "type": "number",
          "description": "发射功率 Pt (dBm)"
        },
        "txAntennaGainDbi": {
          "type": "number",
          "description": "发射天线增益 Gt (dBi)，默认 0"
        },
        "rxAntennaGainDbi": {
          "type": "number",
          "description": "接收天线增益 Gr (dBi)，默认 0"
        },
        "distanceKm": {
          "type": "number",
          "description": "距离 (km)，>0"
        },
        "frequencyMHz": {
          "type": "number",
          "description": "频率 (MHz)，>0"
        },
        "otherLossesDb": {
          "type": "number",
          "description": "其他损耗 (dB，正值表示损耗)，默认 0"
        },
        "receiverSensitivityDbm": {
          "type": "number",
          "description": "可选：接收灵敏度 (dBm)，给定时计算 linkMarginDb/linkClosed"
        }
      }
    }
  },
  {
    "name": "rf_parabolic_antenna",
    "title": "抛物面天线增益与波束宽度",
    "fn": "parabolicAntenna",
    "description": "由口径 D、频率、效率估算抛物面天线增益 dBi、有效口径面积和 3dB 半功率波束宽度 (70λ/D)。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "diameterM",
        "frequencyMHz"
      ],
      "properties": {
        "diameterM": {
          "type": "number",
          "description": "口径直径 D (m)，>0"
        },
        "frequencyMHz": {
          "type": "number",
          "description": "频率 (MHz)，>0"
        },
        "efficiency": {
          "type": "number",
          "description": "口径效率 η，默认 0.55，≤1"
        }
      }
    }
  },
  {
    "name": "rf_wavelength_antenna",
    "title": "频率→波长与基本天线尺寸",
    "fn": "wavelengthAntenna",
    "description": "由频率 MHz 算自由空间波长、1/4λ 单极子、1/2λ 偶极子、全波环与 5/8λ 鞭长参考值。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "frequencyMHz"
      ],
      "properties": {
        "frequencyMHz": {
          "type": "number",
          "description": "频率 (MHz)，>0"
        }
      }
    }
  },
  {
    "name": "rf_fresnel_zone",
    "title": "第一菲涅耳区半径与净空",
    "fn": "fresnelZone",
    "description": "沿路径给定点的第一菲涅耳区半径、建议 60% 净空和路径中点半径。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "distanceKm",
        "frequencyMHz"
      ],
      "properties": {
        "distanceKm": {
          "type": "number",
          "description": "路径总距离 (km)，>0"
        },
        "frequencyMHz": {
          "type": "number",
          "description": "频率 (MHz)，>0"
        },
        "pointFraction": {
          "type": "number",
          "description": "考察点距发射端的比例 (0–1)，默认 0.5 中点"
        }
      }
    }
  },
  {
    "name": "rf_radio_horizon",
    "title": "无线电视距/无线覆盖几何极限",
    "fn": "radioHorizon",
    "description": "光滑地球、标准折射 k=4/3 下两端高度对应的发射/接收距离与总视距 (km)。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "txHeightM",
        "rxHeightM"
      ],
      "properties": {
        "txHeightM": {
          "type": "number",
          "description": "发射天线高度 (m)，≥0"
        },
        "rxHeightM": {
          "type": "number",
          "description": "接收天线高度 (m)，≥0"
        },
        "effectiveEarthRadiusFactor": {
          "type": "number",
          "description": "有效地球半径因子 k，默认 4/3"
        },
        "earthRadiusM": {
          "type": "number",
          "description": "地球半径 (m)，默认 6371000"
        }
      }
    }
  },
  {
    "name": "rf_doppler_shift",
    "title": "多普勒频移与观测频率",
    "fn": "dopplerShift",
    "description": "由中心频率 MHz、相对速度 m/s 与视线夹角求多普勒频移 Hz、距离率和接收频率。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "frequencyMHz",
        "relativeVelocityMps"
      ],
      "properties": {
        "frequencyMHz": {
          "type": "number",
          "description": "中心频率 (MHz)，>0"
        },
        "relativeVelocityMps": {
          "type": "number",
          "description": "相对速度 (m/s)，正为接近（角度 0 时）"
        },
        "angleDeg": {
          "type": "number",
          "description": "速度矢量与视距夹角 θ (°)，默认 0=迎面接近"
        }
      }
    }
  },
  {
    "name": "rf_two_stage_noise_figure",
    "title": "两级级联噪声系数 Friis",
    "fn": "twoStageNoiseFigure",
    "description": "由第一级增益/噪声系数与第二级噪声系数求总噪声系数、NF dB、等效输入噪声温度。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "firstStageGainDb",
        "firstStageNoiseFigureDb",
        "secondStageNoiseFigureDb"
      ],
      "properties": {
        "firstStageGainDb": {
          "type": "number",
          "description": "第一级增益 (dB)"
        },
        "firstStageNoiseFigureDb": {
          "type": "number",
          "description": "第一级噪声系数 NF1 (dB)，≥0"
        },
        "secondStageNoiseFigureDb": {
          "type": "number",
          "description": "第二级噪声系数 NF2 (dB)，≥0"
        }
      }
    }
  },
  {
    "name": "rf_receiver_sensitivity",
    "title": "接收灵敏度预算",
    "fn": "receiverSensitivity",
    "description": "由带宽、噪声系数、所需 SNR 求热噪声底 kTB、噪声底+NF 与接收灵敏度 dBm。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "bandwidthHz",
        "noiseFigureDb",
        "requiredSnrDb"
      ],
      "properties": {
        "bandwidthHz": {
          "type": "number",
          "description": "接收机等效噪声带宽 (Hz)，>0"
        },
        "noiseFigureDb": {
          "type": "number",
          "description": "接收机噪声系数 NF (dB)，≥0"
        },
        "requiredSnrDb": {
          "type": "number",
          "description": "解调所需 SNR (dB)"
        },
        "temperatureK": {
          "type": "number",
          "description": "参考噪声温度 (K)，默认 290"
        }
      }
    }
  },
  {
    "name": "rf_vswr_mismatch",
    "title": "VSWR 反射损耗与失配损耗",
    "fn": "vswrMismatch",
    "description": "由电压驻波比 VSWR 求反射系数、反射功率比例、回波损耗 dB 和失配损耗 dB。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "vswr"
      ],
      "properties": {
        "vswr": {
          "type": "number",
          "description": "电压驻波比 VSWR，≥1"
        }
      }
    }
  },
  {
    "name": "rf_link_margin",
    "title": "自由空间链路余量（单程）",
    "fn": "rfLinkMargin",
    "description": "由发射功率、双端增益、频率、距离、接收灵敏度与其他损耗，计算 Pr 与链路余量 linkMargin。",
    "parameters": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "txPowerDbm",
        "frequencyMHz",
        "distanceKm",
        "receiverSensitivityDbm"
      ],
      "properties": {
        "txPowerDbm": {
          "type": "number",
          "description": "发射功率 (dBm)"
        },
        "txAntennaGainDbi": {
          "type": "number",
          "description": "发射天线增益 (dBi)，默认 0"
        },
        "rxAntennaGainDbi": {
          "type": "number",
          "description": "接收天线增益 (dBi)，默认 0"
        },
        "frequencyMHz": {
          "type": "number",
          "description": "频率 (MHz)，>0"
        },
        "distanceKm": {
          "type": "number",
          "description": "距离 (km)，>0"
        },
        "receiverSensitivityDbm": {
          "type": "number",
          "description": "接收机灵敏度 (dBm)"
        },
        "otherLossesDb": {
          "type": "number",
          "description": "其他损耗 (dB)，默认 0"
        }
      }
    }
  }
];
export default function register(api) { for (const d of defs) api.registerTool({ ...d, category: '无线电与射频', risk: 'read', handler: (args) => M[d.fn](args) }); }
