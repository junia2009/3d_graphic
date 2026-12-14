// Sculpted figures for the walk mode, as signed-distance fields (see sculpt.js). Units: a man is 2 units tall;
// front = +z, feet on y = 0. Callers scale and place the meshed geometry.
import { cone, ell, box, union, mesh } from './sculpt.js';

const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// a heroic male body (the Artemision god's build): torso, head with full beard, striding legs.
// arms: { r: [shoulder, elbow, wrist, fist radii?], l: [...] } given as points; open: the left hand is open
function heroicBody(P, o) {
  const add = (f, k = 0.04) => P.push([f, k]);
  add(ell([0, 1.0, 0], [0.165, 0.12, 0.11]), 0);                 // pelvis
  add(ell([0, 1.16, 0.01], [0.15, 0.14, 0.105]), 0.06);          // abdomen
  add(ell([0, 1.4, 0.0], [0.2, 0.17, 0.125]), 0.07);             // ribcage
  for (const sx of [-1, 1]) {
    add(ell([sx * 0.086, 1.45, 0.072], [0.094, 0.066, 0.052]), 0.035);   // pectorals
    add(ell([sx * 0.19, 1.505, -0.005], [0.085, 0.078, 0.08]), 0.05);    // deltoids
    add(ell([sx * 0.07, 0.975, -0.075], [0.086, 0.1, 0.075]), 0.04);     // glutes
    add(ell([sx * 0.12, 1.1, 0.02], [0.04, 0.07, 0.06]), 0.05);         // obliques / iliac crest
  }
  add(ell([0, 1.235, 0.078], [0.085, 0.1, 0.038]), 0.03);        // rectus abdominis
  add(ell([0, 1.49, -0.065], [0.17, 0.12, 0.08]), 0.06);         // back / trapezius
  // neck, head, beard, hair
  add(cone([0, 1.52, -0.01], [0, 1.72, 0.015], 0.07, 0.06), 0.05);
  add(ell([0, 1.845, 0.015], [0.092, 0.095, 0.1]), 0.03);
  add(ell([0, 1.86, 0.07], [0.075, 0.06, 0.05]), 0.03);          // brow & cheekbones
  add(ell([0, 1.77, 0.055], [0.086, 0.075, 0.07]), 0.035);       // beard, full and squared
  add(ell([0, 1.715, 0.07], [0.062, 0.045, 0.05]), 0.03);
  for (const sx of [-1, 1]) add(ell([sx * 0.045, 1.725, 0.085], [0.03, 0.04, 0.03]), 0.02);   // beard curls
  add(ell([0, 1.89, -0.01], [0.1, 0.085, 0.1]), 0.02);           // hair
  add(ell([0, 1.86, -0.08], [0.075, 0.06, 0.05]), 0.02);         // the hair rolled up behind
  add(cone([0, 1.84, 0.105], [0, 1.8, 0.125], 0.013, 0.016), 0.012);   // nose
  add(cone([-0.096, 1.905, 0], [0.096, 1.905, 0], 0.012, 0.012), 0.01); // diadem
  add(cone([0, 1.905, 0.1], [0, 1.905, -0.1], 0.012, 0.012), 0);
  // legs
  const leg = (hip, knee, ankle, toe) => {
    add(cone(hip, knee, 0.1, 0.06), 0.05);
    add(ell(lerp3(hip, knee, 0.42).map((v, i) => v + (i === 2 ? 0.03 : 0)), [0.078, 0.17, 0.072]), 0.04);   // quadriceps
    add(cone(knee, ankle, 0.058, 0.038), 0.03);
    add(ell(lerp3(knee, ankle, 0.3).map((v, i) => v + (i === 2 ? -0.03 : 0)), [0.056, 0.1, 0.058]), 0.03);  // calf
    add(cone(ankle, toe, 0.042, 0.034), 0.025);
    add(ell([toe[0], toe[1] - 0.005, toe[2] + 0.02], [0.045, 0.022, 0.05]), 0.02);
  };
  leg(...o.legL); leg(...o.legR);
  // arms
  const arm = ([sh, el, wr], fist) => {
    add(cone(sh, el, 0.058, 0.044), 0.04);
    add(cone(lerp3(sh, el, 0.25), lerp3(sh, el, 0.75), 0.06, 0.05), 0.04);   // biceps / triceps
    add(cone(el, wr, 0.046, 0.03), 0.03);
    add(cone(lerp3(el, wr, 0.1), lerp3(el, wr, 0.5), 0.05, 0.042), 0.03);    // forearm
    add(fist, 0.02);
  };
  arm(o.armR, o.handR); arm(o.armL, o.handL);
}

