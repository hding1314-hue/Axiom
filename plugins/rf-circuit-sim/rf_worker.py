#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
"""Axiom RF circuit simulation worker.

Small, auditable RF backend built from fixed SPICE templates (ngspice-47)
and deterministic scikit-rf / numpy calculations. The LLM never supplies
SPICE statements: only restricted numeric fields and node names are accepted.
"""
from __future__ import annotations

import importlib.metadata as importlib_metadata
import json
import math
import os
import platform
import re
import subprocess
import sys
import tempfile
import time
import traceback
import uuid
import warnings
from pathlib import Path

import numpy as np

C_LIGHT = 299792458.0
MAX_SWEEP_POINTS = 2001
MAX_RETURN_POINTS = 2001
DEFAULT_RETURN_POINTS = 101
NGSPICE_TIMEOUT_SEC = 30
PLUGIN_VERSION = "0.1.0"

APP_ROOT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[2]
NGSPICE = APP_ROOT / "tools" / "rf-sim" / "ngspice-47" / "Spice64" / "bin" / "ngspice_con.exe"


class UserError(Exception):
    """Input or engine error that can be shown to the model without a traceback."""


def _fmt(x):
    return format(float(x), ".17g")


def _as_float(value, name, *, positive=False, nonnegative=False, lower=None, upper=None):
    if isinstance(value, bool) or value is None:
        raise UserError(f"{name} 必须是有限数字")
    try:
        f = float(value)
    except (TypeError, ValueError):
        raise UserError(f"{name} 必须是有限数字")
    if not math.isfinite(f):
        raise UserError(f"{name} 必须是有限数字")
    if positive and not f > 0:
        raise UserError(f"{name} 必须 > 0")
    if nonnegative and f < 0:
        raise UserError(f"{name} 必须 >= 0")
    if lower is not None and f < lower:
        raise UserError(f"{name} 必须 >= {lower}")
    if upper is not None and f > upper:
        raise UserError(f"{name} 必须 <= {upper}")
    return f


def _as_int(value, name, *, minimum=None, maximum=None):
    if isinstance(value, bool):
        raise UserError(f"{name} 必须是整数")
    try:
        f = float(value)
    except (TypeError, ValueError):
        raise UserError(f"{name} 必须是整数")
    if not math.isfinite(f) or f != int(f):
        raise UserError(f"{name} 必须是整数")
    i = int(f)
    if minimum is not None and i < minimum:
        raise UserError(f"{name} 必须 >= {minimum}")
    if maximum is not None and i > maximum:
        raise UserError(f"{name} 必须 <= {maximum}")
    return i


def _as_bool(value, name, default=False):
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    raise UserError(f"{name} 必须是 true 或 false")


def _complex_pair(value, name):
    if not isinstance(value, (list, tuple)) or len(value) != 2:
        raise UserError(f"{name} 必须是 [实部, 虚部] 两元素数组")
    return complex(_as_float(value[0], name + "[0]"), _as_float(value[1], name + "[1]"))


def _node(value, name):
    if value is None:
        raise UserError(f"{name} 缺少节点名")
    s = str(value).strip().lower()
    if s == "0":
        return "0"
    if s == "gnd":
        raise UserError(f"{name} 不接受 gnd 别名；地节点统一使用字符串 '0'")
    if not re.fullmatch(r"[a-z_][a-z0-9_]{0,31}", s):
        raise UserError(f"{name} 节点名只能含字母/数字/下划线、以字母/下划线开头且不超过 32 字符（地节点用 '0'）")
    return s


def _clean_title(value, default="Axiom RF circuit simulation"):
    if value is None:
        return default
    if not isinstance(value, str):
        raise UserError("title 必须是字符串")
    s = re.sub(r"[\x00-\x1f\x7f]+", " ", value).strip()
    if len(s) > 120:
        raise UserError("title 最多 120 个字符")
    return s or default


def _json_safe(value):
    """Make numpy scalars and non-finite floats JSON-safe (non-finite -> null)."""
    if isinstance(value, dict):
        return {str(k): _json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(v) for v in value]
    if isinstance(value, (bool, np.bool_)):
        return bool(value)
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (float, np.floating)):
        f = float(value)
        return f if math.isfinite(f) else None
    if isinstance(value, (complex, np.complexfloating)):
        return {"real": _json_safe(value.real), "imag": _json_safe(value.imag)}
    if isinstance(value, np.ndarray):
        return _json_safe(value.tolist())
    return value


def _float_list(arr):
    out = []
    for x in np.asarray(arr).reshape(-1):
        try:
            f = float(np.real(x)) if not isinstance(x, (complex, np.complexfloating)) else float(x.real)
        except Exception:
            out.append(None)
            continue
        out.append(f if math.isfinite(f) else None)
    return out


def _complex_series(z, *, include_db=True):
    z = np.asarray(z, dtype=np.complex128).reshape(-1)
    with np.errstate(divide="ignore", invalid="ignore"):
        mag = np.abs(z)
        db = 20.0 * np.log10(mag)
        phase = np.degrees(np.angle(z))
    out = {
        "real": _float_list(z.real),
        "imag": _float_list(z.imag),
        "magnitude": _float_list(mag),
        "phaseDeg": _float_list(phase),
    }
    if include_db:
        out["magnitudeDb"] = _float_list(db)
    return out


def _extremum(freqs, values, mode):
    arr = np.asarray(values, dtype=float).reshape(-1)
    f = np.asarray(freqs, dtype=float).reshape(-1)
    mask = np.isfinite(arr)
    if not mask.any():
        return {"value": None, "atHz": None}
    inds = np.flatnonzero(mask)
    if mode == "min":
        chosen = inds[np.argmin(arr[inds])]
    else:
        chosen = inds[np.argmax(arr[inds])]
    return {"value": float(arr[chosen]), "atHz": float(f[chosen])}


def _sample_indices(n, max_points):
    if n <= max_points:
        return np.arange(n, dtype=int)
    return np.unique(np.linspace(0, n - 1, max_points).round().astype(int))


def _parse_max_points(args):
    return _as_int(args.get("maxPoints", DEFAULT_RETURN_POINTS), "maxPoints", minimum=1, maximum=MAX_RETURN_POINTS)


# ---------------------------------------------------------------------------
# Sweep / structured circuit template
# ---------------------------------------------------------------------------

def _normalize_sweep(raw):
    if not isinstance(raw, dict):
        raise UserError("必须提供 sweep 对象：{scale:'lin'|'dec', points, startHz, stopHz}")
    scale = str(raw.get("scale", "lin")).strip().lower()
    if scale in ("lin", "linear"):
        scale = "lin"
    elif scale in ("dec", "decade", "log"):
        scale = "dec"
    else:
        raise UserError("sweep.scale 只支持 'lin' 或 'dec'")
    start = _as_float(raw.get("startHz"), "sweep.startHz", positive=True)
    stop = _as_float(raw.get("stopHz"), "sweep.stopHz", positive=True)
    if stop < start:
        raise UserError("sweep.stopHz 必须 >= sweep.startHz")
    default_points = 101 if scale == "lin" else 20
    points = _as_int(raw.get("points", default_points), "sweep.points", minimum=1, maximum=1000)
    if scale == "lin":
        if start == stop and points != 1:
            raise UserError("单点扫频（startHz == stopHz）请将 sweep.points 设为 1")
        expected = points if stop > start else 1
    else:
        expected = 1 if stop == start else int(math.floor(points * math.log10(stop / start) + 1e-9)) + 1
    if expected > MAX_SWEEP_POINTS:
        raise UserError(f"扫频点过多（约 {expected} 点）；上限 {MAX_SWEEP_POINTS} 点，请减少 points 或缩小范围")
    return {
        "scale": scale,
        "points": points,
        "startHz": start,
        "stopHz": stop,
        "expectedPointCount": expected,
        "line": f"{scale} {points} {_fmt(start)} {_fmt(stop)}",
    }


