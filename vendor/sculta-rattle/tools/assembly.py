"""Static assembly placement, pair checks and exports in source units."""
# SPDX-License-Identifier: GPL-3.0-or-later
import csv
import io
import math
from itertools import combinations
from typing import Annotated, Literal

import manifold3d as md
import numpy as np
from pydantic import BaseModel, ConfigDict, Field

Coord = Annotated[float, Field(allow_inf_nan=False, ge=-1e12, le=1e12)]
Vector = tuple[Coord, Coord, Coord]
Axis = Literal["x", "y", "z"]
Identifier = Annotated[str, Field(pattern=r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$")]


class Instance(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Identifier
    filename: str
    rotate_deg: Vector = (0, 0, 0)
    mate_to: Identifier | None = None
    placement: Literal["center", "+x", "-x", "+y", "-y", "+z", "-z"] = "center"
    offset: Vector = (0, 0, 0)


def place(parts, load):
    """Rotate around the origin, mate bounding boxes, then apply world offsets."""
    cache, placed = {}, {}
    count = 0
    for item in parts:
        if item.name in placed:
            raise ValueError("Each instance needs a unique name")
        if item.mate_to is None and item.placement != "center":
            raise ValueError("Face placement requires mate_to")
        if item.mate_to is not None and item.mate_to not in placed:
            raise ValueError("mate_to must name an earlier instance")
        if item.filename not in cache:
            cache[item.filename] = load(item.filename)
        solid = cache[item.filename]
        count += solid.num_tri()
        if count > 100000:
            raise ValueError("Reduce the assembly to 100000 triangles including repeated parts")
        solid = solid.rotate(item.rotate_deg)
        shift = np.asarray(item.offset, dtype=float)
        if item.mate_to is not None:
            parent = placed[item.mate_to]["bounds"]
            own = np.asarray(solid.bounding_box()).reshape(2, 3)
            delta = parent.mean(axis=0) - own.mean(axis=0)
            if item.placement != "center":
                dim = "xyz".index(item.placement[1])
                side = int(item.placement[0] == "+")
                delta[dim] = parent[side, dim] - own[1-side, dim]
            shift += delta
        moved = solid.translate(shift.tolist())
        placed[item.name] = dict(solid=moved, bounds=np.asarray(moved.bounding_box()).reshape(2,3),
                                 translation=shift.tolist(), item=item)
    return placed


def check_pairs(placed, tolerance):
    """Use bounds only for rejection. Check positive volume before contact."""
    rows = []
    for (a, first), (b, second) in combinations(placed.items(), 2):
        p, q = first["bounds"], second["bounds"]
        separation = np.maximum(p[0]-q[1], q[0]-p[1])
        volume = 0.0
        state = "separate"
        if np.all(separation <= tolerance):
            left, right = first["solid"], second["solid"]
            if np.all(separation < 0):
                shared = left ^ right
                if shared.status() != md.Error.NoError:
                    raise ValueError(f"Intersection failed for {a} and {b}")
                if not shared.is_empty():
                    volume = shared.volume()
                    if not math.isfinite(volume) or volume < 0:
                        raise ValueError("Unexpected intersection volume")
            if volume > 0:
                state = "interference"
            elif left.min_gap(right, max(2*tolerance, 1e-7)) <= tolerance:
                state = "contact"
        rows.append(dict(first=a, second=b, status=state, overlap_volume=volume))
    return rows


def layout(placed, axis, gap):
    """Separate bounding intervals in their spatial order for illustration only."""
    i = "xyz".index(axis)
    shifts = {}
    end = None
    for name in sorted(placed, key=lambda n: placed[n]["bounds"][:, i].mean()):
        bounds = placed[name]["bounds"]
        shift = np.zeros(3)
        if end is not None:
            shift[i] = max(0.0, end + gap - bounds[0, i])
        end = bounds[1, i] + shift[i]
        shifts[name] = shift
    return shifts


def export_geometry(placed, shifts):
    obj = io.StringIO()
    points, faces = [], []
    step = 0
    for name, part in placed.items():
        mesh = part["solid"].to_mesh64()
        xyz = np.asarray(mesh.vert_properties[:, :3])
        triangles = np.asarray(mesh.tri_verts, dtype=np.int64)+step
        obj.write(f"o {name}\n")
        for x, y, z in xyz:
            obj.write(f"v {x} {y} {z}\n")
        for a, b, c in triangles+1:
            obj.write(f"f {a} {b} {c}\n")
        points.append(xyz+shifts[name])
        faces.append(triangles)
        step += len(xyz)
    return obj.getvalue().encode(), np.vstack(points), np.vstack(faces)


def bill(parts):
    groups = {}
    for part in parts:
        groups.setdefault(part.filename, []).append(part.name)
    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(["source", "quantity", "instances"])
    for filename, names in groups.items():
        cell = filename if filename.lstrip()[:1] not in ("=", "+", "-", "@") else "'"+filename
        writer.writerow([cell, len(names), " ".join(names)])
    return stream.getvalue().encode("utf-8-sig")
