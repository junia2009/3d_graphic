// The other Olympians (walk mode). Zeus has the summit; the rest of the twelve keep their own sanctuaries on the
// ledges, terraces and the lake shore of the massif, each one in its own idiom:
//   Hera        – a small Ionic temple (prostyle, four columns) on the western terrace, facing the summit
//   Athena      – a bronze Promachos with spear and shield, and her owl on a votive Ionic column
//   Poseidon    – a Doric temple on the lake shore, a pier out to his bronze colossus on an islet, dolphins
//   Aphrodite   – a naiskos by the lake with a marble scallop-shell basin
//   Hephaestus  – a smithy under the northern crags: hearth with live coals, smoke, anvil, ingots
//   Artemis     – an open shrine on the southern slope: stele with a silver-gilt crescent, the huntress with her bow
//   Demeter     – a round altar heaped with bronze sheaves, the goddess with her torch
//   Dionysus    – a great bronze krater for the wine
//   Hermes      – herms marking the way to every sanctuary
//   (Apollo keeps the round temple on the summit; Hestia the sacred fire.)
// Statues are archaic and columnar (kore-like): a lathed, flattened body with vertical drapery folds.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, snoise } from './noise.js';
import { createMarbleMaterial, tag, clean } from './temple.js';
import { flutedShaft, capital, bronzeMaterial } from './ruins.js';
import { poseidonGeometry, dolphinGeometry, hippocampGeometry } from './figures.js';
import { SHRINES, HERMS, LAKE } from './world.js';

const PI = Math.PI;
const C = (g) => clean(tag(g, 0));

// ---------- building blocks (local coords, base at y = 0) ----------
function atticBase(R) {
  const pts = [[0, 0], [R * 1.42, 0], [R * 1.42, 0.1], [R * 1.3, 0.11], [R * 1.36, 0.16], [R * 1.3, 0.21], [R * 1.12, 0.23], [R * 1.08, 0.27], [R * 1.18, 0.3], [R * 1.12, 0.34], [R * 1.0, 0.36], [0, 0.36]];
  return C(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 40));
}
// Ionic capital: echinus, a channelled bolster ending in a volute spiral on each side, thin abacus
function ionicCapital(R) {
  const out = [];
  const ech = new THREE.CylinderGeometry(R * 1.12, R * 0.98, 0.12, 36); ech.translate(0, 0.06, 0); out.push(C(ech));
  const bol = new THREE.BoxGeometry(R * 2.5, 0.16, R * 2.2); bol.translate(0, 0.2, 0); out.push(C(bol));
  for (const sx of [-1, 1]) {
    const roll = new THREE.CylinderGeometry(0.15 * R / 0.3, 0.15 * R / 0.3, R * 2.3, 20); roll.rotateX(PI / 2); roll.translate(sx * R * 1.28, 0.15, 0); out.push(C(roll));
    for (const sz of [-1, 1]) for (const [rr, tt] of [[0.11, 0.028], [0.055, 0.024]]) {
      const t = new THREE.TorusGeometry(rr * R / 0.3, tt * R / 0.3, 6, 18); t.translate(sx * R * 1.28, 0.15, sz * R * 1.16); out.push(C(t));
    }
  }
  const ab = new THREE.BoxGeometry(R * 2.9, 0.07, R * 2.6); ab.translate(0, 0.315, 0); out.push(C(ab));
  return out;
}
const IONIC_CAP_H = 0.35, IONIC_BASE_H = 0.36;
function ionicColumn(R, H, seed) {
  const shaft = flutedShaft(R, R * 0.86, H - IONIC_CAP_H - IONIC_BASE_H, seed, false); shaft.translate(0, IONIC_BASE_H, 0);
  return [atticBase(R), shaft, ...ionicCapital(R * 0.86).map((g) => g.translate(0, H - IONIC_CAP_H, 0))];
}
function box(w, h, d, x = 0, y = 0, z = 0) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y + h / 2, z); return C(g); }
// triangular pediment in the z-y plane, extruded along x (thickness d), apex height h, base width w
function pediment(w, h, d) {
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); g.rotateY(PI / 2);
  return C(g);
}
// a trident standing on y = 0: shaft of length len (radius th), three barbed tines on a curved crossbar (span w)
function trident(len, th, w = len * 0.13) {
  const out = [];
  const sh = new THREE.CylinderGeometry(th, th * 1.15, len, 10); sh.translate(0, len / 2, 0); out.push(sh);
  const fe = new THREE.SphereGeometry(th * 2.2, 10, 8); fe.translate(0, len - th, 0); out.push(fe);
  const bar = new THREE.TorusGeometry(w, th * 1.2, 6, 16, PI); bar.rotateZ(PI); bar.translate(0, len + w * 0.9, 0); out.push(bar);
  for (const sx of [-1, 0, 1]) {
    const tl = sx ? w * 1.3 : w * 2.1, y0 = sx ? len + w * 0.9 : len;
    const pr = new THREE.CylinderGeometry(th * 0.8, th, tl, 8); pr.translate(sx * w, y0 + tl / 2, 0); out.push(pr);
    const tp = new THREE.ConeGeometry(th * 2.2, w * 0.7, 4); tp.translate(sx * w, y0 + tl + w * 0.35, 0); out.push(tp);
    const bb = new THREE.ConeGeometry(th * 1.1, w * 0.45, 4); bb.rotateZ(sx ? -sx * 0.6 : 0.6); bb.translate(sx * w + (sx || 1) * th * 2.2, y0 + tl - w * 0.15, 0); out.push(bb);
  }
  return out;
}
// archaic standing figure, height h, front = +z. extras add attributes (spear, shield, polos, bow, torch ...)
function figure(h, seed) {
  const prof = [[0, 0], [0.11, 0], [0.122, 0.02], [0.125, 0.06], [0.112, 0.2], [0.1, 0.36], [0.105, 0.48], [0.088, 0.6], [0.098, 0.7], [0.108, 0.76], [0.116, 0.8], [0.09, 0.825], [0.036, 0.84], [0.034, 0.87], [0, 0.875]];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r * h, y * h)), 40);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), th = Math.atan2(z, x), v = y / h;
    // vertical folds of the chiton below the girdle, a diagonal himation fold over the chest
    const fold = 1 + 0.07 * Math.cos(th * 17 + seed) * Math.sqrt(Math.max(0, 1 - v / 0.6)) + 0.03 * Math.cos(th * 9 + v * 14) * Math.max(0, 1 - Math.abs(v - 0.7) / 0.1);
    p.setXYZ(i, x * fold, y, z * fold * 0.72);
  }
  g.computeVertexNormals();
  const out = [C(g)];
  const head = new THREE.SphereGeometry(0.058 * h, 20, 14); head.scale(0.9, 1.12, 1.0); head.translate(0, 0.925 * h, 0.005 * h); out.push(C(head));
  const hair = new THREE.SphereGeometry(0.06 * h, 16, 10, 0, PI * 2, 0, PI * 0.6); hair.scale(0.95, 1.1, 1.05); hair.translate(0, 0.93 * h, -0.006 * h); out.push(C(hair));
  // arms hanging at the sides, forearms brought forward
  for (const sx of [-1, 1]) {
    const up = new THREE.CapsuleGeometry(0.027 * h, 0.2 * h, 4, 10); up.rotateZ(sx * 0.12); up.translate(sx * 0.122 * h, 0.68 * h, 0); out.push(C(up));
    const fo = new THREE.CapsuleGeometry(0.023 * h, 0.15 * h, 4, 10); fo.rotateX(PI / 2 - 0.25); fo.translate(sx * 0.13 * h, 0.54 * h, 0.07 * h); out.push(C(fo));
  }
  return out;
}

