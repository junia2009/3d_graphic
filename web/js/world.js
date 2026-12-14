// World layout & analytic terrain function for "OLYMPUS".
// Axes: +x east, +y up, -z north. Units ~ metres.
import { snoise, fbm, ridged, smoothstep, mix, clamp } from './noise.js';

const n3 = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
// Low golden-hour sun in the west (slightly south) -> back-lit approach from the east.
export const SUN_DIR = n3(-0.93, 0.205, 0.29);

export const PLATEAU = { x: 0, z: 0, y: 1500, r: 96 };
export const LAKE = { x: 272, z: 4, y: 1390, rx: 108, rz: 84 };
export const OUTLET_X = 384;           // lake lip / waterfall top
export const TEMPLE = { x: -6, z: 0, y: 1500 };
export const BRAZIER = { x: 58, z: 0, y: 1500 };
export const CLOUD = { base: 980, top: 1225 };
// walk-mode monuments on the summit plateau: a ruined tholos at the eastern rim above the lake basin,
// the stumps of a stoa along the north edge, and votive tripods lining the processional way
export const THOLOS = { x: 70, z: 22, r: 8.8 };
export const STOA = { x0: -38, x1: 26, z: -54, d: 7 };
// sanctuaries of the other Olympians scattered over the massif (walk mode, see pantheon.js): ledges, terraces
// and the lake shore that are level enough to build on
export const SHRINES = {
  hera: { x: -123, z: 52, r: 15 }, athena: { x: 42, z: -124, r: 8 }, poseidon: { x: 342, z: 80, r: 28, herm: [318, 99] },
  aphrodite: { x: 340, z: -92, r: 7 }, hephaestus: { x: -86, z: -326, r: 9 }, artemis: { x: 96, z: 156, r: 6 },
  demeter: { x: -314, z: 70, r: 6 }, dionysus: { x: -236, z: 174, r: 6 },
  hades: { x: -178, z: 218, r: 13, herm: [-180, 205] },   // the cave to the Underworld (underworld.js)
};
// herms (Hermes' waymarkers): one on the approach to every sanctuary, on the side facing the summit
export const HERMS = Object.values(SHRINES).map(({ x, z, r, herm }) => { if (herm) return herm; const d = Math.hypot(x, z); return [x - x / d * (r + 5) + z / d * 3, z - z / d * (r + 5) - x / d * 3]; });
export const VOTIVES = [22, 34, 46, 70].flatMap((x) => [[x, -7.4], [x, 7.4]]);

function gauss(x, z, cx, cz, s) { const dx = x - cx, dz = z - cz; return Math.exp(-(dx * dx + dz * dz) / (2 * s * s)); }

// natural mountain (no man-made shaping)
function natural(x, z) {
  const wx = x + 140 * fbm(x * 0.0009 + 3.1, z * 0.0009 - 1.7, 4);
  const wz = z + 140 * fbm(x * 0.0009 - 5.3, z * 0.0009 + 2.9, 4);
  const r = Math.hypot(wx * 0.92, wz);
  const massif = 1620 * Math.exp(-Math.pow(r / 2200, 1.15));
  const m = massif / 1620;
  const rid = ridged(wx * 0.0015 + 7.7, wz * 0.0015 - 3.3, 6);
  const crag = ridged(wx * 0.006 - 1.3, wz * 0.006 + 4.1, 5);
  let h = massif * 0.86 + rid * (190 * m + 30) + crag * 22 * m * m;
  // the summit table must stand above its surroundings: cap the natural relief near the plateau
  const rc = Math.hypot(x - 40, z * 0.9);
  const cap = 1522 + 0.42 * Math.max(0, rc - 120) + 25 * fbm(x * 0.01, z * 0.01, 3);
  if (h > cap) h = cap + (h - cap) * 0.15;
  // rugged named summits rising behind the temple (Mytikas, Stefani - "throne of Zeus")
  const rk = ridged(wx * 0.006 + 2.2, wz * 0.006 - 5.1, 5);
  const pk = (cx, cz, s, a) => a * gauss(wx, wz, cx, cz, s) * (0.55 + 0.7 * rk);
  h += pk(-170, -380, 130, 230) + pk(60, -350, 110, 170) + pk(-280, 260, 120, 110) + pk(270, -200, 90, 80);
  // limestone terracing: layered cliff bands
  const step = 34 + 6 * snoise(x * 0.003, z * 0.003);
  const q = h / step, fq = q - Math.floor(q);
  const terr = (Math.floor(q) + smoothstep(0.25, 0.75, fq) * 0.85 + fq * 0.15) * step;
  h = mix(h, terr, 0.4 * smoothstep(0.35, 0.8, m) * smoothstep(-0.2, 0.4, fbm(x * 0.004, z * 0.004, 2)));
  // distant secondary summits of the range poking through the cloud sea
  h += 620 * gauss(x, z, -2300, -1500, 520) + 520 * gauss(x, z, 1900, -2600, 600)
     + 480 * gauss(x, z, -1200, 2400, 480) + 380 * gauss(x, z, 3300, 900, 520)
     + 560 * gauss(x, z, -3600, 600, 650);
  h += 12 * fbm(x * 0.02, z * 0.02, 4) + 3 * snoise(x * 0.09, z * 0.09);
  // gorge below the waterfall, descending east into the clouds
  const gz = z - 18 * Math.sin(x * 0.012);
  const gx = smoothstep(380, 430, x) * (1 - smoothstep(1100, 1500, x));
  h -= 55 * gx * Math.exp(-(gz * gz) / (2 * 38 * 38));
  // east-facing cliff band below the lake outlet (waterfall face): ribbed buttresses and stepped ledges
  const xf = x - OUTLET_X - 9 * snoise(z * 0.06, 1.7) - 4 * snoise(z * 0.18, 4.1) - 1.5 * snoise(z * 0.5, 7.3);
  const slot = smoothstep(52 + 0.25 * (x - OUTLET_X), 16 + 0.12 * (x - OUTLET_X), Math.abs(z - LAKE.z + 10 * Math.sin(x * 0.02) + 6 * snoise(x * 0.05, 3.3)));
  const u = clamp(xf / 16, 0, 1);
  const ul = mix(u, (Math.floor(u * 5) + smoothstep(0.15, 0.85, (u * 5) % 1)) / 5, 0.65);
  const face = LAKE.y + 1 - 96 * Math.pow(ul, 0.85) + 2.5 * snoise(x * 0.3, z * 0.3);
  const floorH = LAKE.y - 95 - 0.22 * Math.max(0, xf - 16) + 6 * fbm(x * 0.03, z * 0.03, 3);
  const tgt = xf < 16 ? face : floorH;
  const cm = smoothstep(-3, 1, xf) * slot;
  h = mix(h, Math.min(h, tgt), cm);
  return h;
}