// Poseidon striding, the right hand raised on an upright trident, the left arm stretched over the waters.
// Returns the meshed body and the trident's axis (x, z of the shaft, its height) so the caller can gild it.
export function poseidonGeometry(cell = 0.012) {
  const P = [];
  const fistR = [0.375, 2.03, 0.05];
  heroicBody(P, {
    legL: [[-0.085, 0.96, 0.01], [-0.1, 0.53, 0.1], [-0.105, 0.08, 0.13], [-0.11, 0.035, 0.32]],
    legR: [[0.085, 0.96, 0], [0.11, 0.52, -0.07], [0.12, 0.085, -0.22], [0.13, 0.035, -0.04]],
    armR: [[0.2, 1.5, 0], [0.33, 1.72, 0.02], [0.37, 1.98, 0.05]], handR: ell(fistR, [0.042, 0.055, 0.046]),
    armL: [[-0.2, 1.5, 0], [-0.36, 1.47, 0.17], [-0.5, 1.45, 0.36]], handL: ell([-0.545, 1.445, 0.415], [0.045, 0.018, 0.065]),
  });
  // a dolphin diving beside the right foot: the statue's support
  const D = dolphinParts({ len: 0.9, bend: 1.5, at: [0.3, 0.4, 0.16], rotX: 1.25, fat: 1.12 });
  for (const d of D) P.push(d);
  P.push([box([0, -0.03, 0], [0.4, 0.04, 0.42], 0.02), 0.02]);    // the plinth
  const g = mesh(union(P), [-0.7, -0.08, -0.46], [0.52, 2.14, 0.6], cell);
  return { g, trident: { x: fistR[0], z: fistR[2], y0: 0.0, y1: 3.2 } };
}

// dolphin parts: body along a bent arc in the y-z plane (front +z at the beak), centred on `at`
export function dolphinParts({ len = 2.2, bend = 1.1, at = [0, 0, 0], rotX = 0, scale = 1, fat = 1 } = {}) {
  const P = [], n = 9;
  const R = [0.03, 0.06, 0.14, 0.2, 0.2, 0.16, 0.1, 0.05, 0.032];
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), th = (0.5 - t) * bend;                   // beak first
    const rad = len / Math.max(1e-3, bend);
    let y = bend > 1e-3 ? (Math.cos(th) - Math.cos(bend / 2)) * rad : 0, z = bend > 1e-3 ? Math.sin(th) * rad : (0.5 - t) * len;
    // rotate about x and place
    const c = Math.cos(rotX), s = Math.sin(rotX);
    pts.push([at[0], at[1] + (y * c - z * s) * scale, at[2] + (y * s + z * c) * scale]);
  }
  const r = R.map((v) => v * len / 2.2 * scale * fat);
  for (let i = 0; i < n - 1; i++) P.push([cone(pts[i], pts[i + 1], r[i], r[i + 1]), 0.02 * len]);
  const mid = pts[4], up = [0, 0, 0];
  // local "up" of the body at the middle: perpendicular to the spine in the y-z plane
  const tz = pts[5][2] - pts[3][2], ty = pts[5][1] - pts[3][1], tl = Math.hypot(tz, ty);
  up[1] = -tz / tl; up[2] = ty / tl;
  const k = len / 2.2 * scale;
  const off = (p, a, b = 0) => [p[0] + b, p[1] + up[1] * a, p[2] + up[2] * a];
  P.push([cone(off(mid, 0.12 * k), off(lerp3(mid, pts[5], 0.8), 0.36 * k), 0.06 * k, 0.012 * k), 0.05 * k]);   // dorsal fin
  for (const sx of [-1, 1]) P.push([cone(off(pts[3], -0.1 * k, sx * 0.1 * k), off(lerp3(pts[3], pts[4], 0.7), -0.2 * k, sx * 0.3 * k), 0.04 * k, 0.012 * k), 0.03 * k]);  // flippers
  const tail = pts[n - 1];
  for (const sx of [-1, 1]) P.push([cone(tail, [tail[0] + sx * 0.3 * k, tail[1] - up[1] * 0.04 * k + (tail[1] - pts[n - 2][1]) * 0.6, tail[2] + (tail[2] - pts[n - 2][2]) * 0.6], 0.035 * k, 0.012 * k), 0.03 * k]);   // flukes
  return P;
}
export function dolphinGeometry(opts, cell = 0.03) {
  const P = dolphinParts(opts), len = (opts.len || 2.2) * (opts.scale || 1), a = opts.at || [0, 0, 0];
  return mesh(union(P), [a[0] - len * 0.6, a[1] - len * 0.7, a[2] - len * 0.7], [a[0] + len * 0.6, a[1] + len * 0.7, a[2] + len * 0.7], cell);
}

