"""OLYMPUS - original score and spatial sound design, synthesized from scratch with numpy/scipy.

Everything here is generated: Karplus-Strong lyre, formant-synthesized choir, detuned string/brass
swells, taiko-like drums, timpani, wind, waterfall, lake, fire, thunder and an eagle's cry.
Sound sources are spatialised against the exported camera path (azimuth panning, ITD, distance).

usage: python3 audio/synth.py out/camera_path.json out/olympus_audio.wav
"""
import json
import sys
import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 48000
DUR = 24.0
N = int(SR * DUR)
rng = np.random.default_rng(7)
t = np.arange(N) / SR


def env_adsr(n, a, d, s, r, sustain_len):
    a_n, d_n, r_n, s_n = int(a * SR), int(d * SR), int(r * SR), int(sustain_len * SR)
    e = np.concatenate([np.linspace(0, 1, max(a_n, 1), endpoint=False), np.linspace(1, s, max(d_n, 1), endpoint=False),
                        np.full(max(s_n, 0), s), np.linspace(s, 0, max(r_n, 1))])
    return np.pad(e, (0, max(0, n - len(e))))[:n]


def place(buf, sig, start):
    i = int(start * SR)
    if i >= len(buf):
        return
    j = min(len(buf), i + len(sig))
    buf[i:j] += sig[:j - i]


def midi(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def lp(x, fc, order=2):
    b, a = signal.butter(order, min(fc / (SR / 2), 0.99), 'low')
    return signal.lfilter(b, a, x)


def hp(x, fc, order=2):
    b, a = signal.butter(order, fc / (SR / 2), 'high')
    return signal.lfilter(b, a, x)


def bp(x, f0, q):
    b, a = signal.iirpeak(f0 / (SR / 2), q)
    return signal.lfilter(b, a, x)


def pink(n):
    w = rng.standard_normal(n)
    b = [0.049922035, -0.095993537, 0.050612699, -0.004408786]
    a = [1, -2.494956002, 2.017265875, -0.522189400]
    return signal.lfilter(b, a, w) * 6


# ------------------------------------------------------------------ instruments
def lyre(freq, dur=3.5, bright=0.5):
    """Karplus-Strong plucked string with a body resonance."""
    n = int(dur * SR)
    period = int(SR / freq)
    buf = rng.uniform(-1, 1, period) * np.hanning(period) ** 0.3
    buf = lp(buf, 2000 + 5000 * bright, 1)
    out = np.zeros(n)
    damp = 0.996
    ring = buf.copy()
    idx = 0
    for i in range(n):
        out[i] = ring[idx]
        nxt = (idx + 1) % period
        ring[idx] = damp * 0.5 * (ring[idx] + ring[nxt])
        idx = nxt
    out = out + 0.25 * bp(out, 220, 3) + 0.15 * bp(out, 480, 4)
    out *= np.exp(-np.arange(n) / SR * 0.6)
    return out * 0.5


def voice(freq, dur, vowel='a', vib=5.2, att=0.8, rel=1.2, seed=0):
    """Choir voice: band-limited glottal pulse through vowel formants, with vibrato & jitter."""
    n = int(dur * SR)
    tt = np.arange(n) / SR
    r = np.random.default_rng(seed)
    jitter = lp(r.standard_normal(n), 3) * 30
    f = freq * (1 + 0.006 * np.sin(2 * np.pi * vib * tt + r.uniform(0, 6)) * np.clip(tt / 0.8, 0, 1) + 0.002 * jitter)
    ph = np.cumsum(f) / SR
    src = np.zeros(n)
    for k in range(1, 24):
        if freq * k > 9000:
            break
        src += np.sin(2 * np.pi * k * ph + r.uniform(0, 6)) / k ** 1.1
    src += 0.04 * r.standard_normal(n)  # breath
    F = {'a': [(800, 1.0, 10), (1150, 0.5, 12), (2900, 0.25, 14), (3900, 0.1, 15)],
         'o': [(450, 1.0, 10), (800, 0.4, 12), (2830, 0.15, 14), (3800, 0.08, 15)],
         'u': [(325, 1.0, 10), (700, 0.25, 12), (2530, 0.1, 14)]}[vowel]
    out = sum(g * bp(src, fr, q) for fr, g, q in F)
    return out * env_adsr(n, att, 0.3, 0.85, rel, dur - att - 0.3 - rel) * 0.5


def choir(freqs, start, dur, buf, vowel='a', gain=1.0, spread=0.6):
    L, R = buf
    for i, fq in enumerate(freqs):
        for d in range(3):  # 3 singers per part, detuned
            v = voice(fq * (1 + (d - 1) * 0.004), dur, vowel, seed=hash((fq, d, start)) % 1000) * gain / len(freqs)
            pan = (i / max(1, len(freqs) - 1) - 0.5) * spread + (d - 1) * 0.15
            place(L, v * np.sqrt(0.5 - pan / 2), start)
            place(R, v * np.sqrt(0.5 + pan / 2), start + 0.0004 * (d + 1))


def strings(freqs, start, dur, buf, gain=1.0, att=1.5, rel=2.0, cutoff=2500, brass=False):
    L, R = buf
    n = int(dur * SR)
    tt = np.arange(n) / SR
    for i, fq in enumerate(freqs):
        acc = np.zeros(n)
        for d in range(5):
            det = 1 + (d - 2) * (0.0035 if not brass else 0.002)
            ph = np.cumsum(np.full(n, fq * det) * (1 + 0.003 * np.sin(2 * np.pi * 5.5 * tt + d))) / SR
            acc += 2 * (ph % 1.0) - 1  # saw
        e = env_adsr(n, att, 0.5, 0.9, rel, dur - att - 0.5 - rel)
        if brass:   # filter opens with the envelope: crossfade a dark and a bright version
            y = lp(acc, cutoff * 0.25, 2) * (1 - e) + lp(acc, cutoff, 2) * e
        else:
            y = lp(acc, cutoff, 2)
        y *= e * gain / (5 * len(freqs))
        pan = (i / max(1, len(freqs) - 1) - 0.5) * 0.8
        place(L, y * np.sqrt(0.5 - pan / 2), start)
        place(R, y * np.sqrt(0.5 + pan / 2), start)


def drum(freq=55, dur=1.6, gain=1.0, noise=0.25):
    n = int(dur * SR)
    tt = np.arange(n) / SR
    f = freq * (1 + 1.2 * np.exp(-tt * 30))
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 3.2)
    skin = lp(rng.standard_normal(n), 900) * np.exp(-tt * 25) * noise
    return (body + skin) * gain