def _normalize_ports(raw):
    if raw is None:
        raw = [{"node": "in", "z0Ohm": 50}, {"node": "out", "z0Ohm": 50}]
    if not isinstance(raw, list) or len(raw) != 2:
        raise UserError("ports 必须恰好有 2 个：{node, z0Ohm}（ngspice-47 的 .sp 不支持单端口）")
    out = []
    for i, p in enumerate(raw):
        if not isinstance(p, dict):
            raise UserError(f"ports[{i}] 必须是对象 {{node, z0Ohm}}")
        out.append({
            "port": i + 1,
            "node": _node(p.get("node"), f"ports[{i}].node"),
            "z0Ohm": _as_float(p.get("z0Ohm", 50), f"ports[{i}].z0Ohm", positive=True),
        })
    if out[0]["node"] == out[1]["node"]:
        raise UserError("ports[0].node 与 ports[1].node 必须不同")
    for p in out:
        if p["node"] == "0":
            raise UserError("端口节点不能是地节点 '0'")
    return out


def _normalize_elements(elements):
    if not isinstance(elements, list) or not elements:
        raise UserError("elements 必须是非空数组")
    if len(elements) > 80:
        raise UserError("elements 最多 80 个")
    alias = {
        "R": "R", "RESISTOR": "R", "RESISTANCE": "R",
        "L": "L", "INDUCTOR": "L", "INDUCTANCE": "L",
        "C": "C", "CAPACITOR": "C", "CAPACITANCE": "C",
        "TLINE": "TLINE", "TRANSMISSIONLINE": "TLINE", "TRANSMISSION_LINE": "TLINE",
    }
    norm = []
    for i, e in enumerate(elements):
        if not isinstance(e, dict):
            raise UserError(f"elements[{i}] 必须是对象")
        typ = alias.get(str(e.get("type", "")).strip().upper())
        if typ is None:
            raise UserError(f"elements[{i}].type 只支持 R / L / C / TLINE")
        raw_nodes = e.get("nodes")
        if not isinstance(raw_nodes, (list, tuple)):
            raise UserError(f"elements[{i}].nodes 必须是节点名数组")
        if typ == "TLINE":
            if len(raw_nodes) != 4:
                raise UserError(f"elements[{i}] 为 TLINE，nodes 必须是 4 个：端口1+ 端口1- 端口2+ 端口2-")
            nodes = [_node(x, f"elements[{i}].nodes") for x in raw_nodes]
            if nodes[0] == nodes[1] or nodes[2] == nodes[3]:
                raise UserError(f"elements[{i}] TLINE 的每个端口两端不能是同一个节点")
            z0 = _as_float(e.get("z0Ohm"), f"elements[{i}].z0Ohm", positive=True)
            td = _as_float(e.get("delaySec"), f"elements[{i}].delaySec", positive=True)
            name = f"T{i + 1}"
            norm.append({"name": name, "type": typ, "nodes": nodes, "z0Ohm": z0, "delaySec": td})
        else:
            if len(raw_nodes) != 2:
                raise UserError(f"elements[{i}].nodes 必须是 2 个节点")
            nodes = [_node(x, f"elements[{i}].nodes") for x in raw_nodes]
            if nodes[0] == nodes[1]:
                raise UserError(f"elements[{i}] 的两个节点不能相同")
            if typ == "R":
                val = _as_float(e.get("resistanceOhm"), f"elements[{i}].resistanceOhm", positive=True)
                norm.append({"name": f"R{i + 1}", "type": typ, "nodes": nodes, "resistanceOhm": val})
            elif typ == "L":
                val = _as_float(e.get("inductanceH"), f"elements[{i}].inductanceH", positive=True)
                norm.append({"name": f"L{i + 1}", "type": typ, "nodes": nodes, "inductanceH": val})
            else:
                val = _as_float(e.get("capacitanceF"), f"elements[{i}].capacitanceF", positive=True)
                norm.append({"name": f"C{i + 1}", "type": typ, "nodes": nodes, "capacitanceF": val})
    return norm


def _element_lines(norm):
    lines = []
    for e in norm:
        if e["type"] == "R":
            lines.append(f"{e['name']} {e['nodes'][0]} {e['nodes'][1]} {_fmt(e['resistanceOhm'])}")
        elif e["type"] == "L":
            lines.append(f"{e['name']} {e['nodes'][0]} {e['nodes'][1]} {_fmt(e['inductanceH'])}")
        elif e["type"] == "C":
            lines.append(f"{e['name']} {e['nodes'][0]} {e['nodes'][1]} {_fmt(e['capacitanceF'])}")
        else:
            lines.append(f"{e['name']} {e['nodes'][0]} {e['nodes'][1]} {e['nodes'][2]} {e['nodes'][3]} Z0={_fmt(e['z0Ohm'])} TD={_fmt(e['delaySec'])}")
    return lines


def _build_sparam_netlist(title, ports, norm_elements, sweep, noise):
    first = ports[0]
    second = ports[1]
    lines = [
        f"* Axiom RF two-port S-parameter template: {title}",
        "* Restricted template. Generated by rf_worker.py; do not append SPICE commands as data.",
        f"V1 {first['node']} 0 DC 0 AC 1 portnum 1 z0 {_fmt(first['z0Ohm'])}",
        f"V2 {second['node']} 0 DC 0 AC 1 portnum 2 z0 {_fmt(second['z0Ohm'])}",
        *_element_lines(norm_elements),
        f".sp {sweep['line']}" + (" 1" if noise else ""),
        ".control",
        "set filetype=ascii",
        "run",
        "write rfsim.raw all",
        "quit",
        ".endc",
        ".end",
        "",
    ]
    return "\n".join(lines)


def _build_ac_netlist(title, input_node, output_node, norm_elements, sweep):
    lines = [
        f"* Axiom RF AC small-signal template: {title}",
        f"V1 {input_node} 0 DC 0 AC 1",
        *_element_lines(norm_elements),
        f".ac {sweep['line']}",
        ".control",
        "set filetype=ascii",
        "run",
        "write rfsim.raw all",
        "quit",
        ".endc",
        ".end",
        "",
    ]
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# ngspice execution and ASCII raw parsing
# ---------------------------------------------------------------------------

def _run_ngspice(run_dir, netlist_text):
    run_dir = Path(run_dir)
    cir = run_dir / "circuit.cir"
    raw = run_dir / "rfsim.raw"
    log = run_dir / "run.log"
    with open(cir, "w", encoding="utf-8", newline="\n") as f:
        f.write(netlist_text)
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
    try:
        cp = subprocess.run(
            [str(NGSPICE), "-b", "-o", "run.log", "circuit.cir"],
            cwd=str(run_dir), capture_output=True, timeout=NGSPICE_TIMEOUT_SEC,
            creationflags=flags,
        )
    except subprocess.TimeoutExpired:
        raise UserError(f"ngspice 仿真超时（{NGSPICE_TIMEOUT_SEC} 秒），已终止子进程")
    except OSError as ex:
        raise UserError(f"无法启动 ngspice（{NGSPICE}）：{ex}")
    stdout = (cp.stdout or b"").decode("utf-8", errors="replace") if isinstance(cp.stdout, bytes) else (cp.stdout or "")
    stderr = (cp.stderr or b"").decode("utf-8", errors="replace") if isinstance(cp.stderr, bytes) else (cp.stderr or "")
    log_text = ""
    try:
        log_text = log.read_text(encoding="utf-8", errors="replace")
    except OSError:
        pass
    if cp.returncode != 0 or not raw.exists() or raw.stat().st_size == 0:
        combined = "\n".join(x for x in (log_text, stdout, stderr) if x)
        detail_lines = [ln.strip() for ln in combined.splitlines() if any(w in ln.lower() for w in ("error", "fatal", "cannot", "failed"))]
        if not detail_lines:
            detail_lines = [ln.strip() for ln in combined.splitlines() if ln.strip()][-4:]
        detail = " | ".join(detail_lines)[:700] or ("退出码 " + str(cp.returncode))
        raise UserError(f"ngspice 仿真失败（exit {cp.returncode}）：{detail}")
    return log_text, stdout, stderr


