"""Local Sculta tools for MCP clients. Keep stdout reserved for stdio."""
# SPDX-License-Identifier: GPL-3.0-or-later
import manifold3d as md
import numpy as np
import base64
import json
from mcp.types import CallToolResult, TextContent, ImageContent
from mesh_ops import arrays, render_views, repair_mesh, simplify_mesh
from section_export import section_bytes
from assembly import Axis, Instance, place, check_pairs, layout, export_geometry, bill
import mechanical
import planetary_motion
import argparse
from array import array
from itertools import product
from functools import lru_cache
import math
import struct
import subprocess
import tempfile
from pathlib import Path
from typing import Annotated, Literal

from mcp.server.fastmcp import FastMCP
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "build" / "sculta-rattle.exe"
if not CLI.is_file():
    CLI = ROOT / "build" / "sculta-rattle"
OUTPUT = ROOT / "build" / "models"
server = FastMCP("Sculta", instructions="Z-up meshes. All distances are in the same user-selected unit. Return the saved path to the user.")
Size = Annotated[float, Field(gt=1e-9, le=1e12, allow_inf_nan=False)]
Radius = Annotated[float, Field(ge=0, le=1e12, allow_inf_nan=False)]
Z = Annotated[float, Field(ge=-1e12, le=1e12, allow_inf_nan=False)]
Segments = Annotated[int, Field(ge=3, le=128)]
Sides = Annotated[int, Field(ge=6, le=128)]
Format = Literal["obj", "stl"]


class ModelResult(BaseModel):
    path: str
    format: Format
    dimensions_xyz: list[float]
    vertices: int
    faces: int
    triangles: int
    bytes: int


def stl_points(vertices):
    # STL has no indices. Its float32 coordinates must distinguish each vertex.
    with np.errstate(over="ignore"):
        points = np.asarray(vertices, dtype=np.float32).astype(np.float64)
    if not np.isfinite(points).all() or len(np.unique(points, axis=0)) != len(points):
        raise ValueError("STL precision loses vertex coordinates. Move closer to origin or use OBJ.")
    return points


def binary_stl(vertices, faces, count, *, checked=False):
    if not checked:
        vertices = stl_points(vertices).tolist()
    data = bytearray(84 + count * 50)
    struct.pack_into("<I", data, 80, count)
    offset = 84
    for face in faces:
        a = vertices[face[0]]
        for i in range(1, len(face)-1):
            b, c = vertices[face[i]], vertices[face[i+1]]
            x, y, z = (q-p for p, q in zip(a, b))
            u, v, w = (q-p for p, q in zip(a, c))
            n = (y*w-z*v, z*u-x*w, x*v-y*u)
            length = math.hypot(*n)
            if not length:
                raise ValueError("Degenerate triangle at STL precision. Use OBJ.")
            struct.pack_into("<12fH", data, offset, *(t/length for t in n), *a, *b, *c, 0)
            offset += 50
    return data


def geometry(shape, *args):
    if not CLI.is_file():
        raise ValueError("Build Sculta with make before starting the server")
    result = subprocess.run([str(CLI), shape, *map(str, args)], capture_output=True, timeout=30)
    if result.returncode:
        raise ValueError(f"Invalid {shape} parameters. Check radii, height and profile order.")
    vertices, faces = [], []
    for line in result.stdout.splitlines():
        tag, *values = line.split()
        if tag == b"v":
            vertices.append(tuple(map(float, values)))
        elif tag == b"f":
            faces.append([int(x)-1 for x in values])
    if not vertices or not faces:
        raise ValueError("No geometry returned")
    return vertices, faces, result.stdout


def generate(shape, fmt, *args):
    vertices, faces, raw = geometry(shape,*args)
    data = raw if fmt == "obj" else binary_stl(vertices,faces,sum(len(f)-2 for f in faces))
    return save(shape,fmt,vertices,faces,data)


def write_output(prefix, suffix, data):
    OUTPUT.mkdir(parents=True, exist_ok=True)
    path = None
    try:
        with tempfile.NamedTemporaryFile(dir=OUTPUT, prefix=prefix+"-", suffix="."+suffix,
                                         delete=False) as out:
            path = Path(out.name)
            if out.write(data) != len(data):
                raise OSError("Incomplete output")
        return str(path)
    except Exception:
        if path is not None:
            path.unlink(missing_ok=True)
        raise


def save(shape,fmt,vertices,faces,data):
    triangles = sum(len(f)-2 for f in faces)
    dimensions = [max(axis)-min(axis) for axis in zip(*vertices)]
    filename = write_output(shape,fmt,data)
    return ModelResult(path=filename, format=fmt, dimensions_xyz=dimensions, vertices=len(vertices),
                faces=len(faces), triangles=triangles, bytes=len(data))


@server.tool()
def sculta_box(width: Size, depth: Size, height: Size, format: Format = "obj") -> ModelResult:
    """Save a centered rectangular solid."""
    return generate("box", format, width, depth, height)


@server.tool()
def sculta_frustum(base_x: Size, base_y: Size, top_x: Size, top_y: Size, height: Size,
                   format: Format = "obj") -> ModelResult:
    """Save a tapered solid with rectangular bottom and top."""
    return generate("frustum", format, base_x, base_y, top_x, top_y, height)


