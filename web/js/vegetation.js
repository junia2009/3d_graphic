// Vegetation & rocks: Mediterranean cypresses, black pines, wind-blown grass tufts, weathered boulders.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, snoise, fbm, smoothstep } from './noise.js';
import { NOISE } from './glsl.js';
import { MAPS_GLSL, mapUniforms } from './terrain.js';
import { TEMPLE, LAKE, PLATEAU, BRAZIER, OUTLET_X, CLOUD } from './world.js';

const timeU = { value: 0 };

function slopeAt(td, x, z) {
  const e = 1.5; const hx = (td.height(x + e, z) - td.height(x - e, z)) / (2 * e), hz = (td.height(x, z + e) - td.height(x, z - e)) / (2 * e);
  return 1 - 1 / Math.hypot(hx, 1, hz);
}
// keep the flight corridor and the monuments clear
function blocked(x, z, pad = 0) {
  if (Math.abs(x - TEMPLE.x) < 36 + pad && Math.abs(z - TEMPLE.z) < 19 + pad) return true;
  if (Math.hypot(x - BRAZIER.x, z - BRAZIER.z) < 9 + pad) return true;
  if (x > 15 && x < 200 && Math.abs(z) < 12 + pad) return true;       // processional way + headwall climb line
  if (Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.06) return true;
  if (x > OUTLET_X - 20 && x < OUTLET_X + 120 && Math.abs(z - LAKE.z) < 30 + pad) return true; // waterfall slot
  return false;
}

function patchVeg(mat, td, kind) {
  const mu = mapUniforms(td);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, mu, { time: timeU });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float time; varying vec3 vWP; varying vec3 vLP; attribute float shade; varying float vShade;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLP = position; vShade = shade;
        #ifdef USE_INSTANCING
          vec3 ip = instanceMatrix[3].xyz; float ph = dot(ip, vec3(0.13, 0.0, 0.29));
        #else
          float ph = 0.0;
        #endif
        float hgt = max(position.y, 0.0);
        ${kind === 'grass'
          ? `float bend = hgt*hgt*2.2; vec2 gust = vec2(sin(time*1.9 + ph*3.0 + position.x*2.0), cos(time*1.4 + ph*2.1))*0.5 + vec2(0.6, 0.25)*(0.6+0.4*sin(time*0.7+ph));
             transformed.xz += gust*bend*0.35; transformed.y -= bend*0.08;`
          : `float bend = hgt*hgt*0.0016; transformed.x += sin(time*1.1 + ph)*bend*(1.0 + 0.3*sin(time*2.3+ph*1.7)); transformed.z += cos(time*0.9 + ph*1.3)*bend*0.6;`}`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 wpp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpp = instanceMatrix * wpp;
        #endif
        vWP = (modelMatrix * wpp).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vLP; varying float vShade;\n' + NOISE + MAPS_GLSL + '\nfloat gTerrSh;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        gTerrSh = terrainShadow(vWP);
        ${kind === 'rock' ? `
          float rn = fbm3(vWP*0.8, 4);
          vec3 rc = mix(vec3(0.50,0.47,0.42), vec3(0.70,0.66,0.60), rn);
          rc *= 0.85 + 0.3*fbm3(vWP*4.0, 3);
          float li = smoothstep(0.6, 0.7, fbm3(vWP*1.7+3., 3));
          rc = mix(rc, vec3(0.6,0.45,0.2), li*0.5*smoothstep(-0.2, 0.6, vLP.y));
          float moss = smoothstep(0.55, 0.75, fbm3(vWP*0.9-2., 3)) * smoothstep(0.3, -0.3, vLP.y);
          rc = mix(rc, vec3(0.2,0.26,0.1), moss*0.6);
          diffuseColor.rgb = rc * vShade;`
        : kind === 'grass' ? `
          float tip = smoothstep(0.0, 0.7, vLP.y);
          vec3 gc = mix(vec3(0.16,0.2,0.06), mix(vec3(0.55,0.47,0.22), vec3(0.32,0.4,0.12), vShade), tip);
          diffuseColor.rgb = gc;`
        : `
          float nn = fbm3(vWP*2.5, 3); float fine = vnoise3(vWP*9.0);
          float clump = smoothstep(0.3, 0.7, fbm3(vWP*1.6, 3));
          vec3 fc = mix(vec3(0.018,0.035,0.016), vec3(0.06,0.09,0.035), nn) * (0.45 + 0.9*fine*clump + 0.25*clump);
          ${kind === 'pine' ? 'fc = mix(fc, vec3(0.08,0.1,0.05), 0.3);' : ''}
          // trunk
          fc = mix(fc, vec3(0.16,0.11,0.08)*(0.8+0.4*fine), step(vShade, -0.5));
          diffuseColor.rgb = fc * (vShade < -0.5 ? 1.0 : (0.35 + 0.65*vShade));`}`)
      .replace('directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow', 'directLight.color *= gTerrSh; directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow');
    if (kind === 'cypress' || kind === 'pine' || kind === 'rock') {
      const f = kind === 'rock' ? '2.2' : '3.2', a = kind === 'rock' ? '0.25' : '0.9';
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float dist = length(cameraPosition - vWP); float k = ${a} * smoothstep(80.0, 5.0, dist);
          if (k > 0.001) { vec3 q = vWP*${f}; float e = 0.12; float n0 = fbm3(q, 3);
            vec3 g = vec3(fbm3(q+vec3(e,0,0),3)-n0, fbm3(q+vec3(0,e,0),3)-n0, fbm3(q+vec3(0,0,e),3)-n0)/e;
            vec3 gv = (viewMatrix*vec4(g,0.)).xyz; normal = normalize(normal - gv*k); } }`);
    }
    if (kind !== 'rock') {
      // foliage translucency: back-lit glow when looking towards the sun
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { vec3 Vw = normalize(cameraPosition - vWP); float bl = pow(max(dot(-Vw, normalize(vec3(${'-0.93, 0.205, 0.29'}))), 0.0), 6.0);
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0,0.8,0.45) * bl * 6.0 * gTerrSh * ${kind === 'grass' ? '1.0' : '0.35'}; }`);
    }
  };
}