def _parse_ascii_raw(text):
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    nvars = npoints = None
    var_index = value_index = None
    for i, line in enumerate(lines):
        s = line.strip()
        if s.startswith("No. Variables:"):
            nvars = int(s.split(":", 1)[1].strip())
        elif s.startswith("No. Points:"):
            npoints = int(s.split(":", 1)[1].strip())
        elif s == "Variables:":
            var_index = i + 1
        elif s == "Values:":
            value_index = i + 1
            break
    if not nvars or not npoints or var_index is None or value_index is None:
        raise UserError("无法解析 ngspice ASCII raw：缺少 No. Variables / No. Points / Variables / Values")
    names = []
    for line in lines[var_index:value_index - 1]:
        parts = line.strip().split()
        if len(parts) >= 2 and parts[0].isdigit():
            names.append(parts[1].lower())
    if len(names) != nvars:
        raise UserError(f"ngspice raw 变量数不一致（表头 {nvars}，解析到 {len(names)}）")
    tokens = " ".join(lines[value_index:]).split()
    vals = []
    k = 0
    for _ in range(npoints):
        if k >= len(tokens):
            raise UserError("ngspice ASCII raw 数据块提前结束")
        k += 1  # point index token
        row = []
        for _ in range(nvars):
            if k >= len(tokens):
                raise UserError("ngspice ASCII raw 数据块提前结束")
            token = tokens[k]
            k += 1
            if "," in token:
                re_s, im_s = token.split(",", 1)
                row.append(complex(float(re_s), float(im_s)))
            else:
                row.append(complex(float(token), 0.0))
        vals.append(row)
    arr = np.asarray(vals, dtype=np.complex128).reshape(npoints, nvars)
    return {"names": names, "values": arr, "nvars": nvars, "npoints": npoints}


def _column(parsed, name):
    names = parsed["names"]
    target = name.lower()
    if target in names:
        return parsed["values"][:, names.index(target)]
    raise UserError(f"ngspice 输出缺少变量 {name}（可用变量：{', '.join(names[:20])}）")


def _find_column(parsed, candidates):
    for c in candidates:
        if c.lower() in parsed["names"]:
            return parsed["values"][:, parsed["names"].index(c.lower())]
    raise UserError(f"ngspice 输出缺少变量（候选：{', '.join(candidates)}）")


# ---------------------------------------------------------------------------
# S-parameter metric core
# ---------------------------------------------------------------------------

def _definitions():
    return {
        "returnLossDb": "-20*log10(|Sii|); input uses S11, output uses S22 (positive for passive mismatch)",
        "vswr": "(1+|Sii|)/(1-|Sii|) when |Sii|<1; null otherwise",
        "insertionLossDb": "-20*log10(|S21|); positive for insertion loss, not transducer gain",
        "rollettK": "(1-|S11|^2-|S22|^2+|delta|^2)/(2*|S12*S21|)",
        "delta": "S11*S22 - S12*S21",
        "mu1": "(1-|S11|^2)/(|S22-delta*conj(S11)|+|S12*S21|)",
        "mu2": "(1-|S22|^2)/(|S11-delta*conj(S22)|+|S12*S21|)",
        "unconditionallyStable": "finite K>1 and |delta|<1 and mu1>1 and mu2>1 at the same frequency",
        "maximumStableGainDb": "10*log10(|S21/S12|); MSG, not MAG when K<=1",
        "maximumAvailableGainDb": "10*log10(MSG*(K-sqrt(K^2-1))) only where unconditionallyStable, otherwise null",
        "passivity": "passive at a point when the largest singular value of S <= 1 + 1e-9",
        "extremum": "min/max ignore non-finite values such as infinite VSWR or perfect-match infinite return loss",
    }


def _analyze_s_payload(freqs, s, max_points):
    freqs = np.asarray(freqs, dtype=float).reshape(-1)
    s = np.asarray(s, dtype=np.complex128)
    nf = freqs.shape[0]
    nport = s.shape[1]
    if s.shape != (nf, nport, nport):
        raise UserError("内部 S 矩阵形状不一致")
    if nport not in (1, 2):
        raise UserError("只支持 1 端口或 2 端口 S 参数")
    if nf == 0 or not np.isfinite(freqs).all() or (freqs <= 0).any():
        raise UserError("频率必须为正的有限值")
    if nf > 1 and not (np.diff(freqs) > 0).all():
        raise UserError("频率必须严格递增")
    if not np.isfinite(s).all():
        raise UserError("S 参数含 NaN 或 Inf")

    idx = _sample_indices(nf, max_points)
    s11 = s[:, 0, 0]
    with np.errstate(divide="ignore", invalid="ignore"):
        m11 = np.abs(s11)
        input_return = -20.0 * np.log10(m11)
        input_vswr = np.divide(1.0 + m11, 1.0 - m11, out=np.full(nf, np.nan), where=(m11 < 1.0))

    ser = {
        "frequencyHz": _float_list(freqs[idx]),
        "s11": _complex_series(s11[idx]),
        "inputReturnLossDb": _float_list(input_return[idx]),
        "inputVswr": _float_list(input_vswr[idx]),
    }
    summary = {
        "pointCount": int(nf),
        "returnedPointCount": int(len(idx)),
        "frequencyRangeHz": [float(freqs[0]), float(freqs[-1])],
        "inputReturnLossDb": {"min": _extremum(freqs, input_return, "min"), "max": _extremum(freqs, input_return, "max")},
        "inputVswr": {"min": _extremum(freqs, input_vswr, "min"), "max": _extremum(freqs, input_vswr, "max")},
    }

    if nport == 2:
        s21 = s[:, 1, 0]
        s12 = s[:, 0, 1]
        s22 = s[:, 1, 1]
        with np.errstate(divide="ignore", invalid="ignore"):
            m22 = np.abs(s22)
            m21 = np.abs(s21)
            output_return = -20.0 * np.log10(m22)
            output_vswr = np.divide(1.0 + m22, 1.0 - m22, out=np.full(nf, np.nan), where=(m22 < 1.0))
            insertion_loss = -20.0 * np.log10(m21)
            delta = s11 * s22 - s12 * s21
            delta_abs = np.abs(delta)
            k = (1.0 - np.abs(s11) ** 2 - np.abs(s22) ** 2 + delta_abs ** 2) / (2.0 * np.abs(s12 * s21))
            mu1 = (1.0 - np.abs(s11) ** 2) / (np.abs(s22 - delta * np.conj(s11)) + np.abs(s12 * s21))
            mu2 = (1.0 - np.abs(s22) ** 2) / (np.abs(s11 - delta * np.conj(s22)) + np.abs(s12 * s21))
            stable = (np.isfinite(k) & (k > 1) & np.isfinite(mu1) & (mu1 > 1) &
                      np.isfinite(mu2) & (mu2 > 1) & (delta_abs < 1))
            msg_lin = m21 / np.abs(s12)
            msg_db = 10.0 * np.log10(msg_lin)
            mag_db = np.full(nf, np.nan)
            if stable.any():
                mag_lin = msg_lin[stable] * (k[stable] - np.sqrt(np.maximum(k[stable] ** 2 - 1.0, 0.0)))
                mag_db[stable] = 10.0 * np.log10(mag_lin)
            sv = np.linalg.svd(s, compute_uv=False)
            max_sv = sv[:, 0]
            rec_diff = np.abs(s21 - s12)

        ser.update({
            "s21": _complex_series(s21[idx]),
            "s12": _complex_series(s12[idx]),
            "s22": _complex_series(s22[idx]),
            "outputReturnLossDb": _float_list(output_return[idx]),
            "outputVswr": _float_list(output_vswr[idx]),
            "insertionLossDb": _float_list(insertion_loss[idx]),
            "rollettK": _float_list(k[idx]),
            "deltaMagnitude": _float_list(delta_abs[idx]),
            "mu1": _float_list(mu1[idx]),
            "mu2": _float_list(mu2[idx]),
            "unconditionallyStable": [bool(x) for x in stable[idx]],
            "maximumStableGainDb": _float_list(msg_db[idx]),
            "maximumAvailableGainDb": _float_list(mag_db[idx]),
        })
        summary.update({
            "outputReturnLossDb": {"min": _extremum(freqs, output_return, "min"), "max": _extremum(freqs, output_return, "max")},
            "outputVswr": {"min": _extremum(freqs, output_vswr, "min"), "max": _extremum(freqs, output_vswr, "max")},
            "insertionLossDb": {"min": _extremum(freqs, insertion_loss, "min"), "max": _extremum(freqs, insertion_loss, "max")},
            "stability": {
                "unconditionallyStableAtAllPoints": bool(stable.all()),
                "stablePointCount": int(stable.sum()),
                "indeterminatePointCount": int((~np.isfinite(k)).sum()),
                "minRollettK": _extremum(freqs, k, "min"),
                "minMu1": _extremum(freqs, mu1, "min"),
                "minMu2": _extremum(freqs, mu2, "min"),
                "maxDeltaMagnitude": _extremum(freqs, delta_abs, "max"),
                "maximumStableGainDb": _extremum(freqs, msg_db, "max"),
                "maximumAvailableGainDb": _extremum(freqs, mag_db, "max"),
            },
            "passivity": {
                "passiveAtAllPoints": bool((max_sv <= 1.0 + 1e-9).all()),
                "maxSingularValue": _extremum(freqs, max_sv, "max"),
                "tolerance": 1e-9,
            },
            "reciprocity": {
                "isReciprocal": bool((rec_diff <= 1e-9).all()),
                "maxAbsS21MinusS12": float(rec_diff.max()),
                "tolerance": 1e-9,
            },
        })
    else:
        max_sv = np.abs(s11)
        summary["passivity"] = {
            "passiveAtAllPoints": bool((max_sv <= 1.0 + 1e-9).all()),
            "maxSingularValue": _extremum(freqs, max_sv, "max"),
            "tolerance": 1e-9,
        }
    return {"series": ser, "summary": summary, "portCount": int(nport), "returnedPointCount": int(len(idx))}


