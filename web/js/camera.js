// FPV-drone camera path + global timeline (exposure, fades, lightning, titles), and path export for audio.
import * as THREE from 'three';
import { TEMPLE, LAKE, OUTLET_X } from './world.js';
import { T as TD } from './temple.js';

const C = TEMPLE.x, Y0 = TD.y0;
const zc = -9.55; // north pteron corridor centre line
// [time, position, look target, fov]
const KEYS = [
  [0.0, [985, 1588, 338], [0, 1532, -10], 52],
  [2.0, [905, 1576, 312], [0, 1530, -8], 52],
  [4.0, [800, 1556, 268], [80, 1420, 40], 55],
  // dive towards the gorge and the cloud tops
  [5.0, [660, 1440, 150], [420, 1290, 20], 60],
  [5.9, [530, 1300, 52], [400, 1290, 6], 64],
  [6.5, [462, 1270, 20], [386, 1335, 0], 66],
  // climb alongside the waterfall
  [7.0, [424, 1318, 17], [382, 1392, 0], 66],
  [7.45, [402, 1378, 12], [300, 1400, 2], 64],
  [7.8, [372, 1394.2, 6], [250, 1392, 0], 64],
  // skim the lake
  [8.25, [318, 1391.6, 4], [180, 1393, -2], 66],
  [8.85, [242, 1391.4, 1], [120, 1400, -3], 66],
  [9.3, [186, 1392.8, -1], [110, 1450, -2], 64],
  // pull up the headwall, pop over the rim
  [9.7, [150, 1436, -1], [90, 1520, 0], 62],
  [10.05, [110, 1506, 0], [20, 1508, -4], 60],
  // past the brazier, into the colonnade
  [10.7, [74, 1505.2, -6.5], [20, 1505.8, -9.5], 62],
  [11.3, [38, 1505.6, zc], [0, 1505.8, zc], 68],
  [11.65, [C + 29.6, 1505.7, zc], [C - 10, 1505.8, zc], 70],
  [12.4, [C + 6, 1505.8, zc], [C - 40, 1505.8, zc], 70],
  [13.1, [C - 17, 1505.9, zc], [C - 60, 1506.5, zc + 1], 70],
  [13.6, [C - 33.5, 1506.4, zc + 0.3], [C - 70, 1508, zc + 6], 68],
  // bank out into the light and orbit the west front
  [14.25, [C - 52, 1509, -4], [C - 6, 1508, 0], 60],
  [15.1, [C - 58, 1513, 24], [C, 1508, 0], 56],
  [16.1, [C - 34, 1519, 52], [C + 2, 1508, 0], 54],
  [17.0, [C + 10, 1527, 62], [C + 4, 1508, -2], 52],
  // rise & pull back to reveal the whole of Olympus
  [18.3, [150, 1585, 120], [C, 1500, -10], 50],
  [20.0, [560, 1760, 380], [-40, 1480, -40], 48],
  [22.0, [880, 1870, 520], [-60, 1470, -60], 47],
  [24.2, [1010, 1905, 575], [-70, 1468, -70], 46],
];

function catmull(p0, p1, p2, p3, t0, t1, t2, t3, t) {
  // non-uniform Catmull-Rom (Barry-Goldman) on time knots
  const L = (a, b, ta, tb) => a.map((v, i) => (tb - t) / (tb - ta) * v + (t - ta) / (tb - ta) * b[i]);
  const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
  const B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3);
  return L(B1, B2, t1, t2);
}
function sampleKeys(idx, t) {
  const K = KEYS; let i = 0; while (i < K.length - 2 && K[i + 1][0] <= t) i++;
  const k0 = K[Math.max(0, i - 1)], k1 = K[i], k2 = K[i + 1], k3 = K[Math.min(K.length - 1, i + 2)];
  const t0 = k0 === k1 ? k1[0] - 1 : k0[0], t3 = k3 === k2 ? k2[0] + 1 : k3[0];
  const g = (k) => (Array.isArray(k[idx]) ? k[idx] : [k[idx]]);
  const p0 = k0 === k1 ? g(k1).map((v, j) => 2 * v - g(k2)[j]) : g(k0);
  const p3 = k3 === k2 ? g(k2).map((v, j) => 2 * v - g(k1)[j]) : g(k3);
  return catmull(p0, g(k1), g(k2), p3, t0, k1[0], k2[0], t3, Math.min(Math.max(t, k1[0]), k2[0]));
}