// a hippocamp rearing on its coiled fish tail: horse foreparts, webbed forelegs, a serpent's tail with a fluke
export function hippocampGeometry(cell = 0.025) {
  const P = [];
  const add = (f, k = 0.05) => P.push([f, k]);
  add(ell([0, 1.3, 0.25], [0.25, 0.3, 0.42]), 0);                       // chest & barrel
  add(ell([0, 1.36, 0.5], [0.22, 0.25, 0.18]), 0.08);                     // breast
  add(cone([0, 1.45, 0.5], [0, 1.98, 0.7], 0.2, 0.12), 0.08);              // neck
  add(cone([0, 2.02, 0.69], [0, 1.83, 1.02], 0.12, 0.068), 0.05);          // head, muzzle down
  add(ell([0, 1.93, 0.74], [0.1, 0.1, 0.12]), 0.04);                      // jowl
  for (const sx of [-1, 1]) add(cone([sx * 0.05, 2.08, 0.66], [sx * 0.07, 2.2, 0.62], 0.025, 0.008), 0.02);   // ears
  for (let k = 0; k < 6; k++) { const t = k / 5; add(ell(lerp3([0, 2.1, 0.62], [0, 1.5, 0.36], t), [0.03, 0.09, 0.07]), 0.04); }   // mane
  // forelegs raised and bent, ending in webbed fins
  for (const sx of [-1, 1]) {
    const sh = [sx * 0.14, 1.2, 0.5], kn = [sx * 0.16, 1.12, 0.86 - (sx > 0 ? 0.08 : 0)], hf = [sx * 0.16, 0.86, 0.84 - (sx > 0 ? 0.06 : 0)];
    add(cone(sh, kn, 0.085, 0.05), 0.05); add(cone(kn, hf, 0.045, 0.035), 0.03);
    add(ell([hf[0], hf[1] - 0.05, hf[2] + 0.03], [0.07, 0.03, 0.09]), 0.03);
  }
  // the fish tail: down from the barrel, coiling forward under the body and up into a fluke
  const tp = [[0, 1.1, -0.1], [0, 0.78, -0.32], [0, 0.42, -0.3], [0, 0.2, -0.05], [0, 0.18, 0.28], [0, 0.34, 0.48], [0, 0.56, 0.42], [0, 0.66, 0.24]];
  const tr = [0.24, 0.21, 0.17, 0.14, 0.11, 0.085, 0.06, 0.04];
  for (let i = 0; i < tp.length - 1; i++) add(cone(tp[i], tp[i + 1], tr[i], tr[i + 1]), 0.04);
  for (const sx of [-1, 1]) add(cone([0, 0.66, 0.24], [sx * 0.24, 0.78, 0.1], 0.04, 0.012), 0.03);
  // dorsal fin crest along the tail
  for (let k = 0; k < 4; k++) add(ell(lerp3([0, 1.02, -0.3], [0, 0.48, -0.44], k / 3), [0.02, 0.07, 0.07]), 0.03);
  add(box([0, 0.05, 0.1], [0.36, 0.06, 0.5], 0.02), 0.04);              // plinth (sea-rock)
  return mesh(union(P), [-0.45, -0.05, -0.55], [0.45, 2.3, 1.15], cell);
}