function shadeAttr(g, fn) {
  const p = g.attributes.position, a = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) a[i] = fn(p.getX(i), p.getY(i), p.getZ(i));
  g.setAttribute('shade', new THREE.BufferAttribute(a, 1)); return g;
}
function strip(g) { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'shade'].includes(k)) g.deleteAttribute(k); return g.index ? g : g; }

// ---- geometry builders ----
function cypressGeo(seed) {
  const r = mulberry32(seed); const H = 14 + r() * 5, R = 1.05 + r() * 0.35;
  const prof = [];
  for (let i = 0; i <= 64; i++) { const t = i / 64; const rr = R * Math.pow(Math.sin(Math.min(1, t * 1.25 + 0.08) * Math.PI * 0.5), 0.6) * Math.pow(1 - t, 0.85); prof.push(new THREE.Vector2(Math.max(rr, 0.02), 1.2 + t * (H - 1.2))); }
  const g = new THREE.LatheGeometry(prof, 40);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const a = Math.atan2(z, x);
    const lump = 1 + 0.26 * snoise(Math.cos(a) * 2 + seed, y * 0.55) + 0.16 * snoise(Math.cos(a) * 5 + y, Math.sin(a) * 5 + seed) + 0.12 * snoise(Math.cos(a) * 11 + y * 1.3, Math.sin(a) * 11 + seed) + 0.07 * snoise(a * 17, y * 4.5);
    p.setXYZ(i, x * lump, y + 0.15 * snoise(a * 3, y), z * lump);
  }
  g.computeVertexNormals();
  shadeAttr(g, (x, y, z) => { const rr = Math.hypot(x, z); return Math.min(1, 0.4 + rr * 0.6); });
  const trunk = new THREE.CylinderGeometry(0.12, 0.2, 1.6, 8); trunk.translate(0, 0.8, 0); shadeAttr(trunk, () => -1);
  return mergeGeometries([strip(g), strip(trunk)]);
}
function pineGeo(seed) {
  const r = mulberry32(seed); const parts = []; const H = 9 + r() * 6;
  const trunkPts = []; let tx = 0, tz = 0;
  for (let i = 0; i <= 8; i++) { trunkPts.push(new THREE.Vector3(tx, i / 8 * H, tz)); tx += (r() - 0.5) * 0.35; tz += (r() - 0.5) * 0.35; }
  const tr = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trunkPts), 16, 0.22, 7); shadeAttr(tr, () => -1); parts.push(strip(tr));
  const n = 4 + Math.floor(r() * 3);
  for (let k = 0; k < n; k++) {
    const t = 0.45 + 0.55 * k / (n - 1); const y = t * H; const rad = (1 - t * 0.55) * (2.2 + r() * 1.2);
    const c = new THREE.SphereGeometry(1, 14, 8); const p = c.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), yy = p.getY(i), z = p.getZ(i); const l = 1 + 0.3 * snoise(x * 2 + k * 7 + seed, z * 2 + yy); p.setXYZ(i, x * rad * l, yy * rad * 0.42 * l, z * rad * l); }
    c.computeVertexNormals();
    const ox = (r() - 0.5) * 1.2, oz = (r() - 0.5) * 1.2;
    c.translate(ox + trunkPts[Math.round(t * 8)].x, y, oz + trunkPts[Math.round(t * 8)].z);
    shadeAttr(c, (x, yy) => 0.35 + 0.65 * smoothstep(y - rad * 0.4, y + rad * 0.4, yy));
    parts.push(strip(c));
  }
  return mergeGeometries(parts);
}
function grassTuftGeo(seed) {
  const r = mulberry32(seed); const parts = [];
  for (let b = 0; b < 11; b++) {
    const a = r() * Math.PI * 2, lean = 0.1 + r() * 0.3, h = 0.18 + r() * 0.32, w = 0.03 + r() * 0.025;
    const g = new THREE.PlaneGeometry(w, h, 1, 3); g.translate(0, h / 2, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); const t = y / h; p.setX(i, p.getX(i) * (1 - t * 0.9)); p.setZ(i, lean * t * t * h); }
    g.rotateY(a); g.translate((r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3); g.computeVertexNormals();
    // normals pointing up-ish for soft grass lighting
    const nr = g.attributes.normal; for (let i = 0; i < nr.count; i++) { nr.setXYZ(i, nr.getX(i) * 0.4, 0.9, nr.getZ(i) * 0.4); }
    shadeAttr(g, () => r());
    parts.push(strip(g));
  }
  return mergeGeometries(parts);
}
function boulderGeo(seed) {
  const g = new THREE.IcosahedronGeometry(1, 4); const p = g.attributes.position; const r = mulberry32(seed);
  const sx = 0.8 + r() * 0.6, sy = 0.5 + r() * 0.4, sz = 0.8 + r() * 0.5;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const d = 1 + 0.35 * fbm(x * 1.3 + seed, z * 1.3 + y * 0.7, 4) + 0.12 * snoise(y * 4 + seed, x * 4 + z * 3);
    // fractured planar facets
    const f = Math.max(0, Math.abs(snoise(x * 0.8 + 3 * seed, y * 0.8 + z)) - 0.3) * 0.4;
    x *= sx * (d - f); y *= sy * (d - f); z *= sz * (d - f);
    if (y < -0.25) y = -0.25 + (y + 0.25) * 0.2;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  shadeAttr(g, (x, y, z) => 0.75 + 0.25 * smoothstep(-0.3, 0.5, y));
  return strip(g);
}

