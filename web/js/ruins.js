// Ruins & votive offerings on the summit plateau (walk mode):
//  - a ruined Doric tholos (round temple) on the eastern rim, above the lake basin
//  - the broken colonnade and back wall of a stoa along the north edge of the plateau
//  - bronze tripod cauldrons on marble pedestals lining the processional way
// Everything is procedural: fluted shafts with broken tops, jagged wall courses, fallen drums.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, snoise } from './noise.js';
import { NOISE } from './glsl.js';
import { MAPS_GLSL, mapUniforms } from './terrain.js';
import { createMarbleMaterial, tag, clean } from './temple.js';
import { THOLOS, STOA, VOTIVES } from './world.js';

// fluted shaft (20 flutes) from y=0 to H, tapering R0 -> R1; a broken shaft gets a jagged fracture on top
export function flutedShaft(R0, R1, H, seed, broken) {
  const flutes = 20, per = 6, rs = flutes * per, hs = Math.max(6, Math.round(H * 5));
  const pos = [], idx = [];
  const top = (th) => broken ? H - Math.max(0, 0.18 + 0.22 * snoise(Math.cos(th) * 1.3 + seed, Math.sin(th) * 1.3) + 0.08 * snoise(Math.cos(th) * 4 + seed, Math.sin(th) * 4)) : H;
  for (let j = 0; j <= hs; j++) {
    const v = j / hs;
    for (let i = 0; i <= rs; i++) {
      const th = i / rs * Math.PI * 2, y = v * top(th);
      const R = R0 + (R1 - R0) * (y / H);
      const f = ((i % per) / per) * 2 - 1;
      let r = R - 0.06 * Math.sqrt(Math.max(0, 1 - f * f)) * (R / 0.45);
      r -= Math.max(0, snoise(Math.cos(th) * 3 + seed * 3.1, y * 1.6 + Math.sin(th) * 3) - 0.5) * 0.07;
      pos.push(Math.cos(th) * r, y, Math.sin(th) * r);
    }
  }
  for (let j = 0; j < hs; j++) for (let i = 0; i < rs; i++) { const a = j * (rs + 1) + i, b = a + 1, c = a + rs + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  // fracture surface / top bed: a fan over the top ring
  const c0 = pos.length / 3; const ringStart = hs * (rs + 1);
  pos.push(0, broken ? H - 0.15 + 0.1 * snoise(seed, 2.0) : H, 0);
  for (let i = 0; i < rs; i++) idx.push(c0, ringStart + i + 1, ringStart + i);
  const c1 = c0 + 1; pos.push(0, 0, 0);                    // bottom bed
  for (let i = 0; i < rs; i++) idx.push(c1, i, i + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return clean(tag(g, 0));
}
// Doric capital: echinus cushion + square abacus, sitting on a shaft of top radius R1
export function capital(R1, s = 1) {
  const prof = [];
  for (let k = 0; k <= 12; k++) { const t = k / 12; prof.push(new THREE.Vector2(R1 + (R1 * 1.55 - R1) * Math.pow(t, 0.6), t * 0.3 * s)); }
  const ech = new THREE.LatheGeometry(prof, 40);
  const ab = new THREE.BoxGeometry(R1 * 3.4, 0.2 * s, R1 * 3.4); ab.translate(0, 0.3 * s + 0.1 * s, 0);
  return [clean(tag(ech, 0)), clean(tag(ab, 0))];
}
// annular sector block (curved architrave/frieze/cornice/wall course)
export function arcBlock(r0, r1, a0, a1, y0, y1, seg = 12) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= seg; i++) { const a = a0 + (a1 - a0) * i / seg; const v = [Math.cos(a) * r1, -Math.sin(a) * r1]; i ? shape.lineTo(...v) : shape.moveTo(...v); }
  for (let i = seg; i >= 0; i--) { const a = a0 + (a1 - a0) * i / seg; shape.lineTo(Math.cos(a) * r0, -Math.sin(a) * r0); }
  const e = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 });
  // shape lies in XY (y mirrored, so that after rotating it maps to +z); the extrusion becomes the height
  e.rotateX(-Math.PI / 2); e.translate(0, y0, 0);
  return clean(tag(e, 0));
}
// a drum lying on its side, half settled into the ground
export function fallenDrum(R, L, seed) {
  const g = flutedShaft(R, R * 0.97, L, seed, false);
  g.rotateZ(Math.PI / 2); g.translate(L / 2, R * 0.82, 0);
  return g;
}