def _engine_info_skrf():
    try:
        return {"name": "scikit-rf", "version": importlib_metadata.version("scikit-rf"), "numpy": np.__version__}
    except Exception:
        return {"name": "scikit-rf", "version": None, "numpy": getattr(np, "__version__", None)}


# ---------------------------------------------------------------------------
# Touchstone loading / path confinement
# ---------------------------------------------------------------------------

def _normalize_rel_path(value, name):
    if not isinstance(value, str):
        raise UserError(f"{name} 必须是工作区内的相对路径字符串")
    s = value.strip().replace("\\", "/")
    if not s or len(s) > 500 or "\x00" in s:
        raise UserError(f"{name} 不能为空，长度 <= 500，且不能含空字符")
    if s.startswith("/") or re.match(r"^[a-zA-Z]:", s):
        raise UserError(f"{name} 必须是工作区内的相对路径，不能是绝对路径")
    parts = s.split("/")
    if any(p in ("", ".", "..") for p in parts):
        raise UserError(f"{name} 不能包含空段、. 或 ..")
    return "/".join(parts)


def _resolve_workspace_file(workspace, rel, name, allowed_suffixes):
    if not workspace:
        raise UserError("当前会话没有可用工作区，无法解析 " + name)
    try:
        ws = Path(workspace).resolve(strict=True)
    except OSError:
        raise UserError("当前工作区路径不存在")
    rel_norm = _normalize_rel_path(rel, name)
    target = (ws / Path(*rel_norm.split("/"))).resolve()
    try:
        target.relative_to(ws)
    except ValueError:
        raise UserError(f"{name} 解析后越出工作区（包括符号链接）")
    if not target.exists() or not target.is_file():
        raise UserError(f"{name} 文件不存在：{rel_norm}")
    if target.suffix.lower() not in allowed_suffixes:
        raise UserError(f"{name} 只支持 {', '.join(sorted(allowed_suffixes))} 扩展名")
    return rel_norm, target


def _z0_by_port(net, nport):
    try:
        z = np.asarray(net.z0)
        first = np.asarray(z[0]).reshape(-1)
        if len(first) != nport:
            first = z.reshape(-1)[:nport]
        return [[float(v.real), float(v.imag)] for v in first]
    except Exception:
        return None


def tool_sparam_analyze(args, workspace=None, output_dir=None):
    has_touch = isinstance(args.get("touchstonePath"), str) and args.get("touchstonePath").strip() != ""
    inline_keys = ("frequenciesHz", "s11", "s21", "s12", "s22")
    has_inline = any(k in args for k in inline_keys)
    if has_touch and has_inline:
        raise UserError("touchstonePath 与内联 S 参数（frequenciesHz/s11...）只能二选一")
    max_points = _parse_max_points(args)
    if has_touch:
        rel, target = _resolve_workspace_file(workspace, args["touchstonePath"], "touchstonePath", {".s1p", ".s2p"})
        try:
            import skrf
            net = skrf.Network(str(target))
            freqs = np.asarray(net.f, dtype=float).reshape(-1)
            s = np.asarray(net.s, dtype=np.complex128)
            if s.ndim == 2:
                s = s[:, :, None]
            if s.ndim != 3 or s.shape[1] != s.shape[2]:
                raise ValueError("S 参数矩阵维度不是 nport x nport")
            nport = int(s.shape[1])
            if nport not in (1, 2):
                raise ValueError(f"只支持 1/2 端口，读到 {nport} 端口")
        except UserError:
            raise
        except Exception as ex:
            raise UserError(f"无法读取 Touchstone 文件 {rel}：{type(ex).__name__}: {str(ex)[:400]}")
        if len(freqs) != s.shape[0]:
            raise UserError("Touchstone 频率点数量与 S 矩阵不符")
        inp = {
            "kind": "touchstone",
            "path": rel,
            "portCount": nport,
            "pointCount": int(len(freqs)),
            "frequencyRangeHz": [float(freqs[0]), float(freqs[-1])] if len(freqs) else None,
            "referenceImpedanceOhmByPort": _z0_by_port(net, nport),
        }
    else:
        if "frequenciesHz" not in args or "s11" not in args:
            raise UserError("需要 touchstonePath，或者内联 frequenciesHz + s11（二端口还需 s21/s12/s22）")
        if not isinstance(args["frequenciesHz"], list) or len(args["frequenciesHz"]) == 0:
            raise UserError("frequenciesHz 必须是非空数组")
        nf = len(args["frequenciesHz"])
        if nf > 20000:
            raise UserError("内联 frequenciesHz 最多 20000 点")
        freqs = np.asarray([_as_float(x, f"frequenciesHz[{i}]", positive=True) for i, x in enumerate(args["frequenciesHz"])], dtype=float)
        if nf > 1 and not (np.diff(freqs) > 0).all():
            raise UserError("frequenciesHz 必须严格递增（不要重复或逆序）")
        s11_list = args.get("s11")
        if not isinstance(s11_list, list) or len(s11_list) != nf:
            raise UserError("s11 必须是与 frequenciesHz 等长的复数数组，元素为 [实部, 虚部]")
        two_keys = ("s21", "s12", "s22")
        present = [k for k in two_keys if k in args]
        if present and len(present) != 3:
            raise UserError("二端口需要同时提供 s11, s21, s12, s22 四个数组；只传 s11 视为一端口")
        nport = 2 if present else 1
        arrays = {"s11": s11_list}
        if nport == 2:
            for k in two_keys:
                if not isinstance(args[k], list) or len(args[k]) != nf:
                    raise UserError(f"{k} 必须是与 frequenciesHz 等长的复数数组，元素为 [实部, 虚部]")
                arrays[k] = args[k]
        s = np.zeros((nf, nport, nport), dtype=np.complex128)
        for i in range(nf):
            v = _complex_pair(arrays["s11"][i], f"s11[{i}]")
            s[i, 0, 0] = v
            if nport == 2:
                s[i, 1, 0] = _complex_pair(arrays["s21"][i], f"s21[{i}]")
                s[i, 0, 1] = _complex_pair(arrays["s12"][i], f"s12[{i}]")
                s[i, 1, 1] = _complex_pair(arrays["s22"][i], f"s22[{i}]")
        zref = _as_float(args.get("referenceImpedanceOhm", 50), "referenceImpedanceOhm", positive=True)
        inp = {
            "kind": "inline",
            "path": None,
            "portCount": nport,
            "pointCount": nf,
            "frequencyRangeHz": [float(freqs[0]), float(freqs[-1])],
            "referenceImpedanceOhmByPort": [[zref, 0.0] for _ in range(nport)],
        }
    payload = _analyze_s_payload(freqs, s, max_points)
    return {
        "ok": True,
        "tool": "rf_sparam_analyze",
        "pluginVersion": PLUGIN_VERSION,
        "engine": _engine_info_skrf(),
        "input": inp,
        "series": payload["series"],
        "summary": payload["summary"],
        "definitions": _definitions(),
        "limitations": [
            "S 参数是线性小信号数据；不能推出噪声系数、大信号 P1dB、谐波平衡或偏置相关非线性。",
            "Touchstone 只读取 .s1p/.s2p；不自动去嵌入、不重新归一化参考阻抗，只报告文件里的参考阻抗。",
        ],
    }