def timpani_roll(start, dur, buf, freq=73.4, gain=0.5):
    L, R = buf
    k = 0.0
    while k < dur:
        a = gain * (0.3 + 0.7 * (k / dur) ** 1.5)
        d = drum(freq, 1.2, a * 0.5, 0.4)
        place(L, d, start + k); place(R, d * 0.9, start + k + 0.0007)
        k += 0.055 + 0.01 * rng.random()


def eagle_cry(dur=1.3):
    """Two-part raptor scream: harsh FM chirp descending, with rough harmonics."""
    n = int(dur * SR)
    tt = np.arange(n) / SR
    f0 = 2600 * np.exp(-tt * 0.9) + 1500 + 200 * np.sin(2 * np.pi * 31 * tt)
    ph = np.cumsum(f0) / SR
    mod = np.sin(2 * np.pi * ph * 0.5) * 2.5
    y = np.sin(2 * np.pi * ph + mod) + 0.3 * np.sin(4 * np.pi * ph + mod * 0.5)
    y += 0.15 * hp(rng.standard_normal(n), 3000)
    e = np.minimum(1, tt / 0.04) * np.exp(-tt * 2.4) * (1 + 0.5 * np.sin(2 * np.pi * 13 * tt))
    return y * e * 0.25


def thunder(dur=5.0, close=0.5):
    n = int(dur * SR)
    tt = np.arange(n) / SR
    crack = hp(rng.standard_normal(n), 800) * np.exp(-tt * 18) * close
    rumble = lp(pink(n), 140, 2) * (np.minimum(1, tt / 0.15)) * np.exp(-tt * 0.9)
    rumble *= 1 + 0.6 * lp(np.abs(rng.standard_normal(n)), 4)
    mid = lp(hp(rng.standard_normal(n), 200), 900) * np.exp(-tt * 3) * 0.3
    return crack * 0.5 + rumble * 2.5 + mid


