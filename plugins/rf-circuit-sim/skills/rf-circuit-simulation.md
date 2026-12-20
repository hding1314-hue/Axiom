---
name: rf-circuit-simulation
title: RF 射频与微波电路仿真
description: 需要在 Axiom 本地做 RF/微波线性电路仿真或分析时加载：ngspice-47 + scikit-rf 2.3.0 的 S 参数/Touchstone 分析、二端口 .sp 扫描与噪声、AC 小信号、史密斯换算、L 型匹配、微带线计算；含调用顺序、单位、验证判据和边界。
---
# RF 射频与微波电路仿真

## 何时使用
- 读取工作区的 `.s1p`/`.s2p` Touchstone 或内联 S 参数，算回损、插损、VSWR、相位、Rollett K / Δ / μ1 / μ2、MSG/MAG、无源性和互易性。
- 用受限元件模板让 ngspice 真正运行线性二端口 S 参数扫描（可选 `.sp` 噪声）、单源 AC 小信号扫频、输入阻抗。
- 做史密斯圆图换算、实阻负载的理想 L 型匹配综合、微带线 Z0/εeff/损耗/波长估算与宽度综合。
- 不做谐波平衡、大信号 P1dB、晶体管偏置/非线性晶体管噪声、瞬态、全波 EM。不要声称做了这些，也不要把它当射频设计签核。

## 先决条件和顺序
1. 先调用只读 `rf_engine_probe`（空参数）。只有 `ready:true` 且 `smokeTest.passed:true` 才能说引擎就绪；它会真实运行 1 pF 串联电容 @ 1 GHz 并与闭式解比较。
2. 不确定参数/边界时调用只读 `rf_sim_guide`。
3. 推荐链路：probe → `rf_sparam_analyze`（分析已有数据）或 `rf_microstrip_calc` → `rf_sparam_simulate` / `rf_circuit_ac` → `rf_smith_eval` / `rf_matching`。
4. 工具全部离线、确定性。写工具的返回含绝对路径的内部 `files` 经插件入口映射为工作区相对路径；`outputDir` 默认为 `reports/rf-sim`，每次报告在新建的 `run-YYYYMMDD-HHMMSS-xxxxxxxx/` 中（`circuit.cir`、`run.log`、`rfsim.raw`、`report.json`）。

## 工具与参数（所有数值用 SI 单位；频率 Hz、电容 F、电感 H、长度 m、阻抗 Ω）
- `rf_engine_probe`（read）：返回 ngspice-47 版本行、Python 包版本、能力表、smoke 数值与许可证说明。
- `rf_sparam_analyze`（read）：传 `touchstonePath`（工作区内相对路径，.s1p/.s2p）或内联 S 参数，二选一。内联：`frequenciesHz` 严格递增正数，`s11` 为 `[实部,虚部]` 数组；二端口必须同时给 `s21,s12,s22`；只给 s11 即一端口。`referenceImpedanceOhm` 默认 50（仅内联用）；`maxPoints` 默认 101（1–2001，摘要仍用全点）。Touchstone 不自动重归一化，只报告文件中的 z0。
- `rf_sparam_simulate`（write）：`elements` + `sweep` 必填，`ports` 默认 in/out 两个 50 Ω；`noise:true` 时追加 `.sp donoise=1` 噪声。端口必须恰好 2 个（ngspice `.sp` 不支持单端口；外部单端口数据用 analyze）。返回 `series`（全部/抽样、`complex` 实虚部、magnitude、phaseDeg、magnitudeDb）和 `summary`（稳定/增益/回损等摘要）。
- `rf_circuit_ac`（write）：`elements` + `sweep` 必填；`inputNode` 默认 `in`（唯一 AC 电压源 V1，AC 1）、`outputNode` 默认 `out`。这些节点都必须出现在 elements 中。返回 H=V(out)/V(in) 的实/虚部、dB、相位与输入阻抗 V(in)/I(V1)。
- `rf_smith_eval`（read）：恰好给 `impedanceOhm` 或 `reflectionCoefficient` 之一（`[实,虚]`），`z0Ohm` 默认 50。返回 Γ（幅度/相位）、Z、归一化阻抗、导纳、VSWR、回损、失配损耗、`passive` 和 `impedanceType`。`|Γ|≥1` 时 VSWR / 失配损耗返回 null，不要硬套公式。
- `rf_matching`（read）：`frequencyHz`、`loadResistanceOhm` 必填，`sourceResistanceOhm` 默认 50；仅纯实负载。返回 `orientation`（load_higher_than_source / load_lower_than_source）、`seriesInductanceH`、`shuntCapacitanceF`、`placement`（源侧还是负载侧并联 C、C/L 的 SPICE 行）、`networkQ` 和 `verification.inputImpedanceOhm`（应≈源阻）。RL>RS 时：in→out 串联 L，out→0 并联 C；RL<RS 时：in→0 并联 C，in→out 串联 L。RL=RS 时 `alreadyMatched:true`、`components:[]`，没有 L/C 数值字段。理想低通网络，单频点、无损、无寄生，不吸收负载电抗。
- `rf_microstrip_calc`（read）：`frequencyHz`、`substrateHeightM`、`substrateEr` 必填；`widthM` 与 `targetZ0Ohm` 二选一。可选 `substrateLossTangent`、`conductorThicknessM`（默认 35e-6）、`conductorConductivitySm`（默认 5.8e7）、`surfaceRoughnessM`（默认 0）。返回 `z0RealOhm/z0ImagOhm`、`effectivePermittivityReal`、`microstrip.attenuation`（Np/m 与 dB/m、总/导体/介质）、`wavelengthGuidedM`、`quarterWaveLengthM`、`scikitRfWarnings`；target 模式返回 `input.widthM` 与 `synthesis`。模型是 scikit-rf MLine 的 Hammerstad-Jensen 准静态 + Kirschning-Jansen 色散近似；不建模有限地、过孔、不连续、耦合或公差，复 Z0 时宽度只匹配实部。

