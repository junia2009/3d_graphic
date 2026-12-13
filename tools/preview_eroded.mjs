import { TerrainData } from '../web/js/terrain.js';
import { SUN_DIR } from '../web/js/world.js';
import fs from 'fs';
const t0 = Date.now(); const td = new TerrainData(); console.log('maps+erosion', (Date.now() - t0) / 1000);
const N = 700, S = 1300, cx = 150; const buf = Buffer.alloc(N * N * 3);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = cx + (i / N - 0.5) * S, z = (j / N - 0.5) * S, e = 1.5;
  const hx = (td.height(x + e, z) - td.height(x - e, z)) / (2 * e), hz = (td.height(x, z + e) - td.height(x, z - e)) / (2 * e);
  const l = Math.hypot(hx, 1, hz); const sh = Math.max(0, (-hx * SUN_DIR[0] + SUN_DIR[1] - hz * SUN_DIR[2]) / l) * 0.85 + 0.15 / l;
  const k = (j * N + i) * 3; buf[k] = buf[k + 1] = buf[k + 2] = Math.min(255, sh * 255);
}
fs.writeFileSync('out/tests/eroded.ppm', Buffer.concat([Buffer.from(`P6 ${N} ${N} 255\n`), buf]));