# ------------------------------------------------------------------ spatial helpers
class Path:
    def __init__(self, d):
        fr = d['frames']
        self.ft = np.array([f['t'] for f in fr])
        self.p = np.array([f['p'] for f in fr])
        self.l = np.array([f['l'] for f in fr])
        self.g = np.array([f['ground'] for f in fr])

    def at(self, arr, ts):
        return np.stack([np.interp(ts, self.ft, arr[:, c]) for c in range(arr.shape[1])], -1)

    def rel(self, src, ts):
        """azimuth (-1 left .. 1 right), distance of world point(s) from the camera over times ts"""
        p, l = self.at(self.p, ts), self.at(self.l, ts)
        fwd = l - p
        fwd /= np.linalg.norm(fwd, axis=-1, keepdims=True)
        right = np.cross(fwd, [0, 1, 0])
        right /= np.linalg.norm(right, axis=-1, keepdims=True) + 1e-9
        v = np.asarray(src) - p
        dist = np.linalg.norm(v, axis=-1)
        az = np.sum(v * right, -1) / (dist + 1e-6)
        front = np.sum(v * fwd, -1) / (dist + 1e-6)
        return az, dist, front

    def speed(self, ts):
        p0, p1 = self.at(self.p, ts - 0.02), self.at(self.p, ts + 0.02)
        return np.linalg.norm(p1 - p0, axis=-1) / 0.04


def spatialize(mono, src, path, ref=30.0, rolloff=1.0, maxgain=1.0, lp_far=True):
    """Pan & attenuate a full-length mono signal for a static world source."""
    ctl_t = np.linspace(0, DUR, int(DUR * 100) + 1)
    az, dist, front = path.rel(src, ctl_t)
    gain = np.minimum(maxgain, (ref / np.maximum(dist, 1.0)) ** rolloff)
    gain *= 0.75 + 0.25 * np.clip(front * 0.5 + 0.5, 0, 1)   # sources behind are slightly muffled
    g = np.interp(t, ctl_t, gain)
    a = np.interp(t, ctl_t, az)
    L = mono * g * np.sqrt(np.clip(0.5 - a / 2, 0, 1))
    R = mono * g * np.sqrt(np.clip(0.5 + a / 2, 0, 1))
    # interaural time difference (up to 0.6 ms) via per-block fractional shift approximation
    itd = (np.interp(t, ctl_t, az) * 0.0006 * SR).astype(int)
    idx = np.clip(np.arange(N) - np.maximum(itd, 0), 0, N - 1)
    R = R[idx]
    idx2 = np.clip(np.arange(N) - np.maximum(-itd, 0), 0, N - 1)
    L = L[idx2]
    return L, R


def reverb_ir(dur=3.8, decay=2.6, seed=1, predelay=0.02):
    r = np.random.default_rng(seed)
    n = int(dur * SR)
    tt = np.arange(n) / SR
    irs = []
    for ch in range(2):
        x = r.standard_normal(n) * np.exp(-tt * 6.9 / decay)
        x = lp(x, 7000) * 0.6 + lp(x, 1800) * 0.4   # high frequencies decay faster
        x[:int(predelay * SR)] = 0
        irs.append(x / np.sqrt(np.sum(x ** 2)))
    return irs


def convolve_stereo(L, R, irs, wet):
    wl = signal.fftconvolve(L, irs[0])[:N]
    wr = signal.fftconvolve(R, irs[1])[:N]
    return L * (1 - wet * 0.3) + wl * wet, R * (1 - wet * 0.3) + wr * wet


