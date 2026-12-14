// OLYMPUS walk mode — spatial soundscape built with the Web Audio API.
// Continuous beds (wind, waterfall, lake, fire) are synthesised from noise in the browser; the score loop
// and the eagle / thunder one-shots were synthesised offline by audio/walk_music.py.
import { LAKE, OUTLET_X } from './world.js';

const LOOP = 72;   // must match audio/walk_music.py

function noiseBuffer(ac, seconds, kind = 'white', seed = 1) {
  const n = Math.floor(ac.sampleRate * seconds), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
  let s = seed >>> 0; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  let last = 0, b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < n; i++) {
    const w = rnd();
    if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    else if (kind === 'pink') { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22; }
    else d[i] = w;
  }
  // crossfade the ends so the buffer loops without a click
  const f = Math.min(2048, n >> 2);
  for (let i = 0; i < f; i++) { const a = i / f; d[i] = d[i] * a + d[n - f + i] * (1 - a); }
  return b;
}

// a 6 s loop of wood-fire crackle: random pops and hiss bursts with fast decays
function crackleBuffer(ac) {
  const n = ac.sampleRate * 6, b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
  let s = 99; const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  let t = 0;
  while (t < n - ac.sampleRate * 0.05) {
    const big = r() < 0.12, len = Math.floor(ac.sampleRate * (big ? 0.012 : 0.004) * (0.5 + r())), amp = (big ? 0.9 : 0.35) * (0.4 + 0.6 * r());
    let lp = 0;
    for (let i = 0; i < len; i++) { const w = r() * 2 - 1; lp += (w - lp) * (big ? 0.35 : 0.8); d[t + i] += lp * amp * Math.exp(-i / (len * 0.25)); }
    t += Math.floor(ac.sampleRate * (0.015 + r() * (r() < 0.2 ? 0.35 : 0.09)));
  }
  return b;
}

export class WalkAudio {
  constructor() {
    this.ready = false; this.muted = false;
    this.nextCry = 12; this.stepToggle = 0;
  }