// ---------------------------------------------------------------- the Underworld
// Cerberus sitting: the body (with a serpent for a tail) is one mesh; each of the three heads is meshed on its own
// so that it can turn and watch whoever comes near. Units: metres, front +z; the heads face +z from their pivot.
export function cerberusGeometry(cell = 0.07) {
  const P = [], add = (f, k = 0.15) => P.push([f, k]);
  add(ell([0, 1.95, 0.45], [0.85, 1.0, 0.82]), 0);                 // chest
  add(ell([0, 1.35, -0.55], [0.8, 0.82, 0.95]), 0.35);             // belly & loins
  for (const sx of [-1, 1]) {
    add(ell([sx * 0.55, 0.78, -0.72], [0.44, 0.72, 0.78]), 0.25);   // haunches
    add(ell([sx * 0.62, 0.16, -0.02], [0.22, 0.14, 0.45]), 0.15);   // hind feet
    add(cone([sx * 0.46, 1.7, 0.78], [sx * 0.46, 0.2, 0.98], 0.27, 0.17), 0.18);   // forelegs
    add(ell([sx * 0.46, 0.13, 1.16], [0.23, 0.13, 0.3]), 0.1);      // paws
    for (let k = 0; k < 4; k++) add(cone([sx * (0.38 + k * 0.07), 0.08, 1.3], [sx * (0.38 + k * 0.07), 0.05, 1.45], 0.04, 0.02), 0.03);   // claws
  }
  // necks: three, rising from the shoulders
  for (const [nx, ny, nz] of CERB_NECKS) add(cone([nx * 0.35, 2.35, 0.75], [nx, ny, nz], 0.5, 0.36), 0.3);
  // snakes along the spine (his mane)
  for (let k = 0; k < 7; k++) { const z = 0.3 - k * 0.28, sx = (k % 2 ? 1 : -1) * 0.12; add(cone([sx, 2.5 - k * 0.12, z], [sx * 2.2, 2.95 - k * 0.12, z - 0.15], 0.07, 0.035), 0.06); }
  // the serpent tail, coiling on the ground beside him
  const tp = [[0, 0.75, -1.35], [0.3, 0.35, -1.75], [0.9, 0.22, -1.85], [1.45, 0.2, -1.45], [1.6, 0.2, -0.8], [1.35, 0.32, -0.3], [1.35, 0.6, 0.0]];
  const tr = [0.3, 0.24, 0.2, 0.17, 0.14, 0.12, 0.1];
  for (let i = 0; i < tp.length - 1; i++) add(cone(tp[i], tp[i + 1], tr[i], tr[i + 1]), 0.08);
  add(ell([1.36, 0.72, 0.12], [0.13, 0.1, 0.2]), 0.05);            // the serpent's head, raised
  return mesh(union(P), [-1.9, -0.05, -2.4], [2.0, 3.9, 2.4], cell);
}
// neck ends (head pivots): centre, left, right
export const CERB_NECKS = [[0, 3.35, 1.45], [-1.15, 3.05, 1.2], [1.15, 3.05, 1.2]];
export function cerberusHead(cell = 0.035) {
  const P = [], add = (f, k = 0.06) => P.push([f, k]);
  add(ell([0, 0.05, 0], [0.38, 0.35, 0.44]), 0);                   // skull
  add(cone([0, 0.0, 0.25], [0, -0.06, 0.85], 0.25, 0.15), 0.1);    // muzzle
  add(ell([0, -0.02, 0.88], [0.11, 0.08, 0.07]), 0.04);             // nose
  add(cone([0, -0.22, 0.2], [0, -0.42, 0.72], 0.17, 0.09), 0.06);  // lower jaw, open
  for (const sx of [-1, 1]) {
    add(cone([sx * 0.2, 0.28, -0.08], [sx * 0.3, 0.72, -0.18], 0.13, 0.02), 0.06);   // ears, pricked
    add(ell([sx * 0.17, 0.16, 0.3], [0.11, 0.06, 0.1]), 0.04);     // brow ridges
    for (let k = 0; k < 3; k++) {                                   // fangs
      add(cone([sx * 0.11, -0.1, 0.72 - k * 0.14], [sx * 0.11, -0.24, 0.7 - k * 0.14], 0.035, 0.008), 0.01);
      add(cone([sx * 0.08, -0.36, 0.62 - k * 0.12], [sx * 0.09, -0.24, 0.64 - k * 0.12], 0.03, 0.006), 0.01);
    }
  }
  for (let k = 0; k < 5; k++) add(ell([0, 0.2 - k * 0.06, -0.38 - k * 0.05], [0.3 - k * 0.02, 0.28, 0.16]), 0.1);   // ruff into the neck
  P.push([ell([0, -0.18, 0.5], [0.12, 0.09, 0.3]), 0.04, 'sub']);   // the open mouth
  return mesh(union(P), [-0.55, -0.6, -0.75], [0.55, 0.85, 1.05], cell);
}
export const CERB_EYES = [[-0.15, 0.1, 0.36], [0.15, 0.1, 0.36]];