# ------------------------------------------------------------------ main
def main():
    d = json.load(open(sys.argv[1]))
    out = sys.argv[2]
    path = Path(d)
    ML, MR = np.zeros(N), np.zeros(N)   # music bus
    music = (ML, MR)

    # D dorian / phrygian colours; D2 = 38
    D2, A2, D3, F3, A3, C4, D4, E4, F4, G4, A4, C5, D5 = 38, 45, 50, 53, 57, 60, 62, 64, 65, 67, 69, 72, 74

    # --- 0-4 s: drone & distant choir, lyre motif
    strings([midi(D2), midi(A2), midi(D3)], 0.0, 9.0, music, gain=0.55, att=2.5, rel=3.0, cutoff=700)
    choir([midi(A3), midi(D4), midi(F4)], 0.6, 4.6, music, 'u', gain=0.45)
    motif = [(D4, 0.4), (F4, 0.95), (A4, 1.5), (C5, 2.05), (D5, 2.6), (A4, 3.3)]
    for m, st in motif:
        s = lyre(midi(m), 3.2, 0.55) * 0.55
        pan = rng.uniform(-0.4, 0.4)
        place(ML, s * np.sqrt(0.5 - pan / 2), st); place(MR, s * np.sqrt(0.5 + pan / 2), st + 0.0003)

    # --- 4-10 s: the dive: drums, ostinato, rising strings
    bpm = 104.0; beat = 60 / bpm
    pattern = [1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 1, 0, 1]
    k = 0
    tt0 = 4.0
    while tt0 < 13.6:
        step = k % 16
        if pattern[step]:
            g = 0.55 if step in (0, 8) else 0.32
            dr = drum(48 if step in (0, 8) else 62, 1.4, g)
            place(ML, dr, tt0); place(MR, dr, tt0 + 0.0005)
        if step % 2 == 1 and tt0 > 6.0:
            hat = hp(rng.standard_normal(int(0.08 * SR)), 6000) * np.exp(-np.arange(int(0.08 * SR)) / SR * 60) * 0.05
            place(ML, hat * 0.6, tt0); place(MR, hat, tt0)
        tt0 += beat / 2
        k += 1
    ost = [D4, A3, D4, F4, E4, A3, D4, C4]
    for i in range(int((13.6 - 4.6) / (beat / 2))):
        st = 4.6 + i * beat / 2
        m = ost[i % len(ost)] + (12 if st > 10.0 else 0)
        s = lyre(midi(m), 1.4, 0.7) * (0.28 + 0.12 * min(1, (st - 4.6) / 5))
        pan = 0.35 if i % 2 else -0.35
        place(ML, s * np.sqrt(0.5 - pan / 2), st); place(MR, s * np.sqrt(0.5 + pan / 2), st)
    strings([midi(D3), midi(A3), midi(D4)], 4.0, 6.4, music, gain=0.5, att=4.0, rel=1.2, cutoff=1800)
    # riser into the reveal
    n = int(2.2 * SR); tt = np.arange(n) / SR
    rz = rng.standard_normal(n); kx = (tt / 2.2) ** 2
    riser = (lp(rz, 700) * (1 - kx) + lp(rz, 5600) * kx) * kx * 0.25
    place(ML, riser, 7.85); place(MR, riser[::-1][::-1] * 0.95, 7.86)

    # --- 10-17 s: the temple: choir & brass swell, faster lyre
    strings([midi(D2), midi(D3)], 10.0, 7.5, music, gain=0.6, att=0.3, rel=2.0, cutoff=500)
    choir([midi(D4), midi(F4), midi(A4), midi(D5)], 10.0, 3.8, music, 'a', gain=0.9)
    choir([midi(C4), midi(E4), midi(G4), midi(C5)], 13.6, 3.6, music, 'a', gain=0.85)   # C major colour (bVII)
    strings([midi(D3), midi(A3), midi(F4)], 10.0, 3.8, music, gain=0.55, att=0.25, rel=1.2, cutoff=3000, brass=True)
    strings([midi(C3 := 48), midi(G3 := 55), midi(E4)], 13.6, 3.6, music, gain=0.55, att=0.6, rel=1.4, cutoff=3000, brass=True)
    hit = drum(40, 3.0, 1.0, 0.6); place(ML, hit, 10.02); place(MR, hit, 10.025)
    # cymbal swell as we burst into the light
    n = int(1.6 * SR); tt = np.arange(n) / SR
    cym = hp(rng.standard_normal(n), 5000) * (tt / 1.6) ** 3 * 0.18 * np.clip((1.6 - tt) / 0.03, 0, 1)
    place(ML, cym, 12.05); place(MR, cym * 1.1, 12.05)
    land = drum(44, 2.5, 0.9, 0.6); place(ML, land, 13.63); place(MR, land, 13.635)

    # --- 17-22 s: the reveal: grand D major (Picardy) with timpani roll
    timpani_roll(16.0, 1.6, music, 73.4, 0.5)
    big = drum(36, 4.0, 1.2, 0.5); place(ML, big, 17.6); place(MR, big, 17.605)
    choir([midi(D3), midi(A3), midi(D4), midi(F4 + 1), midi(A4)], 17.6, 6.2, music, 'a', gain=1.05, spread=0.9)
    strings([midi(D2), midi(A2), midi(D3), midi(F4 + 1)], 17.6, 6.4, music, gain=0.7, att=0.4, rel=3.0, cutoff=3500, brass=True)
    strings([midi(A4), midi(D5), midi(F4 + 13)], 17.8, 6.0, music, gain=0.35, att=1.5, rel=3.0, cutoff=6000)
    for i, m in enumerate([D4, F4 + 1, A4, D5, A4, F4 + 1, D5, 76]):
        s = lyre(midi(m), 4.0, 0.6) * 0.4
        pan = (i % 3 - 1) * 0.4
        place(ML, s * np.sqrt(0.5 - pan / 2), 18.4 + i * 0.36); place(MR, s * np.sqrt(0.5 + pan / 2), 18.4 + i * 0.36)
    # --- 22-24 s: end card: lyre farewell over the reverb tail
    for i, m in enumerate([A4, F4 + 1, D4, D5]):
        s = lyre(midi(m), 3.0, 0.4) * 0.35
        place(ML, s, 22.2 + i * 0.42); place(MR, s, 22.2 + i * 0.42 + 0.0004)

    # music: fade-in, long hall reverb
    fade = np.clip(t / 0.8, 0, 1) * np.clip((DUR - t) / 0.4, 0, 1)
    ML *= fade; MR *= fade
    irs = reverb_ir(4.2, 3.2, 1, 0.03)
    ML, MR = convolve_stereo(ML, MR, irs, 0.45)

    # ------------------------------------------------------------ sound design bus
    SL, SR_ = np.zeros(N), np.zeros(N)
    ctl_t = np.linspace(0, DUR, int(DUR * 100) + 1)
    speed = path.speed(ctl_t)
    agl = path.at(path.p, ctl_t)[:, 1] - np.interp(ctl_t, path.ft, path.g)
    sp = np.interp(t, ctl_t, speed)
    near = np.interp(t, ctl_t, np.clip(1 - agl / 60, 0, 1))
    # wind: two decorrelated filtered noises; louder & brighter with speed and proximity to surfaces
    for ch, buf in enumerate((SL, SR_)):
        w = pink(N)
        lo = lp(w, 260); mid = bp(w, 700 + 300 * ch, 0.8)
        gust = 0.7 + 0.3 * lp(rng.standard_normal(N), 0.6) * 8
        buf += (lo * 0.10 * gust + mid * 0.05 * (sp / 120) * (0.5 + near)) * (0.4 + 0.9 * np.clip(sp / 140, 0, 1.4))
    # whooshes: column passes in the colonnade (right side), brazier, rim pop, exit
    col_x0, n_cols = 22.7, 13
    cp = path.at(path.p, ctl_t)
    for c in range(n_cols):
        cx = col_x0 - c * 4.79 - 0.0
        # time when camera x crosses column x while in corridor
        idx = np.where((cp[:-1, 0] >= cx) & (cp[1:, 0] < cx) & (ctl_t[:-1] > 11.0) & (ctl_t[:-1] < 13.8))[0]
        for i in idx:
            tc = ctl_t[i]
            n = int(0.35 * SR); tt = np.arange(n) / SR
            wh = bp(rng.standard_normal(n), 900 + 400 * rng.random(), 1.5) * np.exp(-((tt - 0.12) / 0.06) ** 2) * 0.35
            place(SR_, wh, tc - 0.12); place(SL, wh * 0.35, tc - 0.12)
    for tw, pan, g in [(4.3, 0.0, 0.5), (6.6, 0.3, 0.4), (7.9, -0.2, 0.5), (10.0, 0.0, 0.7), (10.75, -0.6, 0.55), (11.55, 0.2, 0.6), (13.65, 0.0, 0.7), (17.2, 0.2, 0.4)]:
        n = int(1.2 * SR); tt = np.arange(n) / SR
        sweep = np.zeros(n)
        nz = rng.standard_normal(n)
        lo_b, hi_b = bp(nz, 450, 1.0), bp(nz, 2400, 1.0)
        mixk = np.exp(-((tt - 0.55) / 0.25) ** 2)
        sweep = lo_b * (1 - mixk) + hi_b * mixk
        sweep *= np.exp(-((tt - 0.55) / 0.22) ** 2) * g * 0.5
        place(SL, sweep * np.sqrt(0.5 - pan / 2), tw - 0.55); place(SR_, sweep * np.sqrt(0.5 + pan / 2), tw - 0.55)

    # waterfall roar (spatial)
    wf = lp(pink(N), 1800) * 0.6 + bp(pink(N), 300, 0.7) * 0.4
    l, r = spatialize(wf, d['waterfall'], path, ref=40, rolloff=1.1, maxgain=1.6)
    SL += l * 0.35; SR_ += r * 0.35
    # lake: lapping & droplet sparkle under the skim
    lap = bp(pink(N), 500, 0.9) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.7 * t) ** 2)
    drops = np.zeros(N)
    for k in range(260):
        st = rng.uniform(7.6, 9.6); f = rng.uniform(900, 2600); n = int(0.05 * SR); tt = np.arange(n) / SR
        place(drops, np.sin(2 * np.pi * (f + 3000 * tt) * tt) * np.exp(-tt * 90) * rng.uniform(0.02, 0.08), st)
    lake_env = np.interp(t, [7.5, 7.9, 9.3, 9.7], [0, 1, 1, 0])
    SL += (lap * 0.12 + drops) * lake_env; SR_ += (lap[::-1] * 0.12 + np.roll(drops, 300)) * lake_env
    # fire: roar + crackles, spatialised at the brazier
    fire = bp(pink(N), 180, 0.6) * (0.8 + 0.2 * lp(rng.standard_normal(N), 3) * 10)
    for k in range(700):
        st = rng.uniform(0, DUR); n = int(0.012 * SR)
        place(fire, lp(hp(rng.standard_normal(n), 1800), 7000) * np.exp(-np.arange(n) / SR * 300) * rng.uniform(0.1, 0.5), st)
    l, r = spatialize(fire, d['brazier'], path, ref=10, rolloff=1.2, maxgain=1.3)
    SL += l * 0.45; SR_ += r * 0.45
    # thunder after each lightning flash, from the flash direction
    for fl in d['flashes']:
        th = thunder(5.0, 0.35)
        sig = np.zeros(N); place(sig, th, fl['t'] + 0.55)
        az, dist, _ = path.rel(np.array(fl['p']), np.array([fl['t'] + 0.5]))
        a = float(az[0])
        SL += sig * 0.5 * np.sqrt(0.5 - a / 2); SR_ += sig * 0.5 * np.sqrt(0.5 + a / 2)
    # eagle cries (intro & finale), panned to where the bird is on screen
    for tc, pan, g in [(1.7, 0.25, 0.8), (2.55, -0.1, 0.5), (17.7, -0.35, 0.8)]:
        c = eagle_cry(1.3) * g
        place(SL, c * np.sqrt(0.5 - pan / 2), tc); place(SR_, c * np.sqrt(0.5 + pan / 2), tc)
    # doves' wing flutter around the temple during the orbit
    flut = bp(rng.standard_normal(N), 1400, 2) * (0.5 + 0.5 * np.sign(np.sin(2 * np.pi * 14 * t))) * 0.05
    l, r = spatialize(flut, d['temple'], path, ref=45, rolloff=1.0, maxgain=1.0)
    SL += l; SR_ += r
    # high-altitude air bed
    air = bp(pink(N), 2400, 0.5) * 0.012
    SL += air; SR_ += np.roll(air, 1234)

    sfx_fade = np.clip(t / 0.6, 0, 1) * np.interp(t, [0, 22.0, 23.6, 24.0], [1, 1, 0.15, 0.0])
    SL *= sfx_fade; SR_ *= sfx_fade
    irs2 = reverb_ir(2.0, 1.4, 5, 0.01)
    SL, SR_ = convolve_stereo(SL, SR_, irs2, 0.18)

    # ------------------------------------------------------------ mix & master
    L = ML * 0.9 + SL * 1.0
    R = MR * 0.9 + SR_ * 1.0
    # gentle bus EQ: remove sub rumble below 28 Hz, tame harshness
    L = hp(L, 28); R = hp(R, 28)
    peak = max(np.max(np.abs(L)), np.max(np.abs(R)))
    L /= peak; R /= peak
    drive = 1.6
    L = np.tanh(L * drive) / np.tanh(drive); R = np.tanh(R * drive) / np.tanh(drive)
    L *= 0.89; R *= 0.89   # about -1 dBFS
    st = np.stack([L, R], -1)
    wavfile.write(out, SR, (st * 32767).astype(np.int16))
    print('wrote', out, 'peak', np.max(np.abs(st)), 'rms', np.sqrt(np.mean(st ** 2)))


if __name__ == '__main__':
    main()