@server.tool()
def sculta_cylinder(radius: Size, height: Size, segments: Segments = 64, format: Format = "obj") -> ModelResult:
    """Save a closed cylinder along Z."""
    return generate("cyl", format, radius, height, segments)


@server.tool()
def sculta_cone(base_radius: Radius, top_radius: Radius, height: Size,
                segments: Segments = 64, format: Format = "obj") -> ModelResult:
    """Save a cone or circular frustum. At most one end may have zero radius."""
    return generate("cone", format, base_radius, top_radius, height, segments)


@server.tool()
def sculta_pipe(outer_radius: Size, inner_radius: Size, height: Size,
                segments: Sides = 64, format: Format = "obj") -> ModelResult:
    """Save a hollow pipe. Radii, wall thickness and height must exceed 1e-6."""
    return generate("pipe", format, outer_radius, inner_radius, height, segments)


@server.tool()
def sculta_sphere(radius: Size, longitude: Annotated[int, Field(ge=4, le=96)] = 64,
                  latitude: Annotated[int, Field(ge=3, le=48)] = 32, format: Format = "obj") -> ModelResult:
    """Save a UV sphere centered on the origin."""
    return generate("sphere", format, radius, longitude, latitude)


@server.tool()
def sculta_torus(major_radius: Size, minor_radius: Size,
                 major_segments: Annotated[int, Field(ge=6, le=96)] = 64,
                 minor_segments: Annotated[int, Field(ge=4, le=48)] = 32, format: Format = "obj") -> ModelResult:
    """Save a ring torus with major radius greater than minor radius."""
    return generate("torus", format, major_radius, minor_radius, major_segments, minor_segments)


@server.tool()
def sculta_revolve(profile: Annotated[list[tuple[Size, Z]], Field(min_length=2, max_length=256)],
                   segments: Sides = 64, format: Format = "obj") -> ModelResult:
    """Revolve [radius, z] pairs in strictly increasing Z order and close both ends."""
    return generate("revolve", format, segments, *(x for pair in profile for x in pair))


Vector = tuple[Z, Z, Z]


class Part(BaseModel, extra="forbid"):
    op: Literal["base", "union", "difference", "intersection"]
    shape: Literal["box", "cylinder", "cone", "pipe", "sphere", "torus", "model",
                   "hole", "counterbore", "countersink", "slot", "text", "outline", "stroke",
                   "round_box", "chamfer_box", "heightmap"]
    dimensions: Annotated[list[Radius], Field(max_length=4)] = Field(default_factory=list)
    filename: str | None = None
    segments: Annotated[int, Field(ge=6, le=256)] = 64
    translate: Vector = (0, 0, 0)
    rotate_deg: Vector = (0, 0, 0)
    scale: tuple[Size, Size, Size] = (1, 1, 1)
    text: Annotated[str, Field(max_length=64)] | None = None
    contours: Annotated[list[Annotated[list[tuple[Z,Z]], Field(min_length=3,max_length=4096)]],
                        Field(max_length=64)] = Field(default_factory=list)
    path: Annotated[list[Vector], Field(max_length=128)] = Field(default_factory=list)
    wrap_radius: Size | None = None
    pitch: Vector | None = None
    copies: Annotated[int, Field(ge=1, le=64)] = 1


class PartResult(ModelResult):
    volume: float


def read_model(name, limit=500000, *, analysis=False):
    """Return contiguous XYZ and triangle arrays, enforcing the caller's budget early."""
    if not name or Path(name).name != name or Path(name).suffix.lower() not in (".obj", ".stl"):
        raise ValueError("Use an OBJ or binary STL basename in the output directory")
    path = OUTPUT / name
    max_bytes = 84+50*limit if analysis and path.suffix.lower()==".stl" else 16*1024**2
    if path.is_symlink() or not path.is_file() or path.stat().st_size > max_bytes:
        raise ValueError(f"Expected a regular model file up to {max_bytes} bytes")
    with path.open("rb") as stream:
        if path.suffix.lower() == ".stl":
            return read_stl(stream, limit, max_bytes)
        return read_obj(stream, limit)


def read_stl(stream, limit, max_bytes):
    header = stream.read(84)
    if len(header) != 84:
        raise ValueError("Invalid binary STL header")
    count = struct.unpack_from("<I",header,80)[0]
    if not 1 <= count <= limit or 84 + 50*count > max_bytes:
        raise ValueError(f"Expected 1 to {limit} triangles within the file limit")
    records = np.dtype([("normal","<3f4"),("corners","<9f4"),("attribute","<u2")])
    data = np.fromfile(stream, dtype=records, count=count)
    if len(data) != count or stream.read(1):
        raise ValueError("Invalid binary STL length")
    xyz = data["corners"].copy().reshape(-1,3)
    del data
    if not np.isfinite(xyz).all() or np.max(np.abs(xyz)) > 1e15:
        raise ValueError("Invalid or excessive STL coordinates")
    # Match exact triples as 12-byte keys. Canonicalize signed zero before
    # comparing bytes and keep first-seen vertex order for downstream tools.
    xyz[xyz == 0] = 0
    _, first, inverse = np.unique(xyz.view("V12").ravel(),return_index=True,return_inverse=True)
    order = first.argsort()
    remap = np.empty_like(order)
    remap[order] = np.arange(len(order))
    return xyz[first[order]].astype(np.float64), remap[inverse.reshape(-1,3)]


