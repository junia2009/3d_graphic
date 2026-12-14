"""OLYMPUS - the long film's score and spatial sound design (90 s), synthesized from scratch.

Re-uses the instruments and spatial helpers of synth.py (Karplus-Strong lyre, formant choir, detuned
strings/brass, drums, timpani, eagle, thunder) and adds the sea god's horn calls, the forge's hammer,
and the Underworld: a cavern drone, the Styx lapping under Charon's pole, Cerberus' growl, the
whispering shades and the roar of the Phlegethon. Sources are spatialised against the exported path,
and each realm's ambience only sounds while the camera is in it.

usage: python3 audio/synth_film.py out/film/camera_path.json out/film/olympus_film_audio.wav
"""
import json
import sys
import numpy as np
import synth as S
from synth import (lyre, voice, choir, strings, drum, timpani_roll, eagle_cry, thunder, lp, hp, bp, place, midi, reverb_ir)
from scipy import signal
from scipy.io import wavfile

SR = S.SR
DUR = 90.0
N = int(SR * DUR)
t = np.arange(N) / SR
S.DUR, S.N, S.t = DUR, N, t        # the helpers read these module globals
rng = np.random.default_rng(11)
S.rng = rng


def pink(n):
    return S.pink(n)


def convolve_stereo(L, R, irs, wet):
    wl = signal.fftconvolve(L, irs[0])[:N]
    wr = signal.fftconvolve(R, irs[1])[:N]
    return L * (1 - wet * 0.3) + wl * wet, R * (1 - wet * 0.3) + wr * wet


def pan_place(L, R, sig, start, pan, delay=0.0003):
    place(L, sig * np.sqrt(0.5 - pan / 2), start); place(R, sig * np.sqrt(0.5 + pan / 2), start + delay)


def horn(freq, dur, gain=1.0):
    """A conch / sea horn: a breathy, slowly opening brass tone with a fall at the end."""
    n = int(dur * SR); tt = np.arange(n) / SR
    f = freq * (1 + 0.012 * np.minimum(1, tt / 0.25) - 0.04 * np.clip((tt - dur + 0.5) / 0.5, 0, 1) ** 2)
    ph = np.cumsum(f) / SR
    y = sum(np.sin(2 * np.pi * k * ph) / k ** 0.9 for k in range(1, 12))
    e = np.minimum(1, tt / 0.35) ** 1.5 * np.clip((dur - tt) / 0.6, 0, 1)
    bright = np.minimum(1, tt / 0.9)
    y = lp(y, 500, 2) * (1 - bright) + lp(y, 2600, 2) * bright
    y += 0.05 * bp(rng.standard_normal(n), freq * 3, 2) * e
    return y * e * gain * 0.35


def anvil(gain=1.0):
    """Hammer on hot iron: an inharmonic ring with a sharp thud."""
    n = int(1.6 * SR); tt = np.arange(n) / SR
    ring = sum(a * np.sin(2 * np.pi * f * tt) * np.exp(-tt * d) for f, a, d in [(1180, 1.0, 5), (2710, 0.6, 7), (4420, 0.4, 9), (6150, 0.25, 12)])
    thud = lp(rng.standard_normal(n), 600) * np.exp(-tt * 40)
    return (ring * 0.25 + thud * 0.6) * gain


def growl(dur, gain=1.0, seed=0):
    """A huge dog's growl: rough, pulsed low voice through two formants, in three throats."""
    r = np.random.default_rng(seed)
    n = int(dur * SR); tt = np.arange(n) / SR
    out = np.zeros(n)
    for k, f0 in enumerate([62, 71, 55]):
        f = f0 * (1 + 0.08 * lp(r.standard_normal(n), 6) * 8)
        ph = np.cumsum(f) / SR
        src = np.sign(np.sin(2 * np.pi * ph)) * (0.6 + 0.4 * np.abs(np.sin(2 * np.pi * 23 * tt + k)))   # vocal-fold rattle
        src += 0.6 * r.standard_normal(n)
        v = bp(src, 180 + 30 * k, 3) + 0.6 * bp(src, 420 + 50 * k, 4) + 0.25 * bp(src, 900, 5)
        out += v * (0.5 + 0.5 * np.sin(2 * np.pi * (0.7 + 0.2 * k) * tt + k) ** 2)
    e = np.minimum(1, tt / 0.4) * np.clip((dur - tt) / 0.8, 0, 1)
    return lp(out, 1600) * e * gain * 0.25


