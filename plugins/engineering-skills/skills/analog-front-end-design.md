---
name: analog-front-end-design
title: 模拟前端设计
description: 设计或审查从传感器到 ADC 的模拟前端：电桥、RTD、热电偶、运放或 PGA、激励、CMRR、噪声、失调与漂移误差预算；需要可辩护的精度链时加载。
library: eng-hardware
license: MIT (wedsamuel1230/embedded-engineering-skills, commit 02744ef4682b)
---

# Analog Front End Design

> Axiom 集成说明：以下 references/… 路径相对本插件根目录 plugins/engineering-skills/。文内提到的其它技能名是上游分工边界；当前不可用的技能不算已执行。计算与清单属于设计证据，不是认证或台架实测。


The ADC is the last step. What decides accuracy is the chain in front of it:
what the sensor produces, what the amplifier adds, what the reference does not
hold, and what the layout injects.

Confirm the exact board profile (revision, sensor/channel, allowed input range) from project data or the datasheet before assuming a reference or input range.

## Chain first

Write the chain down before choosing a part:

```text
sensor -> excitation -> amplifier/PGA -> filter -> ADC -> reference
```

For each stage record gain, input and output range, source impedance, bandwidth,
and the error it contributes. If a stage has no number, it is a gap, not a
default.

## Topology by sensor

| Sensor | Typical topology | What decides the design |
|---|---|---|
| Resistive bridge (strain, pressure) | Instrumentation amplifier or delta-sigma with PGA, ratiometric excitation | Excitation stability, bridge impedance vs. settling, common-mode range |
| RTD (PT100/PT1000) | Ratiometric 3- or 4-wire, or current excitation | Lead resistance, self-heating current, reference resistor tolerance |
| Thermocouple | Low-drift instrumentation amplifier plus cold-junction sensor | Microvolt-level signal, cold-junction compensation, common-mode, input bias return |
| Current shunt | Difference amplifier or current-sense amp (see `power-rail-design`) | Common-mode range, shunt Kelvin wiring, gain error |
| Photodiode, pH, electrochemical | Transimpedance or high-impedance buffer | Input bias current, guarding, cable capacitance |

Two rules that prevent most redesigns: keep the excitation and the ADC reference
ratiometric when the sensor is a bridge, and never let the source impedance
approach the ADC sample-and-hold limit without a buffer.

## Error budget

```bash
python3 references/embedded/analog-front-end-design/scripts/error_budget.py --example
python3 references/embedded/analog-front-end-design/scripts/error_budget.py --input chain.json
```

The calculator refers offset, gain error, CMRR leakage, drift, noise, and ADC
quantization to the input, prints the share of each term, and names the dominant
one. A chain whose dominant term is ADC quantization does not need a better
amplifier; one whose dominant term is CMRR leakage does not need a faster ADC.
Treat the output as a design estimate and verify with a reference measurement.
Detail: `references/embedded/analog-front-end-design/references/op-amp-topologies.md`,
`references/embedded/analog-front-end-design/references/sensor-conditioning.md`.

## Layout and reference

- Keep the analog return separate from motor, radio, and switching-regulator
  return currents; a shared return injects what no filter removes.
- Place the anti-alias filter before the sampling decision, not after.
- Use the ADC's own reference for ratiometric designs; an LDO reference adds its
  drift and noise directly to the result.
- Guard high-impedance nodes; cable capacitance and humidity leakage are part of
  the circuit.

## Not this skill

- Not `sensing-and-measurement`: that skill calibrates, filters, and validates a
  chain after it exists.
- Not `power-rail-design`: that skill owns converter topology and dissipation.
- Not `signal-integrity-review`: that skill owns edge rate, termination, and
  crosstalk on digital nets.
- Not an EMC qualification: `emc-precompliance` owns the filter and pre-scan plan.

## Verification

State which terms came from a datasheet, which from a measurement, and the
reference instrument for any accuracy claim. A calculated budget is design
evidence; only a reference measurement promotes it.

## Output

Report: assumptions; required tools and versions; implementation steps;
tests and evidence by stage; known limitations; recovery and security notes.

---
来源（Source）：wedsamuel1230/embedded-engineering-skills — skills/analog-front-end-design/SKILL.md，commit 02744ef4682b97ec3d2f55c6d91d744b3563e08a，MIT，Copyright (c) 2026 Samuel F.。获取日期 2026-12-20。
Axiom 修改：单行化 frontmatter；补充路径与边界说明；替换未随包提供的共享契约链接；把 references/ 与 scripts/ 改为本插件内路径；其它正文保留。详见 THIRD_PARTY_NOTICES.md 和 licenses/。
