#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
# AeroPilot function-viz worker: function curves and (polynomial) regression plots.
# Reads a JSON spec from stdin, writes a PNG to argv[1], prints a JSON result line.
import sys, json, os
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager, rcParams
import numpy as np

SUPERSCRIPTS = str.maketrans('⁻⁰¹²³⁴⁵⁶⁷⁸⁹', '-0123456789')
def clean_text(value, limit=120):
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

def y_from(values):
    out = []
    for v in values:
        if v is None:
            out.append(np.nan)
        else:
            out.append(float(v))
    return np.asarray(out, dtype=float)

def draw_function(spec, ax, theme):
    colors = PALETTE[theme]
    curves = spec.get('curves')
    if not isinstance(curves, list) or not (1 <= len(curves) <= 8):
        raise ValueError('curves 需要 1–8 条曲线')
    for i, c in enumerate(curves):
        xs = np.asarray([float(v) for v in (c.get('x') or [])], dtype=float)
        ys = y_from(c.get('y') or [])
        if len(xs) != len(ys) or len(xs) < 2:
            raise ValueError('curves[%d] 的 x/y 长度不一致或点数不足' % i)
        ax.plot(xs, ys, label=clean_text(c.get('name') or ('曲线 %d' % (i + 1)), 80),
                color=colors[i % len(colors)], linewidth=2.2, alpha=0.95)
    if len(curves) > 1:
        leg = ax.legend(frameon=False, fontsize=9.5)
        for item in leg.get_texts():
            item.set_color(THEME[theme]['text'])
    if spec.get('logX'): ax.set_xscale('log')
    if spec.get('logY'): ax.set_yscale('log')

def draw_regression(spec, ax, theme):
    colors = PALETTE[theme]
    pts = spec.get('points') or {}
    xs = np.asarray([float(v) for v in (pts.get('x') or [])], dtype=float)
    ys = np.asarray([float(v) for v in (pts.get('y') or [])], dtype=float)
    if len(xs) != len(ys) or len(xs) < 2:
        raise ValueError('points.x / points.y 长度不一致或点数不足')
    ax.scatter(xs, ys, s=44, color=colors[0], alpha=0.78, edgecolors='none', label='数据点', zorder=3)
    fit = spec.get('fit') or {}
    fx = np.asarray([float(v) for v in (fit.get('x') or [])], dtype=float)
    fy = y_from(fit.get('y') or [])
    if len(fx) >= 2 and len(fx) == len(fy):
        deg = int(spec.get('degree') or 1)
        ax.plot(fx, fy, color=colors[3], linewidth=2.4, label=('线性拟合' if deg == 1 else ('%d 次多项式拟合' % deg)), zorder=4)
    leg = ax.legend(frameon=False, fontsize=9.5, loc='best')
    for item in leg.get_texts():
        item.set_color(THEME[theme]['text'])
    lines = []
    eq = clean_text(spec.get('equation') or '', 120)
    if eq: lines.append(eq)
    if spec.get('r2') is not None:
        lines.append('R² = %.4f' % float(spec.get('r2')))
    if spec.get('rmse') is not None:
        lines.append('RMSE = %.4g' % float(spec.get('rmse')))
    if lines:
        t = THEME[theme]
        ax.text(0.02, 0.97, '\n'.join(lines), transform=ax.transAxes, va='top', ha='left',
                fontsize=10.5, color=t['text'], zorder=5,
                bbox=dict(boxstyle='round,pad=0.45', facecolor=t['axes'], edgecolor=t['spine'], alpha=0.9))

def draw(spec, out_path):
    kind = spec.get('kind'); theme = spec.get('theme') if spec.get('theme') in THEME else 'light'
    t = THEME[theme]
    width = int(spec.get('width') or 1400); height = int(spec.get('height') or 800)
    if not (500 <= width <= 3000 and 360 <= height <= 2000):
        raise ValueError('图像宽高超出允许范围')
    dpi = 100
    setup_fonts()
    fig, ax = plt.subplots(figsize=(width / dpi, height / dpi), dpi=dpi, layout='constrained')
    fig.patch.set_facecolor(t['figure']); style_axes(ax, theme)
    title = clean_text(spec.get('title') or '', 120).strip()
    if title:
        ax.set_title(title, color=t['text'], fontsize=16, fontweight='bold', pad=14, loc='left')
    ax.set_xlabel(clean_text(spec.get('xLabel') or '', 80), color=t['muted'], fontsize=10.5)
    ax.set_ylabel(clean_text(spec.get('yLabel') or '', 80), color=t['muted'], fontsize=10.5)
    if spec.get('grid') is False: ax.grid(False)

    if kind == 'function':
        draw_function(spec, ax, theme)
    elif kind == 'regression':
        draw_regression(spec, ax, theme)
    else:
        raise ValueError('未知图表类型: ' + str(kind))

    fig.savefig(out_path, dpi=dpi, facecolor=fig.get_facecolor())
    wpx, hpx = fig.get_size_inches() * fig.dpi
    plt.close(fig)
    return int(round(wpx)), int(round(hpx))

def main():
    if len(sys.argv) != 2: raise ValueError('用法：viz_worker.py <out.png>')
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
