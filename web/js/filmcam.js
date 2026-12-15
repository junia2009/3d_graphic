// The long film's camera: a sequence of shots (each a keyframed, smoothed, collision-checked path in one
// realm), and the global timeline (exposure, fades, lightning, titles, Charon's ferry).
import * as THREE from 'three';
import { TEMPLE, LAKE, OUTLET_X } from './world.js';
import { T as TD } from './temple.js';

export const DURATION = 90;
const C = TEMPLE.x, zc = -9.55;   // Zeus' temple, north pteron corridor

// [time, position, look target, fov]
const SHOTS = [
  { name: 'cloud sea', realm: 'over', keys: [
    [0.0, [1080, 1604, 380], [0, 1532, -10], 50],
    [4.0, [960, 1584, 332], [0, 1530, -8], 51],
    [7.4, [820, 1560, 282], [60, 1450, 30], 54],
  ] },
  // one continuous FPV flight: the gorge, up the falls, over the lake to Poseidon, up to Zeus' temple
  { name: 'flight', realm: 'over', keys: [
    [7.4, [820, 1560, 282], [60, 1450, 30], 54],
    [8.6, [700, 1470, 182], [420, 1300, 30], 58],
    [9.8, [560, 1320, 70], [400, 1290, 8], 62],
    [10.7, [470, 1272, 24], [386, 1335, 0], 66],
    [11.5, [426, 1316, 17], [382, 1392, 0], 66],
    [12.3, [404, 1376, 12], [330, 1400, 10], 64],
    [13.0, [374, 1394.6, 10], [330, 1398, 40], 64],
    // round the colossus of Poseidon on its islet
    [14.0, [356, 1393.0, 24], [342, 1402, 48], 62],
    [15.0, [326, 1394.0, 36], [342, 1402, 48], 60],
    [16.1, [320, 1396.5, 58], [342, 1402, 48], 58],
    [17.2, [338, 1398.5, 71], [342, 1403, 48], 56],
    // up the grand stair to the temple of Poseidon, over its pediment
    [18.4, [342, 1398.0, 64], [342, 1400, 92], 58],
    [19.6, [342, 1401.5, 70], [342, 1404, 92], 58],
    [20.8, [342, 1407.5, 73.5], [342, 1405, 95], 56],
    [22.0, [338, 1415, 82], [300, 1405, 110], 58],
    // swing back over the lake, skim it, pull up the headwall
    [23.4, [300, 1402, 60], [200, 1398, 4], 62],
    [24.8, [236, 1393, 14], [120, 1405, 0], 64],
    [25.9, [186, 1393.5, 1], [110, 1450, -2], 64],
    [26.6, [150, 1436, -1], [90, 1520, 0], 62],
    [27.2, [110, 1506, 0], [20, 1508, -4], 60],
    // past the brazier, through the north colonnade of Zeus' temple, out into the sun
    [28.1, [74, 1505.2, -6.5], [20, 1505.8, -9.5], 62],
    [28.9, [38, 1505.6, zc], [0, 1505.8, zc], 68],
    [29.3, [C + 29.6, 1505.7, zc], [C - 10, 1505.8, zc], 70],
    [30.2, [C + 6, 1505.8, zc], [C - 40, 1505.8, zc], 70],
    [31.1, [C - 17, 1505.9, zc], [C - 60, 1506.5, zc + 1], 70],
    [31.7, [C - 33.5, 1506.4, zc + 0.3], [C - 70, 1508, zc + 6], 68],
    [32.6, [C - 52, 1509, -4], [C - 6, 1508, 0], 60],
    [33.8, [C - 58, 1513, 24], [C, 1508, 0], 56],
    [35.2, [C - 34, 1519, 52], [C + 2, 1508, 0], 54],
  ] },
  // the other Olympians: Hephaestus' forge, Hera's Ionic temple, Athena Promachos
  { name: 'forge', realm: 'over', keys: [
    [35.2, [-83.5, 1464.2, -314.5], [-86.5, 1460.6, -328.5], 50],
    [38.8, [-85.6, 1463.0, -319.0], [-86.6, 1460.8, -329], 46],
  ] },
  { name: 'hera', realm: 'over', keys: [
    [38.8, [-101, 'g+8', 40], [-119, 1478.5, 52], 50],
    [42.8, [-104, 'g+10', 52], [-120, 1478, 52], 48],
  ] },
  { name: 'athena', realm: 'over', keys: [
    [42.8, [50, 'g+1.6', -108], [43, 'g+5.5', -125], 52],
    [46.6, [39.5, 'g+2.4', -113.5], [43, 'g+5.2', -125], 48],
  ] },
  { name: 'cave', realm: 'over', cave: true, keys: [
    [46.6, [-150, 'g+4.5', 219.5], [-196, 1349, 218], 50],
    [49.4, [-174, 1349.6, 218.6], [-200, 1348, 218], 54],
    [51.4, [-192, 1348.2, 218], [-210, 1345, 218], 58],
    [53.4, [-208, 1344.0, 218], [-228, 1337, 218], 62],
  ] },
  { name: 'underworld', realm: 'under', keys: [
    [53.4, [0, 11.2, -182], [0, 9, 20], 56],
    [56.5, [0, 15, -168], [0, 8, 30], 54],
    [59.6, [0, 30, -140], [0, 3, 40], 52],
  ] },
  { name: 'styx', realm: 'under', keys: [
    [59.6, [9, 2.4, -96], [0, 1.6, -72], 56],
    [62.6, [6.5, 1.7, -74], [0, 1.6, -58], 54],
    [65.6, [-4, 3.2, -50], [6, 4, -26], 56],
  ] },
  { name: 'cerberus', realm: 'under', keys: [
    [65.6, [-4, 3.2, -50], [6, 4, -26], 56],
    [67.8, [3, 3.6, -38], [13, 5.5, -29], 52],
    [70.0, [0, 4.6, -15], [0, 6, 30], 58],
  ] },
  { name: 'meadow', realm: 'under', keys: [
    [70.0, [0, 4.6, -15], [0, 6, 30], 58],
    [72.6, [-5, 9, 60], [0, 9, 160], 56],
    [75.0, [0, 5.4, 136], [0, 6, 175], 54],
  ] },
  { name: 'thrones', realm: 'under', keys: [
    [75.0, [0, 5.4, 136], [0, 6, 175], 54],
    [77.6, [0, 4.4, 156], [0, 4, 178], 52],
    [80.6, [0, 3.7, 165], [0, 3.4, 178], 48],
  ] },
  { name: 'finale', realm: 'over', keys: [
    [80.6, [360, 1572, 196], [-40, 1482, -40], 50],
    [84.0, [560, 1700, 330], [-50, 1478, -50], 48],
    [87.0, [800, 1820, 470], [-60, 1472, -60], 47],
    [90.2, [1000, 1900, 570], [-70, 1468, -70], 46],
  ] },
];