def read_obj(stream, limit):
    coords, indices = array("d"), array("q")
    for line in stream:
        fields = line.split(b"#",1)[0].split(None, 5)
        if not fields:
            continue
        tag, *values = fields
        if tag == b"v":
            if len(values) != 3 or len(coords) >= 3*500000:
                raise ValueError("Expected XYZ coordinates and at most 500000 vertices")
            point = tuple(map(float,values))
            if not all(math.isfinite(x) and abs(x)<=1e15 for x in point):
                raise ValueError("Invalid or excessive OBJ coordinates")
            coords.extend(point)
        elif tag == b"f":
            if len(values) not in (3,4):
                raise ValueError("Expected triangles or convex quads")
            if len(indices)//3 + len(values)-2 > limit:
                raise ValueError(f"Expected at most {limit} triangles")
            n = len(coords)//3
            ids = [int(x.split(b"/",1)[0]) for x in values]
            face = [i-1 if i>0 else n+i for i in ids]
            if min(face)<0 or max(face)>=n:
                raise ValueError("Invalid OBJ vertex index")
            indices.extend(face[:3])
            if len(face)==4:
                indices.extend((face[0],face[2],face[3]))
    if not indices:
        raise ValueError("Empty OBJ")
    return (np.frombuffer(coords,dtype=np.float64).reshape(-1,3),
            np.frombuffer(indices,dtype=np.int64).reshape(-1,3))


class Inspection(BaseModel):
    filename: str
    dimensions_xyz: list[float]
    bounds_min: list[float]
    bounds_max: list[float]
    vertices: int
    unused_vertices: int
    triangles: int
    surface_area: float
    volume: float | None
    boundary_edges: int
    nonmanifold_edges: int
    winding_conflicts: int
    degenerate_triangles: int
    solid_check_passed: bool
    deviation_xyz: list[float] | None
    dimensions_match: bool | None
    issues: list[str]


def analysis_mesh(filename):
    """Read up to 500k triangles. Preserve OBJ indices and weld exact STL positions."""
    return read_model(filename, analysis=True)


def edge_counts(triangles, vertex_count):
    # Pack direction into bit zero so a single in-place sort groups edges.
    # All callers use signed int64 indices within the mesh vertex budget.
    keys = np.empty((3,len(triangles)), dtype=np.int64)
    for i in range(3):
        a, b = triangles[:,i], triangles[:,(i+1)%3]
        keys[i] = 2*(np.minimum(a,b)*vertex_count + np.maximum(a,b)) + (a<b)
    keys = keys.ravel()
    keys.sort()
    direction = (keys & 1).astype(np.uint8)
    keys >>= 1
    starts = np.r_[0, np.flatnonzero(keys[1:] != keys[:-1])+1]
    counts = np.diff(np.r_[starts, len(keys)])
    pairs = starts[counts == 2]
    return (int(np.count_nonzero(counts == 1)),
            int(np.count_nonzero(counts > 2)),
            int(np.count_nonzero(direction[pairs] == direction[pairs+1])))


@server.tool()
def sculta_inspect(filename: str, expected_xyz: tuple[float, float, float] | None = None,
                   tolerance: Annotated[float, Field(ge=0, allow_inf_nan=False)] = 1e-6) -> Inspection:
    """Read an OBJ or binary STL basename in the output directory without changing it.
    Measure the mesh and check edge incidence, orientation and optional XYZ extents.
    Tolerance is absolute in model units. Null volume means the solid check failed.
    """
    return inspect_mesh(filename, *analysis_mesh(filename), expected_xyz, tolerance)


def inspect_mesh(filename, points, tri, expected_xyz, tolerance):
    if expected_xyz is not None and not all(math.isfinite(x) and x >= 0 for x in expected_xyz):
        raise ValueError("Expected dimensions must be finite and nonnegative")
    used = np.unique(tri)
    lo, hi = points[used].min(axis=0), points[used].max(axis=0)
    size = hi - lo
    delta = None if expected_xyz is None else size - expected_xyz
    boundary, nonmanifold, winding = edge_counts(tri, len(points))
    area = 0.0
    degenerate = 0
    for start in range(0, len(tri), 32768):
        chunk = tri[start:start+32768]
        a, b, c = (points[chunk[:, i]] for i in range(3))
        lengths = np.linalg.norm(np.cross(b-a, c-a), axis=1)
        degenerate += int(np.count_nonzero(lengths == 0))
        area += float(lengths.sum()) / 2
    issues = [name for name, count in (
        ("boundary_edges", boundary), ("nonmanifold_edges", nonmanifold),
        ("winding_conflicts", winding), ("degenerate_triangles", degenerate)) if count]
    volume = None
    if not issues:
        solid = md.Manifold(md.Mesh64(points, tri.astype(np.uint64)))
        try:
            check_solid(solid)
        except ValueError:
            issues.append("invalid_solid_or_nonpositive_volume")
        else:
            volume = solid.volume()
    return Inspection(
        filename=filename, dimensions_xyz=size.tolist(), bounds_min=lo.tolist(),
        bounds_max=hi.tolist(), vertices=len(points), unused_vertices=len(points)-len(used),
        triangles=len(tri), surface_area=area, volume=volume, boundary_edges=boundary,
        nonmanifold_edges=nonmanifold, winding_conflicts=winding,
        degenerate_triangles=degenerate, solid_check_passed=volume is not None,
        deviation_xyz=None if delta is None else delta.tolist(),
        dimensions_match=None if delta is None else bool(np.all(np.abs(delta) <= tolerance)),
        issues=issues)


