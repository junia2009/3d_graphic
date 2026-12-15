"""OLYMPUS - the vertical short's score (31.25 s), synthesized from scratch with the instruments of synth.py
and synth_film.py. 100 BPM: every cut of the short falls on a beat.

  0-3.0     the hook: a boom on the first frame, Zeus' thunderbolt (0.2 s, 0.62 s), a brass & choir stab
  3.0-10.2  the flight: driving drums, the lyre ostinato, a stab on each cut, whooshes, a riser into the sun
  10.2      the turn: the music stops dead; a sub drop, a heartbeat, a descending lyre and a tension riser
  13.2      the Underworld: a huge hit, low choir in D phrygian, heavy half-time war drums, Cerberus' growl
  24.6-     the question: the two themes resolve on a bright D major; the tail leads back into the boom of
            the first frame, so the short loops

usage: python3 audio/synth_short.py out/short/camera_path.json out/short/audio.wav
"""
import json
import sys
import numpy as np
import synth as S
from synth import (lyre, choir, strings, drum, timpani_roll, thunder, lp, hp, bp, place, midi, reverb_ir)
from scipy import signal
from scipy.io import wavfile

import synth_film as SF                      # its growl (imported first: it sets synth's globals for 90 s)

SR = S.SR
DUR = 31.25
N = int(SR * DUR)
t = np.arange(N) / SR
S.DUR, S.N, S.t = DUR, N, t
rng = np.random.default_rng(7)
S.rng = SF.rng = rng

BEAT = 0.6


def stereo(L, R, sig, start, pan=0.0, delay=0.0004):
    place(L, sig * np.sqrt(0.5 - pan / 2), start); place(R, sig * np.sqrt(0.5 + pan / 2), start + delay)


def convolve_stereo(L, R, irs, wet):
    wl = signal.fftconvolve(L, irs[0])[:N]
    wr = signal.fftconvolve(R, irs[1])[:N]
    return L * (1 - wet * 0.3) + wl * wet, R * (1 - wet * 0.3) + wr * wet


def whoosh(g=0.5, dur=1.0):
    n = int(dur * SR); tt = np.arange(n) / SR; nz = rng.standard_normal(n)
    k = np.exp(-((tt - dur * 0.55) / (dur * 0.22)) ** 2)
    return (bp(nz, 420, 1.0) * (1 - k) + bp(nz, 2600, 1.0) * k) * k * g


def riser(dur, g=0.3, f0=300, f1=6000):
    n = int(dur * SR); tt = np.arange(n) / SR; x = (tt / dur) ** 2
    nz = rng.standard_normal(n)
    y = lp(nz, f0) * (1 - x) + lp(nz, f1) * x
    tone = np.sin(2 * np.pi * np.cumsum(110 * 2 ** (tt / dur * 2.0)) / SR) * 0.25
    return (y + tone) * x * g


