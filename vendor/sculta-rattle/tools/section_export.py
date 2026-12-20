"""Serialize planar mesh sections in the input coordinate system."""
# SPDX-License-Identifier: GPL-3.0-or-later
from io import StringIO

import numpy as np


def section_bytes(loops, fmt):
    """Return source-unit dimensions, total contour length and vector bytes."""
    lo = np.min([p.min(axis=0) for p in loops], axis=0)
    hi = np.max([p.max(axis=0) for p in loops], axis=0)
    width, height = hi-lo
    if min(width, height) <= 0:
        raise ValueError("Section has zero extent")
    length = sum(np.linalg.norm(p-np.roll(p, 1, axis=0), axis=1).sum() for p in loops)
    out = StringIO()
    if fmt == "svg":
        # Flip only display Y. Keep path data in the same coordinates as DXF.
        out.write(f'<svg xmlns="http://www.w3.org/2000/svg" '
                  f'viewBox="{lo[0]} {-hi[1]} {width} {height}">')
        out.write('<path fill="#126659" fill-rule="evenodd" transform="scale(1,-1)" d="')
        for loop in loops:
            out.write("M")
            for x, y in loop:
                out.write(f"{float(x)} {float(y)} ")
            out.write("Z ")
        out.write('"/></svg>')
    else:
        # ASCII R12, closed 2D polylines. Coordinates have no implicit unit conversion.
        def pair(code, value):
            out.write(f"{code}\n{value}\n")

        pair(0, "SECTION")
        pair(2, "HEADER")
        pair(9, "$ACADVER")
        pair(1, "AC1009")
        pair(0, "ENDSEC")
        pair(0, "SECTION")
        pair(2, "ENTITIES")
        for loop in loops:
            pair(0, "POLYLINE")
            pair(8, 0)
            pair(66, 1)
            pair(70, 1)
            pair(10, 0)
            pair(20, 0)
            pair(30, 0)
            for x, y in loop:
                pair(0, "VERTEX")
                pair(8, 0)
                pair(10, float(x))
                pair(20, float(y))
                pair(30, 0)
            pair(0, "SEQEND")
            pair(8, 0)
        pair(0, "ENDSEC")
        pair(0, "EOF")
    return [float(width), float(height)], float(length), out.getvalue().encode("ascii")
