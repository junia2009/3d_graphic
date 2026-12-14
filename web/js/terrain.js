// Terrain: analytic heights -> warped high-density mesh, baked height/shadow/AO maps, procedural material.
import * as THREE from 'three';
import { terrainHeight, SUN_DIR, GRID, warp, LAKE, PLATEAU, TEMPLE } from './world.js';
import { NOISE } from './glsl.js';
import { erode } from './erosion.js';
import { smoothstep } from './noise.js';

// ---------- baked maps ----------
function makeMap(cx, cz, span, N) {
  const h = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    h[j * N + i] = terrainHeight(cx + (i / (N - 1) - 0.5) * span, cz + (j / (N - 1) - 0.5) * span);
  }
  return { cx, cz, span, N, h };
}
function sampleMap(m, x, z) {
  const fx = ((x - m.cx) / m.span + 0.5) * (m.N - 1), fz = ((z - m.cz) / m.span + 0.5) * (m.N - 1);
  if (fx < 0 || fz < 0 || fx >= m.N - 1 || fz >= m.N - 1) return null;
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, N = m.N, H = m.h;
  const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

export class TerrainData {
  constructor() {
    this.fine = makeMap(150, 0, 1300, 1024);
    const f = this.fine, N = f.N;
    // protect the sculpted man-made / lake areas from erosion
    const protect = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = f.cx + (i / (N - 1) - 0.5) * f.span, z = f.cz + (j / (N - 1) - 0.5) * f.span;
      const pr = Math.hypot(x - PLATEAU.x, z - PLATEAU.z), ld = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz);
      protect[j * N + i] = smoothstep(PLATEAU.r - 8, PLATEAU.r + 2, pr) * smoothstep(1.02, 1.12, ld);
    }
    if (!TerrainData.noErosion) {
      erode(f.h, N, { cell: f.span / (N - 1), protect, drops: 150000, radius: 4, inertia: 0.25, life: 90, capFactor: 4, erodeSpeed: 0.3, depositSpeed: 0.3 });
      // gentle smoothing to remove droplet pits
      const tmp = Float32Array.from(f.h);
      for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
        const k = j * N + i;
        const avg = (tmp[k - 1] + tmp[k + 1] + tmp[k - N] + tmp[k + N]) * 0.25;
        f.h[k] = tmp[k] + (avg - tmp[k]) * 0.5 * protect[k];
      }
    }
    this.coarse = makeMap(0, 0, 14000, 1024);
  }
  // blend weight of the fine (eroded) map: fades out near its border
  fineWeight(x, z) {
    const f = this.fine; const u = Math.abs((x - f.cx) / f.span) * 2, v = Math.abs((z - f.cz) / f.span) * 2;
    return smoothstep(0.98, 0.86, Math.max(u, v));
  }
  height(x, z) {
    const w = this.fineWeight(x, z);
    const c = w < 1 ? (sampleMap(this.coarse, x, z) ?? 0) : 0;
    if (w <= 0) return c;
    return c * (1 - w) + sampleMap(this.fine, x, z) * w;
  }
  // full-detail height for mesh vertices: eroded map near the summit, analytic beyond
  meshHeight(x, z) {
    const w = this.fineWeight(x, z);
    const a = w < 1 ? terrainHeight(x, z) : 0;
    if (w <= 0) return a;
    return a * (1 - w) + sampleMap(this.fine, x, z) * w;
  }
  // horizon height required to see the sun from column (x,z)
  shadowReq(x, z, stepScale = 1) {
    const sx = SUN_DIR[0], sz = SUN_DIR[2], l = Math.hypot(sx, sz); const dx = sx / l, dz = sz / l; const k = SUN_DIR[1] / l;
    let req = -1e9, t = 0.6 * stepScale, st = 0.7 * stepScale;
    while (t < 6000) {
      const hh = this.height(x + dx * t, z + dz * t) - k * t;
      if (hh > req) req = hh;
      t += st; st *= 1.022;
    }
    return req;
  }
  ao(x, z, h0, radius) {
    let occ = 0;
    for (let a = 0; a < 8; a++) {
      const ang = a * Math.PI / 4 + 0.3; const dx = Math.cos(ang), dz = Math.sin(ang);
      let maxs = 0, t = radius * 0.02;
      for (let s = 0; s < 10; s++) { const hh = this.height(x + dx * t, z + dz * t); maxs = Math.max(maxs, (hh - h0) / t); t *= 1.55; }
      occ += Math.sin(Math.atan(maxs));
    }
    return 1 - occ / 8;
  }
  // RGBA float data: (height, shadowReq, ao, 1)
  bakeData(m, stepScale, aoRadius) {
    const N = m.N, data = new Float32Array(N * N * 4);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = m.cx + (i / (N - 1) - 0.5) * m.span, z = m.cz + (j / (N - 1) - 0.5) * m.span;
      const k = (j * N + i) * 4, h0 = m.h[j * N + i];
      data[k] = h0; data[k + 1] = this.shadowReq(x, z, stepScale); data[k + 2] = this.ao(x, z, h0, aoRadius); data[k + 3] = 1;
    }
    return data;
  }
  static makeTexture(data, N) {
    const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.FloatType);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }
  bake() {
    this.fineData = this.bakeData(this.fine, 1.0, 120);
    this.coarseData = this.bakeData(this.coarse, 6.0, 900);
    this.fineTex = TerrainData.makeTexture(this.fineData, this.fine.N);
    this.coarseTex = TerrainData.makeTexture(this.coarseData, this.coarse.N);
  }

  // ---- compact serialisation of the baked maps (for the interactive build) ----
  // per map: header {cx,cz,span,N, hMin,hMax, sMin,sMax}; channels quantised (u16 height, u16 shadow, u8 ao),
  // row-delta encoded so that gzip packs them well.
  serialize() {
    const chunks = [], header = [];
    for (const [m, d] of [[this.fine, this.fineData], [this.coarse, this.coarseData]]) {
      const n = m.N * m.N; let hMin = 1e9, hMax = -1e9, sMin = 1e9, sMax = -1e9;
      for (let i = 0; i < n; i++) { const h = d[i * 4], s = d[i * 4 + 1]; hMin = Math.min(hMin, h); hMax = Math.max(hMax, h); sMin = Math.min(sMin, s); sMax = Math.max(sMax, s); }
      // quantisation steps: what the renderer can resolve (height 3 cm, shadow horizon 20 cm, AO 1/63)
      hMax = hMin + Math.max(hMax - hMin, 1) ; sMax = sMin + Math.max(sMax - sMin, 1);
      const hq = Math.max(0.03, (hMax - hMin) / 65535), sq = Math.max(0.2, (sMax - sMin) / 65535);
      hMax = hMin + hq * 65535; sMax = sMin + sq * 65535;
      const q = (v, a, st) => Math.round((v - a) / st);
      const H = new Uint16Array(n), S = new Uint16Array(n), A = new Uint8Array(n);
      for (let i = 0; i < n; i++) { H[i] = q(d[i * 4], hMin, hq); S[i] = q(d[i * 4 + 1], sMin, sq); A[i] = Math.round(Math.min(1, Math.max(0, d[i * 4 + 2])) * 63) * 4; }
      for (const arr of [H, S, A]) TerrainData.predict(arr, m.N, true);   // planar prediction residuals (wrapping)
      header.push({ cx: m.cx, cz: m.cz, span: m.span, N: m.N, hMin, hMax, sMin, sMax });
      chunks.push(H, S, A);
    }
    const hj = new TextEncoder().encode(JSON.stringify(header));
    const total = 4 + hj.length + chunks.reduce((a, c) => a + c.byteLength, 0);
    const out = new Uint8Array(total); new DataView(out.buffer).setUint32(0, hj.length, true); out.set(hj, 4);
    let o = 4 + hj.length; for (const c of chunks) { out.set(new Uint8Array(c.buffer), o); o += c.byteLength; }
    return out;
  }
  // in-place planar predictor: residual = v - (left + up - upLeft); encode=true -> residuals, false -> values
  static predict(a, N, encode) {
    const src = encode ? a.slice() : a;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      const l = i > 0 ? src[k - 1] : (j > 0 ? src[k - N] : 0), u = j > 0 ? src[k - N] : l, ul = (i > 0 && j > 0) ? src[k - N - 1] : u;
      const p = l + u - ul;
      a[k] = encode ? src[k] - p : a[k] + p;   // typed arrays wrap modulo 2^n
    }
  }
  static fromBaked(bytes) {
    const td = Object.create(TerrainData.prototype);
    const hl = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + hl)));
    let o = 4 + hl;
    const maps = header.map((hd) => {
      const n = hd.N * hd.N;
      const take = (Ctor) => { const a = new Ctor(n); new Uint8Array(a.buffer).set(bytes.subarray(o, o + n * Ctor.BYTES_PER_ELEMENT)); o += n * Ctor.BYTES_PER_ELEMENT; TerrainData.predict(a, hd.N, false); return a; };
      const H = take(Uint16Array), S = take(Uint16Array), A = take(Uint8Array);
      const h = new Float32Array(n), data = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        h[i] = hd.hMin + H[i] / 65535 * (hd.hMax - hd.hMin);
        data[i * 4] = h[i]; data[i * 4 + 1] = hd.sMin + S[i] / 65535 * (hd.sMax - hd.sMin); data[i * 4 + 2] = A[i] / 252; data[i * 4 + 3] = 1;
      }
      return { m: { cx: hd.cx, cz: hd.cz, span: hd.span, N: hd.N, h }, data };
    });
    td.fine = maps[0].m; td.fineData = maps[0].data; td.coarse = maps[1].m; td.coarseData = maps[1].data;
    td.fineTex = TerrainData.makeTexture(td.fineData, td.fine.N);
    td.coarseTex = TerrainData.makeTexture(td.coarseData, td.coarse.N);
    return td;
  }
}