function catmull(p0, p1, p2, p3, t0, t1, t2, t3, t) {
  const L = (a, b, ta, tb) => a.map((v, i) => (tb - t) / (tb - ta) * v + (t - ta) / (tb - ta) * b[i]);
  const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
  return L(L(A1, A2, t0, t2), L(A2, A3, t1, t3), t1, t2);
}
function sampleKeys(K, idx, t) {
  let i = 0; while (i < K.length - 2 && K[i + 1][0] <= t) i++;
  const k0 = K[Math.max(0, i - 1)], k1 = K[i], k2 = K[i + 1], k3 = K[Math.min(K.length - 1, i + 2)];
  const t0 = k0 === k1 ? k1[0] - 1 : k0[0], t3 = k3 === k2 ? k2[0] + 1 : k3[0];
  const g = (k) => (Array.isArray(k[idx]) ? k[idx] : [k[idx]]);
  const p0 = k0 === k1 ? g(k1).map((v, j) => 2 * v - g(k2)[j]) : g(k0);
  const p3 = k3 === k2 ? g(k2).map((v, j) => 2 * v - g(k1)[j]) : g(k3);
  return catmull(p0, g(k1), g(k2), p3, t0, k1[0], k2[0], t3, Math.min(Math.max(t, k1[0]), k2[0]));
}

