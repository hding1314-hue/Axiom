---
name: telemetry-data-integrity
title: 遥测码率、存储与数据完整性
description: 从通道采样到 ADC、码率、存储、时延、误包、重传与 Shannon 极限的遥测链路初算。
library: aero-engineering-playbooks
---

# 遥测码率、存储与数据完整性

## 何时使用
设计遥测帧、估算下行码率和记录存储、分配端到端时延，以及检查 ADC 量化与链路误包。工具不替代 CCSDS/协议栈规范或实际射频链路预算。

## 配套工具
- 量化与容量：`telem_adc_quantization`、`telem_shannon_capacity`。
- 码率/存储/时延：`telem_bitrate_budget`、`telem_storage_requirement`、`telem_latency_budget`。
- 完整性：`telem_packet_error_probability`、`telem_retry_success_probability`。

## 推荐流程
1. 列每通道采样率、通道数、每样点位宽、时间戳与同步字；用 `telem_adc_quantization` 得 LSB 与理想 SNR≈6.02B+1.76 dB，实际 ENOB、传感器噪声和量程要另测。
2. `telem_bitrate_budget`：原始码率 = 采样率×通道数×位宽，再加协议/编码开销；核对 bit/s 与 byte/s、每小时容量。
3. `telem_storage_requirement` 用平均字节率、记录时长和文件系统开销求容量；再留日志轮转、坏块、备份与增长余量。高采样突发要用峰值/最坏速率复算。
4. `telem_latency_budget` 把采样、处理、排队、序列化与传播时间分项求单向/往返；时序 deadline 用最坏情形，不用平均值。
5. 误包：`telem_packet_error_probability` 的 PER=1−(1−BER)^N 假设独立误码；突发干扰、遮挡或衰落相关时结果可能偏乐观。
6. `telem_retry_success_probability` 的最终成功概率 1−(1−p)^(n+1) 假设各次独立，忽略 ACK 丢失、超时、重传带宽占用与网络拥塞；只当上限估计。
7. `telem_shannon_capacity` 是 AWGN 条件下的理论上限，不是可用吞吐率；实际物理层需留编码/调制与链路余量（转 `rf_link_margin` 等 RF 工具）。

## 复核清单
- [ ] 数据率是峰值还是平均？是否含帧头、CRC、时间戳和重传？
- [ ] 量化位数、实际 ENOB、量程与传感器噪声是否匹配？
- [ ] 时延有没有分配各段预算并留最坏情况余量？
- [ ] BER/PER 独立假设是否成立？重传、FEC 与交织是否考虑？
- [ ] 存储容量是否含文件系统开销、冗余和任务后数据回收？