// Charon: a gaunt hooded ferryman in a ragged cloak, standing, the right hand out on his pole
export function charonGeometry(cell = 0.022) {
  const P = [], add = (f, k = 0.05) => P.push([f, k]);
  add(cone([0, 0.02, 0], [0, 1.45, 0.02], 0.44, 0.19), 0);          // the cloak falls from the shoulders
  for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2; add(cone([Math.cos(a) * 0.36, 0.05, Math.sin(a) * 0.36], [Math.cos(a) * 0.17, 1.3, Math.sin(a) * 0.17], 0.07, 0.02), 0.06); }   // folds
  add(ell([0, 1.5, 0], [0.27, 0.13, 0.17]), 0.08);                  // shoulders, stooped
  add(ell([0, 1.73, 0.06], [0.19, 0.23, 0.21]), 0.06);              // the hood
  add(cone([0, 1.9, -0.05], [0, 1.6, -0.24], 0.1, 0.04), 0.06);     // its peak hanging behind
  P.push([ell([0, 1.69, 0.22], [0.12, 0.16, 0.12]), 0.03, 'sub']);  // the dark opening of the hood
  add(ell([0, 1.64, 0.1], [0.075, 0.1, 0.07]), 0.02);               // a skull-like face deep inside
  // arms in wide sleeves: right forward on the pole, left drawn back
  add(cone([0.2, 1.45, 0], [0.32, 1.22, 0.3], 0.09, 0.1), 0.06); add(cone([0.32, 1.22, 0.3], [0.33, 1.25, 0.48], 0.035, 0.03), 0.015);
  add(cone([-0.2, 1.45, 0], [-0.3, 1.05, 0.12], 0.09, 0.1), 0.06); add(cone([-0.3, 1.05, 0.12], [-0.3, 0.93, 0.22], 0.035, 0.03), 0.015);
  return mesh(union(P), [-0.65, -0.05, -0.6], [0.65, 2.05, 0.7], cell);
}
export const CHARON_EYES = [[-0.035, 1.67, 0.16], [0.035, 1.67, 0.16]];

// a shade of the dead: a veiled, drifting figure, no feet
export function shadeGeometry(cell = 0.04) {
  const P = [], add = (f, k = 0.08) => P.push([f, k]);
  add(cone([0, 0.1, 0], [0, 1.35, 0], 0.3, 0.17), 0);
  add(ell([0, 1.45, 0.02], [0.2, 0.1, 0.13]), 0.1);
  add(ell([0, 1.64, 0.03], [0.12, 0.15, 0.13]), 0.06);
  add(cone([0.17, 1.4, 0], [0.12, 0.95, 0.12], 0.07, 0.05), 0.08);
  add(cone([-0.17, 1.4, 0], [-0.1, 0.95, 0.14], 0.07, 0.05), 0.08);
  return mesh(union(P), [-0.45, -0.05, -0.4], [0.45, 1.85, 0.45], cell);
}

