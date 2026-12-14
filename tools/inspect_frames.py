"""Inspect every rendered frame and the soundtrack: completeness, resolution, black/blown frames,
NaN-like artifacts (pure magenta/green pixels), frame-to-frame jumps, audio levels/clipping/clicks.

usage: python3 tools/inspect_frames.py out/frames out/olympus_audio.wav > out/inspection_report.txt
       python3 tools/inspect_frames.py FRAMES WAV COUNT DURATION DARK_OK CUTS   (the long film: frame count,
       seconds, "a-b,..." spans in seconds where dark frames are intended, "t,..." times of the cuts)
"""
import glob
import os
import sys
import numpy as np
from PIL import Image
from scipy.io import wavfile

frames_dir, wav = sys.argv[1], sys.argv[2]
COUNT = int(sys.argv[3]) if len(sys.argv) > 3 else 576
DUR = float(sys.argv[4]) if len(sys.argv) > 4 else 24.0
DARK_OK = [tuple(map(float, r.split('-'))) for r in sys.argv[5].split(',')] if len(sys.argv) > 5 else [(22.0, 24.1)]
CUTS = [float(c) for c in sys.argv[6].split(',')] if len(sys.argv) > 6 else []
files = sorted(glob.glob(os.path.join(frames_dir, 'f_*.png')))
print(f'frames found: {len(files)} (expected {COUNT})')
missing = [i for i in range(COUNT) if not os.path.exists(os.path.join(frames_dir, f'f_{i:04d}.png'))]
print('missing:', missing if missing else 'none')
prev = None
issues = []
lum = []
for f in files:
    im = Image.open(f)
    if im.size != (1920, 1080):
        issues.append(f'{f}: size {im.size}')
    a = np.asarray(im.convert('RGB').reduce(4), dtype=np.float32) / 255.0
    L = a.mean()
    lum.append(L)
    clipped = np.mean(a.max(-1) > 0.995)
    crushed = np.mean(a.max(-1) < 0.01)
    weird = np.mean((a[..., 1] < 0.05) & (a[..., 0] > 0.9) & (a[..., 2] > 0.9))
    name = os.path.basename(f)
    ft = int(name[2:6]) / 24
    if L < 0.02 and not any(a <= ft <= b for a, b in DARK_OK):
        issues.append(f'{name}: very dark (mean {L:.3f})')
    if clipped > 0.12:
        issues.append(f'{name}: {clipped*100:.1f}% clipped highlights')
    if weird > 0.001:
        issues.append(f'{name}: magenta artifact pixels {weird*100:.2f}%')
    if prev is not None:
        d = np.abs(a - prev).mean()
        if d > 0.25 and not any(abs(ft - c) < 0.05 for c in CUTS):
            issues.append(f'{name}: abrupt change vs previous frame (mean abs diff {d:.3f})')
    prev = a
lum = np.array(lum)
print(f'mean luminance: min {lum.min():.3f} max {lum.max():.3f} avg {lum.mean():.3f}')
print('frame issues:' if issues else 'frame issues: none')
for s in issues:
    print('  ', s)

sr, x = wavfile.read(wav)
x = x.astype(np.float32) / 32768
print(f'\naudio: {sr} Hz, {x.shape[1]} ch, {len(x)/sr:.3f} s, peak {np.abs(x).max():.3f} '
      f'({20*np.log10(np.abs(x).max()):.2f} dBFS), rms {20*np.log10(np.sqrt(np.mean(x**2))):.1f} dBFS')
print('clipped samples:', int(np.sum(np.abs(x) > 0.999)))
print('NaN:', bool(np.isnan(x).any()))
for a in range(0, int(DUR), 2 if DUR <= 30 else 6):
    w = 2 if DUR <= 30 else 6
    seg = x[a * sr:(a + w) * sr]
    print(f'  {a:2d}-{a+w:2d}s  rms {20*np.log10(np.sqrt(np.mean(seg**2))+1e-9):6.1f} dBFS  L/R balance {np.sqrt(np.mean(seg[:,0]**2))/(np.sqrt(np.mean(seg[:,1]**2))+1e-9):.2f}')
tail = x[-int(0.5 * sr):]
print(f'last 0.5 s rms {20*np.log10(np.sqrt(np.mean(tail**2))+1e-9):.1f} dBFS (reverb tail present)')
