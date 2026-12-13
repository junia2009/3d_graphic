// Writes a hill-shaded top view of the terrain (for layout iteration).
import { terrainHeight, SUN_DIR, LAKE, CLOUD } from '../web/js/world.js';
import fs from 'fs';
const N = +process.argv[3] || 600, S = +process.argv[2] || 1600; // span metres
const cx = +process.argv[4] || 150, cz = 0;
const buf = Buffer.alloc(N * N * 3);
let hmin = 1e9, hmax = -1e9;
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = cx + (i / N - 0.5) * S, z = cz + (j / N - 0.5) * S, e = S / N;
  const h = terrainHeight(x, z);
  hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
  const hx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e), hz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
  const l = Math.hypot(hx, 1, hz); const nx = -hx / l, ny = 1 / l, nz = -hz / l;
  let sh = Math.max(0, nx * SUN_DIR[0] + ny * SUN_DIR[1] + nz * SUN_DIR[2]) * 0.8 + 0.2 * ny;
  let c = [sh * 220, sh * 200, sh * 180];
  if (h < LAKE.y && Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.3) c = [40, 80, 120];
  if (h < CLOUD.top) c = [c[0] * 0.5 + 120, c[1] * 0.5 + 120, c[2] * 0.5 + 130];
  if (Math.abs(h % 50) < 0.8 * e) c = c.map(v => v * 0.6);
  const k = (j * N + i) * 3; buf[k] = Math.min(255, c[0]); buf[k + 1] = Math.min(255, c[1]); buf[k + 2] = Math.min(255, c[2]);
}
fs.writeFileSync(process.argv[5] || 'out/tests/hill.ppm', Buffer.concat([Buffer.from(`P6 ${N} ${N} 255\n`), buf]));
console.log('h range', hmin.toFixed(0), hmax.toFixed(0));
const pts = [[0,0],[95,0],[140,0],[170,0],[272,0],[384,0],[420,0],[500,0],[700,0],[1000,300],[0,-100],[-100,0],[-200,0],[-500,0],[0,100]];
for (const [x,z] of pts) console.log(x, z, terrainHeight(x, z).toFixed(1));
