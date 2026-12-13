// Droplet-based hydraulic erosion on a heightmap (in place). Deterministic.
import { mulberry32 } from './noise.js';

export function erode(h, N, opts = {}) {
  const {
    drops = 160000, life = 64, inertia = 0.06, capFactor = 5, minSlope = 0.01, erodeSpeed = 0.35,
    depositSpeed = 0.25, evaporate = 0.015, gravity = 6, radius = 3, cell = 1.27, protect = null, seed = 9,
  } = opts;
  const rnd = mulberry32(seed);
  // precompute erosion brush
  const bo = [], bw = [];
  let ws = 0;
  for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) {
    const d = Math.hypot(x, y); if (d <= radius) { const w = 1 - d / radius; bo.push([x, y]); bw.push(w); ws += w; }
  }
  for (let i = 0; i < bw.length; i++) bw[i] /= ws;
  const s = 1 / cell; // heights are metres, grid units -> scale slopes
  function grad(px, py) {
    const x = Math.floor(px), y = Math.floor(py), u = px - x, v = py - y;
    const i = y * N + x;
    const a = h[i], b = h[i + 1], c = h[i + N], d = h[i + N + 1];
    return [((b - a) * (1 - v) + (d - c) * v) * s, ((c - a) * (1 - u) + (d - b) * u) * s, a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v];
  }
  for (let k = 0; k < drops; k++) {
    let px = 2 + rnd() * (N - 5), py = 2 + rnd() * (N - 5);
    let dx = 0, dy = 0, speed = 1, water = 1, sed = 0;
    for (let l = 0; l < life; l++) {
      const nx = Math.floor(px), ny = Math.floor(py), u = px - nx, v = py - ny;
      const [gx, gy, hh] = grad(px, py);
      dx = dx * inertia - gx * (1 - inertia); dy = dy * inertia - gy * (1 - inertia);
      const len = Math.hypot(dx, dy); if (len < 1e-9) break;
      dx /= len; dy /= len;
      px += dx; py += dy;
      if (px < 2 || py < 2 || px >= N - 3 || py >= N - 3) break;
      const nh = grad(px, py)[2];
      const dh = nh - hh;
      const cap = Math.max(-dh * s, minSlope) * speed * water * capFactor;
      const idx = ny * N + nx;
      const pf = protect ? protect[idx] : 1;
      if (sed > cap || dh > 0) {
        const dep = dh > 0 ? Math.min(dh, sed) : (sed - cap) * depositSpeed;
        sed -= dep;
        const d = dep * pf;
        h[idx] += d * (1 - u) * (1 - v); h[idx + 1] += d * u * (1 - v); h[idx + N] += d * (1 - u) * v; h[idx + N + 1] += d * u * v;
      } else {
        const er = Math.min((cap - sed) * erodeSpeed, -dh) * pf;
        for (let b = 0; b < bo.length; b++) {
          const j = (ny + bo[b][1]) * N + nx + bo[b][0];
          const w = er * bw[b]; const dd = Math.min(h[j] < 0 ? 0 : w, w);
          h[j] -= dd;
        }
        sed += er;
      }
      speed = Math.sqrt(Math.max(0, speed * speed + dh * s * gravity * -1));
      water *= 1 - evaporate;
    }
  }
}