// GLSL access to baked maps (shared by terrain, objects, water, clouds, fog)
export const MAPS_GLSL = /* glsl */ `
uniform sampler2D fineMap; uniform sampler2D coarseMap; uniform vec4 fineRect; uniform vec4 coarseRect;
vec4 terrainSample(vec2 xz){
  vec2 uf = (xz - fineRect.xy)/fineRect.z + 0.5;
  if (all(greaterThan(uf, vec2(0.002))) && all(lessThan(uf, vec2(0.998)))) return texture2D(fineMap, uf);
  vec2 uc = (xz - coarseRect.xy)/coarseRect.z + 0.5; return texture2D(coarseMap, uc);
}
float terrainShadow(vec3 p){ vec4 t = terrainSample(p.xz); return smoothstep(t.y - 1.5, t.y + 5.0, p.y); }
`;
export function mapUniforms(td) {
  // texel-centre alignment: texture covers span*(N/(N-1))
  const f = td.fine, c = td.coarse;
  return {
    fineMap: { value: td.fineTex }, coarseMap: { value: td.coarseTex },
    fineRect: { value: new THREE.Vector4(f.cx, f.cz, f.span * f.N / (f.N - 1), 0) },
    coarseRect: { value: new THREE.Vector4(c.cx, c.cz, c.span * c.N / (c.N - 1), 0) },
  };
}

