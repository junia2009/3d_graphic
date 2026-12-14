// 天の滝 (walk mode): a volumetric waterfall instead of a painted ribbon.
//  - the lake draws down into a glassy tongue over the lip, then leaves the rock on true ballistic paths
//    (quadratic drag, terminal velocity), each column of the curtain with its own launch speed, so the fall bows out
//  - the curtain has thickness: several nested sheets plus free "horsetail" jets that peel off the edges
//  - the surface pattern is indexed by travel time, so foam ropes advect at the real fall speed and stretch as it
//    accelerates; the curtain aerates from glass to white water and breaks into clumps and holes lower down
//  - wet rock film with trickles behind it, droplets flung from the curtain, a billowing mist cloud at the impact
//    lit by the low sun, and the runoff tumbling down the talus into the gorge until it vanishes into the cloud sea
import * as THREE from 'three';
import { NOISE } from './glsl.js';
import { MAPS_GLSL, mapUniforms } from './terrain.js';
import { mulberry32, snoise } from './noise.js';
import { LAKE, OUTLET_X } from './world.js';

const G = 9.81;

const COMMON_GLSL = /* glsl */`
uniform sampler2D tDepth; uniform vec2 nf; uniform vec2 res; uniform sampler2D tSky;
uniform float time; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 camP;
float linD(float d){ float z = d*2.-1.; return 2.*nf.x*nf.y/(nf.y+nf.x - z*(nf.y-nf.x)); }
float sceneDist(){ return linD(texture2D(tDepth, gl_FragCoord.xy/res).r); }
vec2 equiUV(vec3 d){ return vec2(atan(d.z,d.x)*0.15915494+0.5, asin(clamp(d.y,-1.,1.))*0.31830989+0.5); }
vec3 skyAt(vec3 d){ return texture2D(tSky, equiUV(normalize(vec3(d.x, max(d.y, 0.03), d.z)))).rgb; }
// ambient light reaching a surface in the gorge: the cliff hides the western half of the sky
vec3 ambientAt(vec3 n, float occl){
  vec3 up = texture2D(tSky, vec2(0.5, 0.97)).rgb;
  vec3 side = skyAt(vec3(n.x, 0.25, n.z));
  vec3 a = mix(side, up, 0.45);
  return mix(vec3(dot(a, vec3(0.3, 0.5, 0.2))), a, 0.35) * occl;
}
`;