// opts: color, roughness, patina (0 = none, 1 = full verdigris) — gilding is bronze with gold leaf and no patina
export function bronzeMaterial(td, ctx, opts = {}) {
  const c = opts.color || [0.52, 0.34, 0.17];
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(...c), metalness: 1.0, roughness: opts.roughness ?? 0.42, envMap: ctx.envMap, envMapIntensity: opts.env ?? 1 });
  const mu = mapUniforms(td);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, mu);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix*vec4(transformed,1.)).xyz; vWN = normalize(mat3(modelMatrix)*objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;\n' + NOISE + MAPS_GLSL + '\nfloat gTerrSh; float gPat;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        gTerrSh = terrainShadow(vWP);
        // verdigris: green-blue patina pooling in hollows and on upward faces, worn bright on edges
        gPat = smoothstep(${(0.42 - 0.22 * Math.max(0, (opts.patina ?? 1) - 1)).toFixed(3)}, 0.75, fbm3(vWP*3.1, 4) + 0.25*normalize(vWN).y);
        gPat *= ${Math.min(1, opts.patina ?? 1).toFixed(3)};
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20,0.42,0.36), gPat*0.85);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.85, gPat);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(metalness, 0.1, gPat);')
      .replace('directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow', 'directLight.color *= gTerrSh; directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow');
  };
  m.customProgramCacheKey = () => 'bronze' + (opts.patina ?? 1);
  return m;
}

