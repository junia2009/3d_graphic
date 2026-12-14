"""Draws the PWA icons procedurally (no external assets): a golden temple front under the summit of Olympus.

Usage: python3 tools/make_icons.py [outdir]   (default: site/icons)
Writes icon-192.png, icon-512.png, maskable-512.png, apple-touch-icon.png (180) and favicon-32.png.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SS = 4  # supersampling factor
GOLD_HI = np.array([240, 214, 152], np.float32)
GOLD_LO = np.array([150, 112, 52], np.float32)


def background(n):
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    # deep night sky warming toward a sunset glow behind the summit
    top = np.array([8, 9, 14], np.float32)
    mid = np.array([30, 24, 22], np.float32)
    glow = np.array([120, 74, 38], np.float32)
    t = np.clip(y * 1.15, 0, 1)[..., None]
    col = top * (1 - t) + mid * t
    d = np.sqrt(((x - 0.5) * 1.1) ** 2 + ((y - 0.52) * 1.6) ** 2)
    col += glow * np.exp(-d * d * 9)[..., None] * 0.75
    # a few stars
    rng = np.random.default_rng(7)
    for _ in range(26):
        sx, sy = rng.uniform(0.06, 0.94), rng.uniform(0.05, 0.36)
        r = rng.uniform(0.6, 1.4) * n / 512
        g = np.exp(-(((x - sx) * n) ** 2 + ((y - sy) * n) ** 2) / (2 * r * r))
        col += g[..., None] * rng.uniform(90, 200)
    return np.clip(col, 0, 255)


def gold_fill(mask, n):
    """Vertical gold gradient through a mask (float 0..1)."""
    y = (np.mgrid[0:n, 0:n][0].astype(np.float32) / n)[..., None]
    g = GOLD_HI * (1 - y) + GOLD_LO * y
    return g, mask[..., None]


def draw(n, safe):
    """safe: fraction of the canvas the artwork may use (maskable icons need ~0.8)."""
    N = n * SS
    bg = background(N)
    s = safe * N           # artwork box size
    ox = (N - s) / 2
    oy = (N - s) / 2

    def P(px, py):
        return (ox + px * s, oy + py * s)

    # mountain silhouette (two layers)
    m = Image.new('L', (N, N), 0)
    d = ImageDraw.Draw(m)
    far = [P(-0.3, 0.80), P(0.08, 0.52), P(0.22, 0.44), P(0.36, 0.30), P(0.5, 0.14), P(0.6, 0.24),
           P(0.72, 0.32), P(0.86, 0.46), P(1.3, 0.80)]
    far = [(0, N), (0, far[0][1])] + far[1:-1] + [(N, far[-1][1]), (N, N)]
    d.polygon(far, fill=255)
    mf = np.asarray(m.filter(ImageFilter.GaussianBlur(SS * 0.6)), np.float32) / 255
    rock = np.array([44, 38, 40], np.float32)
    bg = bg * (1 - mf[..., None]) + rock * mf[..., None]
    # snow on the summit
    m = Image.new('L', (N, N), 0)
    d = ImageDraw.Draw(m)
    d.polygon([P(0.5, 0.14), P(0.6, 0.24), P(0.56, 0.255), P(0.52, 0.22), P(0.47, 0.25), P(0.43, 0.235), P(0.36, 0.30)], fill=255)
    ms = np.asarray(m.filter(ImageFilter.GaussianBlur(SS * 0.5)), np.float32) / 255
    bg = bg * (1 - 0.85 * ms[..., None]) + np.array([214, 206, 196], np.float32) * 0.85 * ms[..., None]
    # cloud sea band
    y = np.mgrid[0:N, 0:N][0].astype(np.float32)
    band = np.clip(1 - np.abs((y - (oy + 0.70 * s)) / (0.10 * s)), 0, 1) ** 1.5
    bg = bg * (1 - 0.55 * band[..., None]) + np.array([150, 120, 104], np.float32) * 0.55 * band[..., None]

    # temple front
    t = Image.new('L', (N, N), 0)
    d = ImageDraw.Draw(t)
    L, R = 0.24, 0.76
    # pediment (with an inner recess)
    d.polygon([P(L - 0.02, 0.50), P(0.5, 0.37), P(R + 0.02, 0.50)], fill=255)
    d.polygon([P(L + 0.05, 0.485), P(0.5, 0.405), P(R - 0.05, 0.485)], fill=0)
    # entablature
    d.rectangle([P(L - 0.02, 0.505), P(R + 0.02, 0.545)], fill=255)
    # columns
    ncol = 5
    cw = 0.046
    for i in range(ncol):
        cx = L + 0.02 + (R - L - 0.04) * i / (ncol - 1)
        d.rectangle([P(cx - cw / 2 - 0.008, 0.553), P(cx + cw / 2 + 0.008, 0.566)], fill=255)  # capital
        d.rectangle([P(cx - cw / 2, 0.566), P(cx + cw / 2, 0.735)], fill=255)
    # stepped base
    d.rectangle([P(L - 0.04, 0.742), P(R + 0.04, 0.762)], fill=255)
    d.rectangle([P(L - 0.07, 0.770), P(R + 0.07, 0.792)], fill=255)
    mt = np.asarray(t.filter(ImageFilter.GaussianBlur(SS * 0.35)), np.float32) / 255
    # soft golden glow behind the temple
    glow = np.asarray(t.filter(ImageFilter.GaussianBlur(s * 0.05)), np.float32) / 255
    bg = bg + np.array([200, 140, 60], np.float32) * glow[..., None] * 0.35
    g, a = gold_fill(mt, N)
    bg = bg * (1 - a) + g * a

    img = Image.fromarray(np.clip(bg, 0, 255).astype(np.uint8), 'RGB')
    return img.resize((n, n), Image.LANCZOS)


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else 'site/icons'
    os.makedirs(out, exist_ok=True)
    draw(192, 0.92).save(os.path.join(out, 'icon-192.png'), optimize=True)
    draw(512, 0.92).save(os.path.join(out, 'icon-512.png'), optimize=True)
    draw(512, 0.74).save(os.path.join(out, 'maskable-512.png'), optimize=True)
    draw(180, 0.86).save(os.path.join(out, 'apple-touch-icon.png'), optimize=True)
    draw(32, 1.0).save(os.path.join(out, 'favicon-32.png'), optimize=True)
    print('icons written to', out)


if __name__ == '__main__':
    main()