  async start(base = 'assets/audio/') {
    if (this.ac) { this.ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = this.ac = new AC({ latencyHint: 'interactive' });
    const master = this.master = ac.createGain(); master.gain.value = 0.9;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
    master.connect(comp).connect(ac.destination);
    this.sfx = ac.createGain(); this.sfx.connect(master);
    this.musicGain = ac.createGain(); this.musicGain.gain.value = 0.0; this.musicGain.connect(master);
    const hrtf = !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    this.panModel = hrtf ? 'HRTF' : 'equalpower';

    // two ambience buses: the island (wind, falls, lake, fire) and the Underworld (drone, rivers, the hound)
    this.over = ac.createGain(); this.over.connect(this.sfx);
    this.under = ac.createGain(); this.under.gain.value = 0; this.under.connect(this.sfx);
    const white = noiseBuffer(ac, 4, 'white', 3), brown = noiseBuffer(ac, 6, 'brown', 5), pink = noiseBuffer(ac, 5, 'pink', 7);
    this.white = white;
    const loopSrc = (buf, rate = 1) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.start(ac.currentTime + Math.random() * 0.1); return s; };
    const panner = (x, y, z, ref = 20, roll = 1, max = 4000) => {
      const p = ac.createPanner(); p.panningModel = this.panModel; p.distanceModel = 'inverse';
      p.refDistance = ref; p.rolloffFactor = roll; p.maxDistance = max;
      if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
      return p;
    };
    this.panner = panner;

    // wind: brown noise through a wandering band-pass, plus a thin whistle layer for gusts
    const wsrc = loopSrc(brown);
    this.windBP = ac.createBiquadFilter(); this.windBP.type = 'bandpass'; this.windBP.frequency.value = 420; this.windBP.Q.value = 0.6;
    this.windGain = ac.createGain(); this.windGain.gain.value = 0.0;
    wsrc.connect(this.windBP).connect(this.windGain).connect(this.over);
    const whs = loopSrc(pink, 0.93);
    this.whistleBP = ac.createBiquadFilter(); this.whistleBP.type = 'bandpass'; this.whistleBP.frequency.value = 1500; this.whistleBP.Q.value = 9;
    this.whistleGain = ac.createGain(); this.whistleGain.gain.value = 0.0;
    whs.connect(this.whistleBP).connect(this.whistleGain).connect(this.over);

    // waterfall: roar at the plunge pool, a brighter hiss at the lip
    const wf = (x, y, z, lpF, hpF, g, rate) => {
      const s = loopSrc(white, rate); const l = ac.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = lpF;
      const h = ac.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = hpF; const gn = ac.createGain(); gn.gain.value = g;
      s.connect(l).connect(h).connect(gn).connect(panner(x, y, z, 28, 1.1)).connect(this.over);
    };
    wf(OUTLET_X + 14, LAKE.y - 125, LAKE.z - 17, 1400, 60, 1.3, 1.0); // the springs' plunge
    wf(OUTLET_X + 2, LAKE.y - 4, LAKE.z, 5200, 900, 0.2, 0.97); // the thin lake ribbon at its brink
    wf(OUTLET_X + 6, LAKE.y - 38, LAKE.z - 17, 3000, 300, 0.6, 0.98); // the jet bursting from the cave
    const pool = loopSrc(brown, 0.8); const pg = ac.createGain(); pg.gain.value = 1.2;
    pool.connect(pg).connect(panner(OUTLET_X + 18, LAKE.y - 125, LAKE.z - 17, 40, 1)).connect(this.over);

    // lake: soft lapping that follows the nearest shore point
    const lk = loopSrc(pink, 0.6); this.lakeBP = ac.createBiquadFilter(); this.lakeBP.type = 'bandpass'; this.lakeBP.frequency.value = 520; this.lakeBP.Q.value = 1.4;
    this.lakeAM = ac.createGain(); this.lakeAM.gain.value = 0.0; this.lakePan = panner(LAKE.x, LAKE.y, LAKE.z, 6, 1.4);
    lk.connect(this.lakeBP).connect(this.lakeAM).connect(this.lakePan).connect(this.over);

    // fire at the brazier: crackle + low roar
    const fp = this.firePos;
    if (fp) {
      const fpan = panner(fp.x, fp.y, fp.z, 3.5, 1.3);
      const cr = loopSrc(crackleBuffer(ac)); const cg = ac.createGain(); cg.gain.value = 0.9; const ch = ac.createBiquadFilter(); ch.type = 'highpass'; ch.frequency.value = 500;
      cr.connect(ch).connect(cg).connect(fpan);
      const ro = loopSrc(brown, 1.3); const rl = ac.createBiquadFilter(); rl.type = 'lowpass'; rl.frequency.value = 320; const rg = ac.createGain(); rg.gain.value = 1.4;
      ro.connect(rl).connect(rg).connect(fpan);
      fpan.connect(this.over);
    }

    // the Underworld: a low drone breathing in the cavern, the Styx sliding past, the roar of the fire river
    {
      const dg = ac.createGain(); dg.gain.value = 0.05; const dl = ac.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 260;
      for (const [f, d] of [[55, -4], [82.4, 5], [110.3, -9]]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d; o.connect(dl); o.start(); }
      const lfo = ac.createOscillator(); lfo.frequency.value = 0.07; const lg = ac.createGain(); lg.gain.value = 0.025; lfo.connect(lg).connect(dg.gain); lfo.start();
      dl.connect(dg).connect(this.under);
      const rb = loopSrc(brown, 0.5); const rl = ac.createBiquadFilter(); rl.type = 'lowpass'; rl.frequency.value = 90; const rg = ac.createGain(); rg.gain.value = 0.7;
      rb.connect(rl).connect(rg).connect(this.under);
      const sx = loopSrc(pink, 0.55); const sb = ac.createBiquadFilter(); sb.type = 'bandpass'; sb.frequency.value = 380; sb.Q.value = 0.9; const sg = ac.createGain(); sg.gain.value = 0.55;
      this.styxPan = panner(0, -1, -70, 10, 1.2); sx.connect(sb).connect(sg).connect(this.styxPan).connect(this.under);
      const fr = loopSrc(brown, 1.1); const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 300; const fg = ac.createGain(); fg.gain.value = 1.6;
      this.firePan = panner(150, 0, 0, 14, 1.1); fr.connect(fl).connect(fg).connect(this.firePan);
      const fc = loopSrc(crackleBuffer(ac), 0.8); const fcg = ac.createGain(); fcg.gain.value = 0.5; fc.connect(fcg).connect(this.firePan);
      this.firePan.connect(this.under);
      this.nextGrowl = 0;
    }

    // decoded one-shots + score
    const load = async (f) => { try { const r = await fetch(base + f); return await ac.decodeAudioData(await r.arrayBuffer()); } catch (e) { console.warn('audio', f, e); return null; } };
    [this.eagleBuf, this.thunderBuf] = await Promise.all([load('eagle.m4a'), load('thunder.m4a')]);
    load('music_loop.m4a').then((buf) => {
      if (!buf) return;
      const s = ac.createBufferSource(); s.buffer = buf; s.loop = true;
      // loop a window in the middle of the two identical cycles: seamless whatever the codec delay is
      s.loopStart = LOOP * 0.5; s.loopEnd = LOOP * 1.5;
      s.connect(this.musicGain); s.start(ac.currentTime + 0.05, LOOP * 0.5);
      this.musicGain.gain.setTargetAtTime(this.musicLevel ?? 0.55, ac.currentTime + 0.5, 2.5);
    });
    this.ready = true;
  }