// Final terrain height
export function terrainHeight(x, z) {
  let h = natural(x, z);
  // --- lake shelf / cirque ---
  const lx = (x - LAKE.x) / LAKE.rx, lz = (z - LAKE.z) / LAKE.rz;
  const ln = 0.07 * snoise(x * 0.02, z * 0.02);
  const d = Math.hypot(lx, lz) + ln;
  // shelf mask covers lake & shores, and the headwall towards the plateau
  const shelfMask = smoothstep(1.85, 1.35, d) * smoothstep(OUTLET_X + 14, OUTLET_X - 2, x);
  // cirque walls rise north/south of the lake
  const side = Math.abs(lz) * (1 - 0.3 * smoothstep(0.3, 1.0, lx));
  let shelf = LAKE.y + 2.5 + 70 * Math.pow(smoothstep(1.05, 1.9, side), 1.3) + 3 * smoothstep(1.0, 1.4, d);
  // lake bowl
  const bowl = LAKE.y - 1.2 - 10 * (1 - Math.min(1, d * d));
  const shoreT = smoothstep(0.92, 1.06, d);
  shelf = mix(bowl, shelf, shoreT);
  const target = mix(shelf, Math.max(h, shelf), smoothstep(1.1, 1.45, d));
  h = mix(h, target, shelfMask);
  // outlet notch where the waterfall spills
  // a summit lake only drains a couple of m³/s: a narrow spillway ~5 m wide and a few dm deep cut into the rim
  const sw = Math.abs(z - LAKE.z - 1.2 * Math.sin(x * 0.15));
  const notch = smoothstep(4.2, 1.6, sw) * smoothstep(OUTLET_X - 24, OUTLET_X - 10, x) * smoothstep(OUTLET_X + 6, OUTLET_X - 2, x);
  h = mix(h, Math.min(h, LAKE.y - 0.4 - 0.25 * smoothstep(2.5, 0, sw)), notch);

  // --- summit plateau with a steep headwall ---
  const pr = Math.hypot(x - PLATEAU.x, (z - PLATEAU.z) * 1.05) + 9 * snoise(x * 0.03, z * 0.03) + 4 * snoise(x * 0.11, z * 0.11) + 1.5 * snoise(x * 0.3, z * 0.3);
  const plat = PLATEAU.y + 0.25 * snoise(x * 0.05, z * 0.05) + 1.2 * smoothstep(40, 90, Math.hypot(x, z)) * fbm(x * 0.03, z * 0.03, 3);
  const edge = smoothstep(PLATEAU.r + 38, PLATEAU.r, pr);
  // below the rim the rock falls steeply (cliff-like): bias the transition curve
  // limestone ledges: stepped cliff profile
  const lq = edge * 5 * (1 + 0.1 * snoise(x * 0.05, z * 0.05));
  const ledge = Math.min(1, Math.max(0, (Math.floor(lq) + smoothstep(0.3, 0.7, lq - Math.floor(lq))) / 5));
  const cliff = Math.pow(mix(edge, ledge, 0.7), 0.4);
  if (h < plat) h = mix(h, plat, cliff); else h = mix(h, plat, edge);
  return h;
}

// analytic normal (finite differences)
export function terrainNormal(x, z, e = 1.0) {
  const hx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const hz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  const l = Math.hypot(hx, 2 * e, hz);
  return [-hx / l, 2 * e / l, -hz / l];
}

// Lightweight inverse grid warp: more vertices near the action (summit/lake)
export const GRID = { R: 9000, a: 0.06, cx: 150, cz: 0 };
export function warp(u) { return GRID.R * (GRID.a * u + (1 - GRID.a) * u * u * u); }