// enthroned colossi for the palace of Hades: the king, bearded, his bident in the right hand; the queen with a
// pomegranate held out and a torch. Seated: the seat is at y = 0.86, the feet rest on y = 0.
export function hadesGeometry(cell = 0.014) {
  const P = [];
  heroicBody(P, {
    legL: [[-0.085, 0.96, 0.01], [-0.11, 0.96, 0.46], [-0.12, 0.1, 0.52], [-0.12, 0.035, 0.72]],
    legR: [[0.085, 0.96, 0.01], [0.11, 0.96, 0.46], [0.13, 0.1, 0.5], [0.13, 0.035, 0.7]],
    armR: [[0.2, 1.5, 0], [0.36, 1.3, 0.1], [0.38, 1.52, 0.26]], handR: ell([0.38, 1.56, 0.28], [0.045, 0.055, 0.045]),
    armL: [[-0.2, 1.5, 0], [-0.32, 1.18, -0.02], [-0.34, 1.06, 0.3]], handL: ell([-0.34, 1.04, 0.36], [0.05, 0.035, 0.07]),
  });
  // the himation: across the lap and over the left shoulder, hanging to the feet between the knees
  P.push([ell([0, 0.98, 0.25], [0.27, 0.15, 0.36]), 0.06]);
  P.push([box([0, 0.5, 0.53], [0.24, 0.46, 0.09], 0.06), 0.08]);
  P.push([cone([-0.16, 1.56, -0.04], [0.14, 1.06, 0.1], 0.08, 0.1), 0.06]);
  for (let k = 0; k < 6; k++) P.push([cone([-0.2 + k * 0.08, 0.92, 0.6], [-0.22 + k * 0.088, 0.06, 0.62], 0.018, 0.026), 0.03]);
  return { g: mesh(union(P), [-0.6, -0.04, -0.4], [0.6, 2.05, 0.85], cell), bident: { x: 0.38, z: 0.28, y0: 0.0, y1: 2.6 } };
}
export function persephoneGeometry(cell = 0.013) {
  const P = [], add = (f, k = 0.04) => P.push([f, k]);
  add(ell([0, 0.98, 0], [0.15, 0.11, 0.1]), 0);
  add(ell([0, 1.16, 0.0], [0.12, 0.13, 0.09]), 0.06);
  add(ell([0, 1.38, 0.0], [0.16, 0.14, 0.105]), 0.06);
  for (const sx of [-1, 1]) { add(ell([sx * 0.06, 1.37, 0.06], [0.055, 0.05, 0.045]), 0.06); add(ell([sx * 0.155, 1.47, 0], [0.065, 0.06, 0.065]), 0.04); }
  add(ell([0, 1.3, 0.03], [0.17, 0.17, 0.115]), 0.08);              // the peplos' overfold across the breast
  for (let k = 0; k < 5; k++) add(cone([-0.1 + k * 0.05, 1.42, 0.1], [-0.12 + k * 0.06, 1.12, 0.12], 0.012, 0.018), 0.03);
  add(cone([0, 1.47, 0], [0, 1.58, 0.01], 0.05, 0.045), 0.04);
  add(ell([0, 1.665, 0.015], [0.075, 0.088, 0.085]), 0.03);         // head
  add(ell([0, 1.69, -0.02], [0.085, 0.08, 0.09]), 0.02);            // hair
  add(cone([0, 1.64, -0.08], [0, 1.36, -0.11], 0.075, 0.06), 0.04); // the long hair down the back
  for (const sx of [-1, 1]) add(cone([sx * 0.07, 1.64, 0.0], [sx * 0.09, 1.42, 0.03], 0.035, 0.03), 0.03);   // locks over the shoulders
  add(cone([0, 1.735, 0], [0, 1.8, 0], 0.075, 0.082), 0.01);        // polos crown
  add(cone([0, 1.67, 0.085], [0, 1.64, 0.1], 0.01, 0.012), 0.008);  // nose
  // chiton over the lap and to the feet, in vertical folds
  add(ell([0, 0.95, 0.24], [0.24, 0.14, 0.34]), 0.06);
  add(box([0, 0.5, 0.52], [0.23, 0.47, 0.09], 0.06), 0.08);
  for (let k = 0; k < 7; k++) add(cone([-0.18 + k * 0.06, 0.92, 0.6], [-0.21 + k * 0.07, 0.04, 0.62], 0.016, 0.024), 0.03);
  for (const sx of [-1, 1]) add(ell([sx * 0.1, 0.03, 0.68], [0.045, 0.03, 0.08]), 0.02);   // feet
  // right hand forward with the pomegranate, left hand up on the torch
  add(cone([0.15, 1.46, 0], [0.24, 1.2, 0.15], 0.05, 0.04), 0.03); add(cone([0.24, 1.2, 0.15], [0.26, 1.22, 0.4], 0.038, 0.028), 0.03);
  add(ell([0.26, 1.22, 0.44], [0.035, 0.025, 0.05]), 0.015);
  add(cone([-0.15, 1.46, 0], [-0.27, 1.2, 0.05], 0.05, 0.04), 0.03); add(cone([-0.27, 1.2, 0.05], [-0.28, 1.42, 0.22], 0.038, 0.028), 0.03);
  add(ell([-0.28, 1.45, 0.24], [0.035, 0.045, 0.035]), 0.015);
  return { g: mesh(union(P), [-0.5, -0.04, -0.35], [0.5, 1.95, 0.8], cell), fruit: [0.26, 1.27, 0.46], torch: [-0.28, 1.45, 0.24] };
}
