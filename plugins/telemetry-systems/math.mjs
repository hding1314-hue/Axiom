// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Axiom telemetry-systems: 遥测速率/存储/容量/丢包/ADC/延迟/重传估算。
const r = (x) => Number(Number(x).toPrecision(10));
const pi = Math.PI;
function num(v, name, { positive = false, nonnegative = false, min = -Infinity, max = Infinity } = {}) {
  const x = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(x)) throw new Error(name + ' 必须是有限数值');
  if (positive && x <= 0) throw new Error(name + ' 必须大于 0');
  if (nonnegative && x < 0) throw new Error(name + ' 不能小于 0');
  if (x < min || x > max) throw new Error(name + ' 超出允许范围 [' + min + ', ' + max + ']');
  return x;
}
function integer(v, name, min = 1) { const n = Number(v); if (!Number.isInteger(n) || n < min) throw new Error(name + ' 必须是整数且 ≥' + min); return n; }
export function telemetryBitrate({ sampleRateHz, channelCount, bitsPerSample, overheadPercent = 20 }) {
  const fs = num(sampleRateHz, 'sampleRateHz', { positive: true }), ch = integer(channelCount, 'channelCount', 1), bits = num(bitsPerSample, 'bitsPerSample', { positive: true }), oh = num(overheadPercent, 'overheadPercent', { nonnegative: true, max: 500 });
  const raw = fs * ch * bits, total = raw * (1 + oh / 100);
  return { rawBitsPerSecond: r(raw), totalBitsPerSecond: r(total), totalBytesPerSecond: r(total / 8), bytesPerMinute: r(total / 8 * 60), bytesPerHour: r(total / 8 * 3600), bitsPerSampleFrame: r(ch * bits),
    assumptions: ['固定采样率、每通道固定位宽、无压缩：原始速率 fs·N·bits；overheadPercent 为成帧协议头/校验/时间戳等额外开销百分比。', '未含压缩、变采样率、突发峰值、报文填充与重传统计；需用实测总线/遥测日志核对峰值。'] };
}
export function telemetryStorage({ dataRateBytesPerSec, durationS, filesystemOverheadPercent = 0 }) {
  const rate = num(dataRateBytesPerSec, 'dataRateBytesPerSec', { nonnegative: true }), t = num(durationS, 'durationS', { nonnegative: true }), oh = num(filesystemOverheadPercent, 'filesystemOverheadPercent', { nonnegative: true, max: 500 });
  const raw = rate * t, total = raw * (1 + oh / 100);
  return { rawDataBytes: r(raw), requiredStorageBytes: r(total), requiredStorageMiB: r(total / 1048576), requiredStorageGiB: r(total / 1073741824), requiredStorageGB: r(total / 1e9), overheadBytes: r(total - raw),
    assumptions: ['按给定平均数据率线性累计：原始=rate×duration；requiredStorage 包含 overheadPercent 的文件系统/日志分块/元数据预留。', '未含压缩、数据保留策略、突增、日志轮转、校验副本与校验失败重录余量；应留 20–50% 工程余量。'] };
}
export function shannonCapacity({ bandwidthHz, snrDb }) {
  const B = num(bandwidthHz, 'bandwidthHz', { positive: true }), sdb = num(snrDb, 'snrDb'), snr = 10 ** (sdb / 10), C = B * Math.log2(1 + snr);
  return { linearSnr: r(snr), channelCapacityBitsPerS: r(C), spectralEfficiencyBitsPerSHz: r(Math.log2(1 + snr)), bandwidthHz: r(B),
    assumptions: ['加性白高斯噪声（AWGN）理想信道、任意长编码、理想功率随机过程；Shannon–Hartley C=B·log2(1+SNR)，SNR 为线性比值、snrDb=10log10(SNR)。', '理论可达速率上限（无差错、非构造性编码），不代表当前调制/编码/DMA能实现；真实系统需扣除实现损失、协议开销和信道非理想性。'] };
}
export function packetErrorProbability({ bitErrorRate, packetBits }) {
  const p = num(bitErrorRate, 'bitErrorRate', { min: 0, max: 1 }), N = integer(packetBits, 'packetBits', 1), success = (1 - p) ** N;
  if (p === 1) return { packetSuccessProbability: 0, packetErrorProbability: 1, expectedBitErrorsPerPacket: r(N), assumptions: ['独立比特错误、BER 恒定为 p：P(整包成功)=(1−p)^N，PER=1−(1−p)^N（N 为整包比特数，含协议头等）。', '该式假设比特独立无突发错误；实际射频存在衰落、同频干扰、突发错误与 FEC/交织，需按链路实测/纠错模型计算。'] };
  return { packetSuccessProbability: r(success), packetErrorProbability: r(1 - success), expectedBitErrorsPerPacket: r(N * p), assumptions: ['独立比特错误、BER 恒定为 p：P(整包成功)=(1−p)^N，PER=1−(1−p)^N（N 为整包比特数，含协议头等）。', '该式假设比特独立无突发错误；实际射频存在衰落、同频干扰、突发错误与 FEC/交织，需按链路实测/纠错模型计算。'] };
}
export function adcQuantization({ resolutionBits, fullScaleRangeV = 3.3 }) {
  const bits = integer(resolutionBits, 'resolutionBits', 1), vfs = num(fullScaleRangeV, 'fullScaleRangeV', { positive: true }), levels = 2 ** bits, lsb = vfs / levels, snr = 6.02 * bits + 1.76;
  return { levels: r(levels), lsbVolts: r(lsb), lsbMicrovolts: r(lsb * 1e6), idealSinusoidSnrDb: r(snr), idealEnobBits: r((snr - 1.76) / 6.02), fullScaleRangeV: r(vfs),
    assumptions: ['理想 B 位均匀 ADC、满量程正弦输入、仅考虑量化噪声的均方根值：SNR=6.02B+1.76 dB，LSB=FSR/2^B，levels=2^B。', '未含热噪声、参考电压噪声、DNL/INL、抖动、非线性与抗混叠滤波造成的实际 ENOB 下降；需要至少两倍信号带宽的采样与前端设计。'] };
}
export function telemetryLatency({ samplingPeriodS, processingTimeS, queueingTimeS = 0, serializationTimeS = 0, propagationDistanceM = 0, propagationSpeedMps = 299792458, ackProcessingTimeS = 0 }) {
  const ts = num(samplingPeriodS, 'samplingPeriodS', { nonnegative: true }), tp = num(processingTimeS, 'processingTimeS', { nonnegative: true }), tq = num(queueingTimeS, 'queueingTimeS', { nonnegative: true }), tser = num(serializationTimeS, 'serializationTimeS', { nonnegative: true });
  const d = num(propagationDistanceM, 'propagationDistanceM', { nonnegative: true }), v = num(propagationSpeedMps, 'propagationSpeedMps', { positive: true }), ack = num(ackProcessingTimeS, 'ackProcessingTimeS', { nonnegative: true });
  const prop = d / v, one = ts + tp + tq + tser + prop, rtt = 2 * one + ack;
  return { propagationTimeS: r(prop), oneWayLatencyS: r(one), oneWayLatencyMs: r(one * 1000), estimatedRoundTripS: r(rtt), estimatedRoundTripMs: r(rtt * 1000), assumptions: ['延迟预算为 sample latency（按一个采样周期估算）+处理时间+排队时间+序列化时间+传播距离/速度：τ=d/v（无中继、固定速度）；往返粗略为 2×单向+ackProcessingTimeS。', '未含操作系统调度、编解码延迟、网络重传/抖动、ACK 帧本身序列化与可变排队；实际需实测端到端 p95/p99，而非仅用均值。'] };
}
export function retrySuccessProbability({ singleAttemptSuccessProbability, maxRetries, attemptTimeoutS = 0 }) {
  const p = num(singleAttemptSuccessProbability, 'singleAttemptSuccessProbability', { min: 0, max: 1 }), n = integer(maxRetries, 'maxRetries', 0), ta = num(attemptTimeoutS, 'attemptTimeoutS', { nonnegative: true });
  const success = 1 - (1 - p) ** (n + 1), attempts = p === 0 ? n + 1 : (1 - (1 - p) ** (n + 1)) / p;
  return { deliverySuccessProbability: r(success), allAttemptsFailProbability: r(1 - success), expectedTransmissions: r(attempts), expectedDeliveryTimeS: r(attempts * ta), attemptsAllowed: n + 1,
    assumptions: ['每次尝试独立，单次成功概率 p，最多 maxRetries 次重试（总尝试 n+1）：P(最终成功)=1−(1−p)^(n+1)；期望尝试次数 Σ(1−p)^k (k=0..n)，当 p=0 时为 n+1。', '未含 ACK/NACK 自身丢失、超时误判、相关衰落（重试不独立）与自适应速率；重试会占用时隙并增加延迟/功耗。'] };
}