export async function setup(ctx) {
  const { td, scene, fxScene } = ctx;
  const H = (x, z) => td.height(x, z);
  const rnd = mulberry32(1312);
  const marble = [], bronze = [], sculpt = [], gold = [];
  // sculpted figures (signed-distance fields, meshed once)
  const POSEIDON = poseidonGeometry(0.013), HIPPO = hippocampGeometry(0.03);
  const floors = [], walls = [], cyls = [], rocks = [];
  const places = [];
  const weather = (g, v = rnd()) => { g.attributes.paint.array.fill(7 + Math.min(0.99, v)); return g; };

  // a sanctuary frame: local +x is the front; rot turns it (multiples of 90° keep the colliders axis-aligned)
  const site = (cx, cz, rot = 0) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    const W = (lx, lz) => [cx + lx * c + lz * s, cz - lx * s + lz * c];
    const place = (g, lx, y, lz, ry = 0) => { if (ry + rot) g.rotateY(ry + rot); const [x, z] = W(lx, lz); g.translate(x, y, z); return g; };
    const wb = (lx0, lx1, lz0, lz1) => { const a = W(lx0, lz0), b = W(lx1, lz1); return [Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])]; };
    return {
      W,
      m: (g, lx, y, lz, ry = 0, v) => { marble.push(weather(place(g, lx, y, lz, ry), v)); },
      b: (g, lx, y, lz, ry = 0) => { bronze.push(place(g, lx, y, lz, ry)); },
      mp: (g, lx, y, lz, ry = 0, paint = 0) => { g.attributes.paint.array.fill(paint); marble.push(place(g, lx, y, lz, ry)); },
      sc: (g, lx, y, lz, ry = 0) => { sculpt.push(place(g, lx, y, lz, ry)); },
      au: (g, lx, y, lz, ry = 0) => { gold.push(place(g, lx, y, lz, ry)); },
      floor: (lx0, lx1, lz0, lz1, top) => floors.push({ box: wb(lx0, lx1, lz0, lz1), top }),
      wall: (lx0, lx1, lz0, lz1, lo, hi) => walls.push([...wb(lx0, lx1, lz0, lz1), lo, hi]),
      cyl: (lx, lz, r, lo, hi) => { const [x, z] = W(lx, lz); cyls.push([x, z, r, lo, hi]); },
      // highest / lowest ground under a local rectangle
      ground: (lx0, lx1, lz0, lz1) => { let hi = -1e9, lo = 1e9; for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) { const [x, z] = W(lx0 + (lx1 - lx0) * i / 8, lz0 + (lz1 - lz0) * j / 8); const h = H(x, z); hi = Math.max(hi, h); lo = Math.min(lo, h); } return [lo, hi]; },
    };
  };
  // stepped platform (crepidoma) centred on the site; returns the top
  const steps = (S, L, Wd, n, sh = 0.28, grow = 0.55, v) => {
    const [lo, hi] = S.ground(-L / 2 - n * grow, L / 2 + n * grow, -Wd / 2 - n * grow, Wd / 2 + n * grow);
    const base = hi + 0.08 - sh * (n - 1);
    for (let k = 0; k < n; k++) {
      const l = L + (n - 1 - k) * grow * 2, w = Wd + (n - 1 - k) * grow * 2, top = base + sh * k + sh;
      const y0 = k === 0 ? lo - 1.5 : top - sh;
      S.m(box(l, top - y0, w, 0, y0, 0), 0, 0, 0, 0, v ?? 0.6 + 0.3 * rnd());
      S.floor(-l / 2, l / 2, -w / 2, w / 2, top);
    }
    return base + sh * n;
  };
  const statue = (S, lx, y, lz, ry, h, extras, inBronze = false) => {
    const parts = [...figure(h, rnd() * 10), ...extras(h)];
    for (const g of parts) (inBronze ? S.b : S.m)(g, lx, y, lz, ry, 0.92);
    S.cyl(lx, lz, 0.16 * h, y, y + h);
  };
  const pedestal = (S, lx, y, lz, w, h, d) => {
    S.m(box(w + 0.2, 0.18, d + 0.2, 0, -0.18, 0), lx, y + 0.18, lz);
    S.m(box(w, h - 0.36, d), lx, y + 0.18, lz);
    S.m(box(w + 0.16, 0.18, d + 0.16), lx, y + h - 0.18, lz);
    S.wall(lx - w / 2 - 0.1, lx + w / 2 + 0.1, lz - d / 2 - 0.1, lz + d / 2 + 0.1, y - 1, y + h);
    return y + h;
  };
  // block altar with a moulded cornice and horn-like corner acroteria
  const altar = (S, lx, y, lz, w, h, d) => {
    S.m(box(w + 0.3, 0.2, d + 0.3), lx, y, lz);
    S.m(box(w, h - 0.4, d), lx, y + 0.2, lz);
    S.m(box(w + 0.24, 0.2, d + 0.24), lx, y + h - 0.2, lz);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const k = new THREE.CylinderGeometry(0.06, 0.14, 0.32, 10); k.rotateZ(sx * 0.3); k.translate(0, 0.16, 0); S.m(C(k), lx + sx * (w / 2 - 0.05), y + h, lz + sz * (d / 2 - 0.05)); }
    S.wall(lx - w / 2 - 0.15, lx + w / 2 + 0.15, lz - d / 2 - 0.15, lz + d / 2 + 0.15, y - 1, y + h);
  };
  const ashlar = (S, lx0, lx1, lz, t, y0, y1, doorAt, doorW, doorH) => {
    // a wall along local x at lz, thickness t, coursed blocks; optional door centred at doorAt
    const ch = 0.5; let c = 0;
    for (let y = y0; y < y1 - 0.01; y += ch, c++) {
      const hh = Math.min(ch, y1 - y);
      let x = lx0 - (c % 2) * 0.6;
      while (x < lx1) {
        const bl = 1.15 + 0.1 * rnd(); let a = Math.max(lx0, x), b = Math.min(lx1, x + bl);
        if (doorAt !== undefined && y < y0 + doorH) {
          if (b > doorAt - doorW / 2 && a < doorAt + doorW / 2) { if (a < doorAt - doorW / 2) b = doorAt - doorW / 2; else if (b > doorAt + doorW / 2) a = doorAt + doorW / 2; else { x += bl; continue; } }
        }
        if (b - a > 0.05) S.m(box(b - a - 0.012, hh - 0.012, t), (a + b) / 2, y, lz);
        x += bl;
      }
    }
  };

  // ======================= HERA: Ionic prostyle temple =======================
  {
    const { x, z } = SHRINES.hera, S = site(x, z, 0);
    const L = 15.6, Wd = 8.4;
    const y0 = steps(S, L, Wd, 3, 0.3, 0.6, 0.75);
    const R = 0.32, Hc = 5.8;
    const xc = L / 2 - 0.8;
    for (const lz of [-3, -1, 1, 3]) { for (const g of ionicColumn(R, Hc, lz * 3.1 + 4)) S.m(g, xc, y0, lz, 0, 0.8); S.cyl(xc, lz, R + 0.12, y0, y0 + Hc); }
    // cella: side walls, back wall, front wall with the door, antae
    const cx0 = -L / 2 + 0.6, cx1 = L / 2 - 2.9, t = 0.6, wz = Wd / 2 - 0.6;
    const yTop = y0 + Hc;
    for (const sz of [-1, 1]) { const S2 = site(x, z, 0); ashlar(S2, cx0, cx1 + 1.6, sz * wz, t, y0, yTop); S.wall(cx0, cx1 + 1.6, sz * wz - t / 2, sz * wz + t / 2, y0, yTop); }
    // back and front walls run along z: build them in a frame turned 90°
    const SB = site(...S.W(cx0, 0), PI / 2), SF = site(...S.W(cx1, 0), PI / 2);
    ashlar(SB, -wz, wz, 0, t, y0, yTop); S.wall(cx0 - t / 2, cx0 + t / 2, -wz, wz, y0, yTop);
    ashlar(SF, -wz, wz, 0, t, y0, yTop, 0, 1.9, 3.9);
    S.wall(cx1 - t / 2, cx1 + t / 2, -wz, -0.95, y0, yTop); S.wall(cx1 - t / 2, cx1 + t / 2, 0.95, wz, y0, yTop);
    S.m(box(t + 0.1, 0.5, 2.6), cx1, y0 + 3.9, 0);          // lintel
    for (const sz of [-1, 1]) S.m(box(0.75, Hc, 0.85), cx1 + 1.6, y0, sz * wz);   // antae
    // entablature: three-fascia architrave, frieze, dentils, cornice
    S.m(box(L - 0.6, 0.18, Wd - 0.6), 0, yTop, 0); S.m(box(L - 0.5, 0.2, Wd - 0.5), 0, yTop + 0.18, 0); S.m(box(L - 0.4, 0.22, Wd - 0.4), 0, yTop + 0.38, 0);
    S.m(box(L - 0.4, 0.62, Wd - 0.4), 0, yTop + 0.6, 0);
    for (let k = 0; k < 64; k++) { const lx = -L / 2 + 0.3 + (L - 0.6) * k / 63; for (const sz of [-1, 1]) S.m(box(0.12, 0.14, 0.14), lx, yTop + 1.22, sz * (Wd / 2 - 0.15)); }
    for (let k = 0; k < 34; k++) { const lz = -Wd / 2 + 0.3 + (Wd - 0.6) * k / 33; for (const sx of [-1, 1]) S.m(box(0.14, 0.14, 0.12), sx * (L / 2 - 0.15), yTop + 1.22, lz); }
    const yC = yTop + 1.36;
    S.m(box(L + 0.2, 0.26, Wd + 0.2), 0, yC, 0);
    // pediments, raking cornices, roof with cover-tile ridges, acroteria
    const ph = 1.5, yR = yC + 0.26;
    for (const sx of [-1, 1]) {
      S.m(pediment(Wd - 0.4, ph, 0.5), sx * (L / 2 - 0.3), yR, 0);
      for (const sz of [-1, 1]) { const rc = new THREE.BoxGeometry(0.62, 0.22, Math.hypot(Wd / 2 + 0.1, ph) + 0.2); rc.rotateX(sz * Math.atan2(ph, Wd / 2)); S.m(C(rc), sx * (L / 2 - 0.2), yR + ph / 2 + 0.08, sz * Wd / 4); }
      const ak = new THREE.CylinderGeometry(0.3, 0.12, 0.7, 12); ak.translate(0, 0.35, 0); S.m(C(ak), sx * (L / 2 - 0.2), yR + ph + 0.1, 0, 0, 0.9);
      for (const sz of [-1, 1]) { const ac = new THREE.ConeGeometry(0.22, 0.6, 8); ac.translate(0, 0.3, 0); S.m(C(ac), sx * (L / 2 - 0.2), yR + 0.1, sz * (Wd / 2), 0, 0.9); }
    }
    const slopeA = Math.atan2(ph, Wd / 2), rl = Math.hypot(Wd / 2 + 0.3, ph);
    for (const sz of [-1, 1]) {
      const r = new THREE.BoxGeometry(L - 0.3, 0.22, rl); r.rotateX(sz * slopeA); S.m(C(r), 0, yR + ph / 2 + 0.06, sz * Wd / 4, 0, 0.55);
      for (let k = 0; k < 24; k++) { const cv = new THREE.CylinderGeometry(0.07, 0.07, rl, 6); cv.rotateX(PI / 2 + sz * slopeA); S.m(C(cv), -L / 2 + 0.5 + (L - 1) * k / 23, yR + ph / 2 + 0.2, sz * Wd / 4, 0, 0.55); }
    }
    // cult statue: Hera enthroned-standing with polos crown and sceptre, at the back of the cella
    const py = pedestal(S, cx0 + 1.6, y0, 0, 1.4, 0.9, 1.2);
    statue(S, cx0 + 1.6, py, 0, PI / 2, 3.0, (h) => {
      const polos = new THREE.CylinderGeometry(0.065 * h, 0.055 * h, 0.07 * h, 18); polos.translate(0, 0.99 * h, 0);
      const sc = new THREE.CylinderGeometry(0.012 * h, 0.012 * h, 1.1 * h, 8); sc.translate(0.17 * h, 0.55 * h, 0.08 * h);
      const kn = new THREE.SphereGeometry(0.03 * h, 10, 8); kn.translate(0.17 * h, 1.1 * h, 0.08 * h);
      return [C(polos), C(sc), C(kn)];
    });
    // the great altar in front of the temple, on the axis
    const [, ah] = S.ground(L / 2 + 7, L / 2 + 11, -2, 2);
    altar(S, L / 2 + 9, ah - 0.1, 0, 1.6, 1.2, 3.2);
    places.push({ name: 'ヘラの神殿', x, z, r: L / 2 + 8 });
  }

  // ======================= ATHENA: Promachos + owl column =======================
  {
    const { x, z } = SHRINES.athena, S = site(x, z, -PI / 2);     // front faces +z (towards the summit)
    const y0 = steps(S, 7, 7, 3, 0.25, 0.5);
    const py = pedestal(S, -0.6, y0, -1.2, 1.8, 2.2, 1.8);
    statue(S, -0.6, py, -1.2, PI / 2, 3.9, (h) => {
      const crest = new THREE.BoxGeometry(0.02 * h, 0.06 * h, 0.15 * h); crest.translate(0, 1.0 * h, -0.01 * h);
      const helm = new THREE.SphereGeometry(0.064 * h, 16, 10, 0, PI * 2, 0, PI * 0.55); helm.translate(0, 0.935 * h, 0);
      const spear = new THREE.CylinderGeometry(0.008 * h, 0.01 * h, 1.45 * h, 8); spear.translate(0.16 * h, 0.7 * h, 0.1 * h);
      const tip = new THREE.ConeGeometry(0.02 * h, 0.09 * h, 8); tip.translate(0.16 * h, 1.47 * h, 0.1 * h);
      const shield = new THREE.CylinderGeometry(0.2 * h, 0.2 * h, 0.02 * h, 32); shield.rotateX(PI / 2); shield.rotateY(-0.5); shield.translate(-0.19 * h, 0.36 * h, 0.08 * h);
      const boss = new THREE.SphereGeometry(0.05 * h, 12, 8); boss.scale(1, 1, 0.5); boss.rotateY(-0.5); boss.translate(-0.19 * h - 0.007 * h, 0.36 * h, 0.095 * h);
      return [C(crest), C(helm), C(spear), C(tip), C(shield), C(boss)];
    }, true);
    // her owl on a votive Ionic column
    const cx = 1.8, cz = 1.6, Hc = 4.6, R = 0.24;
    const [, gy] = S.ground(cx - 0.5, cx + 0.5, cz - 0.5, cz + 0.5);
    const by = Math.max(y0, gy);
    for (const g of ionicColumn(R, Hc, 7.7)) S.m(g, cx, by, cz, 0, 0.85);
    S.cyl(cx, cz, R + 0.15, by, by + Hc);
    const top = by + Hc;
    const body = new THREE.SphereGeometry(0.26, 18, 14); body.scale(0.9, 1.25, 0.85); body.translate(0, 0.32, 0);
    const head = new THREE.SphereGeometry(0.19, 16, 12); head.scale(1.1, 0.9, 1); head.translate(0, 0.7, 0.02);
    const out = [body, head];
    for (const sx of [-1, 1]) {
      const ear = new THREE.ConeGeometry(0.05, 0.13, 6); ear.rotateZ(-sx * 0.35); ear.translate(sx * 0.12, 0.85, 0); out.push(ear);
      const eye = new THREE.CylinderGeometry(0.06, 0.06, 0.03, 14); eye.rotateX(PI / 2); eye.translate(sx * 0.075, 0.72, 0.17); out.push(eye);
      const wing = new THREE.SphereGeometry(0.2, 12, 10); wing.scale(0.35, 1.05, 0.8); wing.translate(sx * 0.2, 0.3, -0.03); out.push(wing);
    }
    const beak = new THREE.ConeGeometry(0.03, 0.08, 6); beak.rotateX(PI); beak.translate(0, 0.64, 0.19); out.push(beak);
    const tail = new THREE.BoxGeometry(0.2, 0.18, 0.05); tail.rotateX(0.4); tail.translate(0, 0.06, -0.2); out.push(tail);
    for (const g of out) S.b(g, cx, top, cz, PI / 2);
    places.push({ name: 'アテナの像', x, z, r: 11 });
  }

  // ======================= POSEIDON: the sanctuary of the Earthshaker on the lake shore =======================
  // A Doric peripteral temple (6 × 13 columns, after Sounion) on a podium at the water's edge, its front to the lake;
  // a grand stair flanked by bronze hippocamps runs down to a marble pier, which leads out to a rock islet where the
  // god's colossus strides over the water, trident raised, with bronze dolphins leaping around him.
  {
    const TX = 342, TZ = 90, S = site(TX, TZ, PI / 2); S.rot = PI / 2;   // local +x = north, towards the lake
    const L = 28.3, Wd = 12.8, n = 3, sh = 0.32;
    const y0 = steps(S, L, Wd, n, sh, 0.5, 0.9);
    // the peristyle
    const R0 = 0.47, R1 = 0.37, Hc = 6.1, capS = 1.1, Hs = Hc - 0.5 * capS;
    const cols = [];
    for (let i = 0; i < 13; i++) for (const lz of [-5.75, 5.75]) cols.push([-13.5 + 2.25 * i, lz]);
    for (const lz of [-3.45, -1.15, 1.15, 3.45]) for (const lx of [-13.5, 13.5]) cols.push([lx, lz]);
    for (const [lx, lz] of cols) {
      S.m(flutedShaft(R0, R1, Hs, lx * 1.3 + lz, false), lx, y0, lz, 0, 0.93);
      for (const g of capital(R1, capS)) S.m(g, lx, y0 + Hs, lz, 0, 0.93);
      S.cyl(lx, lz, R0 + 0.08, y0, y0 + Hc);
    }
    // cella: pronaos with two columns in antis, the naos with its door, a shallow opisthodomos
    const yT = y0 + Hc, cz = 3.4, t = 0.6, xb = -8.0, xf = 6.0, xa0 = -9.6, xa1 = 9.0;
    for (const sz of [-1, 1]) { ashlar(S, xa0, xa1, sz * cz, t, y0, yT); S.wall(xa0, xa1, sz * cz - t / 2, sz * cz + t / 2, y0, yT); }
    const SB = site(...S.W(xb, 0), S.rot + PI / 2), SF = site(...S.W(xf, 0), S.rot + PI / 2);
    ashlar(SB, -cz + 0.3, cz - 0.3, 0, t, y0, yT); S.wall(xb - t / 2, xb + t / 2, -cz, cz, y0, yT);
    ashlar(SF, -cz + 0.3, cz - 0.3, 0, t, y0, yT, 0, 2.6, 4.6);
    S.wall(xf - t / 2, xf + t / 2, -cz, -1.3, y0, yT); S.wall(xf - t / 2, xf + t / 2, 1.3, cz, y0, yT);
    S.m(box(t + 0.12, 0.6, 3.4), xf, y0 + 4.6, 0, 0, 0.9);                         // lintel
    for (const sz of [-1, 1]) for (const ax of [xa0, xa1]) S.m(box(0.8, Hc, 0.9), ax, y0, sz * cz, 0, 0.9);   // antae
    for (const lz of [-1.15, 1.15]) {
      S.m(flutedShaft(R0 * 0.9, R1 * 0.9, Hs, lz * 7, false), 8.6, y0, lz, 0, 0.93);
      for (const g of capital(R1 * 0.9, capS)) S.m(g, 8.6, y0 + Hs, lz, 0, 0.93);
      S.cyl(8.6, lz, R0, y0, y0 + Hc);
    }
    // ceiling: deep blue coffers with gilt stars over the pteron and the naos
    S.mp(box(L - 0.5, 0.05, Wd - 0.5), 0, yT - 0.05, 0, 0, 4);
    // entablature: architrave, taenia, frieze of blue triglyphs on red metopes, geison with blue mutules
    S.m(box(L - 0.5, 0.85, Wd - 0.5), 0, yT, 0, 0, 0.92);
    S.m(box(L - 0.4, 0.1, Wd - 0.4), 0, yT + 0.85, 0, 0, 0.92);
    S.mp(box(L - 0.62, 0.8, Wd - 0.62), 0, yT + 0.95, 0, 0, 2);
    for (let i = 0; i <= 24; i++) for (const sz of [-1, 1]) {
      S.mp(box(0.52, 0.8, 0.16), -13.5 + 1.125 * i, yT + 0.95, sz * (Wd / 2 - 0.31), 0, 1);
      S.mp(box(0.52, 0.06, 0.34), -13.5 + 1.125 * i, yT + 1.69, sz * (Wd / 2 + 0.02), 0, 1);
    }
    for (let i = 0; i <= 10; i++) for (const sx of [-1, 1]) {
      S.mp(box(0.16, 0.8, 0.52), sx * (L / 2 - 0.31), yT + 0.95, -5.75 + 1.15 * i, 0, 1);
      S.mp(box(0.34, 0.06, 0.52), sx * (L / 2 + 0.02), yT + 1.69, -5.75 + 1.15 * i, 0, 1);
    }
    S.m(box(L + 0.3, 0.34, Wd + 0.3), 0, yT + 1.75, 0, 0, 0.92);
    // pediments with the god's emblems in gilt bronze, raking cornices, a tiled roof, acroteria
    const ph = 2.0, yR = yT + 2.09;
    for (const sx of [-1, 1]) {
      S.m(pediment(Wd - 0.2, ph, 0.55), sx * (L / 2 - 0.25), yR, 0, 0, 0.92);
      for (const sz of [-1, 1]) { const rc = new THREE.BoxGeometry(0.7, 0.26, Math.hypot(Wd / 2 + 0.15, ph) + 0.25); rc.rotateX(sz * Math.atan2(ph, Wd / 2)); S.m(C(rc), sx * (L / 2 - 0.15), yR + ph / 2 + 0.1, sz * Wd / 4, 0, 0.92); }
      // tympanum: a great trident between two dolphins diving towards it
      const fx = sx * (L / 2 + 0.06);
      for (const g of trident(1.05, 0.035, 0.2)) S.au(g, fx, yR + 0.1, 0, PI / 2);
      for (const sz of [-1, 1]) {
        const d = dolphinGeometry({ len: 1.9, bend: 1.2 }, 0.05);
        d.rotateY(sz > 0 ? PI : 0); d.rotateX(sz * 0.25); S.au(d, fx, yR + 0.55, sz * 2.5, 0);
      }
      // acroteria: a gilt trident on the apex, palmettes at the corners
      for (const g of trident(2.2, 0.05)) S.au(g, sx * (L / 2 - 0.15), yR + ph + 0.15, 0, PI / 2);
      for (const sz of [-1, 1]) { const ac = new THREE.ConeGeometry(0.3, 0.85, 10); ac.translate(0, 0.42, 0); S.au(ac, sx * (L / 2 - 0.15), yR + 0.12, sz * (Wd / 2 + 0.05)); }
    }
    const slopeA = Math.atan2(ph, Wd / 2), rl = Math.hypot(Wd / 2 + 0.35, ph);
    for (const sz of [-1, 1]) {
      const r = new THREE.BoxGeometry(L - 0.2, 0.24, rl); r.rotateX(sz * slopeA); S.m(C(r), 0, yR + ph / 2 + 0.07, sz * Wd / 4, 0, 0.6);
      for (let k = 0; k < 40; k++) { const cv = new THREE.CylinderGeometry(0.08, 0.08, rl, 6); cv.rotateX(PI / 2 + sz * slopeA); S.m(C(cv), -L / 2 + 0.5 + (L - 1) * k / 39, yR + ph / 2 + 0.22, sz * Wd / 4, 0, 0.6); }
    }
    // the cult statue in the naos: the god in bronze, the trident gilt
    {
      const py = pedestal(S, xb + 2.2, y0, 0, 2.0, 1.1, 1.6);
      // sized so that the raised trident's head clears the coffered ceiling (yT)
      const k = 1.75, g = POSEIDON.g.clone().scale(k, k, k), w = 0.3;
      const len = Math.min(POSEIDON.trident.y1 * k, yT - 0.35 - py - 2.8 * w);
      S.sc(g, xb + 2.2, py, 0, PI / 2);
      for (const tg of trident(len, 0.02 * k, w)) S.au(tg.translate(POSEIDON.trident.x * k, 0, POSEIDON.trident.z * k), xb + 2.2, py, 0, PI / 2);
      S.cyl(xb + 2.2, 0, 1.0, py, py + 4.2);
    }
    // the grand stair down to the water: the crepidoma's steps continue down to the pier, between stepped parapets
    const yD = LAKE.y + 0.55, top0 = y0 - 2 * sh, x0 = L / 2 + 1.0, SW = 7.2;
    const nSt = Math.max(4, Math.round((top0 - yD) / 0.25)), rise = (top0 - yD) / nSt, tread = 0.42;
    for (let k = 0; k < nSt; k++) {
      const a = x0 + tread * k, top = top0 - rise * (k + 1);
      const [lo] = S.ground(a, a + tread, -SW / 2 - 0.6, SW / 2 + 0.6);
      S.m(box(tread + 0.02, top - (lo - 1.5), SW, 0, lo - 1.5, 0), a + tread / 2, 0, 0, 0, 0.82);
      S.floor(a, a + tread, -SW / 2, SW / 2, top);
      for (const sz of [-1, 1]) {
        S.m(box(tread + 0.02, top + 1.0 - (lo - 1.5), 0.6, 0, lo - 1.5, 0), a + tread / 2, 0, sz * (SW / 2 + 0.3), 0, 0.85);
        S.wall(a, a + tread, sz * (SW / 2 + 0.3) - 0.3, sz * (SW / 2 + 0.3) + 0.3, lo - 1.5, top + 1.0);
      }
    }
    const xD = x0 + tread * nSt;                     // the foot of the stair, on the pier
    // the two hippocamps at the foot of the parapets, rearing towards the colossus
    for (const sz of [-1, 1]) {
      const [lo] = S.ground(xD - 1.2, xD + 0.4, sz * (SW / 2 + 0.3) - 0.8, sz * (SW / 2 + 0.3) + 0.8);
      S.m(box(1.6, yD + 1.4 - (lo - 1), 1.6, 0, lo - 1, 0), xD - 0.4, 0, sz * (SW / 2 + 0.3), 0, 0.85);
      S.m(box(1.8, 0.2, 1.8), xD - 0.4, yD + 1.4, sz * (SW / 2 + 0.3), 0, 0.88);
      const g = HIPPO.clone().scale(1.35, 1.35, 1.35);
      S.sc(g, xD - 0.4, yD + 1.6, sz * (SW / 2 + 0.3), PI / 2 - sz * 0.25);
      S.wall(xD - 1.2, xD + 0.4, sz * (SW / 2 + 0.3) - 0.8, sz * (SW / 2 + 0.3) + 0.8, lo - 1, yD + 4.6);
    }
    // the pier: a marble deck on piers, low kerbs, out to the islet
    const ix = 42, ir = 6.2, xE = ix - ir + 0.8;
    S.m(box(xE - xD + 0.3, 0.5, 5.0), (xD + xE) / 2, yD - 0.5, 0, 0, 0.8);
    for (const sz of [-1, 1]) S.m(box(xE - xD, 0.22, 0.3), (xD + xE) / 2, yD, sz * 2.35, 0, 0.75);
    for (let a = xD + 1.5; a < xE - 0.5; a += 3.2) { const [lo] = S.ground(a - 0.5, a + 0.5, -2.4, 2.4); S.m(box(1.0, yD - 0.5 - (lo - 0.5), 4.6, 0, lo - 0.5, 0), a, 0, 0, 0, 0.55); }
    S.floor(xD - 0.1, xE, -2.5, 2.5, yD);
    // the islet: a heap of sea-worn rock under a round marble platform
    const [IX, IZ] = S.W(ix, 0);
    {
      const rk = new THREE.IcosahedronGeometry(1, 5), rp = rk.attributes.position;
      for (let i = 0; i < rp.count; i++) {
        const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i);
        const d = 1 + 0.22 * snoise(x * 1.7 + 3, z * 1.7 + y) + 0.1 * snoise(x * 4.3, z * 4.3 + y * 2);
        rp.setXYZ(i, x * d * 8.2, Math.min(0.45, y * d) * 4.2, z * d * 7.6);
      }
      rk.computeVertexNormals(); rk.translate(IX, LAKE.y - 1.3, IZ);
      marble.push(weather(C(rk), 0.05));
    }
    const yP = yD + 0.3;
    for (const [r, tp] of [[ir, yD], [ir - 0.7, yP]]) { const c = new THREE.CylinderGeometry(r, r + 0.05, tp - (LAKE.y - 3), 64); c.translate(0, (tp + LAKE.y - 3) / 2, 0); S.m(C(c), ix, 0, 0, 0, 0.82); floors.push({ x: IX, z: IZ, r, top: tp }); }
    // the great altar before the god
    altar(S, ix - 3.4, yP, 0, 1.3, 1.25, 3.0);
    // the colossus: a stepped pedestal, the god ten metres tall, his gilt trident towering over the lake
    let yS = yP;
    for (const [w, h] of [[4.6, 0.35], [4.0, 0.35]]) { S.m(box(w, h, w), ix + 0.6, yS, 0, 0, 0.85); S.floor(ix + 0.6 - w / 2, ix + 0.6 + w / 2, -w / 2, w / 2, yS + h); yS += h; }
    yS = pedestal(S, ix + 0.6, yS, 0, 3.2, 3.0, 3.2);
    S.mp(box(3.26, 0.5, 3.26), ix + 0.6, yS - 1.4, 0, 0, 2);                  // a red-ground band for the dedication
    {
      const k = 5.0, g = POSEIDON.g.clone().scale(k, k, k);
      S.sc(g, ix + 0.6, yS, 0, -PI / 2);
      for (const tg of trident(POSEIDON.trident.y1 * k, 0.02 * k, 0.36 * k)) S.au(tg.translate(POSEIDON.trident.x * k, 0, POSEIDON.trident.z * k), ix + 0.6, yS, 0, -PI / 2);
      S.cyl(ix + 0.6, 0, 1.6, yS, yS + 10);
      ctx.colossus = { x: IX, z: IZ, y: yS };
    }
    // bronze dolphins leaping round the islet, arcing out of the water
    for (let k = 0; k < 4; k++) {
      const a = 0.6 + k * PI / 2 + 0.3 * rnd(), rr = 11 + 2 * rnd();
      const d = dolphinGeometry({ len: 2.6, bend: 2.0 + 0.4 * rnd() }, 0.05);
      d.rotateY(k % 2 ? 0 : PI); d.rotateY(-a);
      d.translate(IX + Math.cos(a) * rr, LAKE.y - 0.25, IZ + Math.sin(a) * rr);
      sculpt.push(d);
    }
    places.push({ name: 'ポセイドンの巨像', x: IX, z: IZ, r: 11 });
    places.push({ name: 'ポセイドンの神殿', x: TX, z: TZ, r: 21 });
  }

  // a small naiskos (two columns in antis, pediment, tiled roof) with a statue inside; front = local +x
  const naiskos = (S, y0, L, Wd, statueFn) => {
    const R = 0.22, Hc = 3.6, t = 0.45;
    for (const lz of [-0.9, 0.9]) { for (const g of ionicColumn(R, Hc, lz * 5 + 2)) S.m(g, L / 2 - 0.5, y0, lz, 0, 0.85); S.cyl(L / 2 - 0.5, lz, R + 0.1, y0, y0 + Hc); }
    for (const sz of [-1, 1]) { ashlar(S, -L / 2 + 0.25, L / 2 - 0.2, sz * (Wd / 2 - 0.25), t, y0, y0 + Hc); S.wall(-L / 2, L / 2, sz * (Wd / 2 - 0.25) - t / 2, sz * (Wd / 2 - 0.25) + t / 2, y0, y0 + Hc); }
    const SB = site(...S.W(-L / 2 + 0.25, 0), S.rot + PI / 2);
    ashlar(SB, -Wd / 2 + 0.5, Wd / 2 - 0.5, 0, t, y0, y0 + Hc); S.wall(-L / 2, -L / 2 + 0.5, -Wd / 2, Wd / 2, y0, y0 + Hc);
    S.m(box(L, 0.45, Wd), 0, y0 + Hc, 0); S.m(box(L + 0.3, 0.2, Wd + 0.3), 0, y0 + Hc + 0.45, 0);
    const yR = y0 + Hc + 0.65, ph = 0.9;
    for (const sx of [-1, 1]) S.m(pediment(Wd - 0.1, ph, 0.35), sx * (L / 2 - 0.1), yR, 0);
    const slopeA = Math.atan2(ph, Wd / 2), rl = Math.hypot(Wd / 2 + 0.25, ph);
    for (const sz of [-1, 1]) { const r = new THREE.BoxGeometry(L + 0.3, 0.18, rl); r.rotateX(sz * slopeA); S.m(C(r), 0, yR + ph / 2 + 0.05, sz * Wd / 4, 0, 0.55); }
    const ak = new THREE.CylinderGeometry(0.2, 0.08, 0.45, 10); ak.translate(0, 0.22, 0); S.m(C(ak), L / 2 - 0.1, yR + ph, 0, 0, 0.9);
    statueFn(-L / 2 + 1.3, y0);
  };

  // ======================= APHRODITE: naiskos + shell basin =======================
  {
    const { x, z } = SHRINES.aphrodite, S = site(x, z, -PI / 2);   // facing south, over the lake
    S.rot = -PI / 2;
    const y0 = steps(S, 5.2, 4.2, 2, 0.24, 0.45);
    naiskos(S, y0, 5.0, 4.0, (lx, y) => {
      const py = pedestal(S, lx, y, 0, 0.9, 0.6, 0.8);
      statue(S, lx, py, 0, PI / 2, 2.2, (h) => {
        const dia = new THREE.TorusGeometry(0.05 * h, 0.008 * h, 6, 18); dia.rotateX(PI / 2); dia.translate(0, 0.96 * h, 0);
        return [C(dia)];
      });
    });
    // marble scallop shell basin in front, fed by a trickle of lake water
    const pts = []; for (let k = 0; k <= 14; k++) { const t = k / 14; pts.push(new THREE.Vector2(0.15 + 0.95 * Math.sin(t * PI * 0.5), 0.75 + 0.35 * (1 - Math.cos(t * PI * 0.5)))); }
    pts.push(new THREE.Vector2(1.05, 1.1), new THREE.Vector2(0.95, 0.95), new THREE.Vector2(0.0, 0.85));
    const shell = new THREE.LatheGeometry(pts, 48, 0, PI * 1.25);
    const sp = shell.attributes.position;
    for (let i = 0; i < sp.count; i++) { const px = sp.getX(i), pz = sp.getZ(i), r = Math.hypot(px, pz), th = Math.atan2(pz, px); const f = 1 + 0.07 * Math.abs(Math.cos(th * 7)) * Math.min(1, r); sp.setX(i, px * f); sp.setZ(i, pz * f); }
    shell.computeVertexNormals(); shell.translate(0, 0, 0);
    const stem = new THREE.CylinderGeometry(0.18, 0.3, 0.8, 16); stem.translate(0, 0.4, 0);
    const [, gy] = S.ground(3.6, 5.6, -1, 1);
    S.m(C(shell), 4.6, gy - 0.05, 0, PI * 0.12, 0.95); S.m(C(stem), 4.6, gy - 0.05, 0, 0, 0.9);
    S.cyl(4.6, 0, 1.1, gy - 1, gy + 1.1);
    places.push({ name: 'アフロディテの祠', x, z, r: 10 });
  }

  // ======================= HEPHAESTUS: the smithy under the crags =======================
  let forge;
  {
    const { x, z } = SHRINES.hephaestus, S = site(x, z, -PI / 2);
    S.rot = -PI / 2;
    const [lo, hi] = S.ground(-4, 4, -4, 4);
    const y0 = hi - 0.1;
    // paved floor of rough slabs
    S.m(box(9, y0 + 0.15 - (lo - 1), 8, 0, lo - 1, 0), 0, 0, 0, 0, 0.15);
    S.floor(-4.5, 4.5, -4, 4, y0 + 0.15);
    const yF = y0 + 0.15;
    // rubble walls: back and sides, uneven tops (local front = +x stays open)
    const rubble = (lx0, lx1, lz0, lz1, h0) => {
      const n = Math.ceil(Math.max(lx1 - lx0, lz1 - lz0) / 0.7);
      for (let k = 0; k < n; k++) {
        const f = (k + 0.5) / n, lx = lx0 + (lx1 - lx0) * f, lz = lz0 + (lz1 - lz0) * f;
        const hh = h0 * (0.6 + 0.4 * (0.5 + 0.5 * snoise(k * 0.4, lx0 + lz0)));
        for (let y = 0; y < hh; y += 0.4) { const s = 0.3 + rnd() * 0.12; const st = new THREE.DodecahedronGeometry(s, 0); st.scale(1.3, 0.75, 1.0); st.rotateY(rnd() * 3); S.m(C(st), lx + (rnd() - 0.5) * 0.15, yF + y + 0.2, lz + (rnd() - 0.5) * 0.15, 0, 0.1 + rnd() * 0.25); }
      }
      S.wall(Math.min(lx0, lx1) - 0.4, Math.max(lx0, lx1) + 0.4, Math.min(lz0, lz1) - 0.4, Math.max(lz0, lz1) + 0.4, yF - 1, yF + h0);
    };
    rubble(-4, -4, -3.6, 3.6, 2.4); rubble(-4, 1.5, -3.6, -3.6, 1.8); rubble(-4, 1.5, 3.6, 3.6, 1.8);
    // hearth: a stone block with a dished top full of live coals, a hood of stones over the back
    const hx = -2.6, hz = 0;
    S.m(box(1.8, 0.95, 2.4), hx, yF, hz, 0, 0.12);
    S.m(box(1.9, 0.12, 0.25), hx, yF + 0.95, hz - 1.15, 0, 0.1); S.m(box(1.9, 0.12, 0.25), hx, yF + 0.95, hz + 1.15, 0, 0.1); S.m(box(0.25, 0.12, 2.4), hx - 0.85, yF + 0.95, hz, 0, 0.1);
    S.wall(hx - 0.9, hx + 0.9, hz - 1.2, hz + 1.2, yF - 1, yF + 1.1);
    // anvil (dark iron-bronze) on a stone block, hammer and tongs, oxhide ingots, a bronze cauldron
    S.m(box(0.7, 0.55, 0.7), 0.2, yF, 0.4, 0, 0.1);
    const an = [box(0.4, 0.15, 0.3, 0, 0, 0), box(0.25, 0.2, 0.2, 0, 0.15, 0), box(0.75, 0.16, 0.28, 0, 0.35, 0)];
    const horn = new THREE.ConeGeometry(0.12, 0.45, 10); horn.rotateZ(PI / 2); horn.translate(0.58, 0.43, 0); an.push(C(horn));
    const hm = new THREE.CylinderGeometry(0.02, 0.02, 0.5, 6); hm.rotateZ(PI / 2); hm.rotateY(0.6); hm.translate(0.05, 0.56, 0.1); an.push(C(hm));
    const hh = box(0.16, 0.08, 0.08, -0.1, 0.52, 0.23); an.push(hh);
    for (const g of an) S.b(g, 0.2, yF + 0.55, 0.4);
    S.cyl(0.2, 0.4, 0.55, yF, yF + 1.1);
    for (let k = 0; k < 5; k++) { const ing = new THREE.BoxGeometry(0.6, 0.06, 0.4); ing.rotateY(k % 2 ? 0.5 : -0.4); ing.translate(0, 0.03 + k * 0.065, 0); S.b(C(ing), -1.2, yF, 2.6); }
    const cpts = []; for (let k = 0; k <= 12; k++) { const t = k / 12, a = t * PI * 0.6; cpts.push(new THREE.Vector2(Math.sin(a) * 0.5 + 0.03, 0.25 + (1 - Math.cos(a)) * 0.5)); }
    const cau = new THREE.LatheGeometry(cpts, 28); S.b(C(cau), 1.6, yF, -2.4);
    for (let k = 0; k < 3; k++) { const a = k / 3 * PI * 2; const lg = new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6); lg.translate(Math.cos(a) * 0.28, 0.15, Math.sin(a) * 0.28); S.b(C(lg), 1.6, yF, -2.4); }
    S.cyl(1.6, -2.4, 0.55, yF, yF + 0.8);
    const [fx, fz] = S.W(hx, hz);
    forge = { x: fx, y: yF + 0.97, z: fz };
    places.push({ name: 'ヘパイストスの鍛冶場', x, z, r: 11 });
  }

  // ======================= ARTEMIS: stele with crescent, the huntress =======================
  {
    const { x, z } = SHRINES.artemis, S = site(x, z, PI / 2);      // facing north, up to the summit
    S.rot = PI / 2;
    const y0 = steps(S, 5, 5, 2, 0.22, 0.45);
    // stele with a small pediment top and a gilt crescent moon above
    S.m(box(0.9, 0.3, 0.5), -1.4, y0, -1.3); S.m(box(0.7, 2.5, 0.25), -1.4, y0 + 0.3, -1.3);
    S.m(pediment(0.8, 0.35, 0.3).rotateY(PI / 2), -1.4, y0 + 2.8, -1.3);
    const cr = new THREE.TorusGeometry(0.42, 0.06, 8, 24, PI * 1.25); cr.rotateZ(-PI * 0.12); cr.rotateY(PI / 2); S.b(C(cr), -1.4, y0 + 3.55, -1.3);
    S.wall(-1.85, -0.95, -1.6, -1.0, y0, y0 + 3.2);
    const py = pedestal(S, -0.6, y0, 1.0, 0.9, 0.8, 0.9);
    statue(S, -0.6, py, 1.0, PI / 2, 2.2, (h) => {
      const bow = new THREE.TorusGeometry(0.34 * h, 0.008 * h, 6, 20, PI * 0.8); bow.rotateZ(PI * 0.6); bow.translate(-0.07 * h, 0.55 * h, 0.12 * h);
      const string = new THREE.CylinderGeometry(0.002 * h, 0.002 * h, 0.64 * h, 4); string.translate(-0.17 * h, 0.55 * h, 0.12 * h);
      const quiver = new THREE.CylinderGeometry(0.035 * h, 0.03 * h, 0.32 * h, 10); quiver.rotateZ(0.5); quiver.translate(0.04 * h, 0.72 * h, -0.08 * h);
      return [C(bow), C(string), C(quiver)];
    });
    altar(S, 2.0, y0, 0, 1.0, 0.95, 1.4);
    places.push({ name: 'アルテミスの祠', x, z, r: 9 });
  }

  // ======================= DEMETER: round altar, bronze sheaves, goddess with torch =======================
  {
    const { x, z } = SHRINES.demeter, S = site(x, z, 0);
    const y0 = steps(S, 5, 5, 2, 0.22, 0.45);
    const ra = [[1.0, 0, 0.18], [0.85, 0.18, 0.95], [1.05, 0.95, 1.15]];
    for (const [r, a, b] of ra) { const c = new THREE.CylinderGeometry(r, r, b - a, 36); c.translate(0, (a + b) / 2, 0); S.m(C(c), 1.2, y0, 0, 0, 0.85); }
    S.cyl(1.2, 0, 1.1, y0, y0 + 1.15);
    // sheaves: bundles of thin bronze stalks with heads, leaning on the altar
    for (let k = 0; k < 5; k++) {
      const a = -1.2 + k * 0.6, ox = 1.2 + Math.cos(a) * 1.25, oz = Math.sin(a) * 1.25;
      for (let j = 0; j < 9; j++) {
        const st = new THREE.CylinderGeometry(0.008, 0.01, 1.2, 4); st.translate(0, 0.6, 0);
        const hd = new THREE.CylinderGeometry(0.02, 0.012, 0.16, 5); hd.translate(0, 1.27, 0);
        const g = mergeGeometries([st, hd].map((q) => q.toNonIndexed()));
        g.rotateZ(0.08 * (rnd() - 0.5)); g.rotateX(0.08 * (rnd() - 0.5)); g.translate((rnd() - 0.5) * 0.08, 0, (rnd() - 0.5) * 0.08); g.rotateZ(0.32); g.rotateY(-a);
        S.b(g, ox, y0, oz);
      }
    }
    const py = pedestal(S, -1.4, y0, 0, 0.9, 0.7, 0.9);
    statue(S, -1.4, py, 0, PI / 2, 2.3, (h) => {
      const tr = new THREE.CylinderGeometry(0.014 * h, 0.01 * h, 0.5 * h, 8); tr.translate(0.15 * h, 0.75 * h, 0.1 * h);
      const fl = new THREE.ConeGeometry(0.04 * h, 0.1 * h, 8); fl.translate(0.15 * h, 1.04 * h, 0.1 * h);
      return [C(tr), C(fl)];
    });
    places.push({ name: 'デメテルの祭壇', x, z, r: 9 });
  }

  // ======================= DIONYSUS: the great bronze krater =======================
  {
    const { x, z } = SHRINES.dionysus, S = site(x, z, 0);
    const y0 = steps(S, 4.4, 4.4, 2, 0.24, 0.45);
    const py = pedestal(S, 0, y0, 0, 1.3, 1.0, 1.3);
    // volute krater: foot, body, flaring neck, two scroll handles
    const kp = [[0, 0], [0.42, 0], [0.42, 0.08], [0.2, 0.14], [0.16, 0.3], [0.5, 0.55], [0.62, 0.85], [0.6, 1.05], [0.52, 1.15], [0.58, 1.5], [0.7, 1.72], [0.66, 1.75], [0.52, 1.55], [0, 1.4]];
    const kr = new THREE.LatheGeometry(kp.map(([r, y]) => new THREE.Vector2(r, y)), 40); S.b(C(kr), 0, py, 0);
    for (const sx of [-1, 1]) {
      const hdl = new THREE.TorusGeometry(0.28, 0.045, 8, 18, PI * 1.3); hdl.rotateZ(sx > 0 ? -0.6 : PI - 0.6 + PI * 0.3 - 0.3); hdl.translate(sx * 0.68, 1.35, 0); S.b(C(hdl), 0, py, 0);
      const vol = new THREE.TorusGeometry(0.12, 0.04, 6, 14); vol.translate(sx * 0.78, 1.78, 0); S.b(C(vol), 0, py, 0);
    }
    S.cyl(0, 0, 0.75, py, py + 1.8);
    // a little rustic altar and two marble benches for the revellers
    altar(S, 2.2, y0, 1.4, 0.8, 0.8, 0.8);
    for (const sz of [-1, 1]) { S.m(box(2.4, 0.45, 0.55), -0.4, y0, sz * 1.9); S.wall(-1.6, 0.8, sz * 1.9 - 0.3, sz * 1.9 + 0.3, y0 - 1, y0 + 0.45); }
    places.push({ name: 'ディオニュソスの酒甕', x, z, r: 8 });
  }

  // ======================= HERMES: herms on the approaches =======================
  for (const [hx, hz] of HERMS) {
    const toSummit = Math.atan2(-hx, -hz);                   // face the summit path
    const S = site(hx, hz, 0);
    const gy = H(hx, hz) - 0.25;
    const parts = [];
    parts.push(box(0.46, 0.2, 0.42, 0, 0, 0));
    const pil = new THREE.BoxGeometry(0.3, 1.3, 0.26); pil.scale(1, 1, 1); pil.translate(0, 0.85, 0); parts.push(C(pil));
    for (const sx of [-1, 1]) parts.push(box(0.09, 0.14, 0.12, sx * 0.19, 1.33, 0));   // tenons for garlands (arm stubs)
    const chest = new THREE.SphereGeometry(0.2, 14, 10); chest.scale(1.05, 0.55, 0.75); chest.translate(0, 1.52, 0); parts.push(C(chest));
    const neck = new THREE.CylinderGeometry(0.06, 0.07, 0.14, 10); neck.translate(0, 1.66, 0); parts.push(C(neck));
    const head = new THREE.SphereGeometry(0.12, 16, 12); head.scale(0.9, 1.1, 1); head.translate(0, 1.82, 0.01); parts.push(C(head));
    const beard = new THREE.ConeGeometry(0.085, 0.2, 10); beard.rotateX(PI); beard.scale(1, 1, 0.7); beard.translate(0, 1.68, 0.07); parts.push(C(beard));
    const hair = new THREE.SphereGeometry(0.128, 14, 8, 0, PI * 2, 0, PI * 0.55); hair.translate(0, 1.84, -0.01); parts.push(C(hair));
    for (const g of parts) S.m(g, 0, gy, 0, toSummit, 0.7 + 0.2 * rnd());
    cyls.push([hx, hz, 0.35, gy, gy + 2]);
  }
  places.push(...HERMS.map(([x, z]) => ({ name: 'ヘルメスの道標', x, z, r: 6 })));

  // ---------- meshes ----------
  const marbleMesh = new THREE.Mesh(mergeGeometries(marble), createMarbleMaterial(td, ctx));
  marbleMesh.castShadow = marbleMesh.receiveShadow = true; scene.add(marbleMesh);
  const bz = mergeGeometries(bronze.map((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g; }));
  const bronzeMesh = new THREE.Mesh(bz, bronzeMaterial(td, ctx)); bronzeMesh.castShadow = bronzeMesh.receiveShadow = true; scene.add(bronzeMesh);
  const strip = (g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k); return g; };
  const scMesh = new THREE.Mesh(mergeGeometries(sculpt.map(strip)), bronzeMaterial(td, ctx, { color: [0.42, 0.28, 0.16], patina: 1.7, roughness: 0.38 })); scMesh.castShadow = scMesh.receiveShadow = true; scene.add(scMesh);
  const auMesh = new THREE.Mesh(mergeGeometries(gold.map((g) => { strip(g); return g.index ? g.toNonIndexed() : g; })), bronzeMaterial(td, ctx, { color: [1.0, 0.74, 0.34], roughness: 0.3, patina: 0.12 }));
  auMesh.castShadow = auMesh.receiveShadow = true; scene.add(auMesh);

  // the forge: a bed of live coals breathing in the draught, smoke and sparks rising from it
  const coalMat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = (modelMatrix*vec4(position,1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vP,1.); }',
    fragmentShader: /* glsl */`
      uniform float time; varying vec3 vP;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){
        vec2 q = vP.xz*7.0;
        float lumps = n(q) * 0.6 + n(q*2.3 + 5.0)*0.4;
        float breath = 0.6 + 0.4*n(vec2(time*0.9, vP.x)) * n(q*0.5 + time*0.3);
        float glow = smoothstep(0.35, 0.8, lumps) * breath;
        vec3 col = mix(vec3(0.03, 0.02, 0.02), vec3(5.0, 1.3, 0.25), glow) + vec3(2.0, 0.3, 0.05)*glow*glow;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const coals = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 2.1).rotateX(-PI / 2), coalMat);
  coals.position.set(forge.x, forge.y + 0.02, forge.z); coals.rotation.y = 0; scene.add(coals);
  const fxp = ctx.fxPoints, mats = [coalMat];
  if (fxp) {
    const origin = { value: new THREE.Vector3(forge.x, forge.y - 1.6, forge.z) };
    const smoke = new THREE.Points(fxp.pts(50, 21), fxp.pointMat('smoke', 50, { origin, camPosU: fxp.camPosU, sunDirU: fxp.sunDirU, dustAmt: fxp.dustAmt }));
    const embers = new THREE.Points(fxp.pts(120, 23), fxp.pointMat('ember', 120, { origin: { value: new THREE.Vector3(forge.x, forge.y, forge.z) }, camPosU: fxp.camPosU, sunDirU: fxp.sunDirU, dustAmt: fxp.dustAmt }));
    for (const p of [smoke, embers]) { p.frustumCulled = false; fxScene.add(p); mats.push(p.material); }
    smoke.renderOrder = 1; embers.renderOrder = 3;
  }

  // colliders join the summit ruins' lists (see walk.js buildColliders)
  const R = ctx.ruins || (ctx.ruins = { floors: [], walls: [], cyls: [], rocks: [] });
  R.floors.push(...floors); R.walls.push(...walls); R.cyls.push(...cyls); R.rocks.push(...rocks);
  ctx.pantheon = { places, forge, marble: marbleMesh, bronze: bronzeMesh };

  window.registerExtra({ update(t) { for (const m of mats) m.uniforms.time.value = t; } });
}
