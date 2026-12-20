// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import * as M from './math.mjs';
const n = (description, extra = {}) => ({ type: 'number', description, ...extra });
const sch = (required, properties) => ({ type: 'object', additionalProperties: false, required, properties });
const defs = [
 { name: 'telem_bitrate_budget', title: '遥测原始/总码率预算', fn: 'telemetryBitrate', description: '由采样率、通道数、每样点位宽和协议开销百分比，计算原始/总比特率、字节率与每小时容量。', parameters: sch(['sampleRateHz', 'channelCount', 'bitsPerSample'], { sampleRateHz: n('每通道采样率 (Hz)，>0'), channelCount: n('通道数（整数），≥1'), bitsPerSample: n('每样点位宽 (bit)，>0'), overheadPercent: n('协议/时间戳/校验开销百分比，默认 20') }) },
 { name: 'telem_storage_requirement', title: '遥测记录存储容量需求', fn: 'telemetryStorage', description: '由平均数据率（字节/秒）、记录时长与文件系统开销百分比，计算所需存储容量（MiB/GiB）。', parameters: sch(['dataRateBytesPerSec', 'durationS'], { dataRateBytesPerSec: n('平均数据率 (byte/s)，≥0'), durationS: n('记录时长 (s)，≥0'), filesystemOverheadPercent: n('文件系统/元数据/分块开销百分比，默认 0') }) },
 { name: 'telem_shannon_capacity', title: 'Shannon–Hartley 信道容量', fn: 'shannonCapacity', description: '由带宽 (Hz) 与信噪比 (dB) 求 AWGN 理论信道容量 (bit/s) 与频谱效率。', parameters: sch(['bandwidthHz', 'snrDb'], { bandwidthHz: n('带宽 B (Hz)，>0'), snrDb: n('信噪比 SNR (dB)（功率比）') }) },
 { name: 'telem_packet_error_probability', title: '独立误码下整包错误概率', fn: 'packetErrorProbability', description: '给定 BER 与每包比特数 N：整包成功概率 (1−BER)^N、误包概率 PER=1−(1−BER)^N 与期望错误比特数。', parameters: sch(['bitErrorRate', 'packetBits'], { bitErrorRate: n('误码率 BER，0–1'), packetBits: n('每包比特数 N（含协议头），整数≥1') }) },
 { name: 'telem_adc_quantization', title: 'ADC 量化 LSB 与理想 SNR', fn: 'adcQuantization', description: 'B 位 ADC 的量化电平数、LSB 电压、理想满量程正弦 SNR≈6.02B+1.76 dB 和 ENOB。', parameters: sch(['resolutionBits'], { resolutionBits: n('分辨率位数 B，整数≥1'), fullScaleRangeV: n('满量程电压范围 FSR (V)，默认 3.3') }) },
 { name: 'telem_latency_budget', title: '遥测端到端延迟预算', fn: 'telemetryLatency', description: '按采样周期+处理+排队+序列化+传播距离/速度分项估算单向与往返延迟（ms）。', parameters: sch(['samplingPeriodS', 'processingTimeS'], { samplingPeriodS: n('采样周期/采样延迟 (s)，≥0'), processingTimeS: n('处理延迟 (s)，≥0'), queueingTimeS: n('排队延迟 (s)，默认 0'), serializationTimeS: n('序列化/发送时间 (s)，默认 0'), propagationDistanceM: n('传播距离 (m)，默认 0'), propagationSpeedMps: n('传播速度 (m/s)，默认光速 299792458；光纤约 2e8'), ackProcessingTimeS: n('ACK 处理时间 (s)，默认 0') }) },
 { name: 'telem_retry_success_probability', title: '重传后的送达成功概率', fn: 'retrySuccessProbability', description: '单次成功概率 p、最多重试 n 次：最终成功概率 1−(1−p)^(n+1)、期望尝试次数与超时预算下的期望送达时间。', parameters: sch(['singleAttemptSuccessProbability', 'maxRetries'], { singleAttemptSuccessProbability: n('单次尝试成功概率 p，0–1'), maxRetries: n('最多重试次数 n，整数≥0（总尝试 n+1）'), attemptTimeoutS: n('每次尝试超时预算 (s)，默认 0') }) }
];
export default function register(api) { for (const d of defs) api.registerTool({ ...d, category: '遥测系统', risk: 'read', handler: (args) => M[d.fn](args) }); }
