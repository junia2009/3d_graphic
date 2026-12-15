"""The vertical short's post-production: grade, Zeus' thunderbolt on the hook, the split screen of the question,
and all the type (Japanese captions with the gods' Greek names), kept inside the Shorts safe area
(clear of the top bar, the right-hand buttons and the title/description at the bottom).

usage: python3 tools/short_overlay.py out/short        (reads frames/, qtop/, qbot/; writes comp/c_NNNN.png)
       python3 tools/short_overlay.py out/short 0,72,300   (only these frames, for checks)
"""
import os
import sys
from functools import lru_cache
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H, FPS = 1080, 1920, 24
LAST = 750            # 31.25 s
SPLIT = 591           # first frame of the split screen
NOTO = '/usr/share/fonts/opentype/noto/'
F_SANS = NOTO + 'NotoSansCJK-Black.ttc'
F_SANS_B = NOTO + 'NotoSansCJK-Bold.ttc'
F_SERIF = NOTO + 'NotoSerifCJK-Black.ttc'
F_GREEK = '/usr/share/fonts/truetype/freefont/FreeSerifBold.ttf'
GOLD = ((255, 246, 214), (246, 205, 112), (176, 118, 40))
RED = ((255, 214, 170), (255, 112, 52), (168, 22, 12))


def font(path, size):
    return ImageFont.truetype(path, size, index=0) if path.endswith('.ttc') else ImageFont.truetype(path, size)