def whisper(dur, gain=1.0, seed=0):
    """A shade's whisper: noise through shifting vowel formants, in short phrases."""
    r = np.random.default_rng(seed)
    n = int(dur * SR); tt = np.arange(n) / SR
    nz = hp(r.standard_normal(n), 300)
    f1 = 600 + 350 * np.sin(2 * np.pi * 2.3 * tt + r.uniform(0, 6)); f2 = 1700 + 600 * np.sin(2 * np.pi * 3.1 * tt + r.uniform(0, 6))
    y = np.zeros(n)
    for a in range(0, n, 2400):   # piecewise formant filtering (formants move slowly)
        b = min(n, a + 2400)
        y[a:b] = bp(nz[a:b], f1[a], 4) + 0.7 * bp(nz[a:b], f2[a], 6)
    gate = (lp(np.abs(r.standard_normal(n)), 3) * 6 > 0.9).astype(float)
    gate = lp(gate, 12)
    return y * gate * gain * 0.08


def main():
    d = json.load(open(sys.argv[1]))
    out = sys.argv[2]
    path = S.Path(d)
    ctl_t = np.linspace(0, DUR, int(DUR * 100) + 1)
    realm_c = np.array([1.0 if f['realm'] == 'over' else 0.0 for f in d['frames']])
    over = np.interp(t, path.ft, realm_c)        # 1 on the island, 0 in the Underworld (cuts are hidden in black)
    under = 1 - over

    ML, MR = np.zeros(N), np.zeros(N)
    music = (ML, MR)
    D2, A2, C3, D3, F3, G3, A3, Bb3, C4, D4, E4, F4, G4, A4, Bb4, C5, D5 = 38, 45, 48, 50, 53, 55, 57, 58, 60, 62, 64, 65, 67, 69, 70, 72, 74
    Eb3, Eb4 = 51, 63

    # ---------------- I. 0-7.4: the cloud sea at dusk: drone, distant choir, the lyre's motif
    strings([midi(D2), midi(A2), midi(D3)], 0.0, 10.0, music, gain=0.55, att=3.0, rel=3.0, cutoff=700)
    choir([midi(A3), midi(D4), midi(F4)], 0.8, 6.4, music, 'u', gain=0.45)
    for m, st in [(D4, 0.6), (F4, 1.3), (A4, 2.0), (C5, 2.7), (D5, 3.4), (A4, 4.3), (C5, 5.3), (D5, 6.0)]:
        pan_place(ML, MR, lyre(midi(m), 3.2, 0.55) * 0.5, st, rng.uniform(-0.4, 0.4))

    # ---------------- II. 7.4-28: the flight: drums & ostinato, Poseidon's horn calls, the lake
    bpm = 100.0; beat = 60 / bpm
    pattern = [1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 1, 0, 1]
    k, tt0 = 0, 7.4
    while tt0 < 35.0:
        step = k % 16
        soft = 0.55 if 16.8 < tt0 < 22.4 else 1.0             # make room for the sea god's horns
        if pattern[step]:
            g = (0.55 if step in (0, 8) else 0.3) * soft
            dr = drum(48 if step in (0, 8) else 62, 1.4, g)
            place(ML, dr, tt0); place(MR, dr, tt0 + 0.0005)
        if step % 2 == 1 and tt0 > 9.0:
            hat = hp(rng.standard_normal(int(0.08 * SR)), 6000) * np.exp(-np.arange(int(0.08 * SR)) / SR * 60) * 0.045
            place(ML, hat * 0.6, tt0); place(MR, hat, tt0)
        tt0 += beat / 2; k += 1
    ost = [D4, A3, D4, F4, E4, A3, D4, C4]
    for i in range(int((35.0 - 8.0) / (beat / 2))):
        st = 8.0 + i * beat / 2
        m = ost[i % len(ost)] + (12 if (13.0 < st < 17.0 or st > 27.0) else 0)
        g = (0.26 + 0.1 * min(1, (st - 8.0) / 5)) * (0.6 if 16.8 < st < 22.4 else 1.0)
        pan_place(ML, MR, lyre(midi(m), 1.4, 0.7) * g, st, 0.35 if i % 2 else -0.35, 0)
    strings([midi(D3), midi(A3), midi(D4)], 7.4, 9.6, music, gain=0.48, att=4.0, rel=1.2, cutoff=1800)
    # Poseidon: low brass & horn calls over a sea-green D (dorian), a choir of the deep
    strings([midi(D2), midi(A2), midi(D3), midi(F3)], 16.8, 6.0, music, gain=0.62, att=0.6, rel=2.0, cutoff=1400, brass=True)
    choir([midi(D3), midi(A3), midi(D4)], 17.0, 5.6, music, 'o', gain=0.75)
    for st, m, dur in [(17.1, D3, 1.6), (18.7, A3, 1.2), (19.9, D4, 2.4)]:
        pan_place(ML, MR, horn(midi(m), dur, 0.9), st, -0.2)
    timpani_roll(21.0, 1.3, music, 73.4, 0.35)
    hit = drum(38, 3.0, 1.0, 0.5); place(ML, hit, 22.35); place(MR, hit, 22.355)
    strings([midi(D3), midi(A3), midi(D4)], 22.4, 6.0, music, gain=0.5, att=2.5, rel=1.0, cutoff=2500)
    # riser up the headwall into the temple
    n = int(2.6 * SR); tt = np.arange(n) / SR; rz = rng.standard_normal(n); kx = (tt / 2.6) ** 2
    riser = (lp(rz, 700) * (1 - kx) + lp(rz, 5600) * kx) * kx * 0.25
    place(ML, riser, 25.0); place(MR, riser * 0.95, 25.01)

    # ---------------- III. 27.6-35.2: Zeus: choir & brass, the burst into the sun
    strings([midi(D2), midi(D3)], 27.6, 8.0, music, gain=0.6, att=0.3, rel=2.0, cutoff=500)
    choir([midi(D4), midi(F4), midi(A4), midi(D5)], 27.6, 4.3, music, 'a', gain=0.9)
    choir([midi(C4), midi(E4), midi(G4), midi(C5)], 31.7, 3.9, music, 'a', gain=0.85)
    strings([midi(D3), midi(A3), midi(F4)], 27.6, 4.3, music, gain=0.55, att=0.25, rel=1.2, cutoff=3000, brass=True)
    strings([midi(C3), midi(G3), midi(E4)], 31.7, 3.9, music, gain=0.55, att=0.6, rel=1.4, cutoff=3000, brass=True)
    hit = drum(40, 3.0, 1.0, 0.6); place(ML, hit, 27.62); place(MR, hit, 27.625)
    n = int(1.6 * SR); tt = np.arange(n) / SR
    cym = hp(rng.standard_normal(n), 5000) * (tt / 1.6) ** 3 * 0.18 * np.clip((1.6 - tt) / 0.03, 0, 1)
    place(ML, cym, 30.1); place(MR, cym * 1.1, 30.1)
    land = drum(44, 2.5, 0.9, 0.6); place(ML, land, 31.72); place(MR, land, 31.725)

    # ---------------- IV. 35.2-46.6: the other Olympians: lighter, each god a colour
    strings([midi(D3), midi(A3)], 35.2, 11.6, music, gain=0.4, att=1.0, rel=2.0, cutoff=1200)
    # Hephaestus: low, hammered fifths
    for i in range(6):
        pan_place(ML, MR, lyre(midi([D3, A3][i % 2]), 2.0, 0.3) * 0.35, 35.4 + i * 0.6, -0.3 + 0.12 * i, 0)
    # Hera: stately, a major sixth chord in the choir
    choir([midi(F3), midi(A3), midi(D4), midi(F4)], 38.8, 4.2, music, 'o', gain=0.6)
    for i, m in enumerate([F4, A4, D5, C5, A4]):
        pan_place(ML, MR, lyre(midi(m), 2.6, 0.6) * 0.35, 39.0 + i * 0.7, (i - 2) * 0.2, 0)
    # Athena: bright, martial: small drum & rising lyre
    for i in range(8):
        dr = drum(70, 0.5, 0.18 if i % 2 else 0.28, 0.6); place(ML, dr, 42.8 + i * beat / 2); place(MR, dr, 42.8 + i * beat / 2 + 0.0005)
    for i, m in enumerate([A3, D4, E4, F4, A4, D5]):
        pan_place(ML, MR, lyre(midi(m), 1.8, 0.8) * 0.33, 43.0 + i * 0.5, 0.3 - 0.12 * i, 0)
    # ---------------- V. 46.6-53.4: the cave: the music drains away; a slow heartbeat; descending lyre
    strings([midi(D2), midi(Eb3 - 12 + 12)], 46.6, 7.4, music, gain=0.45, att=2.0, rel=1.5, cutoff=420)
    for i in range(7):
        hb = drum(42, 1.0, 0.35 + 0.05 * i, 0.15); place(ML, hb, 47.0 + i * 0.95); place(MR, hb, 47.0 + i * 0.95 + 0.0005)
        hb2 = drum(40, 0.8, 0.2 + 0.03 * i, 0.1); place(ML, hb2, 47.25 + i * 0.95); place(MR, hb2, 47.25 + i * 0.95 + 0.0005)
    for i, m in enumerate([D5, C5, A4, F4, Eb4, D4]):
        pan_place(ML, MR, lyre(midi(m), 2.8, 0.35) * 0.3, 47.4 + i * 0.9, 0, 0)

    # ---------------- VI. 53.4-80.6: the Underworld: D phrygian, low male choir, slow toms
    strings([midi(D2 - 12 + 12), midi(A2)], 53.6, 27.0, music, gain=0.5, att=3.0, rel=3.0, cutoff=380)
    choir([midi(D3), midi(A3)], 55.0, 5.0, music, 'u', gain=0.6)                 # Hades
    choir([midi(D3), midi(Eb3), midi(A3)], 60.0, 5.8, music, 'o', gain=0.45)        # the Styx: the phrygian second
    for i, (m, st) in enumerate([(D4, 55.4), (Eb4, 56.6), (D4, 57.8), (A3, 59.0), (Bb3, 61.0), (A3, 62.4), (D4, 64.0)]):
        pan_place(ML, MR, lyre(midi(m), 3.5, 0.3) * 0.32, st, (i % 3 - 1) * 0.3, 0)
    # Cerberus: war drums close in; the gate
    for i in range(12):
        st = 65.6 + i * beat
        dr = drum(44 if i % 4 == 0 else 52, 1.6, 0.5 if i % 4 == 0 else 0.28, 0.4); place(ML, dr, st); place(MR, dr, st + 0.0005)
    strings([midi(D3), midi(Eb3), midi(A3)], 65.6, 4.6, music, gain=0.55, att=0.5, rel=1.2, cutoff=1600, brass=True)
    hit = drum(34, 3.5, 1.0, 0.6); place(ML, hit, 69.95); place(MR, hit, 69.955)
    # the asphodel meadow: a wordless, hollow choir
    choir([midi(A3), midi(D4), midi(F4)], 70.0, 5.4, music, 'u', gain=0.55, spread=0.9)
    for i, m in enumerate([A4, F4, D4, Eb4, D4]):
        pan_place(ML, MR, lyre(midi(m), 3.0, 0.4) * 0.28, 70.6 + i * 0.95, (i - 2) * 0.25, 0)
    # the thrones of Hades and Persephone: solemn brass & full choir, the pomegranate's major third
    timpani_roll(74.0, 1.2, music, 73.4, 0.3)
    choir([midi(D3), midi(A3), midi(D4), midi(F4)], 75.0, 5.4, music, 'a', gain=0.85, spread=0.9)
    strings([midi(D2), midi(A2), midi(D3), midi(F3)], 75.0, 5.4, music, gain=0.6, att=0.5, rel=1.6, cutoff=2600, brass=True)
    choir([midi(D4), midi(F4 + 1), midi(A4)], 77.8, 2.8, music, 'a', gain=0.45, spread=0.5)    # Persephone: a ray of spring

    # ---------------- VII. 80.6-90: the reveal: grand D major (Picardy), timpani, the lyre's farewell
    timpani_roll(80.6, 1.5, music, 73.4, 0.5)
    big = drum(36, 4.0, 1.2, 0.5); place(ML, big, 82.0); place(MR, big, 82.005)
    choir([midi(D3), midi(A3), midi(D4), midi(F4 + 1), midi(A4)], 82.0, 6.6, music, 'a', gain=1.05, spread=0.9)
    strings([midi(D2), midi(A2), midi(D3), midi(F4 + 1)], 82.0, 6.8, music, gain=0.7, att=0.4, rel=3.0, cutoff=3500, brass=True)
    strings([midi(A4), midi(D5), midi(F4 + 13)], 82.2, 6.4, music, gain=0.35, att=1.5, rel=3.0, cutoff=6000)
    for i, m in enumerate([D4, F4 + 1, A4, D5, A4, F4 + 1, D5, 76]):
        pan_place(ML, MR, lyre(midi(m), 4.0, 0.6) * 0.4, 82.8 + i * 0.36, (i % 3 - 1) * 0.4, 0)
    for i, m in enumerate([A4, F4 + 1, D4, D5]):
        pan_place(ML, MR, lyre(midi(m), 3.0, 0.4) * 0.35, 87.3 + i * 0.42, 0, 0.0004)

    fade = np.clip(t / 0.8, 0, 1) * np.clip((DUR - t) / 0.5, 0, 1)
    ML *= fade; MR *= fade
    # the hall reverb on the island, a vast stone cavern below
    irs = reverb_ir(4.2, 3.2, 1, 0.03); irs_u = reverb_ir(6.0, 5.2, 3, 0.06)
    oL, oR = convolve_stereo(ML * over, MR * over, irs, 0.45)
    uL, uR = convolve_stereo(ML * under, MR * under, irs_u, 0.62)
    ML, MR = oL + uL, oR + uR

    # ================================================ sound design
    SL, SR_ = np.zeros(N), np.zeros(N)
    # camera speed per frame, held across the cuts (a cut is not a 1000 m/s whoosh)
    P = np.array([f['p'] for f in d['frames']]); shot = [f['shot'] for f in d['frames']]
    v = np.linalg.norm(np.diff(P, axis=0), axis=1) * 24
    for i in range(len(v)):
        if shot[i] != shot[i + 1] and i > 0: v[i] = v[i - 1]
    v = np.append(v, v[-1])
    speed = np.interp(ctl_t, path.ft, v)
    agl = path.at(path.p, ctl_t)[:, 1] - np.interp(ctl_t, path.ft, path.g)
    sp = np.interp(t, ctl_t, speed)
    near = np.interp(t, ctl_t, np.clip(1 - agl / 60, 0, 1))
    # wind on the island (speed, closeness to the ground); still cave air below
    for ch, buf in enumerate((SL, SR_)):
        w = pink(N)
        lo = lp(w, 260); mid = bp(w, 700 + 300 * ch, 0.8)
        gust = 0.7 + 0.3 * lp(rng.standard_normal(N), 0.6) * 8
        buf += (lo * 0.10 * gust + mid * 0.05 * (sp / 120) * (0.5 + near)) * (0.4 + 0.9 * np.clip(sp / 140, 0, 1.4)) * over
        buf += lp(w, 140) * 0.05 * under
    # whooshes past things in the flight
    for tw, pan, g in [(8.6, 0.0, 0.5), (10.6, 0.3, 0.4), (12.3, -0.2, 0.5), (15.0, 0.5, 0.45), (16.1, -0.4, 0.4), (20.8, 0.0, 0.5),
                       (26.6, 0.0, 0.6), (27.2, -0.6, 0.55), (28.9, 0.2, 0.6), (31.7, 0.0, 0.7), (50.6, 0.0, 0.35)]:
        n = int(1.2 * SR); tt = np.arange(n) / SR; nz = rng.standard_normal(n)
        mixk = np.exp(-((tt - 0.55) / 0.25) ** 2)
        sweep = (bp(nz, 450, 1.0) * (1 - mixk) + bp(nz, 2400, 1.0) * mixk) * np.exp(-((tt - 0.55) / 0.22) ** 2) * g * 0.5
        pan_place(SL, SR_, sweep, tw - 0.55, pan, 0)
    # colonnade column passes (Zeus' temple, 29.3-31.7 s)
    cp = path.at(path.p, ctl_t)
    for c in range(13):
        cx = 22.7 - c * 4.79
        idx = np.where((cp[:-1, 0] >= cx) & (cp[1:, 0] < cx) & (ctl_t[:-1] > 28.5) & (ctl_t[:-1] < 32.0))[0]
        for i in idx:
            n = int(0.35 * SR); tt = np.arange(n) / SR
            wh = bp(rng.standard_normal(n), 900 + 400 * rng.random(), 1.5) * np.exp(-((tt - 0.12) / 0.06) ** 2) * 0.35
            place(SR_, wh, ctl_t[i] - 0.12); place(SL, wh * 0.35, ctl_t[i] - 0.12)
    # waterfall, brazier, forge fire & hammer (spatial, island only)
    wf = lp(pink(N), 1800) * 0.6 + bp(pink(N), 300, 0.7) * 0.4
    l, r = S.spatialize(wf, d['waterfall'], path, ref=40, rolloff=1.1, maxgain=1.6); SL += l * 0.35 * over; SR_ += r * 0.35 * over
    fire = bp(pink(N), 180, 0.6) * (0.8 + 0.2 * lp(rng.standard_normal(N), 3) * 10)
    for k in range(2400):
        n = int(0.012 * SR)
        place(fire, lp(hp(rng.standard_normal(n), 1800), 7000) * np.exp(-np.arange(n) / SR * 300) * rng.uniform(0.1, 0.5), rng.uniform(0, DUR))
    l, r = S.spatialize(fire, d['brazier'], path, ref=10, rolloff=1.2, maxgain=1.3); SL += l * 0.45 * over; SR_ += r * 0.45 * over
    l, r = S.spatialize(np.roll(fire, 77777), d['forge'], path, ref=6, rolloff=1.2, maxgain=1.3); SL += l * 0.4 * over; SR_ += r * 0.4 * over
    ham = np.zeros(N)
    for i in range(5):
        place(ham, anvil(0.5), 35.7 + i * 0.62)
    l, r = S.spatialize(ham, d['forge'], path, ref=8, rolloff=1.0, maxgain=1.2); SL += l; SR_ += r
    # the lake: lapping & droplets while skimming
    lap = bp(pink(N), 500, 0.9) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.7 * t) ** 2)
    drops = np.zeros(N)
    for k in range(600):
        st = rng.choice([rng.uniform(12.6, 17.4), rng.uniform(23.2, 26.0)]); f = rng.uniform(900, 2600); n = int(0.05 * SR); tt = np.arange(n) / SR
        place(drops, np.sin(2 * np.pi * (f + 3000 * tt) * tt) * np.exp(-tt * 90) * rng.uniform(0.02, 0.07), st)
    lake_env = np.interp(t, [12.4, 13.0, 17.2, 18.0, 23.0, 23.6, 25.8, 26.4], [0, 1, 1, 0, 0, 1, 1, 0])
    SL += (lap * 0.12 + drops) * lake_env; SR_ += (lap[::-1] * 0.12 + np.roll(drops, 300)) * lake_env
    # thunder after each flash, eagles
    for fl in d['flashes']:
        sig = np.zeros(N); place(sig, thunder(5.0, 0.35), fl['t'] + 0.55)
        az, dist, _ = path.rel(np.array(fl['p']), np.array([fl['t'] + 0.5])); a = float(az[0])
        SL += sig * 0.5 * np.sqrt(0.5 - a / 2); SR_ += sig * 0.5 * np.sqrt(0.5 + a / 2)
    for tc, pan, g in [(2.2, 0.25, 0.8), (3.1, -0.1, 0.5), (34.0, 0.3, 0.6), (83.0, -0.35, 0.8)]:
        pan_place(SL, SR_, eagle_cry(1.3) * g, tc, pan, 0)
    air = bp(pink(N), 2400, 0.5) * 0.012
    SL += air * over; SR_ += np.roll(air, 1234) * over

    # ---- the Underworld
    U = d['under']
    # the Styx: slow black water, Charon's pole strokes
    styx = bp(pink(N), 320, 0.8) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.31 * t) ** 2) + 0.4 * lp(pink(N), 160)
    near_styx = np.interp(t, [53.4, 56, 59.6, 60.2, 65.0, 68.0], [0.25, 0.4, 0.5, 1.0, 1.0, 0.3])
    SL += styx * 0.16 * near_styx * under; SR_ += np.roll(styx, 999) * 0.16 * near_styx * under
    for st in [60.4, 62.6, 64.8]:
        n = int(1.2 * SR); tt = np.arange(n) / SR
        sp_ = lp(hp(rng.standard_normal(n), 400), 2500) * np.exp(-tt * 6) * 0.25 + bp(rng.standard_normal(n), 220, 2) * np.exp(-tt * 3) * 0.3
        pan_place(SL, SR_, sp_, st, -0.4, 0.0003)
    # the Phlegethon: a deep distant roar from the right of the cavern
    lava = lp(pink(N), 120) * 0.9 + bp(pink(N), 60, 0.7) * 0.6
    l, r = S.spatialize(lava, U['lava'], path, ref=120, rolloff=0.7, maxgain=1.0); SL += l * 0.4 * under; SR_ += r * 0.4 * under
    # Cerberus
    gr = np.zeros(N); place(gr, growl(4.5, 1.0, 1), 65.9); place(gr, growl(2.5, 1.3, 2), 68.0)
    l, r = S.spatialize(gr, U['cerberus'], path, ref=14, rolloff=1.0, maxgain=1.4); SL += l * under; SR_ += r * under
    # the bronze gate: a long groan as we pass
    n = int(2.0 * SR); tt = np.arange(n) / SR
    creak = bp(np.sign(np.sin(2 * np.pi * np.cumsum(38 + 14 * np.sin(2 * np.pi * 0.6 * tt)) / SR)) * (0.5 + 0.5 * rng.standard_normal(n)), 380, 3)
    creak *= np.minimum(1, tt / 0.2) * np.clip((2.0 - tt) / 0.8, 0, 1) * 0.12
    pan_place(SL, SR_, creak, 68.9, 0.1, 0.0005)
    # the shades whisper in the meadow
    for i in range(14):
        st = 69.8 + rng.uniform(0, 6.0)
        pan_place(SL, SR_, whisper(rng.uniform(1.0, 2.4), 1.0, 20 + i), st, rng.uniform(-0.8, 0.8), 0.0004)
    # cavern drips
    for k in range(70):
        st = rng.uniform(53.6, 80.4); f = rng.uniform(1400, 3200); n = int(0.08 * SR); tt = np.arange(n) / SR
        pan_place(SL, SR_, np.sin(2 * np.pi * (f + 2500 * tt) * tt) * np.exp(-tt * 70) * rng.uniform(0.03, 0.08), st, rng.uniform(-0.9, 0.9), 0)

    sfx_fade = np.clip(t / 0.6, 0, 1) * np.interp(t, [0, 88.4, 89.6, 90.0], [1, 1, 0.15, 0.0])
    # dips through the black transitions
    sfx_fade *= np.interp(t, [52.6, 53.4, 54.4], [1, 0.25, 1]) * np.interp(t, [79.8, 80.6, 81.6], [1, 0.3, 1])
    SL *= sfx_fade; SR_ *= sfx_fade
    irs2 = reverb_ir(2.0, 1.4, 5, 0.01)
    oL, oR = convolve_stereo(SL * over, SR_ * over, irs2, 0.18)
    uL, uR = convolve_stereo(SL * under, SR_ * under, irs_u, 0.5)
    SL, SR_ = oL + uL, oR + uR

    L = hp(ML * 0.9 + SL, 28); R = hp(MR * 0.9 + SR_, 28)
    peak = np.percentile(np.abs(np.concatenate([L, R])), 99.995)
    L /= peak; R /= peak
    drive = 1.6
    L = np.tanh(L * drive) / np.tanh(drive) * 0.89; R = np.tanh(R * drive) / np.tanh(drive) * 0.89
    st = np.stack([L, R], -1)
    wavfile.write(out, SR, (st * 32767).astype(np.int16))
    print('wrote', out, 'peak', np.max(np.abs(st)), 'rms', np.sqrt(np.mean(st ** 2)))


if __name__ == '__main__':
    main()