CUTTERS = {"hole": 2, "counterbore": 4, "countersink": 4, "slot": 3}


def cutter(step, primitive):
    d = step.dimensions
    if step.op != "difference" or len(d) != CUTTERS[step.shape] or min(d) <= 1e-9:
        raise ValueError("Machining requires difference and positive dimensions")
    # Local origin lies on the entry surface. Cut in the -Z direction.
    def cylinder(radius, depth):
        return primitive("cylinder", (radius, depth), step.segments).translate((0,0,-depth/2))

    if step.shape == "slot":
        length, width, depth = d
        if length <= width or step.segments % 4:
            raise ValueError("Slot length must exceed width and segments must be divisible by four")
        end = cylinder(width/2, depth)
        dx = (length-width)/2
        return md.Manifold.batch_hull([end.translate((x,0,0)) for x in (-dx,dx)])
    radius, depth = d[:2]
    shaft = cylinder(radius, depth)
    if step.shape == "hole":
        return shaft
    outer, recess = d[2:]
    if outer <= radius or recess >= depth:
        raise ValueError("Recess must be wider and shallower than the hole")
    if step.shape == "counterbore":
        return shaft + cylinder(outer, recess)
    cone = primitive("cone", (radius,outer,recess), step.segments)
    return shaft + cone.translate((0,0,-recess/2))


def lettering(text, height):
    from matplotlib import font_manager as fm
    from matplotlib.path import Path as Outline
    from matplotlib.textpath import TextToPath

    if not text or not text.strip() or not text.isprintable():
        raise ValueError("Supply a printable single line")
    for family in ("DejaVu Sans", "Noto Sans CJK SC", "Noto Sans CJK JP",
                   "Microsoft YaHei", "PingFang SC", "SimHei"):
        try:
            path = fm.findfont(fm.FontProperties(family=[family]), fallback_to_default=False)
        except ValueError:
            continue
        font = fm.get_font(path)
        if all(font.get_char_index(ord(c)) for c in text):
            break
    else:
        raise ValueError("Missing glyphs. Install Noto Sans CJK and refresh the font cache")
    vertices, codes = TextToPath().get_text_path(fm.FontProperties(fname=path), text, ismath=False)
    contours = Outline(np.asarray(vertices)*4, codes).to_polygons()
    if not contours:
        raise ValueError("No glyph outlines")
    points = np.vstack(contours)
    center = (points.min(axis=0)+points.max(axis=0))/2
    factor = height / np.ptp(points[:,1])
    return md.CrossSection.non_zero([(ring-center)*factor for ring in contours])


def carving(step):
    if step.op not in ("difference","union"):
        raise ValueError("Choose difference for engraving or union for embossing")
    d = step.dimensions
    if step.shape == "text" and len(d)==2 and not step.contours and min(d)>1e-9:
        section = lettering(step.text,d[0])
    elif step.shape == "outline" and len(d)==1 and step.contours and not step.text and d[0]>1e-9:
        if sum(map(len,step.contours)) > 4096:
            raise ValueError("Limit outlines to 4096 points")
        section = md.CrossSection.even_odd([np.asarray(r) for r in step.contours])
    else:
        raise ValueError("Use text [height,depth] or outline [depth] with closed XY contours")
    if section.is_empty() or section.num_vert()>50000:
        raise ValueError("Empty or overly detailed engraving")
    depth = d[-1]
    if step.wrap_radius is not None:
        return wrap(section,step,depth)
    return section.extrude(depth).translate((0,0,-depth if step.op=="difference" else 0))


def stroke(step, primitive):
    if step.op not in ("difference","union") or len(step.dimensions)!=1 or len(step.path)<2:
        raise ValueError("Stroke requires [radius], a 3D path and difference or union")
    radius = step.dimensions[0]
    if radius <= 1e-9 or step.segments % 4:
        raise ValueError("Use positive radius and segments divisible by four")
    if len(step.path)*step.segments**2*step.copies > 500000:
        raise ValueError("Reduce stroke segments, copies or path length")
    ball = primitive("sphere",(radius,),step.segments)
    balls = [ball.translate(p) for p in step.path]
    spans = []
    for i in range(1,len(balls)):
        if step.path[i] == step.path[i-1]:
            raise ValueError("Repeated consecutive stroke points")
        spans.append(md.Manifold.batch_hull(balls[i-1:i+1]))
    return md.Manifold.batch_boolean(spans,md.OpType.Add)


def stock(step):
    """Hull of eight rounded or clipped corners, centered like the CLI box."""
    if len(step.dimensions) != 4:
        raise ValueError("Supply [width,depth,height,edge]")
    x, y, z, edge = step.dimensions
    if not 1e-9 < edge < min(x,y,z)/2:
        raise ValueError("Edge must be positive and below half the smallest dimension")
    half = np.array([x,y,z])/2
    signs = np.array(list(product((-1,1), repeat=3)))
    if step.shape == "chamfer_box":
        points = signs[:,None,:] * (half - np.eye(3)*edge)
        return md.Manifold.hull_points(points.reshape(-1,3))
    if step.segments % 4:
        raise ValueError("Use a multiple of four segments for rounded corners")
    ball = md.Manifold.sphere(edge, step.segments)
    return md.Manifold.batch_hull([ball.translate(v) for v in signs*(half-edge)])