# ---------------------------------------------------------------------------
# New simulation output directory helpers
# ---------------------------------------------------------------------------

def _new_run_dir(output_dir):
    if not output_dir:
        raise UserError("内部错误：缺少 outputDir")
    root = Path(output_dir)
    if not root.is_absolute() or not root.is_dir():
        raise UserError("outputDir 必须是已存在的工作区输出目录")
    stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
    rd = root / f"run-{stamp}-{uuid.uuid4().hex[:8]}"
    rd.mkdir()
    return rd


def _save_report_and_files(result, run_dir, netlist_text):
    payload = _json_safe(result)
    payload["netlistText"] = netlist_text
    payload["files"] = {
        "netlist": "circuit.cir", "log": "run.log",
        "raw": "rfsim.raw", "report": "report.json",
    }
    report_path = run_dir / "report.json"
    report_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    result["files"] = {
        "netlist": str(run_dir / "circuit.cir"),
        "log": str(run_dir / "run.log"),
        "raw": str(run_dir / "rfsim.raw"),
        "report": str(report_path),
    }
    return result


# ---------------------------------------------------------------------------
# rf_sparam_simulate
# ---------------------------------------------------------------------------

def tool_sparam_simulate(args, workspace=None, output_dir=None):
    norm = _normalize_elements(args.get("elements"))
    ports = _normalize_ports(args.get("ports"))
    sweep = _normalize_sweep(args.get("sweep"))
    noise = _as_bool(args.get("noise"), "noise", False)
    max_points = _parse_max_points(args)
    title = _clean_title(args.get("title"))
    netlist = _build_sparam_netlist(title, ports, norm, sweep, noise)
    run_dir = _new_run_dir(output_dir)
    _run_ngspice(run_dir, netlist)
    raw = _parse_ascii_raw((run_dir / "rfsim.raw").read_text(encoding="utf-8", errors="replace"))
    freqs = np.real(_column(raw, "frequency"))
    nf = len(freqs)
    s = np.zeros((nf, 2, 2), dtype=np.complex128)
    s[:, 0, 0] = _column(raw, "s_1_1")
    s[:, 1, 0] = _column(raw, "s_2_1")
    s[:, 0, 1] = _column(raw, "s_1_2")
    s[:, 1, 1] = _column(raw, "s_2_2")
    payload = _analyze_s_payload(freqs, s, max_points)
    idx = _sample_indices(nf, max_points)
    result = {
        "ok": True,
        "tool": "rf_sparam_simulate",
        "pluginVersion": PLUGIN_VERSION,
        "engine": {"name": "ngspice", "version": "47"},
        "circuit": {
            "template": "two-port linear small-signal S-parameter (.sp)",
            "title": title,
            "ports": ports,
            "elements": norm,
            "groundNode": "0",
        },
        "sweep": {
            "scale": sweep["scale"], "points": sweep["points"],
            "startHz": sweep["startHz"], "stopHz": sweep["stopHz"],
            "generatedPointCount": int(nf), "noiseRequested": noise,
        },
        "series": payload["series"],
        "summary": payload["summary"],
        "definitions": _definitions(),
        "limitations": [
            "这是线性小信号 S 参数；ngspice-47 的 .sp 只能两端口（一端口 .sp 会 fatal），1 端口请用 rf_sparam_analyze 分析外部数据。",
            "不包含谐波平衡、大信号增益压缩、瞬态噪声或晶体管偏置相关的真实噪声模型；噪声结果仅对建模的线性无源/有源二端口及扫描设置成立。",
        ],
    }
    if noise:
        nf_arr = np.real(_column(raw, "nf"))
        nfmin = np.real(_column(raw, "nfmin"))
        rn = np.real(_column(raw, "rn"))
        sopt = _column(raw, "sopt")
        result["noise"] = {
            "method": "ngspice .sp donoise=1 (linear two-port noise analysis)",
            "series": {
                "frequencyHz": _float_list(freqs[idx]),
                "noiseFigureDb": _float_list(nf_arr[idx]),
                "minimumNoiseFigureDb": _float_list(nfmin[idx]),
                "equivalentNoiseResistanceOhm": _float_list(rn[idx]),
                "optimumSourceReflection": _complex_series(sopt[idx]),
            },
            "summary": {
                "minNoiseFigureDb": _extremum(freqs, nf_arr, "min"),
                "maxNoiseFigureDb": _extremum(freqs, nf_arr, "max"),
                "minMinimumNoiseFigureDb": _extremum(freqs, nfmin, "min"),
                "minEquivalentNoiseResistanceOhm": _extremum(freqs, rn, "min"),
                "maxEquivalentNoiseResistanceOhm": _extremum(freqs, rn, "max"),
            },
            "definitions": {
                "noiseFigureDb": "nf from ngspice .sp donoise=1 (dB), referenced to the port source impedance",
                "minimumNoiseFigureDb": "nfmin from ngspice (dB)",
                "equivalentNoiseResistanceOhm": "rn from ngspice (ohm)",
                "optimumSourceReflection": "sopt from ngspice, complex source reflection coefficient",
            },
        }
    _save_report_and_files(result, run_dir, netlist)
    return result


# ---------------------------------------------------------------------------
# rf_circuit_ac
# ---------------------------------------------------------------------------

def _clean_node_arg(value, name, default):
    if value is None:
        return default
    return _node(value, name)


