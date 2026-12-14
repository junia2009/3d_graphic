"""OLYMPUS walk mode: a seamless ambient score loop + one-shot sound effects, synthesized from scratch.

Reuses the film's instruments (Karplus-Strong lyre, formant choir, detuned strings, raptor cry, thunder).
The loop is rendered twice in a row, so the browser can loop any LOOP-long window inside it: that keeps the
loop seamless even after AAC encoder priming shifts the samples.

usage: python3 audio/walk_music.py out/walk_audio
       -> music_loop.wav (2 x LOOP s), eagle.wav, thunder.wav
"""
import os
import sys

import numpy as np
from scipy import signal
from scipy.io import wavfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import synth  # noqa: E402
from synth import SR, midi, lyre, choir, strings, place, lp, hp, eagle_cry, thunder, reverb_ir  # noqa: E402

LOOP = 72.0          # seconds of music in one cycle
TAIL = 10.0          # reverb / release spill that wraps around to the loop start
rng = np.random.default_rng(11)


def render_cycle():
    n = int((LOOP + TAIL) * SR)
    L, R = np.zeros(n), np.zeros(n)
    bus = (L, R)
    # D dorian, a slow walk through modal colours; each chord 12 s, pads overlap by ~2 s
    D2, A2, D3 = 38, 45, 50
    chords = [
        [50, 57, 62, 64, 69],   # Dm(add9)
        [48, 55, 60, 64, 67],   # C
        [46, 53, 57, 62, 65],   # Bbmaj7
        [45, 52, 57, 60, 64],   # Am7
        [43, 50, 55, 58, 62],   # Gm
        [45, 52, 57, 61, 64],   # A (major: dorian -> harmonic pull home)
    ]
    seg = LOOP / len(chords)
    for i, c in enumerate(chords):
        st = i * seg
        strings([midi(c[0] - 12), midi(c[0])], st, seg + 2.5, bus, gain=0.42, att=3.0, rel=3.5, cutoff=650)
        choir([midi(m) for m in c[1:4]], st + 0.8, seg + 1.0, bus, 'u' if i % 2 else 'o', gain=0.30, spread=0.8)
        if i in (2, 5):   # high, airy strings on the brighter chords
            strings([midi(c[3] + 12), midi(c[4] + 12)], st + 2.0, seg - 1.0, bus, gain=0.16, att=4.0, rel=4.0, cutoff=4200)
    # continuous D pedal (wraps seamlessly through the tail)
    strings([midi(D2), midi(A2)], 0.0, LOOP + 3.0, bus, gain=0.30, att=4.0, rel=3.0, cutoff=380)

    # lyre: the film's motif twice per loop, plus sparse improvised phrases over each chord
    motif = [62, 65, 69, 72, 74, 69]
    for start in (4.0, 40.0):
        for k, m in enumerate(motif):
            s = lyre(midi(m), 3.2, 0.5) * 0.42
            pan = rng.uniform(-0.45, 0.45)
            place(L, s * np.sqrt(0.5 - pan / 2), start + k * 0.62); place(R, s * np.sqrt(0.5 + pan / 2), start + k * 0.62 + 0.0003)
    for i, c in enumerate(chords):
        st = i * seg
        pool = sorted(set([m + 12 for m in c[1:]] + [m + 24 for m in c[1:3]]))
        tt = st + 1.5 + rng.uniform(0, 1.5)
        while tt < st + seg - 1.0:
            if not (4.0 <= tt <= 8.5 or 40.0 <= tt <= 44.5):
                m = pool[rng.integers(len(pool))]
                s = lyre(midi(m), 3.0, rng.uniform(0.35, 0.6)) * rng.uniform(0.16, 0.28)
                pan = rng.uniform(-0.6, 0.6)
                place(L, s * np.sqrt(0.5 - pan / 2), tt); place(R, s * np.sqrt(0.5 + pan / 2), tt + 0.0004)
            tt += rng.choice([0.9, 1.4, 1.8, 2.6, 3.4])

    # long hall reverb
    irs = reverb_ir(5.0, 4.0, 3, 0.04)
    wl = signal.fftconvolve(L, irs[0])[:n]; wr = signal.fftconvolve(R, irs[1])[:n]
    L = L * 0.75 + wl * 0.6; R = R * 0.75 + wr * 0.6
    # wrap the tail onto the beginning -> one perfectly periodic cycle of LOOP seconds
    m = int(LOOP * SR)
    cyc_L, cyc_R = L[:m].copy(), R[:m].copy()
    k = n - m
    cyc_L[:k] += L[m:]; cyc_R[:k] += R[m:]
    return cyc_L, cyc_R


def to_wav(path, L, R=None, peak_db=-3.0):
    x = np.stack([L, L if R is None else R], axis=1)
    x = x / (np.max(np.abs(x)) + 1e-9) * 10 ** (peak_db / 20)
    wavfile.write(path, SR, (x * 32767).astype(np.int16))


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else 'out/walk_audio'
    os.makedirs(out, exist_ok=True)
    L, R = render_cycle()
    # two cycles back to back (the browser loops [LOOP/2, 3*LOOP/2])
    to_wav(os.path.join(out, 'music_loop.wav'), np.concatenate([L, L]), np.concatenate([R, R]), -4.0)
    # one-shots
    e = eagle_cry(1.4)
    e = hp(e, 900)
    to_wav(os.path.join(out, 'eagle.wav'), e, None, -3.0)
    th = thunder(6.5, 0.6)
    th *= np.clip((6.5 - np.arange(len(th)) / SR) / 1.5, 0, 1)
    to_wav(os.path.join(out, 'thunder.wav'), th, None, -1.5)
    print('wrote', out, f'loop {LOOP}s x2')


if __name__ == '__main__':
    main()