// The camera rig shared by the films (this one and the vertical short, shortcam.js): each shot's keys are
// sampled densely, smoothed, kept clear of the ground and banked; apply() poses the camera with a slight
// handheld shake.
export function buildRig(ctx, SHOTS, DURATION) {
  const { td } = ctx, uw = ctx.underworld, cave = ctx.cave;
  // shot boundaries
  SHOTS.forEach((s, i) => { s.t0 = s.keys[0][0]; s.t1 = i < SHOTS.length - 1 ? SHOTS[i + 1].keys[0][0] : DURATION + 0.2; });
  const dt = 1 / 240;
  const smooth = (arr, sigma) => {
    const N = arr.length, r = Math.ceil(sigma * 3 / dt), w = []; for (let k = -r; k <= r; k++) w.push(Math.exp(-0.5 * (k * dt / sigma) ** 2));
    return arr.map((_, i) => { const acc = [0, 0, 0]; let ws = 0; for (let k = -r; k <= r; k++) { const v = arr[Math.min(N - 1, Math.max(0, i + k))]; for (let c = 0; c < 3; c++) acc[c] += v[c] * w[k + r]; ws += w[k + r]; } return acc.map((v) => v / ws); });
  };
  const floorAt = (s, p) => {
    if (s.realm === 'under') return uw.height(p[0], p[2]) + 0.9;
    if (cave && cave.inTunnel(p[0], p[2])) return cave.floor(p[0]) + 1.2;
    if (cave && cave.inDromos(p[0], p[2])) return cave.y1 + 1.2;
    const g = td.height(p[0], p[2]);
    const inLake = Math.hypot((p[0] - LAKE.x) / LAKE.rx, (p[2] - LAKE.z) / LAKE.rz) < 1.0;
    return Math.max(g, inLake ? LAKE.y : -1e9) + 1.3;
  };
  // heights given as 'g+N' are N metres above the ground (or the Underworld's floor) under that point
  const ground = (s, x, z) => (s.realm === 'under' ? uw.height(x, z) : td.height(x, z));
  for (const s of SHOTS) for (const k of s.keys) for (const v of [k[1], k[2]]) if (typeof v[1] === 'string') v[1] = ground(s, v[0], v[2]) + parseFloat(v[1].slice(2));
  // each shot: dense samples, smoothed, kept clear of the ground, banked by lateral acceleration
  for (const s of SHOTS) {
    const N = Math.ceil((s.t1 - s.t0) / dt) + 2;
    const P = [], L = [], F = [];
    for (let i = 0; i < N; i++) { const t = s.t0 + i * dt; P.push(sampleKeys(s.keys, 1, t)); L.push(sampleKeys(s.keys, 2, t)); F.push([sampleKeys(s.keys, 3, t)[0], 0, 0]); }
    const Ps = smooth(P, s.smooth ?? (s.name === 'flight' ? 0.05 : 0.12)), Ls = smooth(L, s.smoothLook ?? 0.16);
    for (const p of Ps) { const f = floorAt(s, p); if (p[1] < f) p[1] = f; }
    const Pf = smooth(Ps, 0.03);
    const roll = new Array(N).fill(0);
    for (let i = 1; i < N - 1; i++) {
      const v = Pf[i + 1].map((x, c) => (x - Pf[i - 1][c]) / (2 * dt)), a = Pf[i + 1].map((x, c) => (x - 2 * Pf[i][c] + Pf[i - 1][c]) / (dt * dt));
      const fwd = new THREE.Vector3(...v); if (fwd.length() < 1) continue; fwd.normalize();
      const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
      roll[i] = Math.max(-0.5, Math.min(0.5, -new THREE.Vector3(...a).dot(right) * 0.006));
    }
    Object.assign(s, { N, Pf, Ls, F, roll: smooth(roll.map((r) => [r, 0, 0]), 0.2).map((v) => v[0]) });
  }
  const shotAt = (t) => { for (const s of SHOTS) if (t < s.t1) return s; return SHOTS[SHOTS.length - 1]; };
  const at = (s, arr, t) => { const f = Math.min(s.N - 1.001, Math.max(0, (t - s.t0) / dt)); const i = Math.floor(f), u = f - i; const a = arr[i], b = arr[i + 1]; return Array.isArray(a) ? a.map((v, c) => v + (b[c] - v) * u) : a + (b - a) * u; };
  const shake = (t, amp) => [Math.sin(t * 13.1) * 0.6 + Math.sin(t * 29.7 + 1.3) * 0.3 + Math.sin(t * 5.3 + 2.1) * 0.8, Math.sin(t * 11.3 + 0.7) * 0.6 + Math.sin(t * 23.9) * 0.3 + Math.sin(t * 4.1 + 0.4) * 0.8].map((v) => v * amp);
  const pos = (t) => { const s = shotAt(t); return at(s, s.Pf, t); };
  const look = (t) => { const s = shotAt(t); return at(s, s.Ls, t); };
  const apply = (cam, t) => {
    const s = shotAt(t), p = at(s, s.Pf, t), l = at(s, s.Ls, t), fov = at(s, s.F, t)[0];
    cam.position.set(p[0], p[1], p[2]); cam.up.set(0, 1, 0); cam.lookAt(l[0], l[1], l[2]);
    const sp = new THREE.Vector3(...at(s, s.Pf, t + 0.01)).sub(new THREE.Vector3(...at(s, s.Pf, t - 0.01))).length() / 0.02;
    const sh = shake(t, (s.realm === 'under' ? 0.0007 : 0.0012) + Math.min(sp, 150) * 0.000025);
    cam.rotateZ(at(s, s.roll, t) + sh[0] * 0.5); cam.rotateX(sh[1]); cam.rotateY(sh[0] * 0.6);
    cam.fov = fov; cam.updateProjectionMatrix();
  };
  return { shotAt, at, pos, look, apply };
}