function scatter(td, rnd, count, tries, accept) {
  const out = [];
  for (let i = 0; i < tries && out.length < count; i++) { const c = accept(rnd); if (c) out.push(c); }
  return out;
}
function makeInstanced(geos, mat, items, castShadow) {
  const meshes = [];
  geos.forEach((g, gi) => {
    const mine = items.filter((_, i) => i % geos.length === gi);
    if (!mine.length) return;
    const im = new THREE.InstancedMesh(g, mat, mine.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    mine.forEach((it, i) => {
      e.set(it.tilt?.[0] || 0, it.rot || 0, it.tilt?.[1] || 0); q.setFromEuler(e);
      m.compose(new THREE.Vector3(it.x, it.y, it.z), q, new THREE.Vector3(it.s * (it.sx || 1), it.s * (it.sy || 1), it.s * (it.sz || 1)));
      im.setMatrixAt(i, m);
    });
    im.castShadow = castShadow; im.receiveShadow = true; im.frustumCulled = false;
    meshes.push(im);
  });
  return meshes;
}

export async function setup(ctx) {
  const { td, scene, envMap } = ctx;
  const rnd = mulberry32(4242);
  const mk = (kind, extra = {}) => { const m = new THREE.MeshStandardMaterial({ roughness: kind === 'rock' ? 0.85 : 0.75, metalness: 0, envMap, envMapIntensity: kind === 'rock' ? 1 : 0.6, side: kind === 'grass' ? THREE.DoubleSide : THREE.FrontSide, ...extra }); patchVeg(m, td, kind); return m; };

  // --- cypresses: sacred grove around the precinct & lake shore ---
  const cyp = scatter(td, rnd, 110, 20000, (r) => {
    const near = r() < 0.6;
    const a = r() * Math.PI * 2, rr = near ? 50 + r() * 45 : 0;
    let x, z;
    if (near) { x = TEMPLE.x + Math.cos(a) * rr * 1.2; z = TEMPLE.z + Math.sin(a) * rr * 0.9; }
    else { const b = r() * Math.PI * 2, d = 1.12 + r() * 0.5; x = LAKE.x + Math.cos(b) * LAKE.rx * d; z = LAKE.z + Math.sin(b) * LAKE.rz * d; }
    if (blocked(x, z, 4)) return null;
    const y = td.height(x, z); if (slopeAt(td, x, z) > 0.12) return null;
    if (y < LAKE.y + 0.8) return null;
    return { x, y: y - 0.3, z, s: 0.75 + r() * 0.5, rot: r() * 6.28, tilt: [(r() - 0.5) * 0.05, (r() - 0.5) * 0.05] };
  });
  // cluster some in tight groups (grove)
  const cypGeo = [cypressGeo(11), cypressGeo(23), cypressGeo(37), cypressGeo(51)];
  makeInstanced(cypGeo, mk('cypress'), cyp, true).forEach(m => scene.add(m));

  // --- black pines on the upper slopes just above the cloud sea ---
  const pines = scatter(td, rnd, 2600, 90000, (r) => {
    const a = r() * Math.PI * 2, rr = 140 + Math.pow(r(), 0.7) * 700;
    const x = 120 + Math.cos(a) * rr, z = Math.sin(a) * rr;
    if (blocked(x, z, 6)) return null;
    const y = td.height(x, z); if (y < CLOUD.top - 120 || y > 1470) return null;
    const sl = slopeAt(td, x, z); if (sl > 0.3) return null;
    // clustered stands
    if (fbm(x * 0.012, z * 0.012, 3) < -0.05) return null;
    return { x, y: y - 0.4, z, s: 0.7 + r() * 0.6, rot: r() * 6.28, tilt: [(r() - 0.5) * 0.12, (r() - 0.5) * 0.12] };
  });
  const pineGeos = [pineGeo(5), pineGeo(17), pineGeo(29)];
  makeInstanced(pineGeos, mk('pine'), pines, true).forEach(m => scene.add(m));

  // --- boulders & scree blocks ---
  const rocks = scatter(td, rnd, 700, 60000, (r) => {
    const a = r() * Math.PI * 2, rr = 30 + Math.pow(r(), 0.8) * 520;
    const x = 120 + Math.cos(a) * rr, z = Math.sin(a) * rr;
    if (blocked(x, z, 2)) return null;
    const y = td.height(x, z); if (y < CLOUD.top - 60) return null;
    const sl = slopeAt(td, x, z); if (sl > 0.45) return null;
    const big = r() < 0.12;
    return { x, y: y - 0.2, z, s: big ? 2.5 + r() * 3 : 0.4 + r() * 1.4, rot: r() * 6.28, tilt: [(r() - 0.5) * 0.4, (r() - 0.5) * 0.4] };
  });
  const rockGeos = [boulderGeo(1), boulderGeo(2), boulderGeo(3), boulderGeo(4), boulderGeo(5)];
  makeInstanced(rockGeos, mk('rock'), rocks, true).forEach(m => scene.add(m));

  // --- grass tufts where the camera skims: lake shores, headwall top, precinct edges ---
  const grass = scatter(td, rnd, Math.round(52000 * (ctx.grassScale ?? 1)), 700000, (r) => {
    let x, z;
    const pick = r();
    if (pick < 0.45) { const b = r() * Math.PI * 2, d = 1.0 + Math.pow(r(), 1.5) * 0.7; x = LAKE.x + Math.cos(b) * LAKE.rx * d; z = LAKE.z + Math.sin(b) * LAKE.rz * d; }
    else if (pick < 0.8) { x = 20 + r() * 90; z = (r() - 0.5) * 120; }
    else { const b = r() * Math.PI * 2, rr = 40 + r() * 60; x = TEMPLE.x + Math.cos(b) * rr * 1.3; z = Math.sin(b) * rr; }
    if (Math.abs(x - TEMPLE.x) < 33 && Math.abs(z) < 16) return null;
    if (Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.0) return null;
    const y = td.height(x, z); if (y < LAKE.y + 0.25) return null;
    if (slopeAt(td, x, z) > 0.3) return null;
    // avoid paved slabs: thinner on the processional way
    if (x > 20 && x < 100 && Math.abs(z) < 7 && r() < 0.85) return null;
    return { x, y: y - 0.02, z, s: 0.8 + r() * 0.7, rot: r() * 6.28 };
  });
  const grassGeos = [grassTuftGeo(3), grassTuftGeo(9), grassTuftGeo(15)];
  makeInstanced(grassGeos, mk('grass'), grass, false).forEach(m => scene.add(m));

  ctx.vegetation = { cyp, pines, rocks };

  // --- walk mode: a dense lattice of tufts that travels with the viewer (stable hashed positions) ---
  if (ctx.nearGrass) {
    const { radius, spacing } = ctx.nearGrass;
    const cap = Math.ceil(Math.PI * (radius / spacing) ** 2 * 1.08 / grassGeos.length) + 16;
    const gmat = mk('grass');
    const meshes = grassGeos.map((g) => { const m = new THREE.InstancedMesh(g, gmat, cap); m.count = 0; m.frustumCulled = false; m.receiveShadow = true; scene.add(m); return m; });
    const hash = (i, j, k) => { let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
    let cx = 1e9, cz = 1e9;
    const free = (x, z, y) => {
      if (Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.0 || y < LAKE.y + 0.25) return false;
      const tx = x - TEMPLE.x, tz = z - TEMPLE.z;
      if (Math.abs(tx) < 33 && Math.abs(tz) < 16) return false;                              // temple platform
      if (Math.hypot(tx * 0.72, tz) < 47 && Math.abs(y - TEMPLE.y) < 4) return false;       // precinct paving
      if (tx > 0 && tx < 82 && Math.abs(tz + 2 * Math.sin(tx * 0.05)) < 5.8 - Math.max(0, tx - 60) * 0.12) return false;  // processional way
      if (Math.hypot(x - 58, z) < 4.5) return false;                                        // brazier pedestal
      return slopeAt(td, x, z) < 0.42;
    };
    ctx.nearGrass.update = (px, pz, show = true) => {
      meshes.forEach((m) => (m.visible = show)); if (!show) return;
      if (Math.hypot(px - cx, pz - cz) < radius * 0.12) return;
      cx = px; cz = pz;
      const n = meshes.map(() => 0), R = radius, i0 = Math.floor((px - R) / spacing), i1 = Math.ceil((px + R) / spacing);
      const j0 = Math.floor((pz - R) / spacing), j1 = Math.ceil((pz + R) / spacing);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const x = (i + hash(i, j, 1)) * spacing, z = (j + hash(i, j, 2)) * spacing;
        const d = Math.hypot(x - px, z - pz); if (d > R) continue;
        if (hash(i, j, 3) < 0.12) continue;                      // natural gaps
        const y = td.height(x, z); if (!free(x, z, y)) continue;
        const k = Math.floor(hash(i, j, 4) * meshes.length); if (n[k] >= cap) continue;
        const s = (1.25 + 0.95 * hash(i, j, 5)) * smoothstep(R, R * 0.72, d);
        e.set((hash(i, j, 6) - 0.5) * 0.25, hash(i, j, 7) * 6.283, (hash(i, j, 8) - 0.5) * 0.25); q.setFromEuler(e);
        m4.compose(pos.set(x, y - 0.03, z), q, sc.set(s, s * (0.7 + 0.55 * hash(i, j, 9)), s));
        meshes[k].setMatrixAt(n[k]++, m4);
      }
      meshes.forEach((m, k) => { m.count = n[k]; m.instanceMatrix.needsUpdate = true; });
    };
  }
  window.registerExtra({ update(t) { timeU.value = t; } });
}
