---
name: signal-integrity-review
title: 信号完整性审查
description: 审查数字与混合信号网络的边沿速率、临界长度、端接、串扰、回流路径、去耦与差分对；区分经验规则、解析估算、实测和仍需的场求解。
library: eng-hardware
license: MIT (wedsamuel1230/embedded-engineering-skills, commit 02744ef4682b)
---

# Signal Integrity Review

> Axiom 集成说明：以下 references/… 路径相对本插件根目录 plugins/engineering-skills/。文内提到的其它技能名是上游分工边界；当前不可用的技能不算已执行。计算与清单属于设计证据，不是认证或台架实测。


Signal integrity questions are geometric questions with a frequency answer. A net
that is short at 1 kHz is a transmission line at 100 MHz, and the only thing that
changed is the edge rate.

Take the net's actual driver
and receiver from the board profile or datasheet, not from a family habit.

## Critical length

```bash
python3 references/embedded/signal-integrity-review/scripts/critical_length.py --rise-ns 1.5 --length-mm 120 --er 4.2
python3 references/embedded/signal-integrity-review/scripts/critical_length.py --interactive-json net.json
```

The tool reports propagation delay per length, the rise length, the rule-of-thumb
critical length, and whether termination is required, plus optional series or
parallel values and a first-order crosstalk ratio. It is a rule of thumb, not a
field solver.

Rules that survive review:

1. **Terminate by edge rate, not by clock frequency.** A 2 ns edge on a 100 mm
   trace is already a transmission line at any clock rate.
2. **Series termination** back-matches a point-to-point net; **parallel
   termination** suits multi-drop buses and costs DC current.
3. **Return path first.** A signal crossing a plane split has no defined return;
   no amount of termination fixes that.
4. **Crosstalk is spacing over height.** Keep 3× the dielectric height between
   aggressive nets, or add a ground guard.
5. **Differential pairs** need matched length, constant spacing, and a reference
   plane under both conductors; skew shows up as common-mode conversion.

## Decoupling

- One small capacitor per power pin, placed at the pin, with the shortest possible
  loop to the ground plane.
- Bulk capacitance covers the load step; the small capacitors cover the edge. One
  large capacitor does not do both.
- Ferrite beads between rails can create a resonance with the decoupling; check
  the bead's impedance at the switching frequency, not just at 100 MHz.

## Review output

For each net in scope, record: driver, receiver, edge rate, length, stackup
dielectric height, reference plane, termination, and the verdict with its basis.
A review finding is `design` evidence. Only a measurement on the fabricated board
promotes it.

```text
net: SPI_SCK   driver: MCU PA5   edge: 2 ns   length: 85 mm
stackup: 4-layer, h = 0.2 mm, er = 4.2
critical length: 41 mm -> terminate or shorten
verdict: shorten to < 40 mm, or add 22 ohm series at the driver
basis: rule of thumb, verify with a scope at the receiver
```

## Not this skill

- Not `emc-precompliance`: that skill owns filter corners, clamps, and the
  pre-scan test plan.
- Not `analog-front-end-design`: that skill owns sensor accuracy and noise.
- Not `power-rail-design`: that skill owns regulator ripple and thermal design.
- Not a compliance test: passing this review is not a CISPR or IEC result.

## Verification

State the stackup assumptions, the edge rate source, and the measurement that
would confirm the finding. Where a scope or VNA capture exists, report the
observed overshoot, ringing, or eye opening instead of the prediction.

## Output

Report: assumptions; required tools and versions; implementation steps;
tests and evidence by stage; known limitations; recovery and security notes.

---
来源（Source）：wedsamuel1230/embedded-engineering-skills — skills/signal-integrity-review/SKILL.md，commit 02744ef4682b97ec3d2f55c6d91d744b3563e08a，MIT，Copyright (c) 2026 Samuel F.。获取日期 2026-12-20。
Axiom 修改：单行化 frontmatter；补充路径与边界说明；替换未随包提供的共享契约链接；把 references/ 与 scripts/ 改为本插件内路径；其它正文保留。详见 THIRD_PARTY_NOTICES.md 和 licenses/。