def wrap(section, step, depth):
    # Local X is arc length, Y becomes axial Z, positive normal points to -Y.
    radius = step.wrap_radius
    left, _, right, _ = section.bounds()
    if max(abs(left),abs(right)) >= math.pi*radius or depth >= radius:
        raise ValueError("Keep the design inside the seam and the depth below radius")
    # Extend into the stock to bridge chord gaps on a faceted cylinder.
    overlap = radius*(1-math.cos(math.pi/step.segments))*2
    low = -depth if step.op == "difference" else -overlap
    high = overlap if step.op == "difference" else depth
    if step.op == "difference" and depth <= overlap/2:
        raise ValueError("Cut too shallow for the cylinder facets. Increase segments")
    blank = section.extrude(high-low).translate((0,0,low))
    n = max(2, math.ceil((right-left)*step.segments/(math.tau*radius)))
    if blank.num_tri()*n*n > 400000:
        raise ValueError("Reduce wrap segments, lettering length or outline detail")
    def bend(points):
        angle = points[:,0]/radius
        r = radius + points[:,2]
        return np.column_stack((r*np.sin(angle), -r*np.cos(angle), points[:,1]))
    return blank.refine(n).warp_batch(bend)


def heightmap(step):
    """Sample a grayscale raster and close the surface with a flat back."""
    from PIL import Image
    name = step.filename
    if not name or Path(name).name != name or Path(name).suffix.lower() not in (".jpg",".jpeg",".png"):
        raise ValueError("Supply a PNG or JPEG basename")
    path = OUTPUT/name
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 16*1024**2:
        raise ValueError("Expected a local image up to 16 MiB")
    if len(step.dimensions)!=4 or min(step.dimensions)<=1e-9:
        raise ValueError("Supply positive [width,height,backing,relief]")
    width, height, backing, relief = step.dimensions
    with Image.open(path,formats=["JPEG","PNG"]) as img:
        if img.width*img.height > 16000000 or min(img.size)<2:
            raise ValueError("Use 2x2 to 16 megapixel images")
        img.thumbnail((step.segments,step.segments))
        if min(img.size)<2:
            raise ValueError("Increase segments or reduce image aspect ratio")
        rgba = img.convert("RGBA")
        gray = np.asarray(rgba.convert("L"),dtype=float)*np.asarray(rgba.getchannel("A"))/65025
    rows, cols = gray.shape
    x,y = np.meshgrid(np.linspace(-width/2,width/2,cols),np.linspace(-height/2,height/2,rows))
    top = np.column_stack((x.ravel(), y.ravel(), backing+relief*gray[::-1].ravel()))
    bottom = top.copy()
    bottom[:,2] = 0
    count = rows*cols
    grid = np.arange(count).reshape(rows,cols)
    a = grid[:-1,:-1].ravel()
    faces = np.vstack((np.column_stack((a,a+1,a+cols+1)),np.column_stack((a,a+cols+1,a+cols))))
    ring = np.concatenate((grid[0,:-1],grid[:-1,-1],grid[-1,:0:-1],grid[:0:-1,0]))
    nxt = np.roll(ring,-1)
    triangles = np.vstack((faces,faces[:,::-1]+count,
                           np.column_stack((ring+count,nxt+count,nxt)),
                           np.column_stack((ring+count,nxt,ring))))
    return md.Manifold(md.Mesh64(np.vstack((top,bottom)), triangles.astype(np.uint64)))


def operand(step, primitive):
    if step.wrap_radius is not None and step.shape not in ("text","outline"):
        raise ValueError("Only text and outlines can wrap")
    if step.path and step.shape != "stroke":
        raise ValueError("Only strokes take a path")
    if step.shape not in ("model","heightmap") and step.filename is not None:
        raise ValueError("Only models and heightmaps take filenames")
    if step.shape not in ("text","outline") and (step.text is not None or step.contours):
        raise ValueError("Unexpected engraving data")
    if step.shape in ("round_box","chamfer_box"):
        solid = stock(step)
    elif step.shape == "heightmap":
        solid = heightmap(step)
        check_solid(solid)
    elif step.shape == "stroke":
        solid = stroke(step,primitive)
    elif step.shape in CUTTERS:
        solid = cutter(step,primitive)
    elif step.shape in ("text","outline"):
        solid = carving(step)
    elif step.shape == "model":
        if step.dimensions:
            raise ValueError("Use scale to resize imported models")
        solid = from_mesh(*read_model(step.filename))
    else:
        solid = primitive(step.shape,tuple(step.dimensions),step.segments)
    return solid.scale(step.scale).rotate(step.rotate_deg).translate(step.translate)


