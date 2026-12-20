# Axiom 专项技能库

Axiom 自编的 37 项空天工程专项技能，按 7 个技能库组织。每个技能是一份可检索、可加载的工程方法与检查清单，不是认证标准或设计手册。

## 使用
- Axiom 设置 → 领域技能：按库勾选要注入主智能体的技能；`null`（全选）表示全部启用。
- 模型可用 `load_skill` 只加载当前已启用技能库中的技能。
- 插件页可整体启用/禁用本插件。插件 ID：`aeropilot-skill-library`。

## 技能库
| 库 id | 名称 | 专项 |
| --- | --- | --- |
| aero-structures | 空天结构与热防护 | load-cases-design, thin-walled-stability, modal-vibration-survey, composite-structure-screening, pressure-vessel-screening |
| aero-propulsion | 先进推进与试验 | liquid-engine-cycles, solid-motor-interior-ballistics, combustion-instability, nozzle-aerothermal, airbreathing-propulsion |
| aero-avionics | 飞控航电与导航 | flight-control-architecture, navigation-sensor-fusion, imu-calibration-allan, actuator-servo-selection, flight-software-vv |
| aero-test-safety | 试验安全与可靠性 | hazardous-operations-jsa, test-readiness-review, anomaly-investigation, fmea-reliability, configuration-change-control |
| aero-mission-ops | 任务设计与回收 | mission-conops, reentry-trajectory, recovery-landing, launch-azimuth-window, range-safety-basics |
| aero-assurance | 建模验证与系统工程 | uncertainty-quantification, model-vv, requirements-traceability, design-review-checklists, engineering-report-review |
| aero-engineering-playbooks | Axiom 航天工程计算与设计 | compressible-aerodynamics-heat, structural-strength-stability, mechanical-drive-dynamics, flight-control-actuator-sizing, telemetry-data-integrity, rf-link-antenna-engineering, rocket-attitude-tvc-rcs |

## 编写依据与边界
参考公开的航天系统工程、试验安全、质量保证与飞行验证的通用实践，以及 GitHub 上 aero-agent-skills、dsh-plugin-guide 等公开资料的领域划分；正文为本项目原创整理。对具体标准条款、材料许用值、法规和型号数据，执行前必须查现行有效版本并经有资质人员评审。