export async function setup(ctx) {
  const { td, fxScene } = ctx;
  const rnd = mulberry32(4242);
  const uni = {
    ...mapUniforms(td), ...ctx.depthU, res: { value: new THREE.Vector2(ctx.W, ctx.H) }, tSky: { value: ctx.skyTex },
    time: { value: 0 }, sunDir: { value: ctx.sunDir }, sunCol: { value: ctx.sunCol }, camP: { value: new THREE.Vector3() },
  };
  const H = (x, z) => td.height(x, z);

  // ---------- sources ----------
  // Olympus is karst limestone: rain and snowmelt over the whole massif sink into the rock, run along the bedding
  // and burst out of the cliff where they meet an impermeable layer. So the big water here does not come from the
  // little summit lake (which only spills a thin ribbon over its brink) but from springs in the wall below it:
  // one main resurgence jetting out of a fissure under pressure, a second smaller one, and a line of seeps along the
  // same bedding plane. That is where the volume — and the roar — comes from.
  const cliffX = (y, z) => { let x = OUTLET_X - 8; while (x < OUTLET_X + 40 && H(x, z) > y) x += 0.1; return x; };
  const lakeLipX = (z) => { let x = OUTLET_X - 6; while (x < OUTLET_X + 10 && H(x, z) > LAKE.y - 3.0) x += 0.1; return x - 0.3; };
  let zA = LAKE.z, zB = LAKE.z;
  for (let z = LAKE.z; z > LAKE.z - 30; z -= 0.25) { if (H(OUTLET_X - 4, z) > LAKE.y - 0.25) break; zA = z; }
  for (let z = LAKE.z; z < LAKE.z + 30; z += 0.25) { if (H(OUTLET_X - 4, z) > LAKE.y - 0.25) break; zB = z; }
  const SPRING_Y = 1352;
  const crackY = (z) => SPRING_Y + 1.5 + 2.5 * snoise(z * 0.08, 5.1); // the bedding plane wanders a little
  const SOURCES = [
    // the lake overflow: a ~0.4 m deep spillway, critical-depth speed ~1.7 m/s, ~2 m³/s
    { name: 'lake', zc: (zA + zB) / 2, hw: Math.max(2.2, Math.min(3.2, (zB - zA) / 2 - 0.3)), y0: LAKE.y + 0.04 - 0.55, v0: 1.7, vt: 17,
      spread: [0.32, 0.07], thick: 1, lip: lakeLipX, lake: true, dens: 1, T0: -3.0, seed: 0.13, tau: 4 },
    // main resurgence: an ~18 m wide, ~1 m thick sheet leaving the fissure at ~8 m/s — ≈100+ m³/s in the melt season,
    // the order of the largest karst springs in spate
    { name: 'spring', zc: -14, hw: 9.0, y0: crackY(-14), v0: 8.0, vt: 28, spread: [0.6, 0.07], thick: 3.8,
      lip: (z) => cliffX(crackY(-14) + 1.2, z) - 0.2, dens: 1.15, T0: -0.08, seed: 0.57, tau: 2.2 },
    // a smaller twin further north (~10 m³/s)
    { name: 'spring2', zc: 24, hw: 2.6, y0: crackY(24), v0: 4.5, vt: 22, spread: [0.45, 0.06], thick: 1.9,
      lip: (z) => cliffX(crackY(24) + 1.2, z) - 0.2, dens: 1.05, T0: -0.08, seed: 0.31, tau: 2.0 },
  ];
  const lakeSrc = SOURCES[0];

  for (const S of SOURCES) {
    S.fallY = (t) => (S.vt * S.vt / G) * Math.log(Math.cosh(G * t / S.vt));
    S.fallV = (t) => S.vt * Math.tanh(G * t / S.vt);
    S.sp = (t) => S.spread[0] * t + S.spread[1] * t * t;
    const lips = new Map();
    S.lipAt = (z) => { const k = Math.round(z * 10); if (!lips.has(k)) lips.set(k, S.lip(z)); return lips.get(k); };
    S.col = (u, layer) => {
      const k = snoise(u * 1.7 + layer * 3.1 + S.seed * 10, 0.37 + layer);
      return { v0: S.v0 * (1 - 0.3 * u * u) * (1 + 0.14 * k) * (1 + 0.05 * layer), zw: snoise(u * 2.3 + 9.1 + S.seed * 7, layer * 1.3) * 0.5 };
    };
    // a point of the flow: column u ∈ [-1,1], travel time t (t<0: still upstream of where it leaves the rock)
    S.point = (u, t, layer, out = [0, 0, 0]) => {
      const { v0, zw } = S.col(u, layer);
      const lx = S.lipAt(S.zc + u * S.hw);
      if (t < 0) {
        if (S.lake) { out[0] = lx + v0 * t * (1 + 0.18 * t); out[1] = S.y0 + 0.55 - 0.55 * Math.exp(1.6 * t); out[2] = S.zc + u * S.hw * (1 - 0.12 * t); }
        else { out[0] = lx + v0 * t; out[1] = S.y0 + (layer === 3 ? -0.6 : 0.3) * S.thick * 0.4; out[2] = S.zc + u * S.hw; } // inside the conduit
        return out;
      }
      const th = S.thick;
      const out1 = (layer === 3 ? -0.2 * th : layer === 1 ? (0.25 + 0.12 * t) * th : layer === 2 ? (0.5 + 0.3 * t) * th : 0);
      // a pressurised jet keeps its height a little: thickness shows as a vertical offset of the layers at the mouth
      const lift = S.lake ? 0 : (layer === 3 ? -0.45 : layer === 1 ? 0.2 : layer === 2 ? 0.45 : 0) * th * Math.exp(-t * 1.5);
      // air drag bleeds the horizontal speed: the jet arcs out, then drops nearly plumb
      out[0] = lx + v0 * S.tau * (1 - Math.exp(-t / S.tau)) + out1;
      out[1] = S.y0 - S.fallY(t) + lift;
      out[2] = S.zc + u * (S.hw + S.sp(t)) + zw * t * 0.6 + Math.sin(t * 1.3 + u * 5) * 0.15 * t;
      return out;
    };
    S.impactT = (u, layer) => {
      const p = [0, 0, 0];
      for (let t = S.lake ? 1.2 : 0.4; t < 9; t += 0.02) { S.point(u, t, layer, p); if (H(p[0], p[2]) > p[1] - 0.2) return t; }
      return 9;
    };
  }

  // ---------- geometry builders ----------
  const geos = [];
  const build = (pos, w, k, idx) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(w, 4));
    g.setAttribute('aK', new THREE.Float32BufferAttribute(k, 4));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  const grid = (cols, rows, idx, base) => { for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) { const a = base + j * cols + i, b = a + 1, c = a + cols, d = c + 1; idx.push(a, c, b, b, c, d); } };

  // curtain sheets per source: 3 back (against the rock), 0 core, 1 middle, 2 front veil
  const SHEETS = [{ layer: 3, dens: 0.4, w: 1.1, seed: 0.71 }, { layer: 0, dens: 0.9, w: 1.0, seed: 0.13 }, { layer: 1, dens: 0.5, w: 1.2, seed: 0.42 }, { layer: 2, dens: 0.38, w: 1.5, seed: 0.89 }];
  const impacts = new Map();
  {
    const pos = [], w = [], k = [], idx = [];
    for (const S of SOURCES) {
      const COLS = S.hw > 3 ? 30 : 22, ROWS = 170;
      const imp = [];
      for (const L of SHEETS) {
        const base = pos.length / 3;
        const tEnd = [];
        for (let i = 0; i < COLS; i++) { const u = (i / (COLS - 1) * 2 - 1) * L.w; tEnd.push(S.impactT(u, L.layer) + 0.25); }
        for (let j = 0; j < ROWS; j++) {
          const s = j / (ROWS - 1);
          for (let i = 0; i < COLS; i++) {
            const uu = i / (COLS - 1) * 2 - 1, u = uu * L.w;
            const tl = L.layer === 2 ? (S.lake ? 0.35 : 0.1) : L.layer === 1 ? 0.0 : S.T0;
            const t = tl + (tEnd[i] - tl) * Math.pow(s, 1.35);
            const p = S.point(u, t, L.layer);
            for (let n = 0; n < 40 && t > 0.1 && H(p[0], p[2]) > p[1] - 0.15 && t < tEnd[i] - 0.3; n++) p[0] += 0.25;
            pos.push(p[0], p[1], p[2]);
            w.push(t, u * (S.hw + S.sp(Math.max(t, 0))) + S.seed * 40, L.seed + S.seed, 1 - Math.abs(uu));
            k.push(L.dens * S.dens, 0, L.layer === 3 ? 0.55 : L.layer === 0 ? 0.75 : 1.0, S.lake ? 0 : 1);
            if (L.layer === 0 && j === ROWS - 1 && i % 2 === 1) imp.push([p[0], p[1], p[2]]);
          }
        }
        grid(COLS, ROWS, idx, base);
      }
      const lo = Math.min(...imp.map((p) => p[1]));
      impacts.set(S.name, imp.filter((p) => p[1] < lo + 12));
    }
    geos.push({ g: build(pos, w, k, idx), order: 2 });
  }

  // tubes: horsetail jets peeling off the curtains, and the seeps along the bedding plane
  const seeps = [];
  {
    const pos = [], w = [], k = [], idx = [];
    const SEG = 8, ROWS = 100;
    const tube = (path, t0, te, r0, seed, id, wobble) => {
      const base = pos.length / 3;
      for (let j = 0; j < ROWS; j++) {
        const s = j / (ROWS - 1), t = t0 + (te - t0) * Math.pow(s, 1.25), dt = t - t0;
        const p = path(t);
        const r = r0 * (0.4 + 0.6 * Math.min(1, dt * 2)) * (1 + 0.18 * dt);
        for (let i = 0; i < SEG; i++) {
          const a = i / (SEG - 1) * Math.PI * 2;
          pos.push(p[0] + Math.cos(a) * r, p[1], p[2] + Math.sin(a) * r);
          w.push(t, a * r * 1.2 + id * 7.3, seed, Math.min(1, dt * 3 + wobble) * (1 - 0.6 * Math.pow(s, 4)));
          k.push(0.85, 0, 1.0, 1);
        }
      }
      grid(SEG, ROWS, idx, base);
    };
    let id = 0;
    for (const S of SOURCES) {
      const n = S.name === 'spring' ? 10 : S.lake ? 5 : 4;
      for (let jn = 0; jn < n; jn++) {
        const side = jn % 2 ? 1 : -1, u = side * (0.5 + rnd() * 0.9);
        const t0 = 0.2 + rnd() * (S.lake ? 1.2 : 0.8);
        const r0 = (S.lake ? 0.1 : 0.18) + rnd() * (S.lake ? 0.18 : 0.35), kick = S.lake ? 0.3 + rnd() * 0.9 : 0.1 + rnd() * 0.4, seed = rnd();
        const te = S.impactT(u, 0) + 0.2;
        tube((t) => { const p = S.point(u, t, 0); const dt = t - t0; p[0] += kick * dt * 0.5 + 0.4; p[2] += side * dt * (0.15 + 0.25 * seed) * (S.lake ? 1 : 0.4); return p; }, t0, te, r0, seed, id++, 0);
      }
    }
    // seeps: dozens of small spouts along the same bedding plane, clinging to the wall as they fall (白糸)
    const busy = (z) => SOURCES.some((S) => Math.abs(z - S.zc) < S.hw + 2.5);
    for (let z = -44; z <= 42; z += 1.6 + rnd() * 2.6) {
      if (busy(z) || rnd() < 0.18) continue;
      const y0 = crackY(z) + 0.1;
      const lx = cliffX(y0, z) - 0.1, v0 = 0.4 + rnd() * 1.5, vt = 9 + rnd() * 5, drift = (rnd() - 0.5) * 0.25;
      const fy = (t) => (vt * vt / G) * Math.log(Math.cosh(G * t / vt));
      const path = (t) => {
        const p = [lx + v0 * t, y0 - fy(t), z + drift * t * t];
        // a slow seep cannot leave the wall: it slides down it
        for (let m = 0; m < 30 && H(p[0], p[2]) > p[1] - 0.3; m++) p[0] += 0.3;
        return p;
      };
      let te = 0.5; { for (; te < 9; te += 0.05) { const p = path(te); if (H(p[0] - 1.5, p[2]) < p[1] - 1 && H(p[0] + 1.0, p[2]) > p[1] - 0.3 && te > 2) break; if (p[1] < 1262) break; } }
      seeps.push({ z, y0, x: lx });
      tube(path, 0, te, 0.08 + rnd() * 0.22, rnd(), id++, 0.3);
    }
    geos.push({ g: build(pos, w, k, idx), order: 3 });
  }

  const allImpacts = [...impacts.values()].flat();
  const mainImpact = impacts.get('spring');
  const yLow = Math.min(...allImpacts.map((p) => p[1]));

  // wet rock: below the spring line the whole wall glistens; above it only under the lake ribbon
  {
    const pos = [], w = [], k = [], idx = [];
    const COLS = 150, ROWS = 90;
    const yb = yLow - 4;
    for (let j = 0; j < ROWS; j++) {
      const y = LAKE.y - 0.6 - (LAKE.y - 0.6 - yb) * (j / (ROWS - 1));
      const below = y < SPRING_Y + 2.5;
      for (let i = 0; i < COLS; i++) {
        const uu = i / (COLS - 1) * 2 - 1, z = uu * 46;
        const x = cliffX(y, z);
        pos.push(x + 0.3, y, z);
        const nearLake = Math.max(0, 1 - Math.abs(z - lakeSrc.zc) / (lakeSrc.hw + 0.8 + (LAKE.y - y) / 20));
        // wet where water actually runs: around each spring and seep, widening as the spray spreads downwards
        const dy = Math.max(0, SPRING_Y + 2 - y);
        let wb = 0;
        for (const S of SOURCES) if (!S.lake) wb = Math.max(wb, Math.exp(-(((z - S.zc) / (S.hw + 2 + dy * 0.12)) ** 2)));
        for (const q of seeps) wb = Math.max(wb, 0.7 * Math.exp(-(((z - q.z) / (1.2 + dy * 0.05)) ** 2)));
        wb *= Math.min(1, dy / 14) * (0.75 + 0.25 * snoise(z * 0.2, y * 0.05));
        const wv = Math.max(nearLake, wb);
        w.push(-y / 3, z, 0.5, wv);
        k.push(1, 3, 0.5, 0);
      }
    }
    grid(COLS, ROWS, idx, 0);
    geos.push({ g: build(pos, w, k, idx), order: 1 });
  }

  // the bedding-plane fissure the springs burst from: a long, ragged, dark crack (no "cave" decal) that gapes
  // open only where a spring forces its way out; the jets themselves cover most of it
  {
    const pos = [], w = [], k = [], idx = [];
    const open = (z) => {
      let o = 0.03 + 0.1 * Math.max(0, snoise(z * 0.15, 2.2)) + 0.03 * snoise(z * 0.9, 7.7);
      for (const S of SOURCES) if (!S.lake) o = Math.max(o, 0.28 * S.thick * Math.exp(-(((z - S.zc) / (S.hw + 0.8)) ** 2)));
      for (const q of seeps) o = Math.max(o, 0.2 * Math.exp(-(((z - q.z) / 0.7) ** 2)));
      return o;
    };
    const C = 300, R = 7;
    for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
      const z = -47 + 92 * i / (C - 1), v = j / (R - 1) * 2 - 1, o = open(z);
      const y = crackY(z) + v * (o + 0.35);
      pos.push(cliffX(y, z) + 0.25, y, z);
      w.push(o, z, v * (o + 0.35) / Math.max(o, 0.02), 0); k.push(1, 4, 0, 0);
    }
    grid(C, R, idx, 0);
    geos.push({ g: build(pos, w, k, idx), order: 1.2 });
  }

  // a ribbon of running water following a ground path: level across the channel, filling the V of the bed
  const stream = (path, { width, depth = 1.8, rise = 0.5, slopeLift = 0.8, t0 = 0, speed = (sl) => 3.5 + 5 * Math.min(1, sl), cols = 28, foam, fadeEnd = 0, fadeStart = 6 }) => {
    const pos = [], w = [], k = [], idx = [];
    const L = path[path.length - 1].s;
    let tAcc = t0;
    for (let j = 0; j < path.length; j++) {
      const P = path[j], Q = path[Math.min(path.length - 1, j + 1)], R = path[Math.max(0, j - 1)];
      let tx = Q.x - R.x, tz = Q.z - R.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const wd = width(P.s, L);
      let sl = 0, n = 0; for (let q = Math.max(0, j - 6); q < Math.min(path.length, j + 7); q++) { sl += path[q].slope; n++; } sl /= n;
      if (j) tAcc += (P.s - path[j - 1].s) / speed(sl);
      // fade in at the head, out where the water sinks into the cloud sea or the lake
      const fade = Math.min(1, P.s / fadeStart + 0.2) * (fadeEnd ? Math.min(1, (L - P.s) / fadeEnd) : 1);
      for (let i = 0; i < cols; i++) {
        const uu = i / (cols - 1) * 2 - 1;
        const px = P.x - tz * uu * wd, pz = P.z + tx * uu * wd;
        const hc = H(P.x, P.z), hp = H(px, pz);
        const y = P.pool !== undefined ? Math.max(P.pool, Math.min(hc + depth, hp + rise)) : Math.min(hc + depth, hp + rise) + slopeLift * Math.min(1, sl);
        pos.push(px, y, pz);
        w.push(tAcc, uu * wd, 0.33, (1 - Math.abs(uu)) * fade);
        k.push(1, 2, foam(P.s, sl), 0);
      }
    }
    grid(cols, path.length, idx, 0);
    return build(pos, w, k, idx);
  };
  // steepest descent with momentum; shallow hollows are spilled over (a pool fills to its lip)
  const trace = (x, z, { step = (h) => 0.5, stop, max = 4000, mom = 0.85, smooth = 20 }) => {
    const path = []; let dx = 1, dz = 0, s = 0;
    const slope = (x, z) => { const e = 2.5, gx = (H(x + e, z) - H(x - e, z)) / (2 * e), gz = (H(x, z + e) - H(x, z - e)) / (2 * e); return [gx, gz, Math.hypot(gx, gz) + 1e-6]; };
    for (let i = 0; i < max; i++) {
      const h = H(x, z), [gx, gz, gl] = slope(x, z);
      path.push({ x, z, s, slope: gl });
      if (stop(x, z, h, s)) break;
      const st = step(h);
      dx = dx * mom - gx / gl * (1 - mom); dz = dz * mom - gz / gl * (1 - mom); let dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
      if (H(x + dx * st * 3, z + dz * st * 3) > h + 0.05 && gl < 0.08) {
        // stuck in a hollow: head for the nearest lower ground and lay the water level across it
        let out = null;
        for (let r = 3; r <= 60 && !out; r += 3) { let lo = h - 0.2; for (let a = 0; a < 48; a++) { const th = a / 48 * 6.2832, qx = x + Math.cos(th) * r, qz = z + Math.sin(th) * r, q = H(qx, qz); if (q < lo) { lo = q; out = [qx, qz]; } } }
        if (!out) break;
        const Ld = Math.hypot(out[0] - x, out[1] - z), n = Math.ceil(Ld / st);
        let lev = h; for (let q = 0; q <= n; q++) lev = Math.max(lev, H(x + (out[0] - x) * q / n, z + (out[1] - z) * q / n));
        for (let q = 1; q <= n; q++) { s += Ld / n; path.push({ x: x + (out[0] - x) * q / n, z: z + (out[1] - z) * q / n, s, slope: 0.02, pool: lev + 0.15 }); }
        dx = (out[0] - x) / Ld; dz = (out[1] - z) / Ld; x = out[0]; z = out[1]; continue;
      }
      x += dx * st; z += dz * st; s += st;
    }
    for (let it = 0; it < smooth; it++) for (let i = 1; i < path.length - 1; i++) { path[i].x = (path[i - 1].x + 2 * path[i].x + path[i + 1].x) / 4; path[i].z = (path[i - 1].z + 2 * path[i].z + path[i + 1].z) / 4; }
    return path;
  };

  // runoff: the springs and the lake ribbon join into one torrent down the talus and the gorge floor. It does not
  // stop where the walkable mountain ends: it keeps winding down the gorge, deeper and deeper into the cloud sea,
  // and only fades well below the cloud tops where the vapour hides it
  {
    const ic = mainImpact.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]).map((v) => v / mainImpact.length);
    const path = trace(ic[0] + 1, ic[2], { step: (h) => (h > 1215 ? 0.5 : 1.5), stop: (x, z, h) => h < 1140 });
    const g = stream(path, {
      // ~120 m³/s: a river 15–25 m wide, spreading into a boil of foam right under the falls
      width: (s) => 14 * Math.exp(-s / 14) + 8 + 1.5 * snoise(s * 0.05, 3.3),
      t0: SOURCES[1].impactT(0, 0),
      foam: (s, sl) => Math.min(1, 0.55 + sl * 1.5) + Math.max(0, 1 - s / 25), // a steep torrent is whitewater all the way
      fadeEnd: 40,
    });
    geos.push({ g, order: 1.5 });
    ctx.waterfallRun = path;
  }

  // where the summit lake's water comes from: the lake has no river feeding it, only its own small basin. Snow lies
  // late into summer in the hollows under the north rim and on the shoulder of the summit table; its meltwater
  // gathers into brooks that tumble down the cirque wall into the lake, and a spring seeps out under the
  // plateau's western lip. Evaporation and the spillway roughly balance this inflow.
  {
    const inLake = (x, z, h) => Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 0.97 && h < LAKE.y - 0.4;
    const brooks = [];
    for (const [x0, z0, w0] of [[166, -122, 1.3], [196, -138, 1.1], [118, 22, 0.8]]) {
      const path = trace(x0, z0, { step: () => 0.5, mom: 0.6, smooth: 8, stop: (x, z, h) => inLake(x, z, h), max: 1200 });
      if (path.length < 20) continue;
      brooks.push({ path, x0, z0 });
      const g = stream(path, {
        width: (s, L) => w0 * (0.55 + 0.45 * Math.min(1, s / 40)) + 0.25 * snoise(s * 0.08, x0),
        depth: 0.3, rise: 0.12, slopeLift: 0.12, cols: 8, fadeEnd: 4, fadeStart: 10,
        speed: (sl) => 1.5 + 4 * Math.min(1, sl),
        // cascades: white where it drops over the terraces, dark and glassy in the flatter runs
        foam: (s, sl) => Math.min(1, Math.max(0, sl - 0.12) * 2.2),
      });
      geos.push({ g, order: 1.4 });
    }
    ctx.brooks = brooks;
  }

  // ---------- the water material ----------
  const waterMat = new THREE.ShaderMaterial({
    uniforms: uni,
    vertexShader: /* glsl */`
      attribute vec4 aW; attribute vec4 aK; uniform float time;
      varying vec3 vWP; varying vec3 vN; varying vec4 vW; varying vec4 vK;
      void main(){
        vW = aW; vK = aK;
        vec3 p = position;
        // the lower curtain sways in the draught it makes
        float sw = smoothstep(1.0, 5.0, aW.x) * step(aK.y, 1.5);
        p.x += sw * (0.35*sin(time*0.8 + p.y*0.05 + aW.z*6.0) + 0.2*sin(time*1.7 + p.z*0.3));
        p.z += sw * 0.3*sin(time*0.6 + p.y*0.04);
        vec4 w = modelMatrix*vec4(p, 1.); vWP = w.xyz; vN = normalize(mat3(modelMatrix)*normal);
        gl_Position = projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: NOISE + MAPS_GLSL + COMMON_GLSL + /* glsl */`
      varying vec3 vWP; varying vec3 vN; varying vec4 vW; varying vec4 vK;
      void main(){
        float fd = linD(gl_FragCoord.z), sd = sceneDist();
        float kind = vK.y;
        float soft = kind > 2.5 ? clamp((sd - fd + 0.5)*2.0, 0., 1.) : clamp((sd - fd)*(kind > 1.5 ? 0.9 : 0.7), 0., 1.);
        if (soft <= 0.) discard;
        vec3 V = normalize(vWP - camP);
        vec3 N = normalize(vN); if (dot(N, V) > 0.) N = -N;
        float sh = terrainShadow(vWP + vec3(0., 1.5, 0.));
        float tt = vW.x, U = vW.y, s = vW.z*17.3;
        float T = tt - time;                    // material coordinate: moves with the water
        if (kind > 3.5) {
          // bedding-plane fissure: ragged dark slot, a wet glinting lower lip
          float r = abs(vW.z + (vnoise2(vec2(vW.y*1.3, 4.1)) - 0.5)*0.5) + (vnoise2(vec2(vW.y*4.0, 1.7)) - 0.5)*0.35;
          float a = smoothstep(1.0, 0.6, r) * 0.85 * mix(0.3, 1.0, smoothstep(0.05, 0.2, vW.x));
          float rim = smoothstep(0.5, 0.9, r) * smoothstep(1.4, 0.9, r) * step(vW.z, 0.0);
          vec3 col = vec3(0.004, 0.005, 0.006) + skyAt(reflect(V, N))*0.12*rim;
          a = max(a, rim*0.25);
          gl_FragColor = vec4(col*a*soft, a*soft);
          return;
        }
        if (kind > 2.5) {
          // wet rock: darkening film with thin trickles catching the sky
          float edge = smoothstep(0.0, 0.45, vW.w + 0.25*(vnoise2(vec2(U*0.3, vWP.y*0.05)) - 0.5));
          float tr = vnoise2(vec2(U*1.8, vWP.y*0.08 + time*0.9)) * vnoise2(vec2(U*0.5 + 3.0, vWP.y*0.15 + time*1.6));
          float glint = smoothstep(0.35, 0.7, tr);
          float fr = 0.04 + 0.96*pow(1. - abs(dot(N, -V)), 5.);
          vec3 refl = skyAt(reflect(V, N));
          float a = 0.26*edge*smoothstep(0.0, 3.0, ${(LAKE.y - 1).toFixed(1)} - vWP.y);
          gl_FragColor = vec4(refl*(fr*0.8 + 0.1)*glint*edge*0.6*soft, a*soft);
          return;
        }
        float ground = step(1.5, kind);
        // a pressurised spring jet is churned white the moment it leaves the rock; the lake tongue stays glassy longer
        float aer = ground > 0.5 ? 1.0 : smoothstep(-0.4, mix(1.4, 0.25, vK.w), tt);
        float brk = ground > 0.5 ? 0.0 : smoothstep(0.5, 3.6, tt) * vK.z;
        // flow-aligned density: ropes across the curtain (~1 m), streaks along it that stretch as the water speeds up
        float big = fbm2(vec2(U*0.32 + s, T*0.9), 3);
        float mid = fbm2(vec2(U*1.1 + s*1.3, T*2.8), 3);
        float fine = vnoise2(vec2(U*3.4 + s, T*9.0));
        float rope = 0.5 + 0.5*sin(U*3.1 + big*9.0 + mid*3.0 + s);
        rope = rope*rope;
        float clump = smoothstep(0.35, 0.75, vnoise2(vec2(U*0.45 + s*2.0, T*1.6)));
        float d = big*0.5 + mid*0.45 + rope*0.24 + fine*0.22 + clump*0.25*smoothstep(0.5, 2.5, tt) - 0.3;
        float edge = smoothstep(0.0, 0.3, vW.w + (mid - 0.45)*0.6);
        float a = vK.x * edge;
        float foam, dens;
        if (ground > 0.5) {
          // whitewater over dark running water; rapids where the bed is steep
          float rough = vK.z;
          float fw = fbm2(vec2(U*0.9 + s, T*2.2), 4)*0.8 + 0.3*fine + 0.2*rope;
          foam = smoothstep(0.55 - 0.25*rough, 0.85 - 0.15*rough, fw) * (0.35 + 0.5*rough);
          edge = smoothstep(0.0, 0.45, vW.w + (mid - 0.5)*0.7); a = vK.x * edge;
          dens = 0.6 + 0.4*foam;
          a *= 0.95;
          // soften the ribbon's facets towards level, keep the ripples
          N = normalize(normalize(mix(N, vec3(0., 1., 0.), 0.4)) + vec3((fine - 0.5)*0.5, 0., (mid - 0.5)*0.5));
        } else {
          float th = mix(0.12, 0.5, brk);
          float cover = smoothstep(th, th + mix(0.28, 0.12, brk), d);
          // lower down the curtain is clumps and mist: keep a faint veil between the clumps
          cover = max(cover, 0.22*brk*smoothstep(0.05, 0.45, d));
          a *= mix(1.0, cover, smoothstep(0.05, 0.7, tt));
          // glassy tongue over the brink: nearly opaque water that turns white as it aerates
          a = mix(0.92*edge*vK.x*smoothstep(-2.2, -1.2, tt), a, smoothstep(-0.25, mix(0.5, 1.2, vK.w), tt));
          dens = smoothstep(0.15, 0.85, d);
          foam = aer;
          N = normalize(N + vec3(0., (fine - 0.5)*0.3, (rope - 0.5)*0.7*(1. - aer*0.5)));
        }
        if (a < 0.004) discard;
        // lighting: multiply-scattered foam (wrap diffuse) + sky; glassy water (Fresnel sky + sun glint)
        vec3 L = sunDir;
        float occl = ground > 0.5 ? 1.15 : mix(0.55, 0.95, vK.z);
        vec3 amb = ambientAt(N, occl);
        float wrap = pow(clamp(dot(N, L)*0.5 + 0.5, 0., 1.), 1.6);
        float back = pow(max(dot(V, L), 0.), 5.0) * (1.0 - dens*0.6);
        // thick ropes scatter more light back out: brighter; thin veils read grey
        vec3 foamC = vec3(0.9, 0.93, 0.95) * (0.45 + 0.65*dens) * (amb*1.35 + sunCol*sh*wrap*0.9) + sunCol*sh*back*0.9;
        float fr = 0.03 + 0.97*pow(1. - abs(dot(N, -V)), 5.);
        vec3 R = reflect(V, N);
        vec3 sr = skyAt(R); sr = mix(vec3(dot(sr, vec3(0.3, 0.5, 0.2))), sr, 0.45);
        vec3 glass = mix(vec3(0.012, 0.03, 0.03) + amb*0.05, sr*0.9, fr) + sunCol*sh*pow(max(dot(R, L), 0.), 160.)*4.0;
        vec3 col = mix(glass, foamC, foam);
        gl_FragColor = vec4(col*a*soft, a*soft);
      }`,
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const meshes = geos.sort((a, b) => a.order - b.order).map(({ g }, i) => { const m = new THREE.Mesh(g, waterMat); m.frustumCulled = false; m.renderOrder = 10 + i; fxScene.add(m); return m; });

  // ---------- mist: camera-facing puffs billowing out of the impact ----------
  const MN = 900;
  const pickSrc = (r) => (r < 0.8 ? SOURCES[1] : SOURCES[2]);
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const sp = new Float32Array(MN * 3), ve = new Float32Array(MN * 3), sd = new Float32Array(MN * 4);
  for (let i = 0; i < MN; i++) {
    let p;
    const S = pickSrc(rnd());
    if (i < MN * 0.6 || S.lake) { const imp = impacts.get(S.name); p = imp[Math.floor(rnd() * imp.length)]; }
    else { const t0 = 2.5; const t = t0 + rnd() * (S.impactT(0, 0) - t0); p = S.point((rnd() * 2 - 1) * 0.95, t, 1); }
    sp[i * 3] = p[0] + 1; sp[i * 3 + 1] = p[1] + 1; sp[i * 3 + 2] = p[2];
    const a = (rnd() - 0.5) * 2.6;
    const spd = 2 + rnd() * 6;
    ve[i * 3] = Math.cos(a) * spd; ve[i * 3 + 1] = 2 + rnd() * 7; ve[i * 3 + 2] = Math.sin(a) * spd;
    sd[i * 4] = rnd(); sd[i * 4 + 1] = rnd(); sd[i * 4 + 2] = rnd(); sd[i * 4 + 3] = i < MN * 0.6 ? 0 : 1;
  }
  quad.setAttribute('aSpawn', new THREE.InstancedBufferAttribute(sp, 3));
  quad.setAttribute('aVel', new THREE.InstancedBufferAttribute(ve, 3));
  quad.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 4));
  quad.instanceCount = MN;
  const mistMat = new THREE.ShaderMaterial({
    uniforms: uni,
    vertexShader: MAPS_GLSL + /* glsl */`
      uniform float time; uniform vec3 camP; uniform vec3 sunDir;
      attribute vec3 aSpawn; attribute vec3 aVel; attribute vec4 aSeed;
      varying vec2 vQ; varying float vA; varying float vLit; varying float vZ; varying vec3 vWP; varying float vSeed;
      void main(){
        float life = mix(6.0, 13.0, aSeed.x) * (aSeed.w > 0.5 ? 0.7 : 1.0);
        float age = mod(time + aSeed.y*37.0, life), u = age/life;
        float k = 0.85;
        vec3 p = aSpawn + aVel*(1.0 - exp(-k*age))/k;
        p += vec3(0.9, 0.0, 0.25)*age + vec3(0., 1.0, 0.)*age*(0.5 + aSeed.z);          // breeze down the gorge, buoyancy
        if (aSeed.w > 0.5) p.y -= age*(3.0 + age*0.6);                                               // curtain spray sinks with the fall
        float size = mix(2.5, 15.0, sqrt(u)) * (0.6 + 0.8*aSeed.z) * (aSeed.w > 0.5 ? 0.6 : 1.0);
        vec3 toC = normalize(camP - p);
        vec3 rt = normalize(cross(vec3(0., 1., 0.), toC)), up = cross(toC, rt);
        float rot = aSeed.x*6.28 + age*0.15*(aSeed.z - 0.5);
        vec2 q = mat2(cos(rot), -sin(rot), sin(rot), cos(rot))*position.xy;
        vec3 wp = p + (rt*q.x + up*q.y)*size;
        vQ = position.xy; vWP = wp; vSeed = aSeed.y;
        vA = smoothstep(0.0, 0.08, u)*pow(1.0 - u, 1.6);
        vLit = terrainShadow(p + vec3(0., 2., 0.));
        vec4 mv = viewMatrix*vec4(wp, 1.); vZ = -mv.z;
        // fade puffs that would fill the screen
        vA *= smoothstep(0.5, 3.0, vZ/size);
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: NOISE + COMMON_GLSL + /* glsl */`
      varying vec2 vQ; varying float vA; varying float vLit; varying float vZ; varying vec3 vWP; varying float vSeed;
      void main(){
        float r = length(vQ); if (r > 1.0) discard;
        float soft = clamp((sceneDist() - vZ)*0.25, 0., 1.);
        float n = fbm2(vQ*2.3 + vSeed*31.0 + time*0.08, 4);
        float m = clamp(n*1.6 - r*r*1.1 + 0.05, 0., 1.);
        float a = vA * m*m * 0.2 * soft;
        if (a < 0.002) discard;
        vec3 V = normalize(vWP - camP);
        float g = 0.6, c = dot(V, sunDir);
        float hg = (1.0 - g*g) / pow(1.0 + g*g - 2.0*g*c, 1.5) * 0.08;
        vec3 col = ambientAt(-V, 0.9)*1.6 + sunCol*vLit*(0.12 + hg*1.3);
        gl_FragColor = vec4(col*a, a);
      }`,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mist = new THREE.Mesh(quad, mistMat); mist.frustumCulled = false; mist.renderOrder = 30; fxScene.add(mist);

  // ---------- droplets flung from the curtain ----------
  const DN = 1600;
  const dg = new THREE.BufferGeometry();
  const dsp = new Float32Array(DN * 3), dve = new Float32Array(DN * 3), dsd = new Float32Array(DN * 2);
  for (let i = 0; i < DN; i++) {
    const edgeBias = rnd() < 0.5;
    const u = edgeBias ? Math.sign(rnd() - 0.5) * (0.75 + rnd() * 0.3) : rnd() * 2 - 1;
    const S = pickSrc(rnd());
    const tImp = S.impactT(u, 0);
    const near = rnd() < 0.35; // a share bursts up out of the impact
    const t = near ? tImp - 0.05 : 0.3 + rnd() * (tImp - 0.5);
    const p = S.point(u, t, 2);
    const vy = -S.fallV(t);
    dsp.set(p, i * 3);
    if (near) { const a = rnd() * Math.PI * 2; dve.set([3 + Math.cos(a) * 4 + rnd() * 3, 4 + rnd() * 8, Math.sin(a) * 6], i * 3); }
    else dve.set([1 + rnd() * 3.5, vy * (0.6 + rnd() * 0.3) + rnd() * 2, (rnd() - 0.5) * 3 + u * 1.5], i * 3);
    dsd[i * 2] = rnd(); dsd[i * 2 + 1] = rnd();
  }
  dg.setAttribute('position', new THREE.BufferAttribute(dsp, 3));
  dg.setAttribute('aVel', new THREE.BufferAttribute(dve, 3));
  dg.setAttribute('aSeed', new THREE.BufferAttribute(dsd, 2));
  const dropMat = new THREE.ShaderMaterial({
    uniforms: uni,
    vertexShader: MAPS_GLSL + /* glsl */`
      uniform float time; uniform vec2 res; attribute vec3 aVel; attribute vec2 aSeed;
      varying float vA; varying float vLit; varying float vZ;
      void main(){
        float life = 0.9 + aSeed.x*1.3; float age = mod(time + aSeed.y*13.0, life), u = age/life;
        vec3 p = position + aVel*age + vec3(0., -4.9, 0.)*age*age;
        vec4 mv = viewMatrix*vec4(p, 1.); gl_Position = projectionMatrix*mv; vZ = -mv.z;
        float size = 0.05 + 0.09*aSeed.x;
        float px = size*projectionMatrix[1][1]*res.y*0.5/max(vZ, 0.1);
        gl_PointSize = max(px, 1.5);
        vA = smoothstep(0.0, 0.1, u)*(1.0 - u) * min(1.0, px/1.5) * 0.9;
        vLit = terrainShadow(p + vec3(0., 1.0, 0.));
      }`,
    fragmentShader: COMMON_GLSL + /* glsl */`
      varying float vA; varying float vLit; varying float vZ;
      void main(){
        vec2 c = gl_PointCoord - 0.5; float r = length(c); if (r > 0.5) discard;
        float soft = clamp((sceneDist() - vZ)*2.0, 0., 1.);
        float a = vA*smoothstep(0.5, 0.1, r)*soft;
        vec3 col = ambientAt(vec3(1., 0., 0.), 0.9)*1.2 + sunCol*vLit*0.8;
        gl_FragColor = vec4(col*a, a*0.6);
      }`,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const drops = new THREE.Points(dg, dropMat); drops.frustumCulled = false; drops.renderOrder = 25; fxScene.add(drops);

  // the old painted ribbon and its spray give way to this one
  if (ctx.waterfall) ctx.waterfall.visible = false;
  if (ctx.fxSpray) ctx.fxSpray.visible = false;
  ctx.waterfall3d = { meshes, mist, drops, sources: SOURCES.map((S) => ({ name: S.name, x: S.lipAt(S.zc), y: S.y0, z: S.zc, hw: S.hw })), impact: mainImpact, seeps: seeps.length };

  window.registerExtra({
    update(t) { uni.time.value = t; uni.camP.value.copy(ctx.camera.position); },
  });
}