def make_primitive(shape, dimensions, segments):
    counts = {"box":3, "cylinder":2, "cone":3, "pipe":3, "sphere":1, "torus":2}
    if len(dimensions) != counts[shape]:
        raise ValueError("Incorrect dimensions")
    args = list(dimensions)
    if shape != "box":
        args.append(segments)
    if shape in ("torus","sphere"):
        args.append(max(4,segments//2))
    vertices, faces, _ = geometry(shape,*args)
    return from_mesh(*arrays(vertices,faces,limit=500000))


def from_mesh(points, triangles):
    solid = md.Manifold(md.Mesh64(points,np.asarray(triangles,dtype=np.uint64)))
    check_solid(solid)
    return solid


def check_solid(solid):
    if solid.status() != md.Error.NoError or solid.is_empty():
        raise ValueError("Expected a closed oriented solid and a nonempty result")
    if solid.num_tri()>500000 or not math.isfinite(solid.volume()) or solid.volume()<=0:
        raise ValueError("Check winding, volume or triangle budget")


@server.tool()
def sculta_compose(steps: Annotated[list[Part], Field(min_length=1,max_length=64)],
                   format: Format = "obj") -> PartResult:
    """Start with one base, then union/difference/intersection in order.
    Dimensions: box [x,y,z], cylinder [r,h], pipe [outer,inner,h], cone [r0,r1,h],
    sphere [r], torus [major,minor]. Primitives centered at origin. For model,
    use filename (OBJ/binary STL basename in output directory), no dimensions.
    Scale, rotate XYZ degrees, translate, then distribute copies around world Z.
    Use pitch [dx,dy,dz] for linear copies instead. Place local origin on the surface.
    Difference cuts down -Z: hole [r,depth], counterbore or countersink [r,depth,
    outer_r,recess_depth], slot [overall_length,width,depth] along X.
    For engraving use shape text [height,depth] plus text (centered), or outline
    [depth] plus contours (XY rings, even-odd). Union raises these along +Z.
    Stroke [radius] sweeps a ball along a 3D center path of XYZ triples for grooves or beads.
    round_box or chamfer_box [width,depth,height,edge] treats all edges.
    heightmap [width,height,backing,relief] uses a PNG/JPEG filename and starts at Z=0.
    For text/outline set wrap_radius to wrap around Z at the -Y side, matching cylinder segments.
    Saves a new file. Use cutters longer than stock for through holes.
    """
    if steps[0].op != "base" or steps[0].copies != 1 or sum(s.copies for s in steps)>128:
        raise ValueError("Start with a single base and use at most 128 instances")
    if any(s.pitch is not None and (s.copies < 2 or not any(s.pitch)) for s in steps):
        raise ValueError("Linear arrays need multiple copies and nonzero pitch")
    primitive = lru_cache(maxsize=8)(make_primitive)
    result = operand(steps[0],primitive)
    check_solid(result)
    for step in steps[1:]:
        if step.op == "base":
            raise ValueError("Only the first step can be base")
        part = operand(step,primitive)
        if part.num_tri()*step.copies > 1000000:
            raise ValueError("Reduce segments or copies")
        tool = part
        if step.copies > 1:
            tools = [part.translate(tuple(i*x for x in step.pitch)) if step.pitch
                     else part.rotate((0,0,360*i/step.copies)) for i in range(step.copies)]
            tool = md.Manifold.batch_boolean(tools,md.OpType.Add)
        feature = step.shape in CUTTERS or step.shape in ("text","outline","stroke")
        if feature:
            check_solid(tool)
            before = result.volume()
            if step.op == "union":
                separate_area = result.surface_area() + tool.surface_area()
        if step.op == "union":
            result = result + tool
        elif step.op == "difference":
            result = result - tool
        else:
            result = result ^ tool
        check_solid(result)
        if feature and step.op == "union" and result.surface_area() >= separate_area*(1-1e-12):
            raise ValueError("Relief must touch the workpiece over a surface")
        if feature and result.volume() == before:
            raise ValueError("Feature had no effect. Check the surface position and direction")
    mesh = result.to_mesh64()
    vertices = mesh.vert_properties[:,:3].tolist()
    faces = mesh.tri_verts.tolist()
    if format == "obj":
        data = ("".join(f"v {x} {y} {z}\n" for x,y,z in vertices)
                + "".join(f"f {a+1} {b+1} {c+1}\n" for a,b,c in faces)).encode()
    else:
        data = binary_stl(vertices,faces,len(faces))
    saved = save("assembly",format,vertices,faces,data)
    return PartResult(**saved.model_dump(), volume=result.volume())


class Binding(BaseModel, extra="forbid"):
    step: Annotated[int, Field(ge=0,lt=64)]
    field: Literal["dimensions","translate","rotate_deg","scale","pitch","wrap_radius"]
    index: Annotated[int, Field(ge=0,le=3)] = 0
    parameter: Annotated[str, Field(min_length=1,max_length=64)]
    factor: Z = 1
    offset: Z = 0


class Recipe(BaseModel, extra="forbid"):
    steps: Annotated[list[Part], Field(min_length=1,max_length=64)]
    bindings: Annotated[list[Binding], Field(min_length=1,max_length=256)]
    values: dict[str,Z]


class Rebuilt(PartResult):
    recipe: str
    values: dict[str,Z]


@server.tool()
def sculta_parametric(design: Recipe | str, changes: dict[str,Z] | None = None,
                      format: Format = "obj") -> Rebuilt:
    """Build a design {steps,bindings,values} or rebuild from its returned recipe basename.
    Each zero-based binding writes factor*parameter+offset to an existing field component.
    Pass changes by parameter name. Saves a fresh recipe and mesh, preserving originals.
    """
    if isinstance(design,str):
        if Path(design).name != design or not design.startswith("design-") or not design.endswith(".json"):
            raise ValueError("Use a saved design basename")
        path = OUTPUT/design
        if path.is_symlink() or not path.is_file() or path.stat().st_size > 2000000:
            raise ValueError("Invalid saved design")
        design = Recipe.model_validate_json(path.read_bytes())
    params = {b.parameter for b in design.bindings}
    if set(design.values)!=params or set(changes or {})-params:
        raise ValueError("Values must match bindings and changes must use known parameters")
    design = design.model_copy(update={"values":{**design.values,**(changes or {})}})
    rows = [s.model_dump(mode="json") for s in design.steps]
    targets = set()
    for b in design.bindings:
        target = (b.step,b.field,b.index)
        if target in targets or b.step>=len(rows):
            raise ValueError("Duplicate target or missing step")
        targets.add(target)
        value = design.values[b.parameter]*b.factor+b.offset
        row = rows[b.step]
        if b.field=="wrap_radius" and b.index==0:
            row[b.field] = value
        elif isinstance(row[b.field],list) and b.index<len(row[b.field]):
            row[b.field][b.index] = value
        else:
            raise ValueError("Missing field or invalid component index")
    payload = design.model_dump_json().encode()
    if len(payload)>2000000:
        raise ValueError("Design exceeds 2 MB")
    model = sculta_compose([Part.model_validate(row) for row in rows], format)
    try:
        recipe = write_output("design","json",payload)
    except Exception:
        Path(model.path).unlink(missing_ok=True)
        raise
    return Rebuilt(**model.model_dump(),recipe=Path(recipe).name,values=design.values)


class SectionResult(BaseModel):
    path: str
    format: Literal["svg", "dxf"]
    axis: str
    offset: float
    plane_axes: str
    dimensions_uv: list[float]
    contours: int
    area: float
    perimeter: float


@server.tool()
def sculta_section(filename: str, axis: Literal["x", "y", "z"] = "z",
                   offset: Annotated[float, Field(allow_inf_nan=False)] = 0,
                   format: Literal["svg", "dxf"] = "svg") -> SectionResult:
    """Slice a closed OBJ or binary STL at an absolute axis coordinate in model units.
    Use an output-directory basename. Returns net area and perimeter including holes.
    X, Y, Z slices use YZ, ZX, XY coordinates respectively. Choose an interior plane.
    """
    points, faces = analysis_mesh(filename)
    order = {"x": (1, 2, 0), "y": (2, 0, 1), "z": (0, 1, 2)}[axis]
    # Cyclic permutations preserve winding and align the desired normal with +Z.
    solid = validate_mesh(points[:, order], faces)
    bounds = solid.bounding_box()
    if not bounds[2] < offset < bounds[5]:
        raise ValueError(f"Choose an offset strictly between {bounds[2]} and {bounds[5]}")
    section = solid.slice(offset)
    area = section.area()
    loops = [np.asarray(loop, dtype=np.float64) for loop in section.to_polygons()]
    if not loops or not math.isfinite(area) or area <= 0:
        raise ValueError("Plane misses the solid. Choose a different offset.")
    dims, perimeter, data = section_bytes(loops, format)
    path = write_output("section-"+axis, format, data)
    return SectionResult(path=path, format=format, axis=axis, offset=offset,
                         plane_axes="".join("xyz"[i] for i in order[:2]),
                         dimensions_uv=dims, contours=len(loops), area=area, perimeter=perimeter)


class ProcessResult(ModelResult):
    original_triangles: int
    added_patch_triangles: int
    volume: float
    relative_volume_change: float | None


def validate_mesh(points, triangles):
    if not len(triangles) or not np.isfinite(points).all():
        raise ValueError("Invalid output mesh")
    if any(edge_counts(triangles.astype(np.int64), len(points))):
        raise ValueError("Mesh must be closed and consistently oriented")
    a, b, c = points[triangles].transpose(1, 0, 2)
    if not np.all(np.any(np.cross(b-a, c-a) != 0, axis=1)):
        raise ValueError("Degenerate triangles detected")
    solid = md.Manifold(md.Mesh64(np.ascontiguousarray(points, dtype=np.float64),
                                  np.ascontiguousarray(triangles, dtype=np.uint64)))
    check_solid(solid)
    return solid


def save_processed(name, fmt, p, f, original_count, patches=0, source=None, limit=None):
    if fmt == "stl":
        # Validate the coordinates actually represented by binary STL.
        p = stl_points(p)
    solid = validate_mesh(p, f)
    change = None
    if source is not None:
        if sorted(x.genus() for x in source.decompose()) != sorted(x.genus() for x in solid.decompose()):
            raise ValueError("Reduction changed shell topology. Increase target_triangles.")
        change = abs(solid.volume()/source.volume()-1)
        if change > limit:
            raise ValueError(f"Volume change {change:.3%} exceeds {limit:.3%}. Increase target_triangles.")
    v, faces = p.tolist(), f.tolist()
    if fmt == "obj":
        data = ("".join(f"v {x} {y} {z}\n" for x,y,z in v)
                + "".join(f"f {a+1} {b+1} {c+1}\n" for a,b,c in faces)).encode()
    else:
        data = binary_stl(v, faces, len(faces), checked=True)
    if fmt == "obj" and len(data) > 16*1024**2:
        raise ValueError("Output exceeds the inspection limit. Choose STL or reduce triangle count.")
    result = save(name, fmt, v, faces, data)
    return ProcessResult(**result.model_dump(), original_triangles=original_count,
                         added_patch_triangles=patches, volume=solid.volume(),
                         relative_volume_change=change)


@server.tool()
def sculta_repair(filename: str, fill_small_holes: bool = False, format: Format = "obj") -> ProcessResult:
    """Repair a single shell in the output folder. Weld exact positions, remove duplicate
    and zero-area triangles, fix winding. Opt in to closing triangular and quad openings.
    Save a new file only if the solid check passes. Up to 100000 input triangles."""
    p, f = read_model(filename, limit=100000)
    points, faces, patches = repair_mesh(p, f, fill_small_holes)
    return save_processed("repaired", format, points, faces, len(f), patches)


@server.tool()
def sculta_simplify(filename: str, target_triangles: Annotated[int, Field(ge=4, le=499999)],
                    max_volume_change: Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)] = 0.02,
                    format: Format = "obj") -> ProcessResult:
    """Reduce a closed mesh with quadric error metrics. Target is approximate.
    Reject changed shell genera or excessive absolute relative volume change (default 2%).
    Use a basename in the output directory. Saves a new file."""
    p, f = analysis_mesh(filename)
    source = validate_mesh(p, f)
    points, faces = simplify_mesh(p, f, target_triangles)
    return save_processed("lod", format, points, faces, len(f), source=source, limit=max_volume_change)


