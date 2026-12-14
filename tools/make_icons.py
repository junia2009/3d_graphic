"""App icons for the OLYMPUS PWA — finished from a still rendered by the film engine (no external assets).

1. The plate: the summit spires, the temple and the cloud sea, rendered with the film renderer:
     node tools/render.js --w 1536 --h 1536 --times 9 --tag icon \
       --cam 400,1600,470,-35,1585,-110,31 --out out/icon
   (kept as tools/icon/plate.jpg so CI does not need to re-render it)
2. This script grades it toward dusk, strikes the highest spire with a procedurally grown lightning bolt
   (midpoint displacement with branches, layered bloom), adds the glow of the sacred fire and a vignette,
   then writes every icon size.

Usage: python3 tools/make_icons.py [plate] [outdir]   (defaults: tools/icon/plate.jpg, site/icons)
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

RNG = np.random.default_rng(1847)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def blur(a, r):
    """Gaussian blur (sigma r pixels) over the image plane of an HxW or HxWxC float array."""
    return gaussian_filter(a, sigma=(r, r) + (0,) * (a.ndim - 2), mode='nearest')


def bolt_path(a, b, depth, disp, out, branches, level=0):
    """Midpoint displacement between a and b; occasionally forks a branch."""
    if depth == 0:
        out.append(b)
        return
    m = (a + b) / 2
    d = b - a
    n = np.array([-d[1], d[0]]) / (np.linalg.norm(d) + 1e-9)
    m = m + n * RNG.normal(0, disp)
    bolt_path(a, m, depth - 1, disp * 0.55, out, branches, level)
    if level < 2 and depth >= 3 and RNG.random() < (0.5 if level == 0 else 0.25):
        ang = RNG.choice([-1, 1]) * RNG.uniform(0.35, 0.8)
        c, s = np.cos(ang), np.sin(ang)
        dir_ = (b - m) * RNG.uniform(0.5, 0.9)
        end = m + np.array([c * dir_[0] - s * dir_[1], s * dir_[0] + c * dir_[1]])
        br = [m]
        bolt_path(m, end, depth - 1, disp * 0.5, br, branches, level + 1)
        branches.append((br, level + 1))
    bolt_path(m, b, depth - 1, disp * 0.55, out, branches, level)


def draw_lines(size, paths, ss=3):
    """Antialiased strokes: list of (points, width, intensity) -> float HxW."""
    W = size * ss
    im = Image.new('F', (W, W), 0.0)
    d = ImageDraw.Draw(im)
    for pts, w, k in paths:
        p = [(float(x) * ss, float(y) * ss) for x, y in pts]
        d.line(p, fill=float(k), width=max(1, int(round(w * ss))), joint='curve')
    return np.asarray(im.resize((size, size), Image.BOX), np.float32)


def finish(plate):
    img = np.asarray(plate.convert('RGB'), np.float32) / 255.0
    H, W, _ = img.shape
    y = (np.arange(H, dtype=np.float32) / H)[:, None, None]
    x = (np.arange(W, dtype=np.float32) / W)[None, :, None]

    # --- sky mask: smooth, bluish pixels above the cloud horizon (rock and cloud are warm/grey)
    r, g, b = img[..., 0], img[..., 1], img[..., 2]
    blueness = b - r
    sky = smooth(0.0, 0.06, blueness) * (1 - smooth(0.42, 0.5, y[..., 0]))
    sky = blur(sky, 1.2)[..., None]

    # --- dusk grade of the sky: deep indigo zenith to a warm band above the cloud sea
    zen = np.array([0.035, 0.06, 0.16], np.float32)
    mid = np.array([0.16, 0.24, 0.42], np.float32)
    hor = np.array([0.95, 0.66, 0.38], np.float32)
    t = np.clip(y / 0.47, 0, 1)
    grad = np.where(t < 0.62, zen + (mid - zen) * (t / 0.62), mid + (hor - mid) * smooth(0.62, 1.0, t))
    lum = img.mean(axis=2, keepdims=True)
    sky_col = grad * (0.85 + 0.3 * (lum - lum.mean()))          # keep the plate's grain
    img = img * (1 - sky) + sky_col * sky

    # --- rock & cloud: richer contrast, warm key from the left, cool shadows
    land = 1 - sky
    l = img.mean(axis=2, keepdims=True)
    warm = np.array([1.12, 0.93, 0.72], np.float32)
    cool = np.array([0.72, 0.80, 0.98], np.float32)
    tone = cool + (warm - cool) * smooth(0.25, 0.85, l)
    graded = np.clip((img - 0.5) * 1.18 + 0.5, 0, None) * tone
    graded *= (0.98 - 0.28 * x)                                  # light falls off away from the sun side
    graded *= 0.82 + 0.18 * smooth(0.55, 0.9, l)                 # dusk: keep only the sunlit faces bright
    graded *= 1 - 0.38 * smooth(0.72, 1.0, y)                    # foreground cliffs fall into shadow
    # aerial perspective: the far cloud sea and the spires near the horizon take the warm dusk light
    haze = (smooth(0.36, 0.45, y) * (1 - smooth(0.47, 0.78, y)))
    gl = graded.mean(axis=2, keepdims=True)
    graded = graded * (1 - 0.75 * haze) + (gl * np.array([1.18, 0.86, 0.6], np.float32) + 0.04) * 0.75 * haze
    img = img * (1 - land) + graded * land

    # --- the strike: from the top of the frame to the tip of the tallest spire
    tip = np.array([0.646 * W, 0.358 * H])
    start = np.array([0.40 * W, -0.02 * H])
    main = [start]
    branches = []
    bolt_path(start, tip, 7, 0.07 * W, main, branches)
    paths = [(main, 0.0055 * W, 1.0)] + [(br, (0.0022 if lv == 1 else 0.0014) * W, 0.55 if lv == 1 else 0.3) for br, lv in branches]
    core = draw_lines(W, paths)
    glow = (blur(core, 0.004 * W) * 1.4 + blur(core, 0.012 * W) * 1.6 + blur(core, 0.04 * W) * 2.2 + blur(core, 0.12 * W) * 2.5)
    flash = np.exp(-(((x[..., 0] - tip[0] / W) ** 2) / 0.05 + ((y[..., 0] - tip[1] / H) ** 2) / 0.03))
    bolt_tint = np.array([1.0, 0.86, 0.6], np.float32)
    glow_tint = np.array([1.0, 0.7, 0.36], np.float32)
    img = img + core[..., None] * np.array([1.0, 0.97, 0.9], np.float32) * 1.4 + glow[..., None] * glow_tint * 0.42
    img = img + (flash * 0.22)[..., None] * bolt_tint * (0.4 + 0.6 * sky)
    # impact light on the spire tip
    hit = np.exp(-(((x[..., 0] - tip[0] / W) ** 2) + ((y[..., 0] - tip[1] / H - 0.02) ** 2)) / 0.0012)
    img = img + (hit * 0.5)[..., None] * glow_tint

    # --- sacred fire and temple glow
    for (fx, fy, k, s) in [(0.527, 0.762, 0.55, 0.0009), (0.375, 0.715, 0.12, 0.004)]:
        gl = np.exp(-(((x[..., 0] - fx) ** 2) + ((y[..., 0] - fy) ** 2)) / s)
        img = img + (gl * k)[..., None] * np.array([1.0, 0.62, 0.25], np.float32)

    # --- bloom of the brightest parts, vignette, filmic shoulder
    bright = np.clip(img - 0.85, 0, None)
    img = img + blur(bright, 0.02 * W) * 0.6
    v = np.sqrt((x - 0.5) ** 2 + (y - 0.48) ** 2)
    img = img * (1 - 0.42 * smooth(0.3, 0.78, v))
    img = 1 - np.exp(-img * 1.25)                               # soft roll-off
    img = np.clip(img / (1 - np.exp(-1.25)), 0, 1) ** 1.04
    return Image.fromarray((img * 255 + 0.5).astype(np.uint8), 'RGB')


def main():
    root = os.path.dirname(os.path.abspath(__file__))
    plate = sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, 'icon', 'plate.jpg')
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(root, '..', 'site', 'icons')
    os.makedirs(out, exist_ok=True)
    src = Image.open(plate)
    art = finish(src.resize((1536, 1536), Image.LANCZOS) if src.size != (1536, 1536) else src)

    def crop(zoom, cx=0.53, cy=0.54):
        """zoom > 1 crops toward (cx, cy): by default the centre of the strike and the temple."""
        n = art.size[0]
        s = int(n / zoom)
        cx, cy = int(cx * n), int(cy * n)
        x0 = min(max(cx - s // 2, 0), n - s)
        y0 = min(max(cy - s // 2, 0), n - s)
        return art.crop((x0, y0, x0 + s, y0 + s))

    full = crop(1.12)                 # standard icon: the scene, slightly tightened
    full.resize((512, 512), Image.LANCZOS).save(os.path.join(out, 'icon-512.png'), optimize=True)
    full.resize((192, 192), Image.LANCZOS).save(os.path.join(out, 'icon-192.png'), optimize=True)
    full.resize((180, 180), Image.LANCZOS).save(os.path.join(out, 'apple-touch-icon.png'), optimize=True)
    crop(1.0).resize((512, 512), Image.LANCZOS).save(os.path.join(out, 'maskable-512.png'), optimize=True)  # wider: safe zone survives a circle mask
    crop(2.3, 0.6, 0.42).resize((32, 32), Image.LANCZOS).save(os.path.join(out, 'favicon-32.png'), optimize=True)
    print('icons written to', out)


if __name__ == '__main__':
    main()