def main():
    d = json.load(open(sys.argv[1]))
    shots = d['shots']
    under = np.zeros(N)
    for s in shots:
        if s['realm'] == 'under' and s['t0'] < DUR:
            under[int(s['t0'] * SR):int(min(DUR, s['t1']) * SR)] = 1
    under[int(24.6 * SR):] = 0.5                      # the split screen: both realms
    under = lp(under, 8)
    over = 1 - under

    ML, MR = np.zeros(N), np.zeros(N)
    music = (ML, MR)
    D2, A2, C3, D3, Eb3, F3, G3, A3, Bb3, C4, D4, Eb4, E4, F4, G4, A4, Bb4, C5, D5 = 38, 45, 48, 50, 51, 53, 55, 57, 58, 60, 62, 63, 64, 65, 67, 69, 70, 72, 74
    Fs4 = 66

    # ---------------- the hook (0-3.0)
    boom = drum(34, 3.0, 1.5, 0.7); stereo(ML, MR, boom, 0.0, 0, 0.0005)
    strings([midi(D2), midi(A2), midi(D3), midi(F3)], 0.0, 3.0, music, gain=0.75, att=0.03, rel=0.8, cutoff=3000, brass=True)
    choir([midi(D4), midi(F4), midi(A4), midi(D5)], 0.0, 3.0, music, 'a', gain=0.95)
    timpani_roll(1.8, 1.2, music, 73.4, 0.45)
    for i, m in enumerate([D4, F4, A4, D5]):
        stereo(ML, MR, lyre(midi(m), 2.0, 0.8) * 0.35, 1.2 + i * BEAT / 2, (i - 1.5) * 0.3, 0)

    # ---------------- the flight (3.0-10.2): drums & ostinato, a stab on every cut
    pattern = [1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 1, 0, 1]
    k, tt0 = 0, 3.0
    while tt0 < 10.2 - 1e-6:
        st = k % 16
        if pattern[st]:
            dr = drum(48 if st in (0, 8) else 62, 1.2, 0.75 if st in (0, 8) else 0.42)
            stereo(ML, MR, dr, tt0, 0, 0.0005)
        if st % 2 == 1:
            hat = hp(rng.standard_normal(int(0.07 * SR)), 6500) * np.exp(-np.arange(int(0.07 * SR)) / SR * 60) * 0.05
            stereo(ML, MR, hat, tt0, 0.3, 0)
        tt0 += BEAT / 2; k += 1
    ost = [D4, A3, D4, F4, E4, A3, D4, C4]
    for i in range(int(7.2 / (BEAT / 2))):
        st = 3.0 + i * BEAT / 2
        m = ost[i % 8] + (12 if st >= 7.8 else 0)
        stereo(ML, MR, lyre(midi(m), 1.2, 0.75) * 0.38, st, 0.35 if i % 2 else -0.35, 0)
    for st, ch in [(3.0, [D3, A3, D4]), (5.4, [Bb3 - 12, F3, D4]), (7.8, [C3, G3, E4])]:
        strings([midi(c) for c in ch], st, 2.4, music, gain=0.5, att=0.05, rel=0.6, cutoff=2400, brass=True)
        hit = drum(40, 2.0, 0.9, 0.5); stereo(ML, MR, hit, st, 0, 0.0005)
    choir([midi(C4), midi(E4), midi(G4), midi(C5)], 7.8, 2.4, music, 'a', gain=0.8)
    n = int(1.4 * SR); tt = np.arange(n) / SR
    cym = hp(rng.standard_normal(n), 5000) * (tt / 1.4) ** 3 * 0.22
    stereo(ML, MR, cym, 10.2 - 1.4, 0.1, 0)

    # ---------------- the turn (10.2-13.2): dead stop, sub drop, heartbeat, riser
    sub = np.sin(2 * np.pi * np.cumsum(55 * np.exp(-np.arange(int(2.5 * SR)) / SR * 1.2)) / SR) * np.exp(-np.arange(int(2.5 * SR)) / SR * 1.6)
    stereo(ML, MR, sub * 0.9, 10.2, 0, 0)
    for i in range(4):
        st = 10.8 + i * BEAT
        stereo(ML, MR, drum(42, 0.9, 0.55 + 0.1 * i, 0.15), st, 0, 0.0004)
        stereo(ML, MR, drum(40, 0.7, 0.3 + 0.05 * i, 0.1), st + 0.22, 0, 0.0004)
    for i, m in enumerate([D5, C5, A4, F4, Eb4]):
        stereo(ML, MR, lyre(midi(m), 2.4, 0.35) * 0.3, 10.8 + i * 0.45, 0, 0)
    strings([midi(D2), midi(Eb3)], 10.8, 2.6, music, gain=0.45, att=1.0, rel=0.3, cutoff=500)
    rz = riser(1.6, 0.35); stereo(ML, MR, rz, 13.2 - 1.6, 0, 0.0008)

    # ---------------- the Underworld (13.2-24.6)
    big = drum(30, 4.0, 1.6, 0.8); stereo(ML, MR, big, 13.2, 0, 0.0005)
    strings([midi(D2), midi(A2), midi(D3), midi(Eb3)], 13.2, 11.4, music, gain=0.62, att=0.05, rel=1.0, cutoff=900)
    strings([midi(D3), midi(Eb3), midi(A3)], 13.2, 3.0, music, gain=0.55, att=0.05, rel=1.0, cutoff=2200, brass=True)
    choir([midi(D3), midi(A3), midi(D4)], 13.2, 5.4, music, 'o', gain=0.8)
    choir([midi(D3), midi(Eb3), midi(A3)], 18.6, 3.0, music, 'u', gain=0.6)
    for i in range(int(11.4 / BEAT)):
        st = 13.2 + i * BEAT
        heavy = i % 2 == 0
        dr = drum(44 if heavy else 52, 1.6, (0.62 if heavy else 0.3) * (1.15 if st >= 18.6 else 1.0), 0.45)
        stereo(ML, MR, dr, st, 0, 0.0005)
        if st >= 18.6 and i % 2 == 1:
            stereo(ML, MR, drum(60, 0.6, 0.25, 0.5), st + BEAT / 2, 0.2, 0)
    for i, (m, st) in enumerate([(D4, 14.4), (Eb4, 15.0), (D4, 15.6), (A3, 16.8), (Bb3, 17.4), (A3, 18.0)]):
        stereo(ML, MR, lyre(midi(m), 2.6, 0.35) * 0.32, st, (i % 3 - 1) * 0.3, 0)
    for st in (16.2, 18.6, 21.6):
        stereo(ML, MR, drum(36, 2.5, 1.0, 0.6), st, 0, 0.0005)
    timpani_roll(23.4, 1.2, music, 73.4, 0.45)
    choir([midi(D3), midi(A3), midi(D4), midi(F4)], 21.6, 3.0, music, 'a', gain=0.9, spread=0.9)
    strings([midi(D2), midi(A2), midi(D3), midi(F3)], 21.6, 3.0, music, gain=0.6, att=0.1, rel=0.8, cutoff=2600, brass=True)

    # ---------------- the question (24.6-31.25): D major, open & warm, leading back into the boom
    hit = drum(36, 3.5, 1.2, 0.6); stereo(ML, MR, hit, 24.6, 0, 0.0005)
    choir([midi(D3), midi(A3), midi(D4), midi(Fs4), midi(A4)], 24.6, 6.7, music, 'a', gain=0.85, spread=0.9)
    strings([midi(D2), midi(A2), midi(D3), midi(Fs4)], 24.6, 6.8, music, gain=0.55, att=0.3, rel=0.4, cutoff=3200, brass=True)
    strings([midi(A4), midi(D5)], 25.2, 6.2, music, gain=0.3, att=1.5, rel=0.4, cutoff=6000)
    for i, m in enumerate([D4, Fs4, A4, D5, A4, Fs4, D5, 76, A4, Fs4, D4, A4]):
        stereo(ML, MR, lyre(midi(m), 3.0, 0.6) * 0.33, 25.2 + i * BEAT, (i % 3 - 1) * 0.4, 0)
    for i in range(10):
        st = 25.2 + i * BEAT
        stereo(ML, MR, drum(48, 1.0, 0.22 if i % 2 else 0.32, 0.3), st, 0, 0.0005)
    timpani_roll(30.05, 1.2, music, 73.4, 0.4)      # the roll that the first frame's boom answers on the loop

    # hall reverb above, cavern below
    irs, irs_u = reverb_ir(3.6, 2.8, 1, 0.03), reverb_ir(5.5, 4.6, 3, 0.05)
    oL, oR = convolve_stereo(ML * over, MR * over, irs, 0.38)
    uL, uR = convolve_stereo(ML * under, MR * under, irs_u, 0.55)
    ML, MR = oL + uL, oR + uR
    stop = np.interp(t, [10.18, 10.21, 10.8], [1, 0.08, 0.35])             # the music stops dead at the turn
    stop = np.where(t < 10.18, 1.0, np.where(t > 10.8, np.interp(t, [10.8, 13.2], [0.35, 1.0]), stop))
    ML *= stop; MR *= stop

    # ================================================ sound design
    SL, SR_ = np.zeros(N), np.zeros(N)
    for t0, g in [(0.2, 1.0), (0.62, 0.7)]:                       # the thunderbolt: crack and roll
        th = thunder(4.0, 1.2) * g
        stereo(SL, SR_, th * 0.55, t0, 0.05, 0.0006)
    for tw, pan, g in [(3.0, 0.0, 0.7), (5.4, -0.3, 0.6), (7.8, 0.3, 0.7), (9.2, 0.0, 0.5), (13.2, 0.0, 0.8),
                       (16.2, -0.2, 0.5), (18.6, 0.2, 0.55), (21.6, 0.0, 0.5), (24.6, 0.0, 0.7)]:
        stereo(SL, SR_, whoosh(g), tw - 0.55, pan, 0)
    wind = S.pink(N)
    SL += lp(wind, 300) * 0.07 * over; SR_ += lp(np.roll(wind, 4321), 300) * 0.07 * over
    falls = np.interp(t, [2.9, 3.2, 5.2, 5.6], [0, 1, 1, 0])
    wf = lp(S.pink(N), 1800) * 0.6 + bp(S.pink(N), 300, 0.7) * 0.4
    SL += wf * 0.22 * falls; SR_ += np.roll(wf, 999) * 0.22 * falls
    # the Underworld: drips, the Styx, Cerberus
    styx = bp(S.pink(N), 320, 0.8) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.31 * t) ** 2)
    se = np.interp(t, [16.0, 16.4, 18.4, 18.8], [0, 1, 1, 0])
    SL += styx * 0.18 * se; SR_ += np.roll(styx, 777) * 0.18 * se
    gr = SF.growl(3.0, 1.4, 2); stereo(SL, SR_, gr, 18.7, 0.25, 0.0006)
    stereo(SL, SR_, SF.growl(1.8, 1.0, 3), 20.4, -0.2, 0.0006)
    for k in range(30):
        st = rng.uniform(13.4, 24.4); f = rng.uniform(1400, 3200); n = int(0.08 * SR); tt = np.arange(n) / SR
        stereo(SL, SR_, np.sin(2 * np.pi * (f + 2500 * tt) * tt) * np.exp(-tt * 70) * rng.uniform(0.03, 0.07), st, rng.uniform(-0.9, 0.9), 0)
    SL, SR_ = convolve_stereo(SL, SR_, irs_u, 0.3)

    L = hp(ML * 0.9 + SL, 28); R = hp(MR * 0.9 + SR_, 28)
    edge = np.clip(t / 0.004, 0, 1) * np.clip((DUR - t) / 0.06, 0, 1)    # no click at the loop point
    L *= edge; R *= edge
    peak = np.percentile(np.abs(np.concatenate([L, R])), 99.99)
    L /= peak; R /= peak
    drive = 1.9
    L = np.tanh(L * drive) / np.tanh(drive) * 0.9; R = np.tanh(R * drive) / np.tanh(drive) * 0.9
    st = np.stack([L, R], -1)
    wavfile.write(sys.argv[2], SR, (st * 32767).astype(np.int16))
    print('wrote', sys.argv[2], 'peak', np.max(np.abs(st)), 'rms', np.sqrt(np.mean(st ** 2)))


if __name__ == '__main__':
    main()