def tool_circuit_ac(args, workspace=None, output_dir=None):
    input_node = _clean_node_arg(args.get("inputNode"), "inputNode", "in")
    output_node = _clean_node_arg(args.get("outputNode"), "outputNode", "out")
    if input_node == "0" or output_node == "0":
        raise UserError("inputNode/outputNode 不能是地节点 '0'")
    if input_node == output_node:
        raise UserError("inputNode 与 outputNode 必须不同")
    norm = _normalize_elements(args.get("elements"))
    used_nodes = {n for e in norm for n in e["nodes"]}
    if input_node not in used_nodes:
        raise UserError(f"inputNode '{input_node}' 未出现在 elements 的节点中")
    if output_node not in used_nodes:
        raise UserError(f"outputNode '{output_node}' 未出现在 elements 的节点中")
    sweep = _normalize_sweep(args.get("sweep"))
    max_points = _parse_max_points(args)
    title = _clean_title(args.get("title"), "Axiom RF AC small-signal")
    netlist = _build_ac_netlist(title, input_node, output_node, norm, sweep)
    run_dir = _new_run_dir(output_dir)
    _run_ngspice(run_dir, netlist)
    raw = _parse_ascii_raw((run_dir / "rfsim.raw").read_text(encoding="utf-8", errors="replace"))
    freqs = np.real(_column(raw, "frequency"))
    nf = len(freqs)
    vin = _column(raw, "v(" + input_node + ")")
    vout = _column(raw, "v(" + output_node + ")")
    iv1 = _find_column(raw, ["i(v1)", "v1#branch", "i(v1#branch)"])
    with np.errstate(divide="ignore", invalid="ignore"):
        h = np.divide(vout, vin, out=np.full(nf, np.nan + 0j, dtype=complex), where=np.abs(vin) > 0)
        zin = np.divide(vin, -iv1, out=np.full(nf, np.nan + 0j, dtype=complex), where=np.abs(iv1) > 0)
        hmag = np.abs(h)
        hdb = 20.0 * np.log10(hmag)
        hphase = np.degrees(np.angle(h))
    idx = _sample_indices(nf, max_points)
    series = {
        "frequencyHz": _float_list(freqs[idx]),
        "output": _complex_series(h[idx]),
        "inputImpedanceOhm": _complex_series(zin[idx]),
    }
    summary = {
        "pointCount": int(nf), "returnedPointCount": int(len(idx)),
        "frequencyRangeHz": [float(freqs[0]), float(freqs[-1])],
        "maxOutputMagnitudeDb": _extremum(freqs, hdb, "max"),
        "minOutputMagnitudeDb": _extremum(freqs, hdb, "min"),
        "outputMagnitudeDbAtStart": float(hdb[0]) if np.isfinite(hdb[0]) else None,
        "outputMagnitudeDbAtEnd": float(hdb[-1]) if np.isfinite(hdb[-1]) else None,
        "outputPhaseDegAtStart": float(hphase[0]) if np.isfinite(hphase[0]) else None,
        "outputPhaseDegAtEnd": float(hphase[-1]) if np.isfinite(hphase[-1]) else None,
    }
    result = {
        "ok": True,
        "tool": "rf_circuit_ac",
        "pluginVersion": PLUGIN_VERSION,
        "engine": {"name": "ngspice", "version": "47"},
        "circuit": {
            "template": "single AC voltage source + R/L/C/TLINE (.ac)",
            "title": title, "inputNode": input_node, "outputNode": output_node,
            "sourceName": "V1", "sourceAcAmplitudeVolts": 1.0,
            "elements": norm, "groundNode": "0",
        },
        "sweep": {
            "scale": sweep["scale"], "points": sweep["points"],
            "startHz": sweep["startHz"], "stopHz": sweep["stopHz"],
            "generatedPointCount": int(nf),
        },
        "series": series,
        "summary": summary,
        "definitions": {
            "output": "complex small-signal transfer H(f) = V(outputNode) / V(inputNode); V1 is an ideal AC 1 V source",
            "magnitudeDb": "20*log10(|H|)", "phaseDeg": "atan2(Im(H), Re(H)) in degrees",
            "inputImpedanceOhm": "Zin = V(inputNode) / (-I(V1))",
        },
        "limitations": [
            "线性小信号交流分析，不含大信号、直流工作点非线性、谐波平衡或时域瞬态。",
            "理想 V1 电压源内阻为 0；输入阻抗由 V(inputNode)/(-I(V1)) 定义。",
        ],
    }
    _save_report_and_files(result, run_dir, netlist)
    return result


# ---------------------------------------------------------------------------
# rf_smith_eval
# ---------------------------------------------------------------------------

def tool_smith_eval(args, workspace=None, output_dir=None):
    z0 = _as_float(args.get("z0Ohm", 50), "z0Ohm", positive=True)
    has_g = "reflectionCoefficient" in args
    has_z = "impedanceOhm" in args
    if has_g == has_z:
        raise UserError("必须且只能提供 reflectionCoefficient 或 impedanceOhm 之一")
    if has_g:
        gamma = _complex_pair(args["reflectionCoefficient"], "reflectionCoefficient")
        if abs(1.0 - gamma) < 1e-15:
            raise UserError("reflectionCoefficient = 1 对应无穷大阻抗，无法计算阻抗")
        z = z0 * (1.0 + gamma) / (1.0 - gamma)
    else:
        z = _complex_pair(args["impedanceOhm"], "impedanceOhm")
        if abs(z + z0) < 1e-15:
            raise UserError("impedanceOhm = -z0Ohm 会使反射系数无穷大，无定义")
        gamma = (z - z0) / (z + z0)
    m = abs(gamma)
    with np.errstate(divide="ignore", invalid="ignore"):
        rl = -20.0 * math.log10(m) if m > 0 else None
        vswr = (1.0 + m) / (1.0 - m) if m < 1.0 else None
        mismatch = -10.0 * math.log10(1.0 - m * m) if m < 1.0 else None
    y = 1.0 / z if abs(z) > 0 else None
    if abs(z) < 1e-30:
        ztype = "short_or_zero"
    elif abs(z.real) < 1e-12:
        ztype = "purely_reactive"
    elif z.imag > 1e-12 * max(1.0, abs(z.real)):
        ztype = "inductive"
    elif z.imag < -1e-12 * max(1.0, abs(z.real)):
        ztype = "capacitive"
    else:
        ztype = "resistive"
    return {
        "ok": True,
        "tool": "rf_smith_eval",
        "pluginVersion": PLUGIN_VERSION,
        "z0Ohm": z0,
        "reflectionCoefficient": {
            "real": float(gamma.real), "imag": float(gamma.imag),
            "magnitude": float(m), "phaseDeg": float(math.degrees(math.atan2(gamma.imag, gamma.real))),
        },
        "impedanceOhm": {"real": float(z.real), "imag": float(z.imag), "magnitude": float(abs(z))},
        "normalizedImpedance": {"real": float(z.real / z0), "imag": float(z.imag / z0)},
        "admittanceSiemens": None if y is None else {"real": float(y.real), "imag": float(y.imag)},
        "vswr": None if vswr is None else float(vswr),
        "returnLossDb": None if rl is None else float(rl),
        "mismatchLossDb": None if mismatch is None else float(mismatch),
        "passive": bool(m <= 1.0 + 1e-12),
        "impedanceType": ztype,
        "definitions": {
            "gamma": "(Z - z0)/(Z + z0)", "vswr": "(1+|gamma|)/(1-|gamma|) if |gamma|<1 else null",
            "returnLossDb": "-20*log10(|gamma|)", "mismatchLossDb": "-10*log10(1-|gamma|^2) if |gamma|<1 else null",
        },
    }


# ---------------------------------------------------------------------------
# rf_matching (ideal low-pass L network, real terminations)
# ---------------------------------------------------------------------------

