# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
"""Generate AeroPilot Windows icon from the same orbit emblem as web/favicon.svg."""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 1024
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets"
OUT.mkdir(exist_ok=True)

img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
# Dark rounded app tile.
d.rounded_rectangle((16, 16, S - 16, S - 16), radius=220, fill=(7, 16, 30, 255), outline=(49, 96, 126, 255), width=10)
# Subtle top-left glow clipped to the tile.
glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
gd.ellipse((-250, -330, 760, 620), fill=(38, 130, 190, 70))
glow = glow.filter(ImageFilter.GaussianBlur(120))
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle((16, 16, S - 16, S - 16), radius=220, fill=255)
img.paste(Image.alpha_composite(img, glow), (0, 0), mask)

def gradient_x(left, right):
    g = Image.new("RGBA", (S, S))
    gd2 = ImageDraw.Draw(g)
    for x in range(S):
        t = x / (S - 1)
        gd2.line((x, 0, x, S), fill=tuple(round(left[i] + (right[i] - left[i]) * t) for i in range(3)) + (255,))
    return g

# Tilted orbit ring, gradient cyan -> violet.
ring = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(ring).ellipse((74, 365, 950, 675), outline=(255, 255, 255, 255), width=40)
ring = ring.rotate(24, resample=Image.Resampling.BICUBIC, center=(S / 2, S / 2))
grad = gradient_x((102, 224, 255), (155, 140, 255))
img.paste(grad, (0, 0), ring.getchannel("A"))

# Planet body with a soft radial shading.
yy, xx = np.mgrid[0:S, 0:S].astype(float)
planet_cx, planet_cy, radius = 512.0, 504.0, 206.0
dist = np.sqrt((xx - (planet_cx - 58)) ** 2 + (yy - (planet_cy - 62)) ** 2) / 430.0
t = np.clip(1.0 - dist, 0.0, 1.0) ** 0.85
arr = np.zeros((S, S, 4), dtype=np.uint8)
arr[..., 0] = (30 + 186 * t).astype(np.uint8)
arr[..., 1] = (112 + 137 * t).astype(np.uint8)
arr[..., 2] = (170 + 85 * t).astype(np.uint8)
arr[..., 3] = 255
planet = Image.fromarray(arr, "RGBA")
pm = Image.new("L", (S, S), 0)
ImageDraw.Draw(pm).ellipse((planet_cx - radius, planet_cy - radius, planet_cx + radius, planet_cy + radius), fill=255)
img.paste(planet, (0, 0), pm)
# A darker terminator crescent on the planet.
cres = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(cres).ellipse((planet_cx - radius, planet_cy - radius, planet_cx + radius, planet_cy + radius), fill=(8, 40, 85, 58))
cm = Image.new("L", (S, S), 0)
ImageDraw.Draw(cm).ellipse((planet_cx - radius - 95, planet_cy - radius - 40, planet_cx + radius - 120, planet_cy + radius - 60), fill=255)
from PIL import ImageChops
cm = ImageChops.subtract(pm, cm)
cres.putalpha(ImageChops.multiply(cres.getchannel("A"), cm))
img = Image.alpha_composite(img, cres)

# Warm beacon star + cold star, as in the favicon.
d = ImageDraw.Draw(img)
d.ellipse((818, 168, 892, 242), fill=(255, 207, 119, 255))
d.ellipse((224, 206, 268, 250), fill=(191, 233, 255, 220))

img = img.resize((256, 256), Image.Resampling.LANCZOS)
img.save(OUT / "aeropilot-256.png")
img.save(OUT / "aeropilot.ico", format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("wrote", OUT / "aeropilot.ico")
print("wrote", OUT / "aeropilot-256.png")
