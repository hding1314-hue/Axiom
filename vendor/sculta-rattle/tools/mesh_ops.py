"""Processing for Sculta's local MCP tools. All geometry stays in source units."""
# SPDX-License-Identifier: GPL-3.0-or-later
import io
import numpy as np
from PIL import Image, ImageDraw


def arrays(vertices, faces, limit=100000):
    if not faces or sum(len(f)-2 for f in faces) > limit:
        raise ValueError(f"Expected 1 to {limit} triangles")
    points = np.asarray(vertices, dtype=np.float64)
    if not np.isfinite(points).all() or np.max(np.abs(points)) > 1e15:
        raise ValueError("Invalid or excessive coordinates")
    triangles = np.asarray([(f[0], f[i], f[i+1]) for f in faces
                            for i in range(1, len(f)-1)], dtype=np.int64)
    return points, triangles


def repair_mesh(points, triangles, fill):
    import trimesh

    # Merge exact positions only. A tolerance could close designed clearances.
    unique, inv = np.unique(points, axis=0, return_inverse=True)
    faces = inv.reshape(-1)[triangles]
    a, b, c = unique[faces].transpose(1, 0, 2)
    keep = np.any(np.cross(b-a, c-a) != 0, axis=1)
    faces = faces[keep]
    if not len(faces):
        raise ValueError("No nondegenerate triangles remain")
    _, ids = np.unique(np.sort(faces, axis=1), axis=0, return_index=True)
    mesh = trimesh.Trimesh(unique, faces[np.sort(ids)], process=False)
    mesh.remove_unreferenced_vertices()
    trimesh.repair.fix_winding(mesh)
    before = len(mesh.faces)
    if fill and not mesh.is_watertight:
        trimesh.repair.fill_holes(mesh)
        trimesh.repair.fix_winding(mesh)
    if not mesh.is_watertight or not mesh.is_winding_consistent:
        raise ValueError("Open or nonmanifold mesh. Only small triangular or quad holes can be filled.")
    if mesh.body_count != 1:
        raise ValueError("Repair one connected shell at a time to preserve internal cavities")
    if mesh.volume < 0:
        mesh.invert()
    return np.asarray(mesh.vertices), np.asarray(mesh.faces), len(mesh.faces)-before


def simplify_mesh(points, triangles, target):
    import fast_simplification
    if not 4 <= target < len(triangles):
        raise ValueError("Choose a triangle target between 4 and the original count minus one")
    p, f = fast_simplification.simplify(points.copy(), triangles.astype(np.int32),
                                         target_count=target)
    if len(f) >= len(triangles) or len(f) < 4:
        raise ValueError("No usable reduction. Try a higher target.")
    return p, f


def rasterize(screen, colors, mins, ranges, depth, pixels):
    """Visit candidate pixels in face order with bounded scratch arrays."""
    ends = np.cumsum(ranges[:, 0]*ranges[:, 1], dtype=np.int64)
    zbuf = depth.ravel()
    rgb = pixels.reshape(-1, 3)
    for start in range(0, int(ends[-1]), 65536):
        index = np.arange(start, min(start+65536, ends[-1]))
        face = np.searchsorted(ends, index, side="right")
        width, height = ranges[face].T
        local = index - ends[face] + width*height
        col = mins[face, 0] + local % width
        row = mins[face, 1] + local // width
        a, b, c = screen[face].transpose(1, 0, 2)
        bx, by, bz = (b-a).T
        cx, cy, cz = (c-a).T
        det = bx*cy-by*cx
        valid = np.abs(det) >= 1e-10
        det[~valid] = 1
        x, y = col-a[:, 0], row-a[:, 1]
        u, v = (x*cy-y*cx)/det, (y*bx-x*by)/det
        z = a[:, 2]+u*bz+v*cz
        ids = row*depth.shape[1]+col
        mask = valid & (u >= -1e-9) & (v >= -1e-9) & (u+v <= 1+1e-9) & (z > zbuf[ids])
        ids, z, face = ids[mask], z[mask], face[mask]
        np.maximum.at(zbuf, ids, z)
        # Equal depths keep the first submitted triangle, including across batches.
        winners = zbuf[ids] == z
        dest, first = np.unique(ids[winners], return_index=True)
        rgb[dest] = colors[face[winners][first]]


def render_views(points, triangles, size):
    """Four orthographic views with a per-pixel depth buffer."""
    xyz = points[triangles]
    lo, hi = xyz.min(axis=(0, 1)), xyz.max(axis=(0, 1))
    radius = np.linalg.norm(hi-lo) / 2
    if not radius:
        raise ValueError("No visible geometry")
    xyz = (xyz - (lo + hi)/2) / radius
    normal = np.cross(xyz[:, 1]-xyz[:, 0], xyz[:, 2]-xyz[:, 0])
    norm = np.linalg.norm(normal, axis=1)
    if not np.any(norm):
        raise ValueError("No nondegenerate triangles")
    normal /= np.where(norm > 0, norm, 1)[:, None]
    result = Image.new("RGB", (2*size, 2*size), "#0b1921")
    views = [("FRONT", (0,-1,0), (0,0,1)), ("RIGHT", (1,0,0), (0,0,1)),
             ("TOP", (0,0,1), (0,1,0)), ("ISO", (1,-1,1), (0,0,1))]
    for j, (name, eye, up) in enumerate(views):
        eye = np.array(eye)/np.linalg.norm(eye)
        right = np.cross(up, eye)
        right /= np.linalg.norm(right)
        basis = np.column_stack((right, np.cross(eye, right), eye))
        screen = xyz @ basis
        screen[:, :, :2] = screen[:, :, :2] * [size*.43, -size*.43] + size*.5
        light = np.abs((normal @ basis) @ np.array([-.36, .48, .8]))
        colors = ((.28+.72*light[:, None])*[89, 228, 200]).astype(np.uint8)
        pixels = np.full((size, size, 3), [15, 34, 46], dtype=np.uint8)
        depth = np.full((size, size), -np.inf)
        mins = np.ceil(screen[:, :, :2].min(axis=1)).astype(int)
        maxs = np.floor(screen[:, :, :2].max(axis=1)).astype(int)
        ranges = np.maximum(maxs-mins+1, 0)
        if (ranges[:, 0]*ranges[:, 1]).sum() > 80000000:
            raise ValueError("Excessive overlap. Reduce view_size or simplify first.")
        rasterize(screen, colors, mins, ranges, depth, pixels)
        panel = Image.fromarray(pixels)
        draw = ImageDraw.Draw(panel)
        draw.text((9, 7), name, fill="#d2e6ef")
        draw.rectangle((0, 0, size-1, size-1), outline="#284251")
        result.paste(panel, (size*(j%2), size*(j//2)))
    buffer = io.BytesIO()
    result.save(buffer, format="PNG")
    return buffer.getvalue()