  // 'over' | 'under': crossfade the ambience; the Olympian music withdraws below
  setRealm(r) {
    this.realm = r; if (!this.ac) return;
    const now = this.ac.currentTime, u = r === 'under';
    this.over.gain.setTargetAtTime(u ? 0 : 1, now, 0.6); this.under.gain.setTargetAtTime(u ? 1 : 0, now, 0.8);
    this.musicGain.gain.setTargetAtTime((this.musicLevel ?? 0.5) * (u ? 0.3 : 1), now, 1.0);
  }
  // a hound's growl from deep in three throats
  growl(pos) {
    const ac = this.ac, now = ac.currentTime, out = this.panner(pos.x, pos.y, pos.z, 8, 1.2); out.connect(this.under);
    for (let k = 0; k < 3; k++) {
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(58 + k * 9 + Math.random() * 6, now); o.frequency.linearRampToValueAtTime(46 + k * 7, now + 1.6);
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420 + k * 120;
      const am = ac.createGain(); am.gain.value = 0;
      const n = ac.createBufferSource(); n.buffer = this.white; n.playbackRate.value = 0.05 + k * 0.01; n.loop = true;
      const ng = ac.createGain(); ng.gain.value = 0.8; n.connect(ng).connect(am.gain);
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, now + k * 0.12); g.gain.linearRampToValueAtTime(0.32, now + k * 0.12 + 0.25); g.gain.linearRampToValueAtTime(0.0001, now + 1.8 + k * 0.1);
      o.connect(lp).connect(am).connect(g).connect(out); o.start(now); o.stop(now + 2.1); n.start(now); n.stop(now + 2.1);
    }
  }

  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ac.currentTime, 0.1); }
  setMusic(v) { this.musicLevel = v; if (this.musicGain) this.musicGain.gain.setTargetAtTime(v * (this.realm === 'under' ? 0.3 : 1), this.ac.currentTime, 0.3); }

  // per-frame: listener pose and ambience levels
  update(dt, t, cam, st) {
    if (!this.ready) return;
    const ac = this.ac, L = ac.listener, now = ac.currentTime;
    const p = cam.position, f = st.fwd, u = st.up;
    if (L.positionX) {
      L.positionX.setTargetAtTime(p.x, now, 0.02); L.positionY.setTargetAtTime(p.y, now, 0.02); L.positionZ.setTargetAtTime(p.z, now, 0.02);
      L.forwardX.setTargetAtTime(f.x, now, 0.02); L.forwardY.setTargetAtTime(f.y, now, 0.02); L.forwardZ.setTargetAtTime(f.z, now, 0.02);
      L.upX.setTargetAtTime(u.x, now, 0.02); L.upY.setTargetAtTime(u.y, now, 0.02); L.upZ.setTargetAtTime(u.z, now, 0.02);
    } else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }

    // wind: stronger high up, in the open and when flying fast; gusts wander slowly
    const gust = 0.5 + 0.5 * Math.sin(t * 0.23) * Math.sin(t * 0.071 + 1.3);
    const exposure = Math.min(1, Math.max(0, (p.y - st.ground - 1) / 60)) * 0.5 + 0.5 * Math.min(1, Math.max(0, (p.y - 1480) / 200));
    const speed = Math.min(1, st.speed / 45);
    const wg = (0.05 + 0.10 * gust + 0.18 * exposure + 0.45 * speed * speed) * (st.indoor ? 0.35 : 1);
    this.windGain.gain.setTargetAtTime(wg, now, 0.25);
    this.windBP.frequency.setTargetAtTime(300 + 500 * gust + 900 * speed, now, 0.4);
    this.whistleGain.gain.setTargetAtTime((0.012 + 0.05 * speed) * gust * (0.3 + exposure), now, 0.4);
    this.whistleBP.frequency.setTargetAtTime(1200 + 900 * gust + 1200 * speed, now, 0.5);

    // lake shore: nearest point of the shoreline ellipse
    const dx = (p.x - LAKE.x) / LAKE.rx, dz = (p.z - LAKE.z) / LAKE.rz, dl = Math.hypot(dx, dz) || 1;
    const sx = LAKE.x + dx / dl * LAKE.rx * 0.97, sz = LAKE.z + dz / dl * LAKE.rz * 0.97;
    const lp = this.lakePan; if (lp.positionX) { lp.positionX.setTargetAtTime(sx, now, 0.1); lp.positionY.setTargetAtTime(LAKE.y, now, 0.1); lp.positionZ.setTargetAtTime(sz, now, 0.1); } else lp.setPosition(sx, LAKE.y, sz);
    const lap = 0.55 + 0.45 * Math.sin(t * 1.7) * Math.sin(t * 0.63 + 2.0);
    this.lakeAM.gain.setTargetAtTime(0.35 * lap, now, 0.15);

    // the Underworld's rivers follow the listener along their banks; the hound growls at the living
    if (st.under) {
      const setP = (pn, v) => { if (pn.positionX) { pn.positionX.setTargetAtTime(v.x, now, 0.1); pn.positionY.setTargetAtTime(v.y, now, 0.1); pn.positionZ.setTargetAtTime(v.z, now, 0.1); } else pn.setPosition(v.x, v.y, v.z); };
      setP(this.styxPan, st.under.styx); setP(this.firePan, st.under.fire);
      if (st.under.growl && t > this.nextGrowl) { this.nextGrowl = t + 2.6 + Math.random() * 2.5; this.growl(st.under.cerb); }
      return;
    }
    // an eagle calls now and then, from wherever it is circling
    if (t > this.nextCry && this.eagleBuf && st.eagles?.length) {
      this.nextCry = t + 14 + Math.random() * 22;
      let best = null, bd = 1e9; for (const e of st.eagles) { const d = e.position.distanceTo(p); if (d < bd) { bd = d; best = e; } }
      if (best && bd < 600) this.oneShot(this.eagleBuf, best.position, 0.9, 40, 0.95 + Math.random() * 0.1);
    }
  }

  oneShot(buf, pos, gain = 1, ref = 30, rate = 1, delay = 0) {
    if (!buf || !this.ac) return;
    const s = this.ac.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
    const g = this.ac.createGain(); g.gain.value = gain;
    const p = pos ? this.panner(pos.x, pos.y, pos.z, ref, 1, 20000) : null;
    s.connect(g); if (p) g.connect(p).connect(this.sfx); else g.connect(this.sfx);
    s.start(this.ac.currentTime + delay);
  }

  thunder(pos, dist) {
    // light travels instantly, sound at 343 m/s; distant strikes are duller and quieter
    if (!this.thunderBuf) return;
    const s = this.ac.createBufferSource(); s.buffer = this.thunderBuf; s.playbackRate.value = 0.85 + Math.random() * 0.2;
    const lpf = this.ac.createBiquadFilter(); lpf.type = 'lowpass'; lpf.frequency.value = Math.max(260, 4000 - dist * 2.2);
    const g = this.ac.createGain(); g.gain.value = Math.min(1.4, 900 / Math.max(300, dist));
    s.connect(lpf).connect(g).connect(this.sfx); s.start(this.ac.currentTime + dist / 343);
  }

  // footstep on a given surface: 'grass' | 'stone' | 'water' | 'gravel'; land = heavier landing after a fall/jump
  footstep(surface, land = 0) {
    if (!this.ready) return;
    const ac = this.ac, now = ac.currentTime;
    const s = ac.createBufferSource(); s.buffer = this.white; s.playbackRate.value = 0.9 + Math.random() * 0.25;
    const off = Math.random() * 3;
    const f1 = ac.createBiquadFilter(), f2 = ac.createBiquadFilter(), g = ac.createGain();
    let dur = 0.09, amp = 0.16;
    if (surface === 'stone') { f1.type = 'lowpass'; f1.frequency.value = 1800; f2.type = 'peaking'; f2.frequency.value = 180; f2.gain.value = 9; dur = 0.06; amp = 0.22; }
    else if (surface === 'water') { f1.type = 'bandpass'; f1.frequency.value = 700 + Math.random() * 400; f1.Q.value = 0.8; f2.type = 'lowpass'; f2.frequency.value = 3000; dur = 0.28; amp = 0.3; }
    else if (surface === 'gravel') { f1.type = 'bandpass'; f1.frequency.value = 2600; f1.Q.value = 0.7; f2.type = 'highpass'; f2.frequency.value = 600; dur = 0.12; amp = 0.2; }
    else { f1.type = 'bandpass'; f1.frequency.value = 3200 + Math.random() * 1200; f1.Q.value = 0.9; f2.type = 'highpass'; f2.frequency.value = 1200; dur = 0.13; amp = 0.11; }
    amp *= 1 + land * 1.5; dur *= 1 + land * 0.5;
    g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(amp, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    s.connect(f1).connect(f2).connect(g).connect(this.sfx);
    s.start(now, off, dur + 0.05);
    if (surface === 'stone' || land > 0) {   // body thump
      const o = ac.createOscillator(), og = ac.createGain(); o.frequency.setValueAtTime(110 + land * 20, now); o.frequency.exponentialRampToValueAtTime(48, now + 0.08);
      og.gain.setValueAtTime(0.0001, now); og.gain.linearRampToValueAtTime(0.12 * (1 + land * 2), now + 0.005); og.gain.exponentialRampToValueAtTime(0.0005, now + 0.12);
      o.connect(og).connect(this.sfx); o.start(now); o.stop(now + 0.14);
    }
  }
}
