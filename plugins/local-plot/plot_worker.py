#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
# AeroPilot local plot worker: matplotlib Agg, file only, no network access or code execution from input.
import sys, json, os
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager, rcParams
import numpy as np

SUPERSCRIPTS = str.maketrans('⁻⁰¹²³⁴⁵⁶⁷⁸⁹', '-0123456789')
def clean_text(value, limit=120):
    # Windows CJK fonts often lack U+207B superscript minus; keep units legible in PNGs.
    return str(value or '').translate(SUPERSCRIPTS)[:limit]

PALETTE = {
    'light': ['#0e7490', '#2563eb', '#7c3aed', '#c2410c', '#be123c', '#047857', '#6d28d9', '#475569'],
    'dark': ['#5bd7ff', '#8b9cff', '#9b8cff', '#ffb86b', '#ff7b8a', '#5eead4', '#f472b6', '#94a3b8'],
}
THEME = {
    'light': {'figure': '#ffffff', 'axes': '#f8fbfe', 'text': '#0f172a', 'muted': '#475569', 'grid': '#b8c7d9', 'spine': '#94a3b8'},
    'dark': {'figure': '#08111f', 'axes': '#0d1a2d', 'text': '#e6f2ff', 'muted': '#9bb3d0', 'grid': '#3f5878', 'spine': '#93b2d4'},
}

def setup_fonts():
    names = []
    for fp in [r'C:\Windows\Fonts\msyh.ttc', r'C:\Windows\Fonts\simhei.ttf', r'C:\Windows\Fonts\simsun.ttc']:
        if os.path.exists(fp):
            try:
                font_manager.fontManager.addfont(fp)
                names.append(font_manager.FontProperties(fname=fp).get_name())
            except Exception:
                pass
    rcParams['font.sans-serif'] = names + ['Microsoft YaHei', 'SimHei', 'DejaVu Sans']
    rcParams['font.family'] = 'sans-serif'
    rcParams['axes.unicode_minus'] = False

def style_axes(ax, theme):
    t = THEME[theme]
    ax.set_facecolor(t['axes'])
    ax.tick_params(colors=t['muted'], labelsize=9.5)
    for side in ('top', 'right'):
        ax.spines[side].set_visible(False)
    for side in ('left', 'bottom'):
        ax.spines[side].set_color(t['spine']); ax.spines[side].set_linewidth(0.8)
    ax.grid(True, alpha=0.26, color=t['grid'], linewidth=0.7)
    ax.set_axisbelow(True)

def as_float_list(values, label):
    if not isinstance(values, list): raise ValueError(f'{label} 必须是数值数组')
    return [float(v) for v in values]

def validate_series(spec, kind):
    series = spec.get('series')
    if not isinstance(series, list) or not series: raise ValueError('series 至少需要一个系列')
    if len(series) > 12: raise ValueError('最多 12 个系列')
    out = []
    for i, s in enumerate(series):
        if not isinstance(s, dict): raise ValueError(f'series[{i}] 不是对象')
        name = clean_text(s.get('name') or f'系列 {i+1}', 80)
        if kind == 'bar':
            vals = as_float_list(s.get('values'), f'series[{i}].values')
            if not (1 <= len(vals) <= 30): raise ValueError('bar 每个系列需要 1–30 个值')
            out.append({'name': name, 'values': vals})
        else:
            xs = as_float_list(s.get('x'), f'series[{i}].x'); ys = as_float_list(s.get('y'), f'series[{i}].y')
            if len(xs) != len(ys): raise ValueError(f'series[{i}] 的 x 与 y 长度不同')
            if not (1 <= len(xs) <= 500): raise ValueError('每个系列需要 1–500 个点')
            for v in xs + ys:
                if not np.isfinite(v): raise ValueError('数据里不能有 NaN 或无穷大')
            out.append({'name': name, 'x': xs, 'y': ys, 'size': s.get('size')})
    return out

