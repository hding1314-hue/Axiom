"""Parametric mechanical reference geometry, in caller-selected units."""
# SPDX-License-Identifier: GPL-3.0-or-later
import math
from pathlib import Path
from typing import Annotated, Literal

import manifold3d as md
import numpy as np
from pydantic import Field

Dim = Annotated[float, Field(gt=0.0001, le=100000, allow_inf_nan=False)]
Bore = Annotated[float, Field(ge=0, le=100000, allow_inf_nan=False)]
Fmt = Literal["obj", "stl"]
Teeth = Annotated[int, Field(ge=18, le=120)]


def planetary_layout(sun_teeth, planet_teeth, planets, module):
    ring = sun_teeth+2*planet_teeth
    orbit = (sun_teeth+planet_teeth)*module/2
    if (ring+sun_teeth)%planets:
        raise ValueError("Sun plus ring tooth count must be divisible by planet count")
    if 2*orbit*math.sin(math.pi/planets) <= (planet_teeth+2)*module:
        raise ValueError("Planet tip circles overlap")
    if ring > 180 or sun_teeth+ring+planets*planet_teeth > 640:
        raise ValueError("Reduce tooth count or planet count for the assembly budget")
    return ring, orbit


def gear_outline(teeth, module, internal_space=False):
    """Sample both involute flanks. Root transitions are radial, without fillets."""
    pressure = math.radians(20)
    pitch = teeth*module/2
    base = pitch*math.cos(pressure)
    root = pitch - module*(0.9 if internal_space else 1.25)
    tip = pitch + module*(1.25 if internal_space else 1)
    half = (math.pi/2 + (0.065 if internal_space else -0.035))/teeth
    angles = np.linspace(math.acos(base/max(root, base)), math.acos(base/tip), 13)
    radii = base/np.cos(angles)
    widths = half + math.tan(pressure)-pressure - (np.tan(angles)-angles)
    if widths[-1] <= 0:
        raise ValueError("Invalid gear tip")
    if root < base:
        radii = np.r_[root, radii]
        widths = np.r_[widths[0], widths]
    step = math.tau/teeth
    theta = np.r_[-widths, 0, widths[::-1], step/2]
    radius = np.r_[radii, tip, radii[::-1], root]
    phase = theta[None,:] + step*np.arange(teeth)[:,None]
    return np.stack((radius*np.cos(phase), radius*np.sin(phase)), axis=-1).reshape(-1,2)


def helix(mean_diameter, wire, pitch, turns):
    """Sweep a radial/vertical circular section and cap both ends."""
    if mean_diameter <= wire or pitch <= wire:
        raise ValueError("Mean diameter and pitch must both exceed wire diameter")
    steps, sides = 64*turns, 16
    t = np.linspace(0, turns*math.tau, steps+1)[:,None]
    a = math.tau*np.arange(sides)/sides
    radius = (mean_diameter + wire*np.cos(a))/2
    z = (t/math.tau-turns/2)*pitch + wire*np.sin(a)/2
    points = np.stack((radius*np.cos(t), radius*np.sin(t), z), axis=-1).reshape(-1,3)
    faces = []
    for i in range(steps):
        for k in range(sides):
            u = i*sides+k
            v = i*sides+(k+1)%sides
            faces.extend(((u,u+sides,v+sides),(u,v+sides,v)))
    end = steps*sides
    for k in range(1,sides-1):
        faces.extend(((0,k,k+1),(end,end+k+1,end+k)))
    return md.Manifold(md.Mesh64(points,np.asarray(faces,dtype=np.uint64)))


