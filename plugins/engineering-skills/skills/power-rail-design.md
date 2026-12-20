---
name: power-rail-design
title: 电源轨设计
description: 设计或审查嵌入式板级 LDO、Buck、Boost、升降压与电源多路复用：输入输出范围、纹波、电感电容、浪涌、软启动、损耗与热、保护与故障行为。
library: eng-hardware
license: MIT (wedsamuel1230/embedded-engineering-skills, commit 02744ef4682b)
---

# Power Rail Design

> Axiom 集成说明：以下 references/… 路径相对本插件根目录 plugins/engineering-skills/。文内提到的其它技能名是上游分工边界；当前不可用的技能不算已执行。计算与清单属于设计证据，不是认证或台架实测。


A rail is a set of numbers that must all hold at once: input range, output
tolerance, load step, ripple, dissipation, inrush, and fault behavior. Sizing any
one of them alone produces a board that works until the load changes.

`power-and-battery-systems`
sizes the source and the load; this skill turns that into a regulator design.

## Decide the topology

| Input vs output | Topology | First questions |
|---|---|---|
| Vin always above Vout, small drop, low current | LDO | Headroom at peak current, dissipation, quiescent current |
| Vin above Vout, more than ~0.5 W dissipated | Buck | Switching frequency, inductor saturation, layout loop area |
| Vin below Vout | Boost | Input current at low Vin, startup into load, output disconnect |
| Vin can be either side | Buck-boost / SEPIC | Mode transition behavior, output ripple |
| Two sources, one rail | Ideal-diode ORing or power mux | Reverse conduction, priority, switchover transient |

```bash
python3 references/embedded/power-rail-design/scripts/rail_calculator.py --example ldo
python3 references/embedded/power-rail-design/scripts/rail_calculator.py --example buck
python3 references/embedded/power-rail-design/scripts/rail_calculator.py --input rail.json
```

The calculator prints headroom and dropout comparison, worst-case dissipation and
junction estimate, buck duty and ripple, and inrush energy, with the formula used
for each. It is a first-order estimate, not a thermal simulation.

## Rules that decide whether it works

- **LDO headroom is a peak-current property.** Check dropout at the maximum load
  and the minimum input, including input ripple and connector drop.
- **Dissipation is thermal.** `(Vin - Vout) × I` at the worst case, multiplied by
  the real board's thermal resistance; a 3.3 V rail from 12 V at 300 mA is 2.6 W
  in a SOT-23.
- **Inductor saturation, not inductance alone.** The ripple current peak must stay
  below saturation at the maximum load and the maximum input.
- **Loop area is the layout.** Input capacitor, switch node, and inductor ground
  return must be a small loop; a good schematic with a bad loop radiates.
- **Inrush is a capacitor problem.** `E = ½CV²` into the load capacitance plus the
  source's ESR sets the peak; add soft-start or a series element rather than a
  bigger regulator.
- **Protection is explicit.** Reverse polarity, over-voltage clamp, and current
  limit are separate parts, and each has its own voltage drop at the load.

## Fault behavior

Define before layout: what happens on short circuit, on input loss, on reverse
feed from a battery, and on a hot-plug event. A rail that browns out the MCU
during a radio burst is a design defect, not a firmware bug — see
`power-and-battery-systems` for the measurement path.

## Not this skill

- Not `power-and-battery-systems`: that skill owns chemistry, runtime budgets,
  and field power triage.
- Not `analog-front-end-design`: that skill owns reference and excitation
  accuracy.
- Not `signal-integrity-review`: that skill owns digital edge and crosstalk
  behavior.
- Not `emc-precompliance`: that skill owns filter and pre-scan planning.

## Verification

State input range, load range, ambient, and which numbers are datasheet versus
measured. Bench checks that close a rail design: output at min/max input and
min/max load, ripple with a scope at the load, thermal rise at worst case,
startup into the real load capacitance, and behavior on input loss.

## Output

Report: assumptions; required tools and versions; implementation steps;
tests and evidence by stage; known limitations; recovery and security notes.

---
来源（Source）：wedsamuel1230/embedded-engineering-skills — skills/power-rail-design/SKILL.md，commit 02744ef4682b97ec3d2f55c6d91d744b3563e08a，MIT，Copyright (c) 2026 Samuel F.。获取日期 2026-12-20。
Axiom 修改：单行化 frontmatter；补充路径与边界说明；替换未随包提供的共享契约链接；把 references/ 与 scripts/ 改为本插件内路径；其它正文保留。详见 THIRD_PARTY_NOTICES.md 和 licenses/。
