"""Fixed-ring planetary kinematics and sampled tooth interference."""
# SPDX-License-Identifier: GPL-3.0-or-later
import math
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from typing import Annotated

import manifold3d as md
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from pydantic import Field

from mechanical import Dim, Teeth, gear_outline, planetary_layout


def rotate(points, degrees):
    a = math.radians(degrees)
    c, s = math.cos(a), math.sin(a)
    return points @ np.array([[c, s], [-s, c]])


def render(ring, sun, satellites, ratio, rpm, carrier, spin, t, collision):
    bg = "#091626"
    img = Image.new("RGB", (1920, 1080), bg)
    draw = ImageDraw.Draw(img)
    scale = 475 / (np.linalg.norm(ring, axis=1).max()+2.25)

    def polygon(points, color):
        xy = points * [scale, -scale] + [540, 540]
        draw.polygon(xy.ravel().tolist(), fill=color)

    def disk(x, y, r, color):
        draw.ellipse((x-r, y-r, x+r, y+r), fill=color)

    def gear(points, angle, color):
        polygon(points, color)
        x, y = points.mean(axis=0)*[scale, -scale]+[540, 540]
        radius = np.linalg.norm(points-points.mean(axis=0), axis=1).min()*scale
        disk(x, y, radius*.78, "#16314a")
        disk(x, y, radius*.32, color)
        disk(x, y, radius*.22, bg)
        dx, dy = rotate(np.array([radius*.57, 0]), angle)
        disk(x+dx, y-dy, radius*.09, color)

    disk(540, 540, 475, "#849ab5")
    polygon(ring, bg)
    gear(*sun, "#ffc36a")
    for planet in satellites:
        gear(*planet, "#52ddca")

    def label(y, value, size, color="#edf6ff"):
        try:
            font = ImageFont.truetype("DejaVuSans.ttf", size)
        except OSError:
            font = ImageFont.load_default(size=size)
        draw.text((1130, y), value, font=font, fill=color)

    label(114, "SCULTA    /    MOTION", 32, "#52ddca")
    label(195, "Planetary drive", 78)
    label(320, f"Fixed ring    /    {ratio:.3g} : 1", 42)
    draw.line((1130, 433, 1800, 433), "#34516e", 3)
    for i, (name, speed, color) in enumerate([
            ("Sun", rpm, "#ffc36a"), ("Carrier", carrier, "#edf6ff"),
            ("Planet", spin, "#52ddca")]):
        label(480+i*94, f"{name}    {speed:+.2f} rpm", 48, color)
    label(830, f"{t:05.2f} s", 48)
    if collision:
        label(920, "TOOTH OVERLAP", 34, "#ff8169")
    return img.resize((960, 540), Image.Resampling.LANCZOS).tobytes()


def encode(frames, fps):
    from imageio_ffmpeg import get_ffmpeg_exe
    with TemporaryDirectory() as tmp:
        path = Path(tmp)/"motion.mp4"
        cmd = [get_ffmpeg_exe(), "-loglevel", "error", "-f", "rawvideo",
               "-pix_fmt", "rgb24", "-s", "960x540", "-r", str(fps),
               "-i", "pipe:0", "-an", "-c:v", "libx264", "-threads", "2",
               "-pix_fmt", "yuv420p", "-crf", "17", "-movflags", "+faststart", str(path)]
        with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL) as proc:
            try:
                for frame in frames:
                    proc.stdin.write(frame)
                proc.stdin.close()
                if proc.wait(timeout=60):
                    raise RuntimeError("MP4 encoding failed")
            finally:
                if proc.poll() is None:
                    proc.kill()
        return path.read_bytes()


def register(server, write_output):
    @server.tool()
    def sculta_planetary_motion(
        module: Dim, width: Dim, sun_teeth: Teeth = 24, planet_teeth: Teeth = 18,
        planets: Annotated[int, Field(ge=2, le=6)] = 3,
        rpm: Annotated[float, Field(ge=-120, le=120)] = 10,
        seconds: Annotated[int, Field(ge=1, le=10)] = 4,
        fps: Annotated[int, Field(ge=12, le=30)] = 24,
        phase_error_deg: Annotated[float, Field(ge=-180, le=180)] = 0,
    ) -> dict[str, object]:
        """Animate a fixed-ring stage to MP4. Sample tooth overlap at each frame.
        Signed sun rpm. Optional angular assembly error applied to all planets.
        Frame indices start at zero. Samples can miss overlap between frames."""
        if not rpm:
            raise ValueError("Supply nonzero sun rpm")
        # Work in module units so the clipping tolerance scales with tooth size.
        nr, orbit = planetary_layout(sun_teeth, planet_teeth, planets, 1)
        ratio = 1 + nr/sun_teeth
        carrier = rpm/ratio
        spin = carrier - (rpm-carrier)*sun_teeth/planet_teeth
        ring = rotate(gear_outline(nr, 1, True), (1-planet_teeth)*180/nr)
        space = md.CrossSection([ring])
        driver = gear_outline(sun_teeth, 1)
        satellite = gear_outline(planet_teeth, 1)
        peaks = []

        def frames():
            for index in range(seconds*fps):
                t = index/fps
                angle = 6*rpm*t
                sun = rotate(driver, angle)
                center = md.CrossSection([sun])
                placed = []
                peak = 0.0
                for i in range(planets):
                    a = i*360/planets
                    phase = a+180+(180+sun_teeth*a)/planet_teeth + 6*spin*t + phase_error_deg
                    offset = rotate(np.array([orbit, 0]), a+6*carrier*t)
                    points = rotate(satellite, phase) + offset
                    placed.append((points, phase))
                    planet = md.CrossSection([points])
                    peak = max(peak, (planet ^ center).area(), (planet - space).area())
                peaks.append(peak)
                yield render(ring, (sun, angle), placed, ratio, rpm, carrier, spin, t, peak > 1e-6)

        data = encode(frames(), fps)
        return dict(path=write_output("planetary", "mp4", data), frames=len(peaks),
                    fps=fps, ring_teeth=nr, ratio=ratio, carrier_rpm=carrier, planet_rpm=spin,
                    peak_pair_volume=max(peaks)*module**2*width,
                    interference_frames=[i for i, value in enumerate(peaks) if value > 1e-6])
