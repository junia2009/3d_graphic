// Late-lying snow (walk mode): Olympus keeps snow in its shaded hollows well into summer. Patches lie in the
// north-facing gullies and hollows of the high summits and under the north rim of the lake cirque, where they
// feed the brooks that keep the summit lake full. The patches are rasterised into a mask that the terrain shader
// cuts with noise: a dense white core, sun-cupped and dirty edges, melt streaks running downhill.
import * as THREE from 'three';
import { snoise } from './noise.js';
import { LAKE, PLATEAU, SHRINES } from './world.js';

export async function setup(ctx) {
  const { td } = ctx;
  const H = (x, z) => td.height(x, z);
  const grad = (x, z, e = 3) => [(H(x + e, z) - H(x - e, z)) / (2 * e), (H(x, z + e) - H(x, z - e)) / (2 * e)];

  // --- where snow survives: high, in hollows, in the shadow of a ridge and facing away from the sun
  const picks = [];
  // the meltwater sources of the lake's brooks (see waterfall.js): snow banked under the north rim
  for (const b of ctx.brooks || []) {
    if (b.z0 > 0) continue;                       // the western brook is a spring, not snowmelt
    const [gx, gz] = grad(b.x0, b.z0), gl = Math.hypot(gx, gz) || 1;
    const p = { x: b.x0 + gx / gl * 4, z: b.z0 + gz / gl * 4, r: 24, a: 0.9 };
    const near = picks.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < 30);
    if (near) { near.x = (near.x + p.x) / 2; near.z = (near.z + p.z) / 2; near.r = 34; } else picks.push(p);
  }
  const cand = [];
  const shrines = Object.values(SHRINES);
  for (let x = -600; x <= 700; x += 10) for (let z = -700; z <= 500; z += 10) {
    const h = H(x, z); if (h < 1430) continue;
    if (Math.hypot(x - PLATEAU.x, z - PLATEAU.z) < PLATEAU.r + 35) continue;
    if (Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.4) continue;
    if (shrines.some((q) => Math.hypot(x - q.x, z - q.z) < q.r + 22)) continue;
    const [gx, gz] = grad(x, z), sl = Math.hypot(gx, gz);
    if (sl > 1.4) continue;                        // too steep to hold snow
    let ring = 0; for (let a = 0; a < 8; a++) ring += H(x + Math.cos(a * 0.785) * 18, z + Math.sin(a * 0.785) * 18);
    const hollow = ring / 8 - h;
    if (hollow < 1) continue;                      // snow drifts into hollows and gullies
    // in the evening shadow of a ridge (out of the low western sun), and facing away from it
    const shade = td.shadowReq(x, z, 3) > h + 2 ? 1 : 0;
    const away = (gx * -0.95 + gz * 0.3) / (sl + 1e-3);   // ground rising towards the sun = faces away
    const score = (h - 1430) / 150 + 0.25 * hollow + 0.9 * shade + 0.5 * Math.max(0, away) - 0.6 * Math.max(0, sl - 0.9);
    cand.push({ x, z, s: score });
  }
  cand.sort((a, b) => b.s - a.s);
  for (const c of cand) {
    if (picks.length >= 22) break;
    if (picks.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 60)) continue;
    picks.push({ x: c.x, z: c.z, r: 18 + 14 * Math.min(1, c.s / 5), a: 0.85 });
  }

  // --- rasterise the patches into a mask the terrain shader reads (snow drawn as part of the ground, so it
  // shares the terrain's depth, shadows and atmosphere). w = how deep the snow is: a core elongated down the
  // gully, thicker where the ground is lower than its surroundings
  const N = 640, span = 1300, cx = 150, cz = 0, cell = span / N;
  const data = new Uint8Array(N * N * 4);
  const ws = new Float32Array(N * N);
  picks.forEach((p, pi) => {
    const [gx, gz] = grad(p.x, p.z), gl = Math.hypot(gx, gz) || 1, dx = -gx / gl, dz = -gz / gl; // downhill
    const R = p.r * 1.7;
    const i0 = Math.max(0, Math.floor((p.x - R - cx) / cell + N / 2)), i1 = Math.min(N - 1, Math.ceil((p.x + R - cx) / cell + N / 2));
    const j0 = Math.max(0, Math.floor((p.z - R - cz) / cell + N / 2)), j1 = Math.min(N - 1, Math.ceil((p.z + R - cz) / cell + N / 2));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = cx + (i + 0.5 - N / 2) * cell, z = cz + (j + 0.5 - N / 2) * cell;
      const rx = x - p.x, rz = z - p.z;
      let v = (rx * dx + rz * dz) / p.r, u = (rx * -dz + rz * dx) / p.r;
      if (v > 0) v /= 1.6;                                  // tails off down the gully
      const d = Math.hypot(u * (1 + 0.5 * Math.max(0, v)), v * 0.8);
      if (d > 1.25) continue;
      let w = (1 - d) * p.a + 0.25 * snoise(x * 0.05 + pi, z * 0.05);
      const hc = H(x, z);
      let ring = 0; for (let a = 0; a < 6; a++) ring += H(x + Math.cos(a * 1.047) * 6, z + Math.sin(a * 1.047) * 6);
      w += Math.max(-0.4, Math.min(0.4, (ring / 6 - hc) * 0.12));
      const k = j * N + i; ws[k] = Math.max(ws[k], w);
    }
  });
  for (let k = 0; k < N * N; k++) { const v = Math.round(Math.max(0, Math.min(1, ws[k] / 1.5)) * 255); data[k * 4] = v; data[k * 4 + 3] = 255; }
  const tex = new THREE.DataTexture(data, N, N);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const su = ctx.terrain.material.userData.snow;
  su.snowMask.value = tex; su.snowRect.value.set(cx, cz, span, 1);
  ctx.snowfields = { patches: picks.map((p) => [Math.round(p.x), Math.round(p.z), Math.round(p.r)]) };
}
