// Pre-bakes the eroded heightmap + sun-horizon shadow + AO maps for the interactive walk build.
// usage: node tools/bake_terrain.mjs web/assets/terrain.bin.gz
import fs from 'fs';
import zlib from 'zlib';
import { TerrainData } from '../web/js/terrain.js';

const out = process.argv[2] || 'web/assets/terrain.bin.gz';
const t0 = Date.now();
const td = new TerrainData(); console.log('erosion', ((Date.now() - t0) / 1000).toFixed(1) + 's');
td.bake(); console.log('bake', ((Date.now() - t0) / 1000).toFixed(1) + 's');
const bytes = td.serialize();
const gz = zlib.gzipSync(bytes, { level: 9 });
fs.writeFileSync(out, gz);
// round-trip check
const back = TerrainData.fromBaked(new Uint8Array(zlib.gunzipSync(gz)));
let maxErr = 0; for (let i = 0; i < td.fine.h.length; i += 997) maxErr = Math.max(maxErr, Math.abs(back.fine.h[i] - td.fine.h[i]));
console.log(`wrote ${out}: ${(gz.length / 1e6).toFixed(2)} MB (raw ${(bytes.length / 1e6).toFixed(2)} MB), max height error ${maxErr.toFixed(3)} m`);
