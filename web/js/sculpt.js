// Signed-distance sculpting for the walk mode's figures (Poseidon's colossus, dolphins, Cerberus, Charon ...):
// a figure is a smooth union of round cones and ellipsoids, polygonised with naive surface nets. The result is an
// organic, sculpted surface (shoulders flow into arms, muscles into one another) that capsule stacks cannot give.
import * as THREE from 'three';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
// polynomial smooth minimum
export const smin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h); };

// primitives return a function (x, y, z) -> signed distance (approximate for ellipsoids)
export function cone(a, b, ra, rb) {          // round cone between points a and b, radii ra at a, rb at b
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2], l2 = bax * bax + bay * bay + baz * baz;
  const f = (x, y, z) => {
    const pax = x - a[0], pay = y - a[1], paz = z - a[2];
    const h = clamp((pax * bax + pay * bay + paz * baz) / l2, 0, 1);
    const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * h);
  };
  f.b = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, Math.sqrt(l2) / 2 + Math.max(ra, rb)];
  return f;
}
export function ell(c, r) {                   // ellipsoid at c with radii r
  const f = (x, y, z) => {
    const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
    const k0 = Math.sqrt(px * px + py * py + pz * pz);
    const qx = px / r[0], qy = py / r[1], qz = pz / r[2], k1 = Math.sqrt(qx * qx + qy * qy + qz * qz);
    return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(r[0], r[1], r[2]);
  };
  f.b = [c[0], c[1], c[2], Math.max(r[0], r[1], r[2])];
  return f;
}
export function box(c, h, rr = 0) {           // rounded box, half sizes h
  return (x, y, z) => {
    const qx = Math.abs(x - c[0]) - h[0] + rr, qy = Math.abs(y - c[1]) - h[1] + rr, qz = Math.abs(z - c[2]) - h[2] + rr;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
    return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - rr;
  };
}
// a list of [sdf, blend] parts: each joins what came before with its own smoothness
export function union(parts) {
  // a part whose bounding sphere lies further than the running distance (plus its blend) cannot change it
  return (x, y, z) => {
    let d = 1e9;
    for (const [f, k, op] of parts) {
      if (op === 'sub') { const e = f(x, y, z); d = k > 0 ? -smin(-d, e, k) : Math.max(d, -e); continue; }   // carve
      if (f.b) { const dx = x - f.b[0], dy = y - f.b[1], dz = z - f.b[2]; if (Math.sqrt(dx * dx + dy * dy + dz * dz) - f.b[3] > d + k) continue; }
      d = smin(d, f(x, y, z), k);
    }
    return d;
  };
}

// naive surface nets over the box [lo, hi] at the given cell size; returns an indexed BufferGeometry with normals
// taken from the field's gradient (smooth even where the net is coarse)
export function mesh(sdf, lo, hi, cell) {
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1, ny = Math.ceil((hi[1] - lo[1]) / cell) + 1, nz = Math.ceil((hi[2] - lo[2]) / cell) + 1;
  const F = new Float32Array(nx * ny * nz);
  const id = (i, j, k) => i + nx * (j + ny * k);
  // narrow band: a block of 4³ samples far from the surface takes its centre's value (the field is ~1-Lipschitz)
  const B = 4, far = B * cell * 0.87 * 1.6 + cell;
  for (let bk = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const c = sdf(lo[0] + (bi + B / 2) * cell, lo[1] + (bj + B / 2) * cell, lo[2] + (bk + B / 2) * cell);
    const exact = Math.abs(c) < far;
    for (let k = bk; k < Math.min(nz, bk + B + 1); k++) for (let j = bj; j < Math.min(ny, bj + B + 1); j++) for (let i = bi; i < Math.min(nx, bi + B + 1); i++) {
      const q = id(i, j, k);
      if (exact) F[q] = sdf(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell); else if (F[q] === 0) F[q] = c;
    }
  }
  const vIdx = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [], idx = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const co = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { v[c] = F[id(i + co[c][0], j + co[c][1], k + co[c][2])]; if (v[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of E) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += co[a][0] + (co[b][0] - co[a][0]) * t; sy += co[a][1] + (co[b][1] - co[a][1]) * t; sz += co[a][2] + (co[b][2] - co[a][2]) * t; n++;
    }
    vIdx[id(i, j, k)] = pos.length / 3;
    pos.push(lo[0] + (i + sx / n) * cell, lo[1] + (j + sy / n) * cell, lo[2] + (k + sz / n) * cell);
  }
  // one quad for every grid edge that crosses the surface, joining the four cells around it
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = F[id(i, j, k)] < 0;
    for (let ax = 0; ax < 3; ax++) {
      const i2 = i + (ax === 0), j2 = j + (ax === 1), k2 = k + (ax === 2);
      if (i2 >= nx || j2 >= ny || k2 >= nz) continue;
      if (a === (F[id(i2, j2, k2)] < 0)) continue;
      let q;
      if (ax === 0) q = [id(i, j - 1, k - 1), id(i, j, k - 1), id(i, j, k), id(i, j - 1, k)];
      else if (ax === 1) q = [id(i - 1, j, k - 1), id(i - 1, j, k), id(i, j, k), id(i, j, k - 1)];
      else q = [id(i - 1, j - 1, k), id(i, j - 1, k), id(i, j, k), id(i - 1, j, k)];
      const [p0, p1, p2, p3] = q.map((c) => vIdx[c]);
      if (p0 < 0 || p1 < 0 || p2 < 0 || p3 < 0) continue;
      if (a) idx.push(p0, p1, p2, p0, p2, p3); else idx.push(p0, p2, p1, p0, p3, p2);
    }
  }
  const nrm = new Float32Array(pos.length), e = cell * 0.5;
  for (let p = 0; p < pos.length; p += 3) {
    const x = pos[p], y = pos[p + 1], z = pos[p + 2];
    let gx = sdf(x + e, y, z) - sdf(x - e, y, z), gy = sdf(x, y + e, z) - sdf(x, y - e, z), gz = sdf(x, y, z + e) - sdf(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1; nrm[p] = gx / l; nrm[p + 1] = gy / l; nrm[p + 2] = gz / l;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}