// ---------- mesh ----------
export function buildTerrainMesh(td, N = 1200) {
  const pos = new Float32Array(N * N * 3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = (i / (N - 1)) * 2 - 1, v = (j / (N - 1)) * 2 - 1;
    const x = GRID.cx + warp(u), z = GRID.cz + warp(v);
    const k = (j * N + i) * 3; pos[k] = x; pos[k + 1] = td.meshHeight(x, z); pos[k + 2] = z;
  }
  const idx = new Uint32Array((N - 1) * (N - 1) * 6); let p = 0;
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
    // choose diagonal along the smaller height difference (reduces artefacts on ridges)
    if (Math.abs(pos[a * 3 + 1] - pos[d * 3 + 1]) < Math.abs(pos[b * 3 + 1] - pos[c * 3 + 1])) {
      idx[p++] = a; idx[p++] = c; idx[p++] = d; idx[p++] = a; idx[p++] = d; idx[p++] = b;
    } else { idx[p++] = a; idx[p++] = c; idx[p++] = b; idx[p++] = b; idx[p++] = c; idx[p++] = d; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

// Procedural surface shading injected into MeshStandardMaterial
export const TERRAIN_SURFACE_GLSL = /* glsl */ `
uniform vec3 templePos; uniform float lakeY;
// returns albedo, roughness, bump height; also outputs material class weights
void terrainSurface(vec3 wp, vec3 gn, float ao, out vec3 alb, out float rough, out float bump, out float snowW){
  float slope = 1.0 - gn.y;
  float h = wp.y;
  float fw = length(fwidth(wp));
  // --- limestone rock with strata ---
  float warpN = fbm2(wp.xz*0.018, 3);
  float strata = sin((h + warpN*14.0 + fbm2(wp.xz*0.004,2)*40.0)*0.55) * (0.25 + 0.4*fbm2(wp.xz*0.008+2.,2));
  float strata2 = fbm2(vec2(h*0.9 + warpN*6.0, (wp.x+wp.z)*0.02), 3);
  vec3 rockA = vec3(0.62,0.58,0.52), rockB = vec3(0.47,0.43,0.38), rockC = vec3(0.70,0.66,0.60);
  float rn = fbm3(wp*0.09, 4);
  vec3 rock = mix(rockB, rockA, smoothstep(0.25,0.75,rn));
  rock = mix(rock, rockC, smoothstep(0.55,0.9, strata*0.5+0.5)*0.5);
  rock *= 0.85 + 0.3*strata2;
  // dark vertical water streaks on steep faces
  float streak = fbm2(vec2(wp.x*0.35+wp.z*0.35, h*0.012), 3);
  rock *= mix(1.0, 0.75 + 0.25*smoothstep(0.3,0.75,streak), smoothstep(0.45,0.9,slope)*smoothstep(0.3,0.6,fbm2(wp.xz*0.01,2)));
  // lichen patches (ochre / sage)
  float lich = smoothstep(0.62, 0.72, fbm3(wp*0.35+7.0, 3)) * smoothstep(1.5, 0.3, fw);
  rock = mix(rock, mix(vec3(0.55,0.42,0.18), vec3(0.42,0.46,0.32), fbm2(wp.xz*0.5,2)), lich*0.55);
  float rockBump = rn*1.4 + strata*0.25 + strata2*0.6 + fbm3(wp*0.9,3)*0.35*smoothstep(1.0,0.2,fw);
  // jointed limestone on steep faces: fracture network + blocky facets
  float steep = smoothstep(0.35, 0.7, slope);
  if (steep > 0.0) {
    vec2 tdir = normalize(vec2(gn.z, -gn.x) + 1e-4);
    vec2 cp = vec2(dot(wp.xz, tdir), h + fbm2(wp.xz*0.05, 2)*6.0);
    vec2 cid; vec2 vf = voronoi2(cp*vec2(0.16, 0.3), cid);
    float crack = smoothstep(0.07 + fw*0.05, 0.0, vf.y - vf.x);
    vec2 cid2; vec2 vf2 = voronoi2(cp*vec2(0.55, 0.9) + 7.0, cid2);
    float crack2 = smoothstep(0.05 + fw*0.1, 0.0, vf2.y - vf2.x) * smoothstep(1.0, 0.2, fw);
    float blockTone = 0.82 + 0.3*hash12(cid);
    rock = mix(rock, rock*blockTone*vec3(1.0, 0.97, 0.93), steep*0.8);
    rock *= 1.0 - steep*(crack*0.45 + crack2*0.2);
    rockBump += steep*(-crack*0.25 - crack2*0.08 + vf.x*0.35) * smoothstep(0.6, 0.1, fw);
  }

  // --- alpine meadow: dry golden grass with green in hollows ---
  float gN = fbm2(wp.xz*0.06, 4);
  vec3 grassDry = vec3(0.46,0.38,0.17), grassGreen = vec3(0.20,0.28,0.09);
  vec3 grass = mix(grassDry, grassGreen, smoothstep(0.35,0.7, gN + (1.0-ao)*0.6));
  grass *= 0.8 + 0.35*mix(vnoise2(wp.xz*2.3), 0.5, smoothstep(0.15, 0.6, fw));
  float grassBump = vnoise2(wp.xz*1.5)*0.12*smoothstep(0.5, 0.1, fw) + gN*0.5;
  // close range (seen on foot): blade streaks, bare soil between tussocks, pebbles
  float nearF = smoothstep(0.10, 0.025, fw);
  if (nearF > 0.0) {
    vec2 pc; vec2 pv = voronoi2(wp.xz*2.4, pc);
    float peb = smoothstep(0.22, 0.12, pv.x + 0.08*vnoise2(wp.xz*20.0)) * step(0.9, hash12(pc));
    vec3 soil = vec3(0.30,0.23,0.14) * (0.75 + 0.5*vnoise2(wp.xz*11.0));
    // blade streaks only where the pixel footprint can resolve them (no moire)
    float bw = smoothstep(0.03, 0.008, fw);
    float blades = mix(0.45, vnoise2(wp.xz*vec2(23.0, 6.0) + vnoise2(wp.xz*3.0)*3.0) * vnoise2(wp.xz*vec2(6.0, 21.0)) * 1.6, bw);
    float gaps = smoothstep(0.42, 0.18, vnoise2(wp.xz*4.2) + 0.35*mix(0.5, vnoise2(wp.xz*13.0), bw));
    vec3 g2 = grass * (0.72 + 0.6*blades) * mix(vec3(1.0), vec3(0.85,1.05,0.8), vnoise2(wp.xz*0.7));
    g2 = mix(g2, soil, gaps*0.55);
    g2 = mix(g2, vec3(0.50,0.48,0.44)*(0.7 + 0.4*hash12(pc + 5.0)), peb*0.85);
    grass = mix(grass, g2, nearF);
    grassBump += nearF*(blades*0.03*bw - gaps*0.025 + peb*0.04*(1.0 - pv.x*4.0));
  }
  // wildflowers near the lake: speckles from afar, round blossoms up close
  vec2 fcell = floor(wp.xz*3.0); float fh = hash12(fcell);
  vec2 fo = fract(wp.xz*3.0) - 0.5 - (vec2(hash12(fcell+1.), hash12(fcell+2.)) - 0.5)*0.5;
  float blossom = mix(0.6, smoothstep(0.17, 0.11, length(fo)), smoothstep(0.06, 0.02, fw));
  float fl = step(0.93, fh) * smoothstep(60.0, 10.0, abs(h-lakeY-12.0)) * smoothstep(0.25, 0.08, fw) * blossom;
  vec3 flc = mix(vec3(0.85,0.8,0.62), mix(vec3(0.62,0.26,0.52), vec3(0.85,0.62,0.18), step(0.6, hash12(fcell+4.))), step(0.45, hash12(fcell+3.)));
  grass = mix(grass, flc, fl);

  // --- scree / gravel ---
  vec3 scree = mix(vec3(0.5,0.47,0.42), vec3(0.66,0.62,0.56), vnoise2(wp.xz*4.0)) * (0.8+0.3*mix(vnoise2(wp.xz*17.0), 0.5, smoothstep(0.03,0.15,fw)));

  float grassW = smoothstep(0.42, 0.24, slope + (fbm2(wp.xz*0.03,3)-0.5)*0.35);
  float screeW = smoothstep(0.25, 0.4, slope) * smoothstep(0.75, 0.5, slope) * smoothstep(0.45,0.6,fbm2(wp.xz*0.02+4.,3));
  alb = mix(rock, scree, screeW); bump = mix(rockBump, vnoise2(wp.xz*2.)*0.2*smoothstep(0.4,0.1,fw), screeW);
  alb = mix(alb, grass, grassW); bump = mix(bump, grassBump, grassW);
  rough = mix(0.82, 0.95, grassW);

  // wet shore line around the lake
  float shore = smoothstep(lakeY+2.0, lakeY+0.2, h) * smoothstep(lakeY-3.0, lakeY-0.5, h);
  alb *= 1.0 - 0.45*shore; rough = mix(rough, 0.35, shore);
  float under = smoothstep(lakeY+0.1, lakeY-0.4, h);
  alb = mix(alb, vec3(0.42,0.40,0.33)*(0.7+0.5*vnoise2(wp.xz*0.8)), under);

  // --- sacred precinct paving around the temple (large worn slabs, overgrown at the edges) ---
  vec2 tp = wp.xz - templePos.xz;
  float precD = length(tp*vec2(0.72,1.0)) + fbm2(wp.xz*0.05,3)*14.0;
  float prec = smoothstep(58.0, 44.0, precD);
  // processional way east towards the brazier and the cliff edge
  prec = max(prec, smoothstep(9.0, 6.0, abs(tp.y + 2.0*sin(tp.x*0.05))) * smoothstep(110.0, 60.0, tp.x) * step(0.0, tp.x));
  if (prec > 0.0 && abs(h - templePos.y) < 4.0) {
    vec2 q = tp * vec2(0.42, 0.62); float rowi = floor(q.y);
    q.x += hash12(vec2(rowi, 3.0))*1.7; vec2 cell = floor(q); vec2 f = fract(q);
    float edge = min(min(f.x,1.-f.x)*2.4, min(f.y,1.-f.y)*1.6);
    float aaw = fwidth(q.x)*2.0 + 0.02;
    float joint = smoothstep(0.02, 0.02 + aaw, edge);
    float hc = hash12(cell);
    vec3 slab = mix(vec3(0.66,0.62,0.55), vec3(0.80,0.77,0.70), hc) * (0.85 + 0.25*fbm2(wp.xz*0.9+hc*10.,3));
    slab = mix(slab, slab*vec3(0.95,0.85,0.7), smoothstep(0.5,0.8,fbm2(wp.xz*0.3,3))*0.5);
    float broken = step(0.86, hash12(cell+17.0));
    vec3 jointCol = mix(vec3(0.22,0.25,0.12), vec3(0.3,0.27,0.18), vnoise2(wp.xz*2.));
    vec3 pav = mix(jointCol, slab, joint);
    pav = mix(pav, alb, broken*0.85);
    float over = smoothstep(0.0, 1.0, (1.0-prec)*2.5 + (fbm2(wp.xz*0.15,3)-0.5)*1.2);
    float w = prec * (1.0 - over);
    alb = mix(alb, pav, w); rough = mix(rough, mix(0.95, 0.6, joint), w);
    bump = mix(bump, (joint*0.04 + hc*0.02 - broken*0.03)*smoothstep(0.3, 0.05, fw), w);
  }
  // --- snow in high, sheltered, north-facing gullies ---
  float north = clamp(-gn.z*0.8 + 0.4, 0.0, 1.0);
  snowW = smoothstep(1560.0, 1640.0, h + fbm2(wp.xz*0.02,3)*90.0) * smoothstep(0.75, 0.35, slope) * north * smoothstep(0.85,0.55, ao + 0.15);
  alb = mix(alb, vec3(0.93,0.94,0.97), snowW); rough = mix(rough, 0.6, snowW); bump = mix(bump, vnoise2(wp.xz*2.)*0.15, snowW);
}
`;

export function createTerrainMaterial(td, envMap) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, envMap, envMapIntensity: 1.0 });
  const mu = mapUniforms(td);
  // optional late-snow mask (walk mode, see snowfields.js); empty by default
  const snow = { snowMask: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) }, snowRect: { value: new THREE.Vector4(0, 0, 1, 0) } };
  snow.snowMask.value.needsUpdate = true;
  mat.userData.snow = snow;
  // optional opening for a cave mouth (walk mode, see underworld.js): a box along -x, its floor sloping down
  const cave = { caveA: { value: new THREE.Vector4(0, 0, 0, 0) }, caveB: { value: new THREE.Vector4(0, 0, 0, 0) }, caveC: { value: new THREE.Vector4(0, 0, 0, 0) } };
  mat.userData.cave = cave;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, mu, snow, cave, {
      templePos: { value: new THREE.Vector3(TEMPLE.x, TEMPLE.y, TEMPLE.z) }, lakeY: { value: LAKE.y },
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix*vec4(transformed,1.)).xyz; vWN = normalize(mat3(modelMatrix)*objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;\nuniform sampler2D snowMask; uniform vec4 snowRect; uniform vec4 caveA; uniform vec4 caveB; uniform vec4 caveC;\n' + NOISE + MAPS_GLSL + TERRAIN_SURFACE_GLSL + '\nfloat gTerrSh; float gAO;')
      .replace('#include <map_fragment>', `
        // (caveC: the paved dromos in front of the door, x up to caveC.x, half-width caveC.y)
        if (caveB.w > 0.5 && vWP.x > caveA.x && vWP.x < max(caveA.y, caveC.x) && abs(vWP.z - caveA.z) < (vWP.x < caveA.y ? caveA.w : caveC.y)
            && vWP.y < caveB.x - max(0.0, caveA.y - 2.0 - vWP.x)*caveB.y + caveB.z) discard;
        vec4 tsm = terrainSample(vWP.xz);
        gAO = clamp(tsm.z, 0.0, 1.0);
        gTerrSh = smoothstep(tsm.y - 1.0, tsm.y + 4.0, vWP.y + 0.5);
        vec3 gn = normalize(vWN);
        vec3 alb; float rgh, bmp, snowW;
        terrainSurface(vWP, gn, gAO, alb, rgh, bmp, snowW);
        // late-lying snow patches: ragged lobes and a sun-cupped fringe of islands, dirty edges, melt runnels
        { float sm = snowRect.w > 0.5 ? texture2D(snowMask, (vWP.xz - snowRect.xy)/snowRect.z + 0.5).r*1.5 : 0.0;
          if (sm > 0.02) {
            float m = sm + (fbm2(vWP.xz*0.06, 3) - 0.5)*0.55 + (fbm2(vWP.xz*0.45, 3) - 0.5)*0.22;
            float sw = smoothstep(0.42, 0.47, m), core = smoothstep(0.45, 0.75, m);
            float streak = smoothstep(0.55, 0.8, vnoise2(vec2(vWP.x*0.9 + vWP.z*0.2, vWP.y*0.25)));
            vec3 sc = mix(vec3(0.6, 0.58, 0.54), vec3(0.98, 0.99, 1.0), 0.3 + 0.7*core) * (1.0 - 0.12*streak*(1.0 - core));
            alb = mix(alb, sc, sw); rgh = mix(rgh, 0.55, sw); bmp = mix(bmp, vnoise2(vWP.xz*1.5)*0.08, sw);
          } }
        bmp *= smoothstep(700.0, 40.0, length(vWP - cameraPosition));
        diffuseColor.rgb = alb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rgh;')
      .replace('#include <normal_fragment_maps>', `
        // bump mapping from procedural height via screen-space derivatives
        { vec3 dpdx = dFdx(vWP), dpdy = dFdy(vWP); float dbx = dFdx(bmp), dby = dFdy(bmp);
          vec3 vn = normal; vec3 r1 = cross(dpdy, vn), r2 = cross(vn, dpdx); float det = dot(dpdx, r1);
          vec3 grad = sign(det)*(dbx*r1 + dby*r2);
          // world-space derivatives -> transform into view space (normal is view space here)
          vec3 vdx = (viewMatrix*vec4(dpdx,0.)).xyz, vdy = (viewMatrix*vec4(dpdy,0.)).xyz;
          vec3 R1 = cross(vdy, vn), R2 = cross(vn, vdx); float D = dot(vdx, R1);
          vec3 G = sign(D)*(dbx*R1 + dby*R2);
          normal = normalize(abs(D)*vn - G*0.9); }`)
      .replace('directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow', 'directLight.color *= gTerrSh; directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        float aoF = mix(0.25, 1.0, gAO);
        reflectedLight.indirectDiffuse *= aoF; reflectedLight.indirectSpecular *= aoF;`);
  };
  return mat;
}