export async function setup(ctx) {
  const { td } = ctx;
  // dense pre-sampled & smoothed path
  const dt = 1 / 240, N = Math.ceil(24.4 / dt) + 1;
  const P = [], L = [], F = [];
  for (let i = 0; i < N; i++) { const t = i * dt; P.push(sampleKeys(1, t)); L.push(sampleKeys(2, t)); F.push(sampleKeys(3, t)[0]); }
  const smooth = (arr, sigma) => {
    const r = Math.ceil(sigma * 3 / dt), w = []; for (let k = -r; k <= r; k++) w.push(Math.exp(-0.5 * (k * dt / sigma) ** 2));
    return arr.map((_, i) => { const acc = [0, 0, 0]; let ws = 0; for (let k = -r; k <= r; k++) { const j = Math.min(N - 1, Math.max(0, i + k)); const v = arr[j]; for (let c = 0; c < 3; c++) acc[c] += v[c] * w[k + r]; ws += w[k + r]; } return acc.map(v => v / ws); });
  };
  // tighter smoothing in the colonnade (keep the line), softer elsewhere
  const Ps = smooth(P, 0.05), Ls = smooth(L, 0.16);
  // collision: keep clear of the ground (and the water) by a margin
  for (let i = 0; i < N; i++) {
    const p = Ps[i]; const g = td.height(p[0], p[2]);
    const inLake = Math.hypot((p[0] - LAKE.x) / LAKE.rx, (p[2] - LAKE.z) / LAKE.rz) < 1.0;
    const floor = Math.max(g, inLake ? LAKE.y : -1e9) + 1.3;
    if (p[1] < floor) p[1] = floor;
  }
  const Pf = smooth(Ps, 0.03);
  // roll from lateral acceleration (FPV bank), smoothed
  const roll = new Array(N).fill(0);
  for (let i = 1; i < N - 1; i++) {
    const v = Pf[i + 1].map((x, c) => (x - Pf[i - 1][c]) / (2 * dt));
    const a = Pf[i + 1].map((x, c) => (x - 2 * Pf[i][c] + Pf[i - 1][c]) / (dt * dt));
    const fwd = new THREE.Vector3(...v); const sp = fwd.length(); if (sp < 1) continue; fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const lat = new THREE.Vector3(...a).dot(right);
    roll[i] = Math.max(-0.5, Math.min(0.5, -lat * 0.006));
  }
  const rollS = smooth(roll.map(r => [r, 0, 0]), 0.2).map(v => v[0]);
  const at = (arr, t) => { const f = Math.min(N - 1.001, Math.max(0, t / dt)); const i = Math.floor(f), u = f - i; const a = arr[i], b = arr[i + 1]; return Array.isArray(a) ? a.map((v, c) => v + (b[c] - v) * u) : a + (b - a) * u; };

  // camera "handheld" micro-shake: FPV prop vibration + air turbulence (deterministic)
  const shake = (t, amp) => [Math.sin(t * 13.1) * 0.6 + Math.sin(t * 29.7 + 1.3) * 0.3 + Math.sin(t * 5.3 + 2.1) * 0.8, Math.sin(t * 11.3 + 0.7) * 0.6 + Math.sin(t * 23.9) * 0.3 + Math.sin(t * 4.1 + 0.4) * 0.8].map(v => v * amp);

  ctx.cameraPath = {
    apply(cam, t) {
      const p = at(Pf, t), l = at(Ls, t); const fov = at(F.map(f => [f, 0, 0]), t)[0];
      cam.position.set(p[0], p[1], p[2]); cam.up.set(0, 1, 0); cam.lookAt(l[0], l[1], l[2]);
      const sp = t > 0.01 ? new THREE.Vector3(...at(Pf, t + 0.01)).sub(new THREE.Vector3(...at(Pf, t - 0.01))).length() / 0.02 : 0;
      const sh = shake(t, 0.0012 + Math.min(sp, 150) * 0.000025);
      cam.rotateZ(at(rollS, t) + sh[0] * 0.5); cam.rotateX(sh[1]); cam.rotateY(sh[0] * 0.6);
      cam.fov = fov; cam.updateProjectionMatrix();
    },
    pos: (t) => at(Pf, t), look: (t) => at(Ls, t),
  };

  // ---------- timeline ----------
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const flashes = [ // lightning events: [time, bolt index, flash position]
    [1.15, 0, [-250, 1180, 1080]], [3.25, 1, [-760, 1170, -680]], [19.6, 2, [-920, 1170, -800]],
  ];
  const flashCurve = (t, t0) => { const d = t - t0; if (d < 0 || d > 0.55) return 0; return Math.exp(-d * 9) * (0.7 + 0.3 * Math.sin(d * 70)) + (d > 0.12 ? Math.exp(-(d - 0.12) * 14) * 0.8 : 0); };
  ctx.timeline = (t) => {
    let flash = 0, fpos = null; const bolt = [0, 0, 0];
    for (const [t0, bi, fp] of flashes) { const f = flashCurve(t, t0); if (f > flash) { flash = f; fpos = new THREE.Vector3(...fp); } bolt[bi] = f; }
    // exposure: brighter in the shaded colonnade, settle when bursting into the sunlight
    let exposure = 0.52 + 0.28 * ss(11.2, 11.8, t) * (1 - ss(13.0, 13.9, t)) - 0.09 * ss(13.6, 14.3, t) * (1 - ss(16.6, 17.8, t));
    const fade = ss(0.0, 0.9, t) * (1 - 0.94 * ss(22.0, 23.0, t));
    return { exposure, fade, flash, flashPos: fpos, bolt, title: ss(18.4, 19.6, t) * (1 - ss(21.4, 22.0, t)), card: ss(22.3, 23.0, t), flare: 0.06 };
  };
  ctx.flashes = flashes;

  window.exportPath = () => {
    const out = { fps: 24, frames: [] };
    for (let f = 0; f <= 576; f++) {
      const t = f / 24; const p = at(Pf, t), l = at(Ls, t);
      out.frames.push({ t, p, l, ground: td.height(p[0], p[2]) });
    }
    out.flashes = flashes.map(f => ({ t: f[0], p: f[2] }));
    out.temple = [TEMPLE.x, TD.y0, TEMPLE.z]; out.lake = [LAKE.x, LAKE.y, LAKE.z]; out.waterfall = [OUTLET_X + 4, LAKE.y - 50, LAKE.z];
    out.brazier = ctx.brazier.userData.firePos.toArray();
    return out;
  };
}