@server.tool()
def sculta_render(filename: str, view_size: Annotated[int, Field(ge=128, le=768)] = 384,
                  inspect: bool = False, expected_xyz: tuple[float, float, float] | None = None,
                  tolerance: Annotated[float, Field(ge=0, allow_inf_nan=False)] = 1e-6) -> CallToolResult:
    """Render a local mesh basename in front, right, top and isometric views.
    Return the PNG directly for visual inspection and save a local copy. Up to 500000 triangles.
    Set inspect=true or supply expected_xyz to include measurements and topology checks."""
    p, f = analysis_mesh(filename)
    report = None
    if inspect or expected_xyz is not None:
        report = inspect_mesh(filename, p, f, expected_xyz, tolerance).model_dump()
    data = render_views(p, f, view_size)
    image_path = write_output("views","png",data)
    return CallToolResult(structuredContent=report, content=[
        TextContent(type="text", text=image_path),
        ImageContent(type="image", mimeType="image/png", data=base64.b64encode(data).decode("ascii")),
    ] + ([TextContent(type="text", text=json.dumps(report))] if report else []))


@server.tool()
def sculta_assemble(parts: Annotated[list[Instance], Field(min_length=2, max_length=16)],
                    explode_axis: Axis = "z",
                    explode_gap: Annotated[float, Field(gt=0, le=1e12, allow_inf_nan=False)] = 5,
                    contact_tolerance: Annotated[float, Field(ge=0, le=1e6, allow_inf_nan=False)] = 1e-6
                    ) -> CallToolResult:
    """Place named OBJ or binary STL solids from the output folder and check each pair.
    Rotate in degrees, center on an earlier mate_to or align outside its bounding face
    (+x, -x, +y, -y, +z, -z), then offset in world units. Without mate_to keep
    the rotated origin. Return a grouped OBJ, CSV bill of materials and exploded PNG.
    Contact includes gaps within tolerance. Positive intersection volume takes priority.
    Limit 100000 triangles including repeats. No moving joints or Boolean union.
    """
    placed = place(parts, lambda name: validate_mesh(*analysis_mesh(name)))
    pairs = check_pairs(placed, contact_tolerance)
    shifts = layout(placed, explode_axis, explode_gap)
    obj, points, triangles = export_geometry(placed, shifts)
    png = render_views(points, triangles, 320)
    payload = {
        "instances": [dict(name=name, filename=value["item"].filename,
                           rotate_deg=value["item"].rotate_deg, translation=value["translation"],
                           bounds=value["bounds"].tolist(), exploded_shift=shifts[name].tolist())
                      for name, value in placed.items()],
        "pairs": pairs,
        "contact_tolerance": contact_tolerance,
        "interferences": sum(pair["status"] == "interference" for pair in pairs),
    }
    paths = {}
    try:
        for key, ext, data in [("assembly", "obj", obj), ("bom", "csv", bill(parts)),
                               ("exploded", "png", png)]:
            paths[key] = write_output(key, ext, data)
    except Exception:
        for path in paths.values():
            Path(path).unlink(missing_ok=True)
        raise
    payload.update(paths)
    return CallToolResult(structuredContent=payload, content=[
        TextContent(type="text", text=json.dumps(payload)),
        ImageContent(type="image", mimeType="image/png", data=base64.b64encode(png).decode("ascii")),
    ])


def export_component(name, fmt, solid, **metadata):
    check_solid(solid)
    mesh = solid.to_mesh64()
    points = np.asarray(mesh.vert_properties[:, :3], dtype=np.float64)
    faces = np.asarray(mesh.tri_verts, dtype=np.int64)
    saved = save_processed(name, fmt, points, faces, len(faces))
    return {**saved.model_dump(include=set(ModelResult.model_fields) | {"volume"}), **metadata}


planetary_motion.register(server, write_output)
mechanical.register(server, make_primitive, export_component)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output-dir", type=Path, default=OUTPUT)
    OUTPUT = parser.parse_args().output_dir.resolve()
    server.run(transport="stdio")