export async function setup(ctx) {
  const { td, scene } = ctx;
  const marble = [], bronze = [];
  const floors = [], walls = [], cyls = [], rocks = [];
  const rnd = mulberry32(777);
  // ruin stone: paint 7 + a per-piece tone (see MARBLE_GLSL)
  const weather = (g, v = rnd()) => { const a = g.attributes.paint.array; a.fill(7 + Math.min(0.99, v)); return g; };
  const put = (g, x, y, z, ry = 0) => { if (ry) g.rotateY(ry); g.translate(x, y, z); marble.push(weather(g)); return g; };

  // ---------------- tholos ----------------
  {
    const { x: cx, z: cz } = THOLOS;
    // the crepidoma must clear the highest ground under it (the plateau slopes gently): four 25 cm steps
    let gTop = td.height(cx, cz);
    for (let a = 0; a < 24; a++) for (const rr of [3, 6, THOLOS.r]) gTop = Math.max(gTop, td.height(cx + Math.cos(a / 24 * 6.283) * rr, cz + Math.sin(a / 24 * 6.283) * rr));
    const stepH = 0.25, nS = 4, base = gTop - 0.2 - stepH;
    for (let k = 0; k < nS; k++) {
      const r = THOLOS.r - 0.6 * k, top = base + stepH * (k + 1);
      const c = new THREE.CylinderGeometry(r, r + 0.03, k === 0 ? stepH + 3 : stepH, 72, 1);
      c.translate(0, k === 0 ? top - (stepH + 3) / 2 : top - stepH / 2, 0); put(clean(tag(c, 0)), cx, 0, cz);
      floors.push({ x: cx, z: cz, r, top });
    }
    const y0 = base + stepH * nS;
    const N = 12, Rc = 5.9, R0 = 0.44, R1 = 0.35, Hs = 5.6;
    const intact = new Set([1, 2, 3]);
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2 + 0.13, x = cx + Math.cos(a) * Rc, z = cz + Math.sin(a) * Rc;
      if (intact.has(i)) {
        put(flutedShaft(R0, R1, Hs, i * 1.7, false), x, y0, z);
        for (const c of capital(R1)) put(c, x, y0 + Hs, z, -a);
        cyls.push([x, z, R0 + 0.05, y0, y0 + Hs + 0.5]);
      } else {
        const h = i === 7 || i === 9 ? 0.35 : 0.6 + rnd() * 3.4;
        put(flutedShaft(R0, R0 - (R0 - R1) * h / Hs, h, i * 3.3, true), x, y0, z);
        if (h > 0.5) cyls.push([x, z, R0 + 0.05, y0, y0 + h]);
        else rocks.push([x, z, R0 + 0.15, y0 + h]);
      }
    }
    // entablature still standing over the intact columns: architrave, triglyph frieze, cornice
    const a0 = 1 / N * Math.PI * 2 + 0.13 - 0.2, a1 = 3 / N * Math.PI * 2 + 0.13 + 0.2;
    const yE = y0 + Hs + 0.5;
    put(arcBlock(Rc - 0.55, Rc + 0.55, a0, a1, yE, yE + 0.6), cx, 0, cz);
    put(arcBlock(Rc - 0.5, Rc + 0.5, a0 + 0.02, a1 - 0.03, yE + 0.6, yE + 1.15), cx, 0, cz);
    for (let k = 0; k <= 8; k++) { const a = a0 + 0.05 + (a1 - a0 - 0.1) * k / 8; put(arcBlock(Rc + 0.48, Rc + 0.58, a - 0.025, a + 0.025, yE + 0.62, yE + 1.12, 2), cx, 0, cz); }
    put(arcBlock(Rc - 0.6, Rc + 0.8, a0 - 0.02, a1 + 0.01, yE + 1.15, yE + 1.42), cx, 0, cz);
    // the round cella wall, broken down to a jagged course, doorway facing the temple (west)
    const Rw = 3.9, tw = 0.55, segs = 44;
    for (let k = 0; k < segs; k++) {
      const a = k / segs * Math.PI * 2; const da = Math.PI * 2 / segs;
      if (Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) < 0.3) continue;  // door
      const h = 0.9 + 1.7 * Math.max(0, 0.6 + snoise(Math.cos(a) * 1.4 + 9, Math.sin(a) * 1.4)) + 0.25 * snoise(k * 0.9, 3);
      const nCourse = Math.max(1, Math.round(h / 0.45));
      let yc = y0;
      for (let c = 0; c < nCourse; c++) {
        const ch = 0.38 + 0.14 * rnd();
        if (c === nCourse - 1 && rnd() < 0.35) break;                      // a missing block on top
        const off = (c % 2) * da * 0.5 + (rnd() - 0.5) * da * 0.15, out = (rnd() - 0.5) * 0.06 + (c === nCourse - 1 ? (rnd() - 0.3) * 0.1 : 0);
        put(arcBlock(Rw - tw / 2 + out, Rw + tw / 2 + out, a + off + 0.006, a + off + da * (0.92 + 0.08 * rnd()) - 0.006, yc, yc + ch - 0.015, 3), cx, 0, cz);
        yc += ch;
      }
      cyls.push([cx + Math.cos(a + da / 2) * Rw, cz + Math.sin(a + da / 2) * Rw, 0.36, y0, y0 + h]);
    }
    // fallen drums and a toppled capital around the base
    for (const [ang, d, L, rot] of [[3.4, 10.2, 1.1, 0.4], [3.9, 9.6, 0.9, 1.9], [4.4, 11.0, 1.2, 0.9], [5.6, 10.4, 1.0, 2.6], [0.8, 10.6, 0.95, 1.2]]) {
      const x = cx + Math.cos(ang) * d, z = cz + Math.sin(ang) * d, y = td.height(x, z) - 0.12;
      const dg = fallenDrum(R0, L, ang * 5); dg.rotateY(rot); dg.translate(x, y, z); marble.push(weather(dg));
      rocks.push([x, z, L * 0.62, y + R0 * 1.7]);
    }
  }

  // ---------------- stoa ----------------
  {
    const { x0, x1, z: zc, d } = STOA;
    let gmax = -1e9, gmin = 1e9;
    for (let x = x0; x <= x1; x += 2) for (const dz of [-d / 2, 0, d / 2]) { const h = td.height(x, zc + dz); gmax = Math.max(gmax, h); gmin = Math.min(gmin, h); }
    const top = gmax + 0.32;
    const slab = new THREE.BoxGeometry(x1 - x0 + 1.2, top - gmin + 2, d + 1.2, 24, 1, 3); slab.translate((x0 + x1) / 2, (top + gmin - 2) / 2, zc); marble.push(weather(clean(tag(slab, 0)), 0.55));
    floors.push({ box: [x0 - 0.6, x1 + 0.6, zc - d / 2 - 0.6, zc + d / 2 + 0.6], top });
    const st = new THREE.BoxGeometry(x1 - x0 + 1.2, top - 0.3 - gmin + 2, 0.75, 24, 1, 1); st.translate((x0 + x1) / 2, (top - 0.3 + gmin - 2) / 2, zc + d / 2 + 0.6 + 0.375); marble.push(weather(clean(tag(st, 0)), 0.5));
    floors.push({ box: [x0 - 0.6, x1 + 0.6, zc + d / 2 + 0.6, zc + d / 2 + 1.35], top: top - 0.3 });
    const n = 15, R0 = 0.5, R1 = 0.4, Hs = 6.2;
    const zf = zc + d / 2 - 0.6;
    for (let i = 0; i < n; i++) {
      const x = x0 + 0.5 + (x1 - x0 - 1) * i / (n - 1);
      if (i === 5 || i === 6) {
        put(flutedShaft(R0, R1, Hs, 40 + i, false), x, top, zf);
        for (const c of capital(R1)) put(c, x, top + Hs, zf);
        cyls.push([x, zf, R0 + 0.05, top, top + Hs]);
      } else if (rnd() < 0.85) {
        const h = 0.3 + Math.pow(rnd(), 1.6) * 3.6;
        put(flutedShaft(R0, R0 - (R0 - R1) * h / Hs, h, 60 + i * 2.7, true), x, top, zf);
        if (h > 0.6) cyls.push([x, zf, R0 + 0.05, top, top + h]); else rocks.push([x, zf, R0 + 0.15, top + h]);
      }
    }
    // the architrave block still spanning the two standing columns
    const xa = x0 + 0.5 + (x1 - x0 - 1) * 5 / (n - 1), xb = x0 + 0.5 + (x1 - x0 - 1) * 6 / (n - 1);
    const arch = new THREE.BoxGeometry(xb - xa + 1.3, 0.75, 1.0); arch.translate((xa + xb) / 2, top + Hs + 0.5 + 0.375, zf); marble.push(weather(clean(tag(arch, 0))));
    // back wall: ashlar courses broken down to an uneven line
    const zb = zc - d / 2 + 0.45;
    for (let x = x0; x < x1 - 0.5; x += 1.25) {
      const h = Math.max(0.3, 0.5 + 2.4 * (0.5 + 0.5 * snoise(x * 0.06, 4.0)) + 0.4 * snoise(x * 0.5, 1));
      const nc = Math.max(1, Math.round(h / 0.5));
      for (let c = 0; c < nc; c++) {
        if (c === nc - 1 && rnd() < 0.3) break;
        const off = (c % 2) * 0.6 + (rnd() - 0.5) * 0.08, w = 1.1 + rnd() * 0.12, hh = 0.44 + rnd() * 0.06;
        const b = new THREE.BoxGeometry(w, hh, 0.75); b.rotateY((rnd() - 0.5) * 0.04); b.translate(x + off + w / 2, top + c * 0.5 + hh / 2, zb + (rnd() - 0.5) * 0.06); marble.push(weather(clean(tag(b, 0))));
      }
      walls.push([x, x + 1.25, zb - 0.4, zb + 0.4, top, top + nc * 0.5]);
    }
    // fallen drums in the grass in front
    for (let k = 0; k < 7; k++) {
      const x = x0 + 4 + rnd() * (x1 - x0 - 8), z = zc + d / 2 + 2.5 + rnd() * 6, y = td.height(x, z) - 0.12, L = 0.8 + rnd() * 0.6;
      const dg = fallenDrum(R0, L, k * 9.1); dg.rotateY(rnd() * 6.28); dg.translate(x, y, z); marble.push(weather(dg));
      rocks.push([x, z, L * 0.62, y + R0 * 1.7]);
    }
  }

  // ---------------- votive tripods on the processional way ----------------
  for (const [vx, vz] of VOTIVES) {
    const g = td.height(vx, vz) - 0.05;
    const ped = new THREE.BoxGeometry(1.0, 1.15, 1.0); ped.translate(vx, g + 0.575, vz); marble.push(weather(clean(tag(ped, 0)), 0.85));
    const cap = new THREE.BoxGeometry(1.16, 0.12, 1.16); cap.translate(vx, g + 1.21, vz); marble.push(weather(clean(tag(cap, 0)), 0.85));
    const plinth = new THREE.BoxGeometry(1.2, 0.14, 1.2); plinth.translate(vx, g + 0.07, vz); marble.push(weather(clean(tag(plinth, 0)), 0.8));
    walls.push([vx - 0.6, vx + 0.6, vz - 0.6, vz + 0.6, g, g + 3.2]);
    const yb = g + 1.27;
    // three slender legs ending in lion paws, splayed outwards
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * Math.PI * 2 + vx;
      const p0 = new THREE.Vector3(vx + Math.cos(a) * 0.36, yb, vz + Math.sin(a) * 0.36), p1 = new THREE.Vector3(vx + Math.cos(a) * 0.3, yb + 1.05, vz + Math.sin(a) * 0.3);
      const leg = new THREE.TubeGeometry(new THREE.LineCurve3(p0, p1), 4, 0.035, 8); bronze.push(leg);
      const paw = new THREE.SphereGeometry(0.07, 10, 6); paw.scale(1, 0.6, 1.3); paw.translate(p0.x, p0.y + 0.03, p0.z); bronze.push(paw);
    }
    // cauldron (lebes) with ring handles
    const prof = []; for (let k = 0; k <= 16; k++) { const t = k / 16, a = t * Math.PI * 0.55; prof.push(new THREE.Vector2(Math.sin(a) * 0.48 + 0.02, yb + 0.95 + (1 - Math.cos(a)) * 0.48)); }
    prof.push(new THREE.Vector2(0.47, yb + 1.45), new THREE.Vector2(0.44, yb + 1.43));
    const bowl = new THREE.LatheGeometry(prof.map((v) => new THREE.Vector2(v.x, v.y - yb)), 32); bowl.translate(vx, yb, vz); bronze.push(bowl);
    for (const s of [1, -1]) { const h = new THREE.TorusGeometry(0.16, 0.02, 6, 20); h.translate(vx + s * 0.4, yb + 1.6, vz); bronze.push(h); }
  }

  const marbleMesh = new THREE.Mesh(mergeGeometries(marble), createMarbleMaterial(td, ctx));
  marbleMesh.castShadow = marbleMesh.receiveShadow = true; scene.add(marbleMesh);
  const bz = mergeGeometries(bronze.map((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g; }));
  const bronzeMesh = new THREE.Mesh(bz, bronzeMaterial(td, ctx)); bronzeMesh.castShadow = bronzeMesh.receiveShadow = true; scene.add(bronzeMesh);
  ctx.ruins = { floors, walls, cyls, rocks };
}
