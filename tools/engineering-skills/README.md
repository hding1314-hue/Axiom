# engineering-skills · Python 运行时依赖

`plugins/engineering-skills` 的 uncertainty-and-units 与 sympy 技能需要 Python 依赖。
这些依赖已安装在 **本项目内** 的独立虚拟环境，未修改系统 Python、pip、PATH 或其他项目：

- 解释器：`tools/engineering-skills/venv/Scripts/python.exe`（Python 3.12.10；基础解释器为 `C:\Users\MoLi\AppData\Local\Programs\Python\Python312\python.exe`）
- 直接依赖锁定：`requirements.txt`；完整传递依赖：`requirements.lock.txt`
- 虚拟环境约 280 MB；离线可用，不需要联网或全局安装。

重建方式（PowerShell，在本目录执行；如 venv 不存在）：

```powershell
& "C:\Users\MoLi\AppData\Local\Programs\Python\Python312\python.exe" -m venv venv
& ".\venv\Scripts\python.exe" -m pip install --disable-pip-version-check --no-input -r .\requirements.txt
```

## 已实际运行验证（2026-12-20）

均用上述 venv 解释器直接运行插件内上游脚本；没有修改 `references/` 的脚本，不调用网络。
Windows 管道调用 Python 时如要保留 `±`、`μ` 等 Unicode 字符，请设 `PYTHONUTF8=1` / `PYTHONIOENCODING=utf-8`（或让 CLI 直接写 `--output` 文件，默认 UTF-8）；`tests/engineering-skills-runtime.test.mjs` 已这样设置。

| 组件 | 算例 / 调用 | 实际输出（摘要） |
|---|---|---|
| import 版本 | `pint, uncertainties, numpy, scipy, sympy, mpmath` | 0.26.1 / 3.2.3 / 2.5.3 / 1.18.1 / 1.14.0 / 1.3.0 |
| `propagate_uncertainty.py` | 线性电压 `x + y`, `x=1.0,0.1`, `y=2.0,0.05`, 200000 trials, seed 42 | 3；u_c=0.1118033988749895；U=0.21913063514414535；MC 区间 [2.778555782279574, 3.216376129920132]；`endpoint_agreement=true` |
| `propagate_uncertainty.py` | 密度 `m/(pi*(d/2)**2*h)`，输入按技能示例；1000000 trials, seed 42 | 19.89436788648692 g/cm³；u_c=0.04708917451878027；U=0.09229308611853054；固定试验诊断 `endpoint_agreement=false`，须增加采样并复核分布/模型，不能把这一项当计量认证 |
| `uncertainty_budget.py` | 自带模板的 5 分量（A 类重复性、证书、分辨力、漂移、温度修正） | 12.345 ± 0.15424303040226028 L/min；u_c=0.07643079658532068；ν_eff=42.00516342761985；k=2.0180743534456926 |
| `format_result.py` | `12.34567 ± 0.02345 mm`, k=2.26, 95% | `12.346 ± 0.023 mm`；`12.346(23) mm`；另有 scientific/LaTeX/ASCII |
| `convert_units.py` | 532±0.5 nm → eV，spectroscopy 上下文 | 2.3305300457368467 ± 0.0021903477873615237 eV（一阶局部线性近似） |
| `check_plausibility.py` | density=1060 kg/m³, velocity=0.5 mm/s, length=8 um, viscosity=3.5 mPa·s, Reynolds | Re=0.0012114285714285712；laminar (circular pipe, length = diameter) |
| `audit_units.py` | 故意含无目标单位的 `.magnitude` 的临时文件；`--fail-on high` | exit 1；UNIT003 high；证明扫描会按预期拦截 |
| SymPy | `solve(x**2-5*x+6,x)`, `integrate(x**2,x)`, `simplify(sin(x)**2+cos(x)**2)` | `[2, 3]`、`x**3/3`、`1`（SymPy 1.14.0） |

说明：工程技能的物理方法仍有其适用边界；EMC 技能是预合规规划而非认证。`propagate_uncertainty.py`
的固定试验诊断按技能说明没有实现 JCGM 101 的自适应稳定化；`endpoint_agreement=false` 是如实诊断，
不代表脚本故障。自动回归见 `tests/engineering-skills-runtime.test.mjs`。
