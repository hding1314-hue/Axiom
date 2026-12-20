---
name: safety-hazard-analysis
title: 安全危害分析
description: 识别危险、定义安全状态、设计独立看门狗链，制作 FMEA/FTA；对 SIL/PL/ASIL 声明保持诚实，缺证据就标为未证明。用于可能伤人、损坏设备的嵌入式控制。
library: eng-hardware
license: MIT (wedsamuel1230/embedded-engineering-skills, commit 02744ef4682b)
---

# Safety Hazard Analysis

> Axiom 集成说明：以下 references/… 路径相对本插件根目录 plugins/engineering-skills/。文内提到的其它技能名是上游分工边界；当前不可用的技能不算已执行。计算与清单属于设计证据，不是认证或台架实测。


Safety work is not "add a watchdog". It is: name the hazard, name the safe state,
prove the path to the safe state is independent of the failure, and say honestly
what has not been proven.


## Build the table

```bash
python3 references/embedded/safety-hazard-analysis/scripts/hazard_table.py --input hazards.json --output build/fmea.md
python3 references/embedded/safety-hazard-analysis/scripts/hazard_table.py --example --strict
```

For each hazard record: id, hazard, cause, effect, severity, occurrence,
detection, control, and the evidence that the control works. The tool ranks by
RPN, names the top event, and refuses to pass silently when a hazard has no
control, a control has no evidence, no safe state is defined, or the watchdog
chain has fewer than two independent stages.

RPN is a prioritisation aid, not a risk acceptance. Do not delete a hazard because
its RPN is low; delete it because the design changed.

## Safe state

1. Define the safe state in physical terms: output de-energized, valve closed by
   spring, motor braked, relay open. "Firmware stops" is not a safe state.
2. Make the path to it independent of the failing element: an external supervisor,
   a hardware comparator, or a series element that fails safe.
3. Verify the safe state with the fault injected — pull the sensor, starve the
   task, hold the bus, remove the clock. A safe state nobody tested is a belief.
4. Specify what happens on recovery: automatic re-arm, manual reset, or latched
   fault. Autonomous re-arm after an unproven condition is a repeated hazard.

## Watchdog chain

| Stage | Detects | Independence |
|---|---|---|
| Task monitor | starved or deadlocked task | same MCU, so same clock and power |
| Hardware watchdog | firmware stopped servicing | independent counter, same MCU |
| External supervisor | MCU dead, rail out of range, or no heartbeat | separate part, separate supply ideally |
| Output inhibit | final element cannot be driven | hardware path, no firmware |

Feeding the watchdog from every task hides the failure it exists to catch. One
owner, one deadline, and a defined response when the deadline is missed.

## Integrity honesty

A SIL, PL, or ASIL claim is a process claim, not a firmware feature. If a claim is
made, the analysis must name the architecture (single channel, 1oo2, 2oo3), the
diagnostic coverage, the fault-injection evidence, and the independent review.
The tool marks an unsupported claim as unsupported rather than dropping it.

Applicable standards are named, not paraphrased: IEC 61508, ISO 13849-1, IEC
60730 Annex H for appliance software classes, MISRA C:2012 for language subsets.
Reading about them is not compliance with them.

## Not this skill

- Not `quality-and-testing`: that skill owns test evidence for features.
- Not `secure-update-and-keys`: security integrity (signing, rollback) is a
  different argument from functional safety.
- Not `emc-precompliance`: immunity is a contributing cause, not a safety proof.
- Not a certification body: this skill produces analysis, not a certificate.

## Verification

State for each hazard which evidence exists, which is planned, and which is
absent. Report the safe-state test result as hardware evidence with the injected
fault named. Mark an integrity claim `unsupported` until every element of the
process exists.

## Output

Report: assumptions; required tools and versions; implementation steps;
tests and evidence by stage; known limitations; recovery and security notes.

---
来源（Source）：wedsamuel1230/embedded-engineering-skills — skills/safety-hazard-analysis/SKILL.md，commit 02744ef4682b97ec3d2f55c6d91d744b3563e08a，MIT，Copyright (c) 2026 Samuel F.。获取日期 2026-12-20。
Axiom 修改：单行化 frontmatter；补充路径与边界说明；替换未随包提供的共享契约链接；把 references/ 与 scripts/ 改为本插件内路径；其它正文保留。详见 THIRD_PARTY_NOTICES.md 和 licenses/。
