// The vertical short (9:16, ~31 s): a teaser for the long film. Cuts fall on the beat of the score
// (100 BPM, 0.6 s): a lightning-struck hook, the fastest stretch of the flight (falls, colossus, Zeus'
// colonnade), a hard cut to black and the plunge into the cave, the Underworld, then the question.
// The last section is a split screen whose halves are rendered separately at 1080x960 (qtop / qbot);
// all type is set in post-production (tools/short_overlay.py).
import * as THREE from 'three';
import { TEMPLE } from './world.js';
import { buildRig } from './filmcam.js';

export const DURATION = 31.25;          // the short itself
const RIG_END = 46.65;                  // qbot is rendered on its own clock, after the short
const C = TEMPLE.x, zc = -9.55;

const SHOTS = [
  { name: 'peak', realm: 'over', smooth: 0.08, keys: [
    [0.0, [930, 1612, 345], [40, 1468, 18], 76],
    [1.5, [820, 1575, 290], [50, 1462, 22], 73],
    [3.0, [700, 1532, 232], [60, 1455, 28], 70],
  ] },
  { name: 'falls', realm: 'over', smooth: 0.08, keys: [
    [3.0, [560, 1300, 60], [390, 1325, 5], 72],
    [4.2, [502, 1332, 30], [384, 1370, 2], 74],
    [5.4, [456, 1393, 18], [360, 1402, 15], 72],
  ] },
  { name: 'colossus', realm: 'over', smooth: 0.12, keys: [
    [5.4, [344, 1392.6, 72.6], [342, 1404, 48], 70],
    [6.6, [342.5, 1393.8, 71], [342, 1404.3, 48], 68],
    [7.8, [340, 1396.2, 67], [342, 1404.6, 48], 66],
  ] },
  { name: 'zeus', realm: 'over', smooth: 0.05, keys: [
    [7.8, [36, 1505.6, zc], [0, 1505.8, zc], 74],
    [8.3, [C + 26, 1505.7, zc], [C - 10, 1505.8, zc], 76],
    [9.1, [C + 4, 1505.8, zc], [C - 40, 1505.8, zc], 76],
    [9.8, [C - 17, 1505.9, zc], [C - 60, 1506.5, zc + 1], 76],
    [10.2, [C - 28, 1506.2, zc + 0.2], [C - 70, 1508, zc + 5], 74],
  ] },
  { name: 'cave', realm: 'over', keys: [
    [10.2, [-160, 'g+3.2', 219], [-196, 1348.5, 218], 66],
    [11.4, [-179, 1349.4, 218.4], [-205, 1347, 218], 70],
    [12.4, [-194, 1348.0, 218], [-212, 1345, 218], 72],
    [13.2, [-206, 1344.4, 218], [-228, 1337, 218], 74],
  ] },
  { name: 'reveal', realm: 'under', keys: [
    [13.2, [38, 5, -150], [128, 3, -22], 74],
    [14.7, [50, 15, -136], [143, 0, -6], 72],
    [16.2, [62, 29, -118], [150, 0, 2], 70],
  ] },
  { name: 'styx', realm: 'under', keys: [
    [16.2, [8.5, 2.2, -92], [0, 1.8, -70], 66],
    [18.6, [6.0, 1.8, -76], [0, 1.8, -60], 64],
  ] },
  { name: 'cerberus', realm: 'under', keys: [
    [18.6, [-2, 2.4, -50], [11, 4.6, -29], 62],
    [20.1, [3, 2.0, -42], [12.5, 4.8, -29], 60],
    [21.6, [6.5, 1.7, -37.5], [13, 5.0, -29], 58],
  ] },
  { name: 'thrones', realm: 'under', keys: [
    [21.6, [0, 5.0, 154.5], [0, 4.8, 176], 72],
    [24.6, [0, 4.0, 161], [0, 4.0, 176], 64],
  ] },
  // the split screen: heaven above (1080x960), rendered on the short's clock ...
  { name: 'qtop', realm: 'over', keys: [
    [24.6, [430, 1602, 262], [-20, 1488, -20], 50],
    [31.4, [385, 1586, 232], [-20, 1488, -20], 48],
  ] },
  // ... and the Underworld below, on its own clock (40 s = 24.6 s of the short)
  { name: 'qbot', realm: 'under', keys: [
    [40.0, [0, 4.3, 158.5], [0, 4.3, 176], 50],
    [46.8, [0, 4.0, 162], [0, 4.0, 176], 47],
  ] },
];
export const Q_OFFSET = 40.0 - 24.6;

export async function setup(ctx) {
  const uw = ctx.underworld;
  const { shotAt, pos, look, apply } = buildRig(ctx, SHOTS, RIG_END);
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // the opening strike: Zeus' thunderbolt onto the summit (the bolt itself is drawn in post-production;
  // here the flash lights the cloud sea around the mountain)
  const flashes = [[0.2, -1, [90, 1235, 40]], [0.62, -1, [90, 1235, 40]]];
  const flashCurve = (t, t0) => { const d = t - t0; if (d < 0 || d > 0.55) return 0; return Math.exp(-d * 9) * (0.7 + 0.3 * Math.sin(d * 70)) + (d > 0.12 ? Math.exp(-(d - 0.12) * 14) * 0.8 : 0); };
  const timeline = (t) => {
    const s = shotAt(t);
    let flash = 0, fpos = null; const bolt = [0, 0, 0];
    for (const [t0, bi, fp] of flashes) { const f = flashCurve(t, t0); if (f > flash) { flash = f; fpos = new THREE.Vector3(...fp); } }
    let exposure, fade = 1;
    if (s.realm === 'under') {
      exposure = 1.25 * uw.exposure * (s.name === 'reveal' ? 1.0 + 0.3 * ss(13.4, 14.6, t) : s.name === 'thrones' || s.name === 'qbot' ? 1.12 : 1.0);
      if (s.name === 'reveal') fade = ss(13.2, 13.5, t);
    } else {
      exposure = 0.52;
      if (s.name === 'zeus') exposure += 0.28 * ss(7.8, 8.2, t) * (1 - ss(9.5, 10.1, t));
      if (s.name === 'cave') { exposure += 0.55 * ss(11.6, 12.9, t); fade = ss(10.5, 10.95, t) * (1 - ss(12.75, 13.2, t)); }
      if (s.name === 'peak') exposure += 0.04;
    }
    return { exposure, fade, flash, flashPos: fpos, bolt, flare: 0.06, ferry: s.name === 'styx' ? 0.3 + (t - 16.2) / 2.4 * 0.24 : 0.3, titleA: 0, realm: s.realm, shot: s.name };
  };
  ctx.film = {
    shots: SHOTS, shot: shotAt, warmTimes: [0, 9, 15, 41], apply, pos, look, timeline,
    exportPath() {
      const out = { fps: 24, duration: DURATION, frames: [] };
      for (let f = 0; f <= DURATION * 24; f++) {
        const t = f / 24, s = shotAt(t), p = pos(t), l = look(t);
        out.frames.push({ t, p, l, realm: s.realm, shot: s.name, ground: s.realm === 'under' ? uw.height(p[0], p[2]) : ctx.td.height(p[0], p[2]) });
      }
      out.shots = SHOTS.map((s) => ({ name: s.name, realm: s.realm, t0: s.t0, t1: s.t1 }));
      out.flashes = flashes.map((f) => ({ t: f[0], p: f[2] }));
      out.colossus = [342, 1400, 48];
      out.under = { styx: [0, -1.2, -70], cerberus: [13, 3, -29], palace: [0, 3, 168] };
      return out;
    },
  };
  ctx.timeline = timeline;
}