def tool_matching(args, workspace=None, output_dir=None):
    f = _as_float(args.get("frequencyHz"), "frequencyHz", positive=True)
    rl = _as_float(args.get("loadResistanceOhm"), "loadResistanceOhm", positive=True)
    rs = _as_float(args.get("sourceResistanceOhm", 50), "sourceResistanceOhm", positive=True)
    w = 2.0 * math.pi * f
    if abs(rl - rs) <= 1e-12 * max(rl, rs):
        return {
            "ok": True, "tool": "rf_matching", "pluginVersion": PLUGIN_VERSION,
            "frequencyHz": f, "sourceResistanceOhm": rs, "loadResistanceOhm": rl,
            "alreadyMatched": True, "networkTopology": "none", "networkQ": 0.0,
            "components": [], "verification": {
                "inputImpedanceOhm": {"real": rl, "imag": 0.0},
                "targetImpedanceOhm": rs, "absoluteErrorOhm": abs(rl - rs),
            },
            "notes": ["源电阻与负载电阻相等，无需匹配网络。"],
        }
    if rl > rs:
        orientation = "load_higher_than_source"
        q = math.sqrt(rl / rs - 1.0)
        c = q / (w * rl)
        lh = q * rs / w
        xl = w * lh
        xc = 1.0 / (w * c)
        zin = complex(0.0, xl) + 1.0 / (complex(1.0 / rl, 0.0) + complex(0.0, w * c))
        component_specs = [
            {"element": "inductor", "name": "L1", "connection": "series", "from": "in", "to": "out",
             "inductanceH": lh, "reactanceOhm": xl},
            {"element": "capacitor", "name": "C1", "connection": "shunt", "from": "out", "to": "0",
             "capacitanceF": c, "reactanceOhm": -xc},
        ]
        placement = {"shuntSide": "load", "seriesPath": "in -> out", "spiceLines": [f"L1 in out {_fmt(lh)}", f"C1 out 0 {_fmt(c)}"]}
    else:
        orientation = "load_lower_than_source"
        q = math.sqrt(rs / rl - 1.0)
        c = q / (w * rs)
        lh = q * rl / w
        xl = w * lh
        xc = 1.0 / (w * c)
        zin = 1.0 / (complex(0.0, w * c) + 1.0 / complex(rl, xl))
        component_specs = [
            {"element": "capacitor", "name": "C1", "connection": "shunt", "from": "in", "to": "0",
             "capacitanceF": c, "reactanceOhm": -xc},
            {"element": "inductor", "name": "L1", "connection": "series", "from": "in", "to": "out",
             "inductanceH": lh, "reactanceOhm": xl},
        ]
        placement = {"shuntSide": "source", "seriesPath": "in -> out", "spiceLines": [f"C1 in 0 {_fmt(c)}", f"L1 in out {_fmt(lh)}"]}
    err = abs(zin - rs)
    gamma = (zin - rs) / (zin + rs)
    return {
        "ok": True, "tool": "rf_matching", "pluginVersion": PLUGIN_VERSION,
        "frequencyHz": f, "omegaRadPerSec": w,
        "sourceResistanceOhm": rs, "loadResistanceOhm": rl,
        "alreadyMatched": False,
        "networkTopology": "ideal low-pass L network (series L + shunt C), real terminations",
        "orientation": orientation,
        "networkQ": float(q),
        "seriesInductanceH": float(lh),
        "shuntCapacitanceF": float(c),
        "seriesReactanceOhm": float(xl),
        "shuntCapacitiveReactanceOhm": float(-xc),
        "placement": placement,
        "components": component_specs,
        "verification": {
            "inputImpedanceOhm": {"real": float(zin.real), "imag": float(zin.imag)},
            "targetImpedanceOhm": rs,
            "absoluteErrorOhm": float(err),
            "reflectionCoefficientAtInput": {"real": float(gamma.real), "imag": float(gamma.imag)},
        },
        "assumptions": [
            "理想无损集总 L、C，无寄生；仅匹配单频点的纯实数负载电阻（不吸收负载电抗）。",
            "低通 L 网络：串联 L + 并联 C；选择另一个拓扑（高通）或分布参数匹配不在本工具范围。",
            "连接以 in 为源端、out 为负载端；把负载电阻接到 out 到 0 后再作复核。",
        ],
    }


# ---------------------------------------------------------------------------
# rf_microstrip_calc (scikit-rf MLine)
# ---------------------------------------------------------------------------

def _microstrip_metrics(frequency_hz, width_m, height_m, er, tand, thickness_m, rho, rough_m):
    import skrf
    from skrf.media import MLine
    freq = skrf.Frequency(frequency_hz, frequency_hz, 1, "Hz")
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        m = MLine(
            frequency=freq, z0_port=50, w=width_m, h=height_m, t=thickness_m,
            ep_r=er, tand=tand, rho=rho, rough=rough_m, diel="frequencyinvariant",
        )
        z0 = complex(np.asarray(m.z0_characteristic).reshape(-1)[0])
        eps = complex(np.asarray(m.ep_reff_f).reshape(-1)[0])
        ac = float(np.asarray(m.alpha_conductor).reshape(-1)[0])
        ad = float(np.asarray(m.alpha_dielectric).reshape(-1)[0])
        gamma = complex(np.asarray(m.gamma).reshape(-1)[0])
    warns = []
    for w in caught:
        msg = str(w.message)
        if msg not in warns:
            warns.append(msg)
    beta = gamma.imag
    alpha = gamma.real
    wavelength = (2.0 * math.pi / beta) if beta > 0 else None
    vp = (2.0 * math.pi * frequency_hz / beta) if beta > 0 else None
    return {
        "characteristicImpedanceOhm": {"real": float(z0.real), "imag": float(z0.imag), "magnitude": float(abs(z0)), "phaseDeg": float(math.degrees(math.atan2(z0.imag, z0.real)))},
        "effectivePermittivity": {"real": float(eps.real), "imag": float(eps.imag)},
        "attenuation": {
            "conductorNpPerM": ac, "dielectricNpPerM": ad,
            "totalNpPerM": float(alpha),
            "totalDbPerM": float(20.0 * math.log10(math.e) * alpha),
            "conductorDbPerM": float(20.0 * math.log10(math.e) * ac),
            "dielectricDbPerM": float(20.0 * math.log10(math.e) * ad),
            "totalDbPerMm": float(20.0 * math.log10(math.e) * alpha / 1000.0),
        },
        "propagationConstantPerM": {"real": float(alpha), "imag": float(beta)},
        "phaseConstantRadPerM": float(beta),
        "phaseVelocityMps": None if vp is None else float(vp),
        "wavelengthGuidedM": None if wavelength is None else float(wavelength),
        "quarterWaveLengthM": None if wavelength is None else float(wavelength / 4.0),
        "scikitRfWarnings": warns,
    }