## 电路模板与输入规则
- `elements`：非空数组（最多 80），每个元素只接受 `type` 和 `nodes` 及对应数值字段；不要传自由 SPICE 文本、`.control`、`.include`、`.lib`、命令或文件名。
- R：`{type:"R",nodes:["in","out"],resistanceOhm:50}`；L：`inductanceH`；C：`capacitanceF`；都要求数值 > 0。
- TLINE 是无损理想延迟线，严格四个节点 `[port1+, port1-, port2+, port2-]`，还需要 `z0Ohm`、`delaySec`。`delaySec = 物理长度 × sqrt(εeff) / 299792458`（秒）。
- 节点名：小写字母/数字/下划线、以字母/下划线开头、最多 32 字符；地节点必须写字符串 `"0"`（`gnd` 被拒绝）。同一元件两个节点不能相同；端口节点不能是 0 且两端口节点必须不同。
- `sweep`：`{scale:"lin"|"dec", points, startHz, stopHz}`，`points` 1–1000（lin=总点数，dec=每十倍频点数），`stopHz>=startHz`；总点数约 >2001 被拒绝。单点（start==stop）必须 `scale:"lin", points:1`。
- `ports`：`[{node,z0Ohm},{node,z0Ohm}]`，node 为字符串、z0Ohm>0。例子：`ports:[{node:"in",z0Ohm:50},{node:"out",z0Ohm:50}]`。
- `title` 只用普通文字（≤120 字符，控制字符被清理）；`outputDir` 只能是当前工作区内部相对目录，禁止绝对路径、盘符、`..`、越界符号链接。
- `maxPoints` 控制返回 series 的抽样数量，不改变实际扫频点数或 summary。

## 真实数值验证判据（可用于自检与回归）
- 1 pF 串联在 in→out、端口 50 Ω @1 GHz：S11=0.7169568003−j0.4504772434，S21=0.2830431997+j0.4504772434，|S21|≈0.532018，插损≈5.48147 dB，VSWR≈12.049；|S11|²+|S21|²≈1。`rf_engine_probe` 的 smoke 容差 maxAbsError <1e-8。
- AC 低通：V1→in，R=50 Ω 串联 in→out，C=1 pF 并联 out→0。@1 GHz：H=0.9101698376−j0.2859382875，|H|=0.9540282164（−0.4087756 dB），相位 −17.440594°；Zin=49.99999999999989−j159.15494309 Ω。
- 串联 50 Ω 电阻在 50 Ω 二端口之间（noise:true，1 GHz）：S11=1/3，S21=2/3；NF=3.0102999566 dB、NFmin=0 dB、Rn≈50 Ω、Γopt≈1+j0；它是无源电阻的噪声一致性检查。
- Smith：Z=[100,0]，Z0=50 → Γ=1/3，VSWR=2，回损=9.542425094 dB，失配损耗=0.5115252245 dB。
- L 匹配：1 GHz、100 Ω 负载、50 Ω 源 → 串联 L=7.9577471546 nH，负载侧并联 C=1.5915494309 pF，验证 Zin≈50+j0 Ω。
- 微带：f=1 GHz、h=1.6 mm、εr=4.4、tanδ=0.02、w=3 mm，默认 t=35 µm、σ=5.8e7、粗糙度 0 → Z0≈50.1389+j0.4487 Ω，εeff≈3.31639−j0.05972；具体损耗以返回为准。targetZ0Ohm=50 时宽度约 3.0141 mm，回代实部应为 50 Ω。

## 报告与边界
- 先报输入、频率范围、caveat，再报数值；不要伪造没运行过的仿真；引用 `summary` 时要带 `atHz`。
- S 参数是无源的只是数值性判断（容差），不等于电路测量或设计签核；线的准静态模型、理想 L/C 和无寄生的结果不能冒充实物性能。
- ngspice 是进程内无 shell 的受限模板，最多 30 秒；worker 超时 45 秒。无法运行就如实报告错误，不要绕过模板或改用命令行程序读工作区外文件。
- 报告写入后只回传工作区相对路径与少量关键指标，避免把整份 raw 输出贴给用户。