def draw(spec, out_path):
    kind = spec.get('kind'); theme = spec.get('theme') if spec.get('theme') in THEME else 'light'
    t = THEME[theme]
    width = int(spec.get('width') or 1400); height = int(spec.get('height') or 800)
    if not (500 <= width <= 3000 and 360 <= height <= 2000): raise ValueError('图像宽高超出允许范围')
    dpi = 100
    setup_fonts()
    fig, ax = plt.subplots(figsize=(width / dpi, height / dpi), dpi=dpi, layout='constrained')
    fig.patch.set_facecolor(t['figure']); style_axes(ax, theme)
    colors = PALETTE[theme]
    title = clean_text(spec.get('title') or '', 120).strip()
    if title:
        ax.set_title(title, color=t['text'], fontsize=16, fontweight='bold', pad=14, loc='left')
    ax.set_xlabel(clean_text(spec.get('xLabel') or '', 80), color=t['muted'], fontsize=10.5)
    ax.set_ylabel(clean_text(spec.get('yLabel') or '', 80), color=t['muted'], fontsize=10.5)
    if spec.get('grid') is False: ax.grid(False)

    if kind in ('line', 'scatter'):
        series = validate_series(spec, kind)
        for i, s in enumerate(series):
            color = colors[i % len(colors)]
            if kind == 'line':
                ax.plot(s['x'], s['y'], label=s['name'], color=color, linewidth=2.2,
                        marker='o' if len(s['x']) <= 28 else None, markersize=4.5, alpha=0.95)
            else:
                sizes = s.get('size')
                if sizes is not None:
                    sizes = as_float_list(sizes, 'size')
                    if len(sizes) != len(s['x']): raise ValueError('size 与 x 长度不同')
                    sizes = [max(8.0, min(360.0, v)) for v in sizes]
                ax.scatter(s['x'], s['y'], label=s['name'], color=color, s=sizes or 32, alpha=0.78, edgecolors='none')
        if len(series) > 1 or any(s['name'] for s in series):
            leg = ax.legend(frameon=False, fontsize=9.5); [x.set_color(t['text']) for x in leg.get_texts()]
    elif kind == 'bar':
        cats = [clean_text(c, 40) for c in (spec.get('categories') or [])]
        if not (1 <= len(cats) <= 30): raise ValueError('categories 需要 1–30 个类别')
        series = validate_series(spec, 'bar')
        for s in series:
            if len(s['values']) != len(cats): raise ValueError('每个 bar 系列的 values 长度必须等于 categories 长度')
        n = len(series); pos = np.arange(len(cats)); bw = min(0.8 / n, 0.55); horizontal = bool(spec.get('horizontal'))
        for i, s in enumerate(series):
            width_off = bw * (i - (n - 1) / 2)
            if horizontal:
                bars = ax.barh(pos + width_off, s['values'], height=bw, label=s['name'], color=colors[i % len(colors)], alpha=.92)
                ax.set_yticks(pos, labels=cats)
            else:
                bars = ax.bar(pos + width_off, s['values'], width=bw, label=s['name'], color=colors[i % len(colors)], alpha=.92)
                ax.set_xticks(pos, labels=cats)
            if len(cats) <= 16:
                ax.bar_label(bars, padding=2, fontsize=8, color=t['muted'], fmt='%.3g')
        if n > 1:
            leg = ax.legend(frameon=False, fontsize=9.5); [x.set_color(t['text']) for x in leg.get_texts()]
        if horizontal: ax.grid(axis='y', visible=False)
        else: ax.grid(axis='x', visible=False)
    elif kind == 'contour':
        xs = as_float_list(spec.get('x'), 'x'); ys = as_float_list(spec.get('y'), 'y')
        if not (2 <= len(xs) <= 200 and 2 <= len(ys) <= 200): raise ValueError('contour 的 x/y 网格需要 2–200 个点')
        if any(v <= 0 for v in xs): raise ValueError('contour 的 x 需要是正数（用于对数等值线图）')
        z = spec.get('z')
        if not isinstance(z, list) or len(z) != len(ys): raise ValueError('z 的每一行必须对应 y，共 len(y) 行')
        rows = [as_float_list(row, f'z[{i}]') for i, row in enumerate(z)]
        if any(len(row) != len(xs) for row in rows): raise ValueError('z 每行的长度必须等于 len(x)')
        Z = np.asarray(rows, dtype=float)
        if not np.all(np.isfinite(Z)): raise ValueError('z 含非法数值')
        X, Y = np.meshgrid(xs, ys)
        levels = int(spec.get('levels') or 16); levels = max(4, min(60, levels))
        if spec.get('filled', True):
            cs = ax.contourf(X, Y, Z, levels=levels, cmap='viridis')
        else:
            cs = ax.contour(X, Y, Z, levels=levels, cmap='viridis')
            ax.clabel(cs, fontsize=8)
        cb = fig.colorbar(cs, ax=ax, pad=0.02)
        cb.set_label(clean_text(spec.get('colorbarLabel') or 'Z', 80), color=t['muted'], fontsize=10)
        cb.ax.tick_params(colors=t['muted'], labelsize=8.5)
        if spec.get('logX'):
            ax.set_xscale('log')
    else:
        raise ValueError('未知图表类型: ' + str(kind))

    if spec.get('logY'): ax.set_yscale('log')
    fig.savefig(out_path, dpi=dpi, facecolor=fig.get_facecolor())
    wpx, hpx = fig.get_size_inches() * fig.dpi
    plt.close(fig)
    return int(round(wpx)), int(round(hpx))

def main():
    if len(sys.argv) != 2: raise ValueError('用法：plot_worker.py <out.png>')
    out_path = os.path.abspath(sys.argv[1])
    raw = sys.stdin.buffer.read()
    if len(raw) > 4 * 1024 * 1024: raise ValueError('绘图数据超过 4 MB')
    spec = json.loads(raw.decode('utf-8'))
    wpx, hpx = draw(spec, out_path)
    print(json.dumps({'ok': True, 'widthPx': wpx, 'heightPx': hpx, 'bytes': os.path.getsize(out_path)}, ensure_ascii=False))

if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print(json.dumps({'ok': False, 'error': str(exc)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(2)