def register(server, primitive, export):
    def cylinder(diameter, height, segments=96):
        return primitive("cylinder", (diameter/2, height), segments)

    def drill(blank, bore, height):
        return blank - cylinder(bore, 2*height) if bore else blank

    def profile(teeth, module, width, space=False):
        ring = gear_outline(teeth,module,space)
        return md.CrossSection.even_odd([ring]).extrude(width).translate((0,0,-width/2))

    def spur(teeth, module, width, bore):
        if bore >= (teeth-2.5)*module:
            raise ValueError("Bore reaches the tooth roots")
        return drill(profile(teeth,module,width),bore,width)

    @server.tool()
    def sculta_gear(teeth: Teeth, module: Dim, width: Dim, bore: Bore = 0,
                    format: Fmt = "obj") -> dict[str, object]:
        """20-degree involute spur gear. Bore is a diameter. Simplified roots and backlash."""
        return export("gear", format, spur(teeth,module,width,bore),
                      pitch_diameter=teeth*module, outside_diameter=(teeth+2)*module)

    @server.tool()
    def sculta_fastener(kind: Literal["bolt","nut","washer"], diameter: Dim,
                        length: Dim, outer: Dim, format: Fmt = "obj") -> dict[str, object]:
        """Unthreaded fit model. diameter = shank or through-hole diameter.
        outer = hex width across flats or washer OD. length = shank length or thickness.
        Bolt head height is 0.65 times shank diameter and underside sits at Z=0."""
        if outer <= diameter:
            raise ValueError("Outer dimension must exceed shaft or hole diameter")
        if kind == "washer":
            part = primitive("pipe",(outer/2,diameter/2,length),96)
        else:
            h = diameter*.65 if kind == "bolt" else length
            head = cylinder(outer/math.cos(math.pi/6), h, 6)
            if kind == "bolt":
                part = head.translate((0,0,h/2)) + cylinder(diameter,length).translate((0,0,-length/2))
            else:
                part = drill(head,diameter,h)
        return export(kind,format,part,threaded=False)

    @server.tool()
    def sculta_flange(outer: Dim, bore: Bore, thickness: Dim, bolt_circle: Dim,
                      hole_diameter: Dim, holes: Annotated[int, Field(ge=2, le=48)],
                      format: Fmt = "obj") -> dict[str, object]:
        """Circular flange. All transverse dimensions are diameters. First hole on +X."""
        if (bolt_circle + hole_diameter >= outer*math.cos(math.pi/96) or
                bolt_circle - hole_diameter <= bore or
                bolt_circle*math.sin(math.pi/holes) <= hole_diameter):
            raise ValueError("Holes must clear each other, the bore and the outer rim")
        part = drill(cylinder(outer,thickness),bore,thickness)
        cutter = cylinder(hole_diameter,2*thickness,48)
        centers = [(bolt_circle/2*math.cos(i*math.tau/holes),
                    bolt_circle/2*math.sin(i*math.tau/holes),0) for i in range(holes)]
        tools = [cutter.translate(p) for p in centers]
        return export("flange",format,part-md.Manifold.batch_boolean(tools,md.OpType.Add),
                      hole_centers=centers)

    @server.tool()
    def sculta_coupling(outer: Dim, length: Dim, bore_a: Dim, bore_b: Dim,
                        format: Fmt = "obj") -> dict[str, object]:
        """Rigid sleeve with coaxial bores meeting halfway. A faces -Z and B faces +Z."""
        if max(bore_a,bore_b) >= outer:
            raise ValueError("Bores must be smaller than the outer diameter")
        part = cylinder(outer,length)
        if bore_a == bore_b:
            part = drill(part,bore_a,length)
        else:
            part = part - cylinder(bore_a,length).translate((0,0,-length/2))
            part = part - cylinder(bore_b,length).translate((0,0,length/2))
        return export("coupling",format,part)

    @server.tool()
    def sculta_spring(mean_diameter: Dim, wire: Dim, pitch: Dim,
                      turns: Annotated[int, Field(ge=1, le=40)],
                      format: Fmt = "obj") -> dict[str, object]:
        """Open-coil helix with planar end caps. Pitch is axial advance per turn."""
        return export("spring",format,helix(mean_diameter,wire,pitch,turns),
                      axial_span=turns*pitch+wire)

    @server.tool()
    def sculta_bearing(outer: Dim, bore: Dim, width: Dim,
                       balls: Annotated[int, Field(ge=3, le=48)] = 8,
                       format: Fmt = "obj") -> dict[str, object]:
        """Schematic ball bearing with two straight rings and separate balls, no cage or raceway."""
        if outer <= bore:
            raise ValueError("Outer diameter must exceed bore")
        mid = (outer+bore)/4
        gap = (outer-bore)/4
        radius = min(gap*.46, width*.44, mid*math.sin(math.pi/balls)*.9)
        if mid*(1-math.cos(math.pi/96)) >= gap/2-radius:
            raise ValueError("Radial gap too narrow for faceted rings")
        parts = [primitive("pipe",(mid-gap/2,bore/2,width),96),
                 primitive("pipe",(outer/2,mid+gap/2,width),96)]
        ball = md.Manifold.sphere(radius,24)
        for i in range(balls):
            angle = i*math.tau/balls
            parts.append(ball.translate((mid*math.cos(angle),mid*math.sin(angle),0)))
        return export("bearing",format,md.Manifold.batch_boolean(parts,md.OpType.Add),
                      ball_count=balls,ball_diameter=radius*2)

    @server.tool()
    def sculta_planetary(module: Dim, width: Dim, sun_teeth: Teeth = 24,
                         planet_teeth: Teeth = 18,
                         planets: Annotated[int, Field(ge=2, le=6)] = 3,
                         sun_bore: Bore = 0, planet_bore: Bore = 0,
                         format: Fmt = "obj") -> dict[str, object]:
        """Static planetary layout with three reusable models and sculta_assemble inputs.
        No carrier or shafts. The nominal speed ratio assumes fixed ring and sun input."""
        ring, orbit = planetary_layout(sun_teeth, planet_teeth, planets, module)
        solids = {
            "sun": spur(sun_teeth,module,width,sun_bore),
            "planet": spur(planet_teeth,module,width,planet_bore),
            "ring": cylinder((ring+7)*module,width)-profile(ring,module,2*width,True),
        }
        models = {}
        try:
            for role, solid in solids.items():
                models[role] = export(role,format,solid)
        except Exception:
            for saved in models.values():
                Path(saved["path"]).unlink(missing_ok=True)
            raise
        def instance(name, role, angle=0, x=0, y=0):
            return dict(name=name,filename=Path(models[role]["path"]).name,
                        rotate_deg=[0,0,angle%360],offset=[x,y,0])
        # Align the first planet gap with the sun tooth on +X, then phase
        # the ring's internal spaces and the other planets at their mesh points.
        parts = [instance("sun","sun"),instance("ring","ring",(1-planet_teeth)*180/ring)]
        for i in range(planets):
            a = i*360/planets
            phase = a+180+(180+sun_teeth*a)/planet_teeth
            parts.append(instance(f"planet_{i+1}","planet",phase,
                                  orbit*math.cos(math.radians(a)),orbit*math.sin(math.radians(a))))
        return dict(models=models, parts=parts, ring_teeth=ring, orbit_radius=orbit,
                    nominal_ratio=1+ring/sun_teeth)