export async function setup(ctx) {
  const { td } = ctx, uw = ctx.underworld;
  const { shotAt, pos, look, apply } = buildRig(ctx, SHOTS, DURATION);

  // ---------- timeline ----------
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const flashes = [[1.6, 0, [-250, 1180, 1080]], [5.0, 1, [-760, 1170, -680]], [84.6, 2, [-920, 1170, -800]]];
  const flashCurve = (t, t0) => { const d = t - t0; if (d < 0 || d > 0.55) return 0; return Math.exp(-d * 9) * (0.7 + 0.3 * Math.sin(d * 70)) + (d > 0.12 ? Math.exp(-(d - 0.12) * 14) * 0.8 : 0); };
  // chapter captions: [t0, t1, greek, japanese]
  const chapters = [
    [17.0, 21.8, 'ΠΟΣΕΙΔΩΝ', '海と大地の神'],
    [29.2, 33.8, 'ΖΕΥΣ', '神々の王'],
    [35.5, 38.6, 'ΗΦΑΙΣΤΟΣ', '炎と鍛冶の神'],
    [39.1, 42.6, 'ΗΡΑ', '神々の女王'],
    [43.1, 46.4, 'ΑΘΗΝΑ', '知恵と戦いの女神'],
    [55.0, 59.2, 'ΑΙΔΗΣ', '冥界の王'],
    [76.6, 80.2, 'ΠΕΡΣΕΦΟΝΗ', '冥界の女王'],
  ];
  const timeline = (t) => {
    const s = shotAt(t);
    let flash = 0, fpos = null; const bolt = [0, 0, 0];
    for (const [t0, bi, fp] of flashes) { const f = flashCurve(t, t0); if (f > flash) { flash = f; fpos = new THREE.Vector3(...fp); } bolt[bi] = f; }
    let exposure;
    if (s.realm === 'under') exposure = uw.exposure * (1.0 + 0.3 * ss(54, 56, t) * (1 - ss(58.6, 60, t)) + 0.25 * ss(70, 72, t) * (1 - ss(75.5, 77, t)) + 0.12 * ss(75, 78, t));
    else {
      exposure = 0.52 + 0.28 * ss(28.8, 29.4, t) * (1 - ss(31.0, 32.0, t)) - 0.08 * ss(31.7, 32.6, t) * (1 - ss(34.2, 35.2, t));
      if (s.name === 'cave') exposure += 0.55 * ss(50.6, 52.6, t);
      if (s.name === 'forge') exposure += 0.06;
    }
    // fades: in from black; down into the cave and up again; out of the throne room; the end card
    let fade = ss(0.0, 1.0, t);
    fade *= 1 - ss(52.5, 53.35, t) * (t < 53.4 ? 1 : 0);
    if (t >= 53.4 && t < 60) fade *= ss(53.45, 55.0, t);
    fade *= 1 - ss(79.7, 80.55, t) * (t < 80.6 ? 1 : 0);
    if (t >= 80.6) fade *= ss(80.65, 81.6, t) * (1 - 0.94 * ss(88.6, 89.8, t));
    // titles: chapter captions, the main title and the end card
    let chapter = null, chapterA = 0;
    for (const c of chapters) { const a = ss(c[0], c[0] + 0.9, t) * (1 - ss(c[1] - 0.8, c[1], t)); if (a > 0) { chapter = c; chapterA = a; } }
    const titleA = ss(82.0, 83.4, t) * (1 - ss(86.4, 87.0, t)), card = ss(87.2, 87.9, t);
    return { exposure, fade, flash, flashPos: fpos, bolt, flare: 0.06, ferry: (t - 57.0) / 10.5, chapter, chapterA, title: titleA, card, titleA: Math.max(chapterA, titleA, card), realm: s.realm, shot: s.name };
  };

  ctx.film = {
    shots: SHOTS,
    shot: shotAt,
    warmTimes: [0, 30, 56, 77],
    apply,
    pos, look, timeline,
    exportPath() {
      const out = { fps: 24, duration: DURATION, frames: [] };
      for (let f = 0; f <= DURATION * 24; f++) {
        const t = f / 24, s = shotAt(t), p = pos(t), l = look(t);
        out.frames.push({ t, p, l, realm: s.realm, shot: s.name, ground: s.realm === 'under' ? uw.height(p[0], p[2]) : td.height(p[0], p[2]) });
      }
      out.shots = SHOTS.map((s) => ({ name: s.name, realm: s.realm, t0: s.t0, t1: s.t1 }));
      out.flashes = flashes.map((f) => ({ t: f[0], p: f[2] }));
      out.temple = [TEMPLE.x, TD.y0, TEMPLE.z]; out.lake = [LAKE.x, LAKE.y, LAKE.z]; out.waterfall = [OUTLET_X + 4, LAKE.y - 50, LAKE.z];
      out.brazier = ctx.brazier.userData.firePos.toArray();
      out.forge = [-86, 1461, -326]; out.colossus = [342, 1400, 48];
      out.under = { styx: [0, -1.2, -70], gate: [0, 3, -11], cerberus: [13, 3, -29], palace: [0, 3, 168], lava: [150, -1.4, 40] };
      return out;
    },
  };
  ctx.timeline = timeline;
}