def ss(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def ease_out(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return 1 - (1 - t) ** 3


@lru_cache(maxsize=None)
def sprite(text, fpath, size, fill='white', stroke=0, stroke_col=(12, 8, 6), glow=None, glow_r=18, glow_a=0.9,
           shadow=0.75, track=0):
    """One line of type as an RGBA sprite (fill may be a 3-stop vertical gradient), with an outline,
    a soft drop shadow and an optional coloured glow. Cached: the same caption is drawn once."""
    f = font(fpath, size)
    pad = int(size * 0.6) + glow_r * 2
    chars = list(text)
    widths = [f.getlength(c) for c in chars]
    tw = int(sum(widths) + track * (len(chars) - 1)) + 2 * stroke
    asc, desc = f.getmetrics()
    th = asc + desc + 2 * stroke
    w, h = tw + 2 * pad, th + 2 * pad
    mask = Image.new('L', (w, h), 0); smask = Image.new('L', (w, h), 0)
    dm, ds = ImageDraw.Draw(mask), ImageDraw.Draw(smask)
    x = pad + stroke
    for c, cw in zip(chars, widths):
        dm.text((x, pad + stroke), c, font=f, fill=255)
        if stroke:
            ds.text((x, pad + stroke), c, font=f, fill=255, stroke_width=stroke, stroke_fill=255)
        x += cw + track
    out = np.zeros((h, w, 4), np.float32)

    def over(rgb, a):
        a = a[..., None]
        out[..., :3] = rgb * a + out[..., :3] * (1 - a)
        out[..., 3:] = a + out[..., 3:] * (1 - a)

    m = np.asarray(mask, np.float32) / 255
    sm = np.asarray(smask, np.float32) / 255 if stroke else m
    if shadow:
        sh = np.asarray(Image.fromarray((sm * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(size * 0.09)), np.float32) / 255
        sh = np.roll(sh, int(size * 0.05), axis=0)
        over(np.zeros(3, np.float32), sh * shadow)
    if glow:
        g = np.asarray(Image.fromarray((sm * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(glow_r)), np.float32) / 255
        over(np.array(glow, np.float32), np.clip(g * 1.6, 0, 1) * glow_a)
    if stroke:
        over(np.array(stroke_col, np.float32), sm)
    if isinstance(fill, tuple) and isinstance(fill[0], tuple):
        ys = np.arange(h, dtype=np.float32)[:, None]
        t = np.clip((ys - pad - stroke - asc * 0.25) / (asc * 0.95), 0, 1)
        c0, c1, c2 = [np.array(c, np.float32) for c in fill]
        col = np.where(t[..., None] < 0.5, c0 * (1 - 2 * t[..., None]) + c1 * 2 * t[..., None],
                       c1 * (2 - 2 * t[..., None]) + c2 * (2 * t[..., None] - 1))
        col = np.broadcast_to(col, (h, w, 3))
        a = m[..., None]
        out[..., :3] = col * a + out[..., :3] * (1 - a); out[..., 3:] = a + out[..., 3:] * (1 - a)
    else:
        over(np.array(Image.new('RGB', (1, 1), fill).getpixel((0, 0)), np.float32), m)
    return out


def put(img, spr, cx, cy, alpha=1.0, scale=1.0, dx=0):
    """Composite a sprite (premultiplied by alpha) centred at cx, cy; img is float RGB 0-255."""
    if alpha <= 0.003:
        return
    s = spr
    if abs(scale - 1) > 1e-3:
        h, w = s.shape[:2]
        rgb = Image.fromarray(np.clip(s[..., :3], 0, 255).astype(np.uint8)).resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.BICUBIC)
        a = Image.fromarray((np.clip(s[..., 3], 0, 1) * 255).astype(np.uint8)).resize(rgb.size, Image.BICUBIC)
        s = np.dstack([np.asarray(rgb, np.float32), np.asarray(a, np.float32) / 255])
    h, w = s.shape[:2]
    x0, y0 = int(round(cx - w / 2 + dx)), int(round(cy - h / 2))
    X0, Y0, X1, Y1 = max(0, x0), max(0, y0), min(img.shape[1], x0 + w), min(img.shape[0], y0 + h)
    if X1 <= X0 or Y1 <= Y0:
        return
    sub = s[Y0 - y0:Y1 - y0, X0 - x0:X1 - x0]
    a = sub[..., 3:] * alpha
    img[Y0:Y1, X0:X1] = sub[..., :3] * a + img[Y0:Y1, X0:X1] * (1 - a)


# ------------------------------------------------------------------ grade
_yy, _xx = np.mgrid[0:H, 0:W].astype(np.float32)
VIGNETTE = (1 - 0.30 * np.clip(np.hypot((_xx - W / 2) / (W * 0.62), (_yy - H * 0.47) / (H * 0.62)) - 0.45, 0, 1) ** 1.6)[..., None]


def grade(img, under):
    return grade_half(img, under) * VIGNETTE


# ------------------------------------------------------------------ the thunderbolt (hook)
def flash_curve(t, t0):
    d = t - t0
    if d < 0 or d > 0.55:
        return 0.0
    return np.exp(-d * 9) * (0.7 + 0.3 * np.sin(d * 70)) + (np.exp(-(d - 0.12) * 14) * 0.8 if d > 0.12 else 0)


def bolt_layer(seed, x0, y0, x1, y1):
    r = np.random.default_rng(seed)
    L = Image.new('L', (W, H), 0); d = ImageDraw.Draw(L)

    def branch(ax, ay, bx, by, width, depth):
        n = 26; px, py = ax, ay
        ln = np.hypot(bx - ax, by - ay)
        for i in range(1, n + 1):
            t = i / n
            x = ax + (bx - ax) * t + (r.random() - 0.5) * ln * 0.11 * np.sin(np.pi * t)
            y = ay + (by - ay) * t + (r.random() - 0.5) * ln * 0.03
            d.line([(px, py), (x, y)], fill=255, width=max(1, int(width * (1 - 0.5 * t))))
            if depth < 2 and r.random() < 0.18:
                ang = np.arctan2(by - ay, bx - ax) + (r.random() - 0.5) * 1.6
                l2 = ln * (0.15 + 0.25 * r.random())
                branch(x, y, x + np.cos(ang) * l2, y + np.sin(ang) * l2, width * 0.5, depth + 1)
            px, py = x, y
    branch(x0, y0, x1, y1, 7, 0)
    core = np.asarray(L, np.float32) / 255
    g1 = np.asarray(L.filter(ImageFilter.GaussianBlur(10)), np.float32) / 255
    g2 = np.asarray(L.filter(ImageFilter.GaussianBlur(46)), np.float32) / 255
    col = np.array([0.80, 0.86, 1.0], np.float32)
    return (core[..., None] * 1.0 + g1[..., None] * 2.2 * col + g2[..., None] * 3.5 * col) * 255


BOLT_END = (548, 905)          # Zeus' temple on the summit, where the bolt strikes (screen position at the strike)
_bolts = {}


def bolt(k):
    if k not in _bolts:
        _bolts[k] = bolt_layer(5 + k, 760 - 260 * k, -40, BOLT_END[0], BOLT_END[1])
    return _bolts[k]


# ------------------------------------------------------------------ captions
def caption_god(img, t, t0, t1, greek, jp):
    """Lower-left caption: the Greek name in gilt capitals, a rule, the Japanese line."""
    a = ss(t0, t0 + 0.22, t) * (1 - ss(t1 - 0.2, t1, t))
    if a <= 0:
        return
    dx = -40 * (1 - ease_out(t0, t0 + 0.35, t))
    g = sprite(greek, F_GREEK, 46, fill=GOLD, track=10, shadow=0.9)
    j = sprite(jp, F_SERIF, 66, fill='white', stroke=3, stroke_col=(16, 10, 6), shadow=0.85)
    put(img, g, 90 + g.shape[1] / 2 - 46 * 0.6 - 36, 1258, a, dx=dx)
    rule = int(220 * ease_out(t0 + 0.1, t0 + 0.6, t))
    if rule > 0:
        img[1296:1300, 72 + int(dx):72 + int(dx) + rule] = img[1296:1300, 72 + int(dx):72 + int(dx) + rule] * (1 - a) + np.array([240, 200, 120]) * a
    put(img, j, 90 + j.shape[1] / 2 - 66 * 0.6 - 36 - 3, 1360, a, dx=dx)


def center(img, spr, y, t, t0, t1, pop=1.12, fade_out=0.18, fade_in=0.1, zoom=0.0):
    a = ss(t0, t0 + fade_in, t) * (1 - ss(t1 - fade_out, t1, t)) if fade_out > 0 else ss(t0, t0 + fade_in, t) * (t < t1)
    if a <= 0:
        return
    s = 1 + (pop - 1) * (1 - ease_out(t0, t0 + 0.22, t)) + zoom * max(0, t - t0)
    put(img, spr, W / 2 - 30, y, a, s)     # a little left of centre: the Shorts buttons sit on the right


def frame(n, root):
    t = n / FPS
    if n < SPLIT:
        src = Image.open(f'{root}/frames/f_{n:04d}.png').convert('RGB')
        img = np.asarray(src, np.float32).copy()
        under = 13.2 <= t < 24.6
        img = grade(img, under)
    else:
        e = ease_out(SPLIT / FPS, SPLIT / FPS + 0.3, t)
        top = np.asarray(Image.open(f'{root}/qtop/f_{n:04d}.png').convert('RGB'), np.float32)
        bot = np.asarray(Image.open(f'{root}/qbot/f_{n:04d}.png').convert('RGB'), np.float32)
        img = np.zeros((H, W, 3), np.float32)
        oy = int(round((1 - e) * 960))
        img[0:960 - oy] = top[oy:]
        img[960 + oy:] = bot[:960 - oy]
        img = np.concatenate([grade_half(img[:960], False), grade_half(img[960:], True)], 0) * VIGNETTE
        # the seam: a gilt line with a warm glow
        band = np.exp(-((np.arange(H) - 960) / 7.0) ** 2)[:, None, None] * np.array([255, 205, 120])[None, None] * 0.9
        img = np.clip(img + band * e, 0, 255)
        img[958:962] = img[958:962] * (1 - e) + np.array([255, 226, 160]) * e

    # ---- the hook: thunderbolt and flash (0-0.8 s)
    for k, t0 in enumerate((0.2, 0.62)):
        f = flash_curve(t, t0)
        if f > 0.01:
            img = img + bolt(k) * min(1.0, f) + 90 * f * (1 if k == 0 else 0.6)
    img = np.clip(img, 0, 255)

    # ---- type
    if t < 3.0:
        center(img, sprite('この世界、', F_SANS, 104, fill='white', stroke=8, stroke_col=(10, 10, 16)), 330, t, -1, 3.0, pop=1.0, fade_out=0)
        center(img, sprite('全部コード。', F_SANS, 150, fill=GOLD, stroke=10, stroke_col=(26, 14, 4), glow=(255, 170, 60), glow_a=0.55), 500, t, -1, 3.0, pop=1.0, fade_out=0)
        center(img, sprite('画像素材ゼロ・プログラムだけで生成', F_SANS_B, 46, fill='white', stroke=6, stroke_col=(10, 10, 16)), 650, t, 0.9, 3.0, pop=1.06, fade_out=0, fade_in=0.15)
    caption_god(img, t, 3.15, 5.35, 'ΟΛΥΜΠΟΣ', '神々の山 オリュンポス')
    caption_god(img, t, 5.55, 7.75, 'ΠΟΣΕΙΔΩΝ', '海神ポセイドンの巨像')
    caption_god(img, t, 7.95, 10.15, 'ΖΕΥΣ', '神々の王 ゼウスの神殿')
    # the turn
    center(img, sprite('でも――', F_SANS, 132, fill='white', stroke=9, stroke_col=(8, 8, 12)), 900, t, 10.2, 11.0, pop=1.15, fade_out=0.15, fade_in=0.04)
    center(img, sprite('この山の', F_SANS, 92, fill='white', stroke=8, stroke_col=(8, 8, 12)), 820, t, 11.05, 13.1, pop=1.08, fade_out=0.3, fade_in=0.15, zoom=0.025)
    center(img, sprite('“地下”には…', F_SANS, 132, fill=RED, stroke=9, stroke_col=(20, 4, 2), glow=(255, 60, 20), glow_a=0.5), 975, t, 11.45, 13.1, pop=1.08, fade_out=0.3, fade_in=0.15, zoom=0.025)
    center(img, sprite('冥界', F_SERIF, 250, fill=RED, stroke=10, stroke_col=(24, 4, 2), glow=(255, 70, 20), glow_r=30, glow_a=0.75), 760, t, 13.5, 16.05, pop=1.22, fade_out=0.25, fade_in=0.06)
    center(img, sprite('があった。', F_SANS, 96, fill='white', stroke=8, stroke_col=(8, 6, 6)), 965, t, 13.85, 16.05, pop=1.1, fade_out=0.25, fade_in=0.1)
    caption_god(img, t, 16.35, 18.45, 'ΣΤΥΞ', '冥界の川と渡し守カロン')
    caption_god(img, t, 18.75, 21.45, 'ΚΕΡΒΕΡΟΣ', '冥界の番犬ケルベロス')
    center(img, sprite('3つの首が、こっちを見てる…', F_SANS, 64, fill='white', stroke=7, stroke_col=(10, 6, 6)), 330, t, 19.5, 21.45, pop=1.06, fade_out=0.2, fade_in=0.2)
    caption_god(img, t, 21.75, 24.5, 'ΑΙΔΗΣ · ΠΕΡΣΕΦΟΝΗ', '冥王ハデスと女王ペルセポネ')
    # the question
    if n >= SPLIT:
        t0 = SPLIT / FPS
        center(img, sprite('天界', F_SERIF, 150, fill=GOLD, stroke=8, stroke_col=(30, 16, 4), glow=(255, 190, 90), glow_a=0.5), 330, t, t0 + 0.25, 99, pop=1.15, fade_out=0, fade_in=0.1)
        center(img, sprite('冥界', F_SERIF, 150, fill=RED, stroke=8, stroke_col=(26, 4, 2), glow=(255, 60, 20), glow_a=0.6), 1290, t, t0 + 0.45, 99, pop=1.15, fade_out=0, fade_in=0.1)
        # the question on a dark band across the seam
        qa = ss(t0 + 0.75, t0 + 0.9, t)
        if qa > 0:
            prof = np.clip(1 - np.abs(np.arange(H) - 960) / 120.0, 0, 1) ** 0.7
            img *= (1 - 0.62 * qa * prof)[:, None, None]
        center(img, sprite('住むならどっち？', F_SANS, 118, fill='white', stroke=9, stroke_col=(8, 6, 6)), 955, t, t0 + 0.75, 99, pop=1.18, fade_out=0, fade_in=0.08)
        center(img, sprite('コメントで「天」か「冥」の1文字でOK!', F_SANS_B, 46, fill='white', stroke=7, stroke_col=(8, 6, 6)), 1085, t, t0 + 1.6, 99, pop=1.06, fade_out=0, fade_in=0.2)
        center(img, sprite('▶ 本編90秒は関連動画から', F_SANS_B, 44, fill=(255, 236, 190), stroke=6, stroke_col=(8, 6, 6)), 560, t, 28.2, 99, pop=1.05, fade_out=0, fade_in=0.25)
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))


def grade_half(img, under):
    x = img / 255.0
    lum = x @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    x = np.clip(lum[..., None] + (x - lum[..., None]) * (1.12 if not under else 1.18), 0, 1)
    x = x + 0.10 * (x - x * x) * (2 * x - 1) * 2
    if under:
        x = np.clip(x, 0, 1) ** 0.92
    return np.clip(x, 0, 1) * 255


def main():
    root = sys.argv[1]
    os.makedirs(f'{root}/comp', exist_ok=True)
    frames = [int(v) for v in sys.argv[2].split(',')] if len(sys.argv) > 2 else range(LAST + 1)
    for n in frames:
        frame(n, root).save(f'{root}/comp/c_{n:04d}.png', compress_level=1)
    print('composited', len(list(frames)), 'frames')


if __name__ == '__main__':
    main()