def tool_microstrip_calc(args, workspace=None, output_dir=None):
    f = _as_float(args.get("frequencyHz"), "frequencyHz", positive=True)
    h = _as_float(args.get("substrateHeightM"), "substrateHeightM", positive=True)
    er = _as_float(args.get("substrateEr"), "substrateEr", lower=1.0)
    tand = _as_float(args.get("substrateLossTangent", 0), "substrateLossTangent", nonnegative=True, upper=1.0)
    t = _as_float(args.get("conductorThicknessM", 35e-6), "conductorThicknessM", nonnegative=True)
    sigma = _as_float(args.get("conductorConductivitySm", 5.8e7), "conductorConductivitySm", positive=True)
    rough = _as_float(args.get("surfaceRoughnessM", 0), "surfaceRoughnessM", nonnegative=True)
    rho = 1.0 / sigma
    width_raw = args.get("widthM")
    target_raw = args.get("targetZ0Ohm")
    if width_raw is not None and target_raw is not None:
        raise UserError("widthM 与 targetZ0Ohm 只能提供一项：直接分析宽度，或按目标 Z0 综合宽度")
    if width_raw is None and target_raw is None:
        raise UserError("必须提供 widthM，或提供 targetZ0Ohm 让工具综合微带宽度")
    synthesis = None
    if target_raw is not None:
        target = _as_float(target_raw, "targetZ0Ohm", positive=True)
        if target < 5.0 or target > 300.0:
            raise UserError("targetZ0Ohm 目前支持 5 到 300 ohm 的范围")
        lo, hi = h * 1e-3, h * 100.0
        zlo = _microstrip_metrics(f, lo, h, er, tand, t, rho, rough)["characteristicImpedanceOhm"]["real"]
        zhi = _microstrip_metrics(f, hi, h, er, tand, t, rho, rough)["characteristicImpedanceOhm"]["real"]
        if not (min(zlo, zhi) <= target <= max(zlo, zhi)):
            raise UserError(f"目标 {target} ohm 超出搜索范围；宽度 {lo:g}–{hi:g} m 的实部 Z0 范围约 {min(zlo,zhi):.3g}–{max(zlo,zhi):.3g} ohm")
        for _ in range(80):
            mid = math.sqrt(lo * hi)
            zm = _microstrip_metrics(f, mid, h, er, tand, t, rho, rough)["characteristicImpedanceOhm"]["real"]
            if abs(zm - target) <= 1e-9:
                lo = hi = mid
                break
            if zm > target:
                lo = mid
            else:
                hi = mid
        width = math.sqrt(lo * hi)
        synthesis = {"targetZ0Ohm": target, "method": "bisection in log(width) on real part of MLine z0_characteristic", "iterations": 80, "widthRangeSearchedM": [h * 1e-3, h * 100.0]}
        width_source = "synthesized"
    else:
        width = _as_float(width_raw, "widthM", positive=True)
        width_source = "provided"
    met = _microstrip_metrics(f, width, h, er, tand, t, rho, rough)
    z0 = met["characteristicImpedanceOhm"]
    eps = met["effectivePermittivity"]
    result = {
        "ok": True,
        "tool": "rf_microstrip_calc",
        "pluginVersion": PLUGIN_VERSION,
        "engine": {
            "name": "scikit-rf MLine", "version": _engine_info_skrf().get("version"),
            "quasiStaticModel": "Hammerstad-Jensen (scikit-rf default)", "dispersionModel": "Kirschning-Jansen (scikit-rf default)",
            "dielectricModel": "frequencyinvariant (constant ep_r and loss tangent)",
        },
        "input": {
            "frequencyHz": f, "widthM": width, "widthSource": width_source,
            "substrateHeightM": h, "substrateEr": er, "substrateLossTangent": tand,
            "conductorThicknessM": t, "conductorConductivitySm": sigma,
            "conductorResistivityOhmM": rho, "surfaceRoughnessM": rough,
        },
        "microstrip": {
            **met,
            "widthM": width, "widthMm": float(width * 1000.0),
            "substrateHeightM": h,
            "z0RealOhm": z0["real"], "z0ImagOhm": z0["imag"],
            "effectivePermittivityReal": eps["real"], "effectivePermittivityImag": eps["imag"],
        },
        "z0RealOhm": z0["real"], "z0ImagOhm": z0["imag"],
        "effectivePermittivityReal": eps["real"],
        "synthesis": synthesis,
        "limitations": [
            "准静态 Hammerstad-Jensen + Kirschning-Jansen 色散近似；非全波 EM、非有限接地过孔/不连续/耦合线/工艺公差模型。",
            "损耗包含导体趋肤近似与介质损耗；粗糙度按 scikit-rf 模型输入，厚度很薄时 scikit-rf 可能给出警告并需谨慎。",
            "Characteristic impedance is complex when loss is present; synthesis matches its real part.",
        ],
    }
    return result


# ---------------------------------------------------------------------------
# Probe
# ---------------------------------------------------------------------------

def tool_probe(args, workspace=None, output_dir=None):
    import importlib
    importlib.import_module("skrf")
    importlib.import_module("scipy")
    importlib.import_module("pandas")
    if not NGSPICE.exists():
        raise UserError(f"ngspice 不存在：{NGSPICE}")
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
    try:
        cp = subprocess.run([str(NGSPICE), "--version"], capture_output=True, timeout=15, creationflags=flags)
        vtext = ((cp.stdout or b"") + b"\n" + (cp.stderr or b"")).decode("utf-8", errors="replace")
    except Exception as ex:
        raise UserError(f"无法运行 ngspice --version：{ex}")
    vline = next((ln.strip() for ln in vtext.splitlines() if "ngspice" in ln.lower()), "")
    if cp.returncode != 0 or not vline:
        raise UserError(f"ngspice --version 失败（exit {cp.returncode}）")

    # Real end-to-end smoke: 1 pF series capacitor between two 50 ohm ports at 1 GHz.
    smoke = {"passed": False}
    with tempfile.TemporaryDirectory(prefix="axiom-rf-probe-") as td:
        norm = _normalize_elements([{"type": "C", "nodes": ["in", "out"], "capacitanceF": 1e-12}])
        ports = _normalize_ports(None)
        sweep = _normalize_sweep({"scale": "lin", "points": 1, "startHz": 1e9, "stopHz": 1e9})
        nl = _build_sparam_netlist("probe series C 1pF", ports, norm, sweep, False)
        _run_ngspice(Path(td), nl)
        raw = _parse_ascii_raw((Path(td) / "rfsim.raw").read_text(encoding="utf-8", errors="replace"))
        s11 = complex(_column(raw, "s_1_1")[0])
        s21 = complex(_column(raw, "s_2_1")[0])
        zser = -1j / (2.0 * math.pi * 1e9 * 1e-12)
        exp11 = zser / (100.0 + zser)
        exp21 = 100.0 / (100.0 + zser)
        err = max(abs(s11 - exp11), abs(s21 - exp21))
        smoke = {
            "passed": bool(err < 1e-8), "description": "1 pF series capacitor between two 50 ohm ports at 1 GHz",
            "frequencyHz": 1e9, "s11": [float(s11.real), float(s11.imag)],
            "s21": [float(s21.real), float(s21.imag)], "maxAbsErrorVsClosedForm": float(err),
            "tolerance": 1e-8,
        }
    pkg = {}
    for p in ("scikit-rf", "numpy", "scipy", "pandas"):
        try:
            pkg[p] = importlib_metadata.version(p)
        except Exception:
            pkg[p] = None
    return {
        "ok": True, "ready": bool(smoke["passed"]), "tool": "rf_engine_probe", "pluginVersion": PLUGIN_VERSION,
        "engine": {
            "ngspice": {"versionLine": vline, "executable": str(NGSPICE), "package": "ngspice-47 official Windows x64"},
            "python": {"version": platform.python_version(), "executable": sys.executable},
            "packages": pkg,
        },
        "paths": {
            "root": str(APP_ROOT / "tools" / "rf-sim"),
            "ngspiceExecutable": str(NGSPICE),
            "venvPython": sys.executable,
        },
        "capabilities": {
            "twoPortSParameter": True, "onePortSParameterImport": True, "spNoise": True,
            "acSmallSignal": True, "touchstone": [".s1p", ".s2p"], "microstrip": True,
            "smithEvaluation": True, "lMatch": True, "harmonicBalance": False,
            "nonlinearLargeSignal": False, "transient": False,
        },
        "smokeTest": smoke,
        "licenses": {
            "ngspice": "Modified BSD base plus component-specific licenses; local docs/COPYING",
            "scikit-rf": "BSD-3-Clause",
        },
    }


TOOLS = {
    "rf_engine_probe": tool_probe,
    "rf_sparam_analyze": tool_sparam_analyze,
    "rf_sparam_simulate": tool_sparam_simulate,
    "rf_circuit_ac": tool_circuit_ac,
    "rf_smith_eval": tool_smith_eval,
    "rf_matching": tool_matching,
    "rf_microstrip_calc": tool_microstrip_calc,
}


def dispatch(tool, args, workspace=None, output_dir=None):
    fn = TOOLS.get(tool)
    if fn is None:
        raise UserError("未知 RF 工具：" + str(tool))
    if not isinstance(args, dict):
        raise UserError("工具参数必须是 JSON 对象")
    if tool in ("rf_sparam_analyze", "rf_sparam_simulate", "rf_circuit_ac"):
        return fn(args, workspace, output_dir)
    return fn(args, workspace, output_dir)


def main():
    try:
        req = json.load(sys.stdin)
        result = dispatch(req.get("tool"), req.get("args") or {}, req.get("workspacePath"), req.get("outputDir"))
        print(json.dumps(_json_safe(result), ensure_ascii=False, allow_nan=False))
    except UserError as ex:
        print(json.dumps({"ok": False, "error": str(ex)}, ensure_ascii=False))
        sys.exit(2)
    except Exception as ex:
        traceback.print_exc(file=sys.stderr)
        print(json.dumps({"ok": False, "error": f"RF worker 内部错误：{type(ex).__name__}: {ex}"}, ensure_ascii=False))
        sys.exit(1)


if __name__ == "__main__":
    main()
