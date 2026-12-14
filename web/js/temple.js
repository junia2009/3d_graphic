// The Temple of Zeus on the summit: a procedurally built Doric peripteral temple (6 x 13 columns).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE } from './glsl.js';
import { MAPS_GLSL, mapUniforms } from './terrain.js';
import { mulberry32, snoise } from './noise.js';
import { TEMPLE, BRAZIER } from './world.js';

// ---------------- dimensions ----------------
export const T = (() => {
  const L = 60, Wd = 27, step = 0.55, nSteps = 3, inset = 1.3;
  const y0 = TEMPLE.y + 0.05 + step * nSteps; // stylobate top
  const Hc = 10.4, D = 1.9;
  const ncX = 13, ncZ = 6;
  const sx = (L - 2 * inset) / (ncX - 1), sz = (Wd - 2 * inset) / (ncZ - 1);
  const archH = 1.35, friezeH = 1.35, corH = 0.65;
  const yA = y0 + Hc, yF = yA + archH, yC = yF + friezeH, yR = yC + corH;
  const cella = { x0: -20.5, x1: 20.5, z: 7.6, t: 1.15 };
  return { L, Wd, step, nSteps, inset, y0, Hc, D, ncX, ncZ, sx, sz, archH, friezeH, corH, yA, yF, yC, yR, cella, pedH: 3.6 };
})();

// ---------------- geometry helpers ----------------
function box(w, h, d, x, y, z, paint = 0) {
  const g = new THREE.BoxGeometry(w, h, d, Math.max(1, Math.round(w / 1.5)), Math.max(1, Math.round(h / 1.5)), Math.max(1, Math.round(d / 1.5)));
  g.translate(x, y, z); tag(g, paint); return g;
}
export function tag(g, paint) {
  const n = g.attributes.position.count; const a = new Float32Array(n).fill(paint);
  g.setAttribute('paint', new THREE.BufferAttribute(a, 1));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
export function clean(g) { // keep only attributes we merge
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'paint'].includes(k)) g.deleteAttribute(k);
  if (!g.index) { const n = g.attributes.position.count; const ix = new Uint32Array(n); for (let i = 0; i < n; i++) ix[i] = i; g.setIndex(new THREE.BufferAttribute(ix, 1)); }
  return g;
}

// Fluted Doric column shaft with entasis, drum joints (slight steps) and weathering chips
function columnGeometry(rnd) {
  const H = T.Hc - 0.85, R0 = T.D / 2, R1 = R0 * 0.78, flutes = 20, perFlute = 8, rs = flutes * perFlute, hs = 64;
  const pos = [], nrm = [], idx = [];
  const drums = 11;
  for (let j = 0; j <= hs; j++) {
    const v = j / hs, y = v * H;
    // entasis: subtle convex swelling
    const R = R0 + (R1 - R0) * v - 0.035 * Math.sin(Math.PI * v) * -1;
    const dv = (v * drums) % 1, joint = Math.min(dv, 1 - dv) * H / drums;
    const chamfer = joint < 0.02 ? (0.02 - joint) * 0.4 : 0;
    for (let i = 0; i <= rs; i++) {
      const th = (i / rs) * Math.PI * 2;
      const f = ((i % perFlute) / perFlute) * 2 - 1;
      const flute = 0.075 * Math.sqrt(Math.max(0, 1 - f * f)) * (R / R0);
      let r = R - flute - chamfer;
      // chips & erosion, stronger at arrises and joints
      const cx = Math.cos(th) * 3, cz = Math.sin(th) * 3;
      const chip = Math.max(0, snoise(cx + rnd.s * 7.1, y * 1.7 + cz) - 0.55) * 0.08 + Math.max(0, snoise(cx * 4 + rnd.s, y * 6 + cz * 4) - 0.6) * 0.03;
      r -= chip * (Math.abs(f) > 0.8 ? 1.6 : 0.6);
      pos.push(Math.cos(th) * r, y, Math.sin(th) * r);
      nrm.push(0, 0, 0);
    }
  }
  for (let j = 0; j < hs; j++) for (let i = 0; i < rs; i++) {
    const a = j * (rs + 1) + i, b = a + 1, c = a + rs + 1, d = c + 1; idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  tag(g, 0);
  // echinus (curved cushion) + abacus
  const prof = [];
  const rTop = R1 - 0.02;
  for (let k = 0; k <= 16; k++) { const t = k / 16; const r = rTop + (1.12 - rTop) * Math.pow(t, 0.6) * (1 - 0.15 * t); prof.push(new THREE.Vector2(r, H + 0.12 + t * 0.4)); }
  prof.unshift(new THREE.Vector2(rTop, H), new THREE.Vector2(rTop - 0.03, H + 0.04), new THREE.Vector2(rTop, H + 0.08), new THREE.Vector2(rTop - 0.03, H + 0.12));
  const ech = new THREE.LatheGeometry(prof, 64); tag(ech, 0);
  const abacus = box(2.3, 0.33, 2.3, 0, H + 0.52 + 0.165, 0, 0);
  return mergeGeometries([clean(g), clean(ech), clean(abacus)]);
}

// relief (metope / pediment): displaced plane in local XY facing +z
function relief(w, h, seed, depth, figures, tri = false) {
  const nx = Math.max(8, Math.round(w * 10)), ny = Math.max(8, Math.round(h * 10));
  const g = new THREE.PlaneGeometry(w, h, nx, ny); const p = g.attributes.position; const rnd = mulberry32(seed);
  const figs = []; for (let i = 0; i < figures; i++) figs.push({ x: (rnd() - 0.5) * w * 0.85, lean: (rnd() - 0.5) * 0.6, s: 0.6 + rnd() * 0.5, ph: rnd() * 10 });
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i) + h / 2; let d = 0;
    const lim = tri ? h * (1 - Math.abs(x) / (w / 2)) : h;
    for (const f of figs) {
      const fh = lim * 0.92 * f.s; const lx = x - f.x - f.lean * y;
      if (y > fh) continue;
      const v = y / Math.max(fh, 0.01);
      // torso/limbs silhouette: body width profile + head
      const bw = (0.16 + 0.1 * Math.sin(v * 3.1 + f.ph)) * Math.min(fh, 2.2) * 0.9;
      const head = Math.exp(-((lx * lx) / 0.012 + ((v - 0.93) * fh) ** 2 / 0.015));
      const body = Math.exp(-(lx * lx) / (bw * bw));
      d = Math.max(d, (body * 0.8 + head) * (1 - Math.pow(v, 6)) + 0.15 * snoise(x * 6 + f.ph, y * 6) * body);
    }
    d += 0.06 * snoise(x * 3 + seed, y * 3);
    p.setZ(i, Math.max(0, d) * depth);
  }
  g.computeVertexNormals(); return g;
}

export function buildTemple(td, ctx) {
  const group = new THREE.Group();
  const rnd = mulberry32(2024);
  const parts = [], gold = [], dark = [];
  const { L, Wd, step, nSteps, y0, sx, sz, ncX, ncZ, inset, yA, yF, yC, yR, cella } = T;
  const cx = TEMPLE.x, cz = TEMPLE.z, base = TEMPLE.y + 0.05;

  // crepidoma (3 steps) + foundation going into the ground
  parts.push(box(L + 2 * step * nSteps + 0.2, 3.0, Wd + 2 * step * nSteps + 0.2, cx, base - 1.5, cz));
  for (let s = 0; s < nSteps; s++) {
    const e = (nSteps - s) * 0.75;
    // individual blocks per step course for visible joints
    const w = L + 2 * e, d = Wd + 2 * e, yy = base + step * (s + 0.5);
    parts.push(box(w, step, d, cx, yy, cz, 6));
  }
  // columns (peristyle)
  const colPos = [];
  for (let i = 0; i < ncX; i++) for (let j = 0; j < ncZ; j++) {
    if (i !== 0 && i !== ncX - 1 && j !== 0 && j !== ncZ - 1) continue;
    colPos.push([cx - L / 2 + inset + i * sx, cz - Wd / 2 + inset + j * sz]);
  }
  // pronaos / opisthodomos columns (in antis)
  for (const sgn of [1, -1]) for (const zz of [-3.0, 3.0]) colPos.push([cx + sgn * (cella.x1 + 2.6), cz + zz]);
  const colGeo = [];
  for (let k = 0; k < 4; k++) colGeo.push(columnGeometry({ s: k * 3.7 + 1 }));
  colPos.forEach(([x, z], n) => {
    const g = colGeo[n % 4].clone();
    g.rotateY(rnd() * Math.PI * 2); g.translate(x, y0, z);
    parts.push(g);
  });
  // architrave blocks (with joints over each column) & taenia
  const ring = (y, h, outW, outD, depth, paint = 0, list = parts) => {
    list.push(box(outW, h, depth, cx, y, cz - outD / 2 + depth / 2, paint), box(outW, h, depth, cx, y, cz + outD / 2 - depth / 2, paint));
    list.push(box(depth, h, outD - 2 * depth, cx - outW / 2 + depth / 2, y, cz, paint), box(depth, h, outD - 2 * depth, cx + outW / 2 - depth / 2, y, cz, paint));
  };
  const aw = L - 2 * inset + 2.3, ad = Wd - 2 * inset + 2.3;
  ring(yA + T.archH / 2, T.archH, aw, ad, 2.1);
  ring(yA + T.archH - 0.06, 0.12, aw + 0.12, ad + 0.12, 0.3);
  // frieze: triglyphs (painted dark blue) and metopes (relief, red ground)
  ring(yF + T.friezeH / 2, T.friezeH, aw - 0.16, ad - 0.16, 1.9, 2);
  const trigW = 0.85, frontZ = cz + ad / 2, backZ = cz - ad / 2, eastX = cx + aw / 2, westX = cx - aw / 2;
  const addTriglyph = (x, z, rotY) => {
    const g = [];
    // three vertical bars with two grooves + half grooves at edges
    for (let b = 0; b < 3; b++) g.push(box(0.2, T.friezeH, 0.12, -0.28 + b * 0.28, 0, 0.06, 1));
    g.push(box(trigW, 0.14, 0.14, 0, T.friezeH / 2 - 0.07, 0.04, 1));
    // regula & guttae below on the architrave
    const reg = box(trigW, 0.07, 0.1, 0, -T.friezeH / 2 - 0.2, 0.05, 0); g.push(reg);
    for (let k = 0; k < 6; k++) { const c = new THREE.CylinderGeometry(0.045, 0.055, 0.09, 8); c.translate(-0.32 + k * 0.128, -T.friezeH / 2 - 0.28, 0.07); tag(c, 0); g.push(c); }
    const m = mergeGeometries(g.map(clean)); m.rotateY(rotY); m.translate(x, yF + T.friezeH / 2, z); parts.push(m);
  };
  const metope = (x, z, rotY, seed) => {
    const g = relief(1.5, 1.15, seed, 0.16, 2); tag(g, 3); g.rotateY(rotY); g.translate(x, yF + T.friezeH / 2 - 0.05, z); parts.push(clean(g));
  };
  let seed = 1;
  for (let i = 0; i < ncX; i++) {
    const x = cx - L / 2 + inset + i * sx;
    for (const [zz, rot] of [[frontZ, 0], [backZ, Math.PI]]) {
      addTriglyph(x, zz, rot);
      if (i < ncX - 1) { addTriglyph(x + sx / 2, zz, rot); metope(x + sx / 4, zz + (rot ? -0.02 : 0.02), rot, seed++); metope(x + 3 * sx / 4, zz + (rot ? -0.02 : 0.02), rot, seed++); }
    }
  }
  for (let j = 0; j < ncZ; j++) {
    const z = cz - Wd / 2 + inset + j * sz;
    for (const [xx, rot] of [[eastX, Math.PI / 2], [westX, -Math.PI / 2]]) {
      addTriglyph(xx, z, rot);
      if (j < ncZ - 1) { addTriglyph(xx, z + sz / 2, rot); metope(xx + (rot > 0 ? 0.02 : -0.02), z + sz / 4, rot, seed++); metope(xx + (rot > 0 ? 0.02 : -0.02), z + 3 * sz / 4, rot, seed++); }
    }
  }
  // cornice (geison) with mutules (painted blue), drip edge
  ring(yC + T.corH / 2, T.corH, aw + 1.5, ad + 1.5, 2.6, 0);
  ring(yC - 0.06, 0.12, aw + 1.1, ad + 1.1, 0.55, 1);
  ring(yC + T.corH + 0.12, 0.24, aw + 1.6, ad + 1.6, 0.5, 0); // sima
  // cella walls with ashlar courses (joints via shader) + doorway on the east
  const ch = yA - y0;
  const doorW = 4.8, doorH = 8.2;
  parts.push(box(cella.x1 - cella.x0, ch, cella.t, cx + (cella.x0 + cella.x1) / 2, y0 + ch / 2, cz - cella.z + cella.t / 2, 6));
  parts.push(box(cella.x1 - cella.x0, ch, cella.t, cx + (cella.x0 + cella.x1) / 2, y0 + ch / 2, cz + cella.z - cella.t / 2, 6));
  parts.push(box(cella.t, ch, 2 * cella.z, cx + cella.x0 + cella.t / 2, y0 + ch / 2, cz, 6));
  // east wall with door opening
  const sideW = (2 * cella.z - doorW) / 2;
  parts.push(box(cella.t, ch, sideW, cx + cella.x1 - cella.t / 2, y0 + ch / 2, cz - cella.z + sideW / 2, 6));
  parts.push(box(cella.t, ch, sideW, cx + cella.x1 - cella.t / 2, y0 + ch / 2, cz + cella.z - sideW / 2, 6));
  parts.push(box(cella.t, ch - doorH, doorW, cx + cella.x1 - cella.t / 2, y0 + doorH + (ch - doorH) / 2, cz, 6));
  // door frame (gold leaf)
  gold.push(box(0.35, doorH, 0.3, cx + cella.x1 + 0.05, y0 + doorH / 2, cz - doorW / 2 - 0.1), box(0.35, doorH, 0.3, cx + cella.x1 + 0.05, y0 + doorH / 2, cz + doorW / 2 + 0.1), box(0.35, 0.4, doorW + 0.8, cx + cella.x1 + 0.05, y0 + doorH + 0.2, cz));
  // antae (wall ends) for the porches
  for (const sgn of [1, -1]) for (const zz of [-1, 1]) parts.push(box(3.4, ch, 1.25, cx + sgn * (cella.x1 + 1.7), y0 + ch / 2, cz + zz * (cella.z - 0.62), 6));
  // inner (Ionic) frieze band on top of the cella walls
  parts.push(box(cella.x1 - cella.x0 + 7, 1.0, 0.3, cx, yA - 0.5, cz - cella.z - 0.12, 3), box(cella.x1 - cella.x0 + 7, 1.0, 0.3, cx, yA - 0.5, cz + cella.z + 0.12, 3));
  // coffered ceiling over the pteron: beams + coffer panels (painted)
  const ceilY = yF + 0.6;
  const innerZ = cella.z, outerZ = Wd / 2 - inset;
  for (const sgn of [-1, 1]) {
    parts.push(box(L - 2 * inset, 0.25, outerZ - innerZ + 1.2, cx, ceilY + 0.6, cz + sgn * (innerZ + outerZ) / 2, 4));
    for (let x = cx - L / 2 + inset; x <= cx + L / 2 - inset + 0.01; x += sx / 3) parts.push(box(0.32, 0.45, outerZ - innerZ, x, ceilY + 0.3, cz + sgn * (innerZ + outerZ) / 2, 0));
    for (let k = 0; k <= 2; k++) parts.push(box(L - 2 * inset, 0.45, 0.3, cx, ceilY + 0.3, cz + sgn * (innerZ + (outerZ - innerZ) * k / 2), 0));
  }
  { const pw = L / 2 - inset - cella.x1; for (const sgn of [-1, 1]) parts.push(box(pw, 0.25, 2 * outerZ, cx + sgn * (cella.x1 + pw / 2), ceilY + 0.6, cz, 4)); }
  // roof: pitched marble tiles with cover-tile ridges, pediments at both ends
  const pitch = Math.atan2(T.pedH, ad / 2 + 0.8);
  const roofY = yC + T.corH + 0.2;
  const slopeLen = (ad / 2 + 1.0) / Math.cos(pitch);
  for (const sgn of [-1, 1]) {
    const rg = []; const rl = aw + 1.4;
    rg.push(box(rl, 0.28, slopeLen, 0, 0, 0, 0));
    for (let x = -rl / 2 + 0.35; x < rl / 2; x += 0.72) { const c = new THREE.CylinderGeometry(0.13, 0.13, slopeLen, 8, 1, false, Math.PI / 2, Math.PI); c.rotateX(Math.PI / 2); c.rotateZ(0); c.translate(x, 0.12, 0); tag(c, 0); rg.push(c); }
    const r = mergeGeometries(rg.map(clean));
    r.rotateX(sgn * pitch); r.translate(cx, roofY + T.pedH / 2 + 0.2, cz + sgn * slopeLen * Math.cos(pitch) / 2);
    parts.push(r);
    // antefixes along the eaves (gilded palmettes)
    for (let x = -rl / 2 + 0.35; x < rl / 2; x += 1.44) { const a = new THREE.ConeGeometry(0.22, 0.6, 6); a.scale(1, 1, 0.25); a.translate(cx + x, roofY + 0.45, cz + sgn * (ad / 2 + 1.0)); tag(a, 5); gold.push(clean(a)); }
  }
  // pediments (tympanum recessed + raking cornice) with sculpted figures
  for (const sgn of [-1, 1]) {
    const shape = new THREE.Shape(); const hw = ad / 2 + 0.4;
    shape.moveTo(-hw, 0); shape.lineTo(hw, 0); shape.lineTo(0, T.pedH); shape.lineTo(-hw, 0);
    const tri = new THREE.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: false }); tri.rotateY(Math.PI / 2); tri.translate(cx + sgn * (aw / 2 - 1.0) - 0.6, roofY, cz);
    tag(tri, 2); parts.push(clean(tri));
    const fig = relief(2 * hw - 1.5, T.pedH - 0.5, 99 + sgn, 0.55, 9, true); tag(fig, 3);
    fig.rotateY(sgn > 0 ? Math.PI / 2 : -Math.PI / 2); fig.translate(cx + sgn * (aw / 2 - 0.35), roofY + (T.pedH - 0.5) / 2 + 0.05, cz); parts.push(clean(fig));
    for (const s2 of [-1, 1]) { // raking cornice
      const rc = box(0.8, 0.5, Math.hypot(hw + 0.6, T.pedH) + 0.6, 0, 0, 0, 0);
      rc.rotateX(s2 * Math.atan2(T.pedH, hw + 0.6)); rc.translate(cx + sgn * (aw / 2 + 0.2), roofY + T.pedH / 2 + 0.15, cz + s2 * (hw + 0.6) / 2);
      parts.push(rc);
    }
    // acroteria: gilded at apex and corners
    const ac = new THREE.SphereGeometry(0.55, 16, 12); ac.scale(0.35, 1.3, 1); ac.translate(cx + sgn * (aw / 2 + 0.4), roofY + T.pedH + 0.95, cz); tag(ac, 5); gold.push(clean(ac));
    for (const s2 of [-1, 1]) { const g2 = new THREE.SphereGeometry(0.45, 12, 10); g2.scale(0.35, 1.2, 1); g2.translate(cx + sgn * (aw / 2 + 0.4), roofY + 0.7, cz + s2 * (ad / 2 + 0.9)); tag(g2, 5); gold.push(clean(g2)); }
  }
  // gilded shields on the east architrave (as on the Parthenon)
  for (let i = 0; i < ncZ - 1; i++) {
    const z = cz - Wd / 2 + inset + (i + 0.5) * sz;
    const s = new THREE.CylinderGeometry(0.55, 0.55, 0.08, 32); s.rotateZ(Math.PI / 2); s.translate(eastX + 0.05, yA + T.archH * 0.5, z); tag(s, 5); gold.push(clean(s));
  }

  const marbleGeo = mergeGeometries(parts.map(clean));
  const goldGeo = mergeGeometries(gold.map(clean));
  const marbleMat = createMarbleMaterial(td, ctx);
  const marble = new THREE.Mesh(marbleGeo, marbleMat); marble.castShadow = true; marble.receiveShadow = true;
  const goldMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(1.0, 0.74, 0.32), metalness: 1.0, roughness: 0.28, envMap: ctx.envMap });
  patchCommon(goldMat, td, false);
  const goldMesh = new THREE.Mesh(goldGeo, goldMat); goldMesh.castShadow = true; goldMesh.receiveShadow = true;
  group.add(marble, goldMesh);

  // glowing interior seen through the open door: the hall lit by the god's golden light
  const inner = new THREE.Mesh(new THREE.PlaneGeometry(2 * cella.z - 2.4, ch - 0.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.8, 0.7) }));
  inner.rotateY(Math.PI / 2); inner.position.set(cx + cella.x1 - 3.5, y0 + ch / 2, cz);
  const innerShade = new THREE.ShaderMaterial({
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec2 vUv; uniform float time; void main(){
      float v = vUv.y; float c = smoothstep(0.0, 0.9, 1.0 - abs(vUv.x-0.5)*1.6);
      // silhouette of a colossal seated figure against the golden glow
      vec2 p = vUv - vec2(0.5, 0.0); float body = smoothstep(0.17, 0.15, abs(p.x)*(1.0+ (v-0.5)*0.4)) * step(v, 0.78);
      float head = smoothstep(0.075, 0.065, length((p - vec2(0.0, 0.85))*vec2(1.0,0.8)));
      float fig = max(body*smoothstep(0.08,0.12,v), head);
      vec3 glow = vec3(3.0,1.7,0.6) * (0.6 + 0.8*c) * (1.0 + 0.05*sin(time*7.0));
      vec3 col = mix(glow, glow*vec3(0.35,0.25,0.15)*1.4, fig*0.85);
      gl_FragColor = vec4(col, 1.); }`,
    uniforms: { time: { value: 0 } },
  });
  inner.material = innerShade; group.add(inner);
  const innerLight = new THREE.PointLight(new THREE.Color(1.0, 0.62, 0.28), 260, 40, 2);
  innerLight.position.set(cx + cella.x1 + 1.5, y0 + 3.5, cz); group.add(innerLight);
  group.userData = { marbleMat, goldMat, innerShade, colPos, innerLight };
  return group;
}

// ---------------- materials ----------------
export const TEMPLE_GLSL = /* glsl */ `
uniform vec3 tCenter; uniform vec4 tDims; // halfL, halfW, roofY, stylobateY
float templeOpenness(vec3 p, vec3 n){
  vec2 q = abs(p.xz - tCenter.xz);
  float inside = step(q.x, tDims.x) * step(q.y, tDims.y) * step(p.y, tDims.z) * step(tDims.w - 0.3, p.y);
  if (inside < 0.5) return 1.0;
  // distance to the open side of the colonnade
  float dEdge = min(tDims.x - q.x, tDims.y - q.y);
  vec2 outward = vec2(q.x > tDims.x - (tDims.y - q.y) ? 0.0 : 1.0, 0.0);
  float open = 0.22 + 0.55*exp(-dEdge*0.35);
  // inside the cella: only the east doorway lets the sky in
  vec2 cq = p.xz - tCenter.xz;
  if (cq.x > ${T.cella.x0.toFixed(2)} + ${T.cella.t.toFixed(2)} - 0.05 && cq.x < ${T.cella.x1.toFixed(2)} - ${T.cella.t.toFixed(2)} + 0.05 && abs(cq.y) < ${T.cella.z.toFixed(2)} - ${T.cella.t.toFixed(2)} + 0.05 && p.y < tDims.w + ${(T.Hc - 0.05).toFixed(2)})
    open = 0.035 + 0.4*exp(-(${T.cella.x1.toFixed(2)} - cq.x)*0.28) * exp(-abs(cq.y)*0.15);
  return open;
}
`;

function patchCommon(mat, td, marble) {
  const mu = mapUniforms(td);
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, mu, { tCenter: { value: new THREE.Vector3(TEMPLE.x, TEMPLE.y, TEMPLE.z) }, tDims: { value: new THREE.Vector4(T.L / 2, T.Wd / 2, T.yC, T.y0) } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; attribute float paint; varying float vPaint;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix*vec4(transformed,1.)).xyz; vWN = normalize(mat3(modelMatrix)*objectNormal); vPaint = paint;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; varying float vPaint;\n' + NOISE + MAPS_GLSL + TEMPLE_GLSL + (marble ? MARBLE_GLSL : '') + '\nfloat gTerrSh; float gOpen;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        gTerrSh = terrainShadow(vWP);
        gOpen = templeOpenness(vWP, normalize(vWN));
        ${marble ? `vec3 mAlb; float mRough, mBump; marbleSurface(vWP, normalize(vWN), vPaint, mAlb, mRough, mBump); diffuseColor.rgb = mAlb;` : ''}`)
      .replace('directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow', 'directLight.color *= gTerrSh; directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        { vec3 wn = normalize(vWN); float skyVis = 0.55 + 0.45*clamp(wn.y*0.5+0.5, 0.0, 1.0);
          reflectedLight.indirectDiffuse *= gOpen*skyVis; reflectedLight.indirectSpecular *= gOpen*skyVis; }`);
    if (marble) {
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mRough;')
        .replace('#include <normal_fragment_maps>', `
          { float bmp = mBump * smoothstep(60.0, 3.0, length(vWP - cameraPosition));
            vec3 vdx = (viewMatrix*vec4(dFdx(vWP),0.)).xyz, vdy = (viewMatrix*vec4(dFdy(vWP),0.)).xyz;
            float dbx = dFdx(bmp), dby = dFdy(bmp); vec3 vn = normal;
            vec3 R1 = cross(vdy, vn), R2 = cross(vn, vdx); float D = dot(vdx, R1);
            normal = normalize(abs(D)*vn - sign(D)*(dbx*R1 + dby*R2)); }`)
        // subtle translucency of marble: light wraps into the shadowed side
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.0,0.75,0.5) * 0.04 * gTerrSh;`);
    }
    if (prev) prev(sh);
  };
}

const MARBLE_GLSL = /* glsl */ `
void marbleSurface(vec3 p, vec3 n, float paint, out vec3 alb, out float rough, out float bump){
  vec3 q = p*0.55;
  float w = fbm3(q*0.6, 4);
  float vein = 1.0 - abs(sin((q.x*0.8 + q.y*1.4 + q.z*0.6)*1.7 + w*11.0));
  vein = pow(vein, 10.0);
  float vein2 = pow(1.0 - abs(sin((q.x*-0.6 + q.y*0.9 + q.z*1.2)*3.1 + fbm3(q*1.3+5.,3)*8.0)), 16.0);
  vec3 base = mix(vec3(0.74,0.70,0.62), vec3(0.86,0.83,0.77), fbm3(p*1.9,3));
  base = mix(base, vec3(0.62,0.6,0.57), vein*0.35 + vein2*0.2);
  // golden iron patina (Pentelic marble) on exposed faces
  float pat = smoothstep(0.35, 0.75, fbm3(p*0.4 + 3.0, 4));
  base = mix(base, base*vec3(1.0,0.86,0.66), pat*0.55);
  // rain streaks on vertical faces, below ledges
  float vert = 1.0 - abs(n.y);
  float streak = fbm2(vec2((p.x+p.z)*2.2, p.y*0.12), 4);
  base *= mix(1.0, 0.72 + 0.28*smoothstep(0.38, 0.62, streak), vert*0.8);
  // splash zone grime near the ground, darker in crevices / underside
  base *= mix(0.78, 1.0, smoothstep(${(T.y0 - 1.8).toFixed(2)}, ${(T.y0 + 1.2).toFixed(2)}, p.y));
  base *= mix(0.8, 1.0, smoothstep(-0.9, 0.2, n.y));
  // lichen (orange & black crusts)
  float l1 = smoothstep(0.72, 0.78, fbm3(p*1.4+11., 4));
  float l2 = smoothstep(0.74, 0.8, fbm3(p*2.3-7., 3));
  base = mix(base, vec3(0.62,0.42,0.16), l1*0.6*(0.4+0.6*max(n.y,0.)));
  base = mix(base, vec3(0.18,0.17,0.15), l2*0.5);
  // ashlar joints for the cella wall courses and step blocks
  float joint = 0.0;
  { float course = 0.62; float yy = p.y/course; float row = floor(yy);
    float along = (abs(n.x) > abs(n.z) ? p.z : p.x)/1.25 + hash12(vec2(row,1.))*0.7;
    float jy = min(fract(yy), 1.0-fract(yy))*course; float jx = min(fract(along), 1.0-fract(along))*1.25;
    joint = 1.0 - smoothstep(0.004, 0.018, min(jy, jx));
    if (abs(n.y) > 0.7) joint = 0.0; }
  float isWall = step(5.5, paint) * step(paint, 6.5);
  // column drums: joints every drum, only on vertical faces of shafts (paint 0)
  float drumH = ${((T.Hc - 0.85) / 11).toFixed(4)};
  float dy = (p.y - ${T.y0.toFixed(3)})/drumH; float dj = min(fract(dy), 1.0-fract(dy))*drumH;
  float drumJ = (1.0 - smoothstep(0.003, 0.012, dj)) * step(paint, 0.5) * step(abs(n.y), 0.5) * step(p.y, ${(T.y0 + T.Hc - 0.9).toFixed(3)});
  joint = joint*isWall + drumJ*0.7;
  base = mix(base, base*0.5, joint*0.8);
  // polychromy (faded): 1 = blue (triglyphs, mutules), 2 = red ground, 3 = sculpture (marble, slightly warmer), 4 = coffer ceiling
  if (paint > 0.5 && paint < 1.5) base = mix(base, vec3(0.08,0.12,0.24), 0.75*(0.6+0.4*fbm3(p*2.,3)));
  if (paint > 1.5 && paint < 2.5) base = mix(base, vec3(0.42,0.12,0.08), 0.6*(0.5+0.5*fbm3(p*2.,3)));
  if (paint > 2.5 && paint < 3.5) base *= vec3(1.03,0.98,0.92);
  if (paint > 3.5 && paint < 4.5) {
    vec2 cell = fract(p.xz/vec2(${(T.sx / 3).toFixed(3)}, 1.6));
    float star = 0.0; vec2 c = cell - 0.5; float a = atan(c.y, c.x); float r = length(c);
    star = smoothstep(0.09, 0.05, r*(0.75 + 0.25*cos(a*8.0)));
    base = mix(vec3(0.07,0.12,0.32), vec3(1.0,0.75,0.3), star);
  }
  // large-scale weathering: warm oxide stains and grey soot/biofilm, stronger lower and in shelter
  float big = fbm3(p*0.12 + 1.7, 4);
  base *= mix(vec3(1.0), vec3(0.86,0.78,0.66), smoothstep(0.4, 0.75, big));
  float bio = smoothstep(0.45, 0.8, fbm3(p*0.25 - 4.0, 4)) * (0.5 + 0.5*vert);
  base = mix(base, base*vec3(0.62,0.62,0.6), bio*0.55);
  // 7.x = ruin stone (tholos, stoa): centuries older and fallen; the fraction gives each block its own tone
  if (paint > 6.5) {
    float bv = fract(paint);
    base *= 0.64 + 0.3*bv;
    base = mix(base, base*vec3(0.9,0.84,0.74), 0.5 + 0.4*fbm3(p*0.7 + bv*9.0, 3));
    float lc = smoothstep(0.6, 0.72, fbm3(p*1.8 + bv*13.0, 4));
    base = mix(base, vec3(0.58,0.46,0.22), lc*0.55*(0.3 + 0.7*max(n.y, 0.0)));
    base = mix(base, vec3(0.16,0.16,0.14), smoothstep(0.66, 0.75, fbm3(p*3.1 - bv*5.0, 3))*0.45);
    base *= mix(0.72, 1.0, smoothstep(-0.6, 0.6, n.y + 0.3*bv));
  }
  alb = base;
  rough = mix(0.62, 0.45, pat) + l1*0.2 + l2*0.2;
  if (paint > 3.5 && paint < 4.5) rough = 0.8;
  // micro pitting / sugar texture / chips
  bump = fbm3(p*7.0, 3)*0.004 + vnoise3(p*30.)*0.0012 - joint*0.012 - smoothstep(0.65,0.8,fbm3(p*0.9,3))*0.02;
}
`;

export function createMarbleMaterial(td, ctx) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0, envMap: ctx.envMap });
  patchCommon(m, td, true);
  return m;
}

// Great bronze tripod brazier in front of the temple
export function buildBrazier(td, ctx) {
  const g = new THREE.Group();
  const bronze = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.55, 0.36, 0.18), metalness: 1.0, roughness: 0.38, envMap: ctx.envMap });
  // verdigris & hammered texture
  bronze.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP2;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP2 = (modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP2;\n' + NOISE)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float vg = smoothstep(0.5, 0.75, fbm3(vWP2*2.2, 4));
        diffuseColor.rgb = mix(diffuseColor.rgb*(0.85+0.3*vnoise3(vWP2*14.)), vec3(0.18,0.42,0.36), vg*0.8);
        float metalOverride = 1.0 - vg;`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= metalOverride;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.35, 0.85, vg);');
  };
  const y = BRAZIER.y + td.height(BRAZIER.x, BRAZIER.z) - BRAZIER.y;
  // stepped marble pedestal
  const ped = buildPedestal(td, ctx); ped.position.set(BRAZIER.x, y, BRAZIER.z); g.add(ped);
  const top = y + 1.6;
  // bowl (lathe) with rim
  const prof = []; for (let i = 0; i <= 24; i++) { const t = i / 24; prof.push(new THREE.Vector2(0.2 + 1.7 * Math.sin(t * Math.PI / 2), t * 1.3)); }
  prof.push(new THREE.Vector2(2.0, 1.32), new THREE.Vector2(2.05, 1.42), new THREE.Vector2(1.82, 1.42), new THREE.Vector2(1.75, 1.3));
  for (let i = 23; i >= 0; i--) { const t = i / 24; prof.push(new THREE.Vector2(0.05 + 1.6 * Math.sin(t * Math.PI / 2), 0.1 + t * 1.2)); }
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(prof, 64), bronze); bowl.position.set(BRAZIER.x, top + 2.4, BRAZIER.z);
  bowl.castShadow = true; g.add(bowl);
  // three lion-paw legs, curved
  for (let k = 0; k < 3; k++) {
    const a = k * Math.PI * 2 / 3 + 0.3;
    const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(new THREE.Vector3(Math.cos(a) * (1.3 - 0.55 * t + 0.25 * Math.sin(t * Math.PI)), t * 2.6, Math.sin(a) * (1.3 - 0.55 * t + 0.25 * Math.sin(t * Math.PI)))); }
    const leg = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.11, 10), bronze);
    leg.position.set(BRAZIER.x, top, BRAZIER.z); leg.castShadow = true; g.add(leg);
    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), bronze); paw.scale.set(1, 0.6, 1.3);
    paw.position.set(BRAZIER.x + Math.cos(a) * 1.3, top + 0.08, BRAZIER.z + Math.sin(a) * 1.3); g.add(paw);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.07, 8, 48), bronze); ring.rotation.x = Math.PI / 2; ring.position.set(BRAZIER.x, top + 1.2, BRAZIER.z); g.add(ring);
  // glowing coals inside the bowl
  const coal = new THREE.Mesh(new THREE.CircleGeometry(1.78, 48), new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: NOISE + `uniform float time; varying vec3 vP; void main(){ vec2 cid; vec2 v = voronoi2(vP.xy*3.0, cid);
      float crack = smoothstep(0.12, 0.0, v.y - v.x); float heat = 0.4 + 0.6*vnoise2(vP.xy*2.0 + time*0.8);
      vec3 c = mix(vec3(0.05,0.02,0.01), vec3(6.0,1.6,0.3)*heat, crack*0.9 + 0.1*heat);
      gl_FragColor = vec4(c, 1.); }`,
  }));
  coal.rotation.x = -Math.PI / 2; coal.position.set(BRAZIER.x, top + 2.4 + 1.12, BRAZIER.z); g.add(coal);
  const fireLight = new THREE.PointLight(new THREE.Color(1.0, 0.55, 0.22), 700, 90, 2); fireLight.position.set(BRAZIER.x, top + 5.5, BRAZIER.z); g.add(fireLight);
  g.userData = { fireLight, coal, firePos: new THREE.Vector3(BRAZIER.x, top + 3.8, BRAZIER.z), bronze };
  return g;
}

function buildPedestal(td, ctx) {
  const parts = [box(6.2, 0.5, 6.2, 0, 0.0, 0), box(5.4, 0.5, 5.4, 0, 0.5, 0), box(4.4, 0.6, 4.4, 0, 1.05, 0), box(4.8, 0.25, 4.8, 0, 1.45, 0)];
  const m = new THREE.Mesh(mergeGeometries(parts.map(clean)), createMarbleMaterial(td, ctx));
  m.castShadow = true; m.receiveShadow = true; return m;
}

// ---------------- the sanctum (walk mode): coffered hall, inner colonnade, the empty throne of Zeus
// with his golden thunderbolt (keraunos) hovering above it, and two fire tripods
export function buildSanctum(td, ctx) {
  const group = new THREE.Group();
  const { y0, yA, cella, Hc } = T;
  const cx = TEMPLE.x, cz = TEMPLE.z;
  const X0 = cx + cella.x0 + cella.t, X1 = cx + cella.x1 - cella.t, Z = cella.z - cella.t;
  const parts = [], gold = [], colliders = { floors: [], walls: [], cyls: [] };
  // ceiling: coffers + beams
  parts.push(box(X1 - X0 + 0.2, 0.35, 2 * Z + 0.2, (X0 + X1) / 2, yA - 0.1, cz, 4));
  for (let x = X0 + 1.6; x < X1; x += 3.2) parts.push(box(0.45, 0.55, 2 * Z, x, yA - 0.55, cz, 0));
  parts.push(box(X1 - X0, 0.55, 0.45, (X0 + X1) / 2, yA - 0.55, cz - 2.2, 0), box(X1 - X0, 0.55, 0.45, (X0 + X1) / 2, yA - 0.55, cz + 2.2, 0));
  // inner colonnade (two rows, slender)
  const rnd = mulberry32(77);
  const colG = columnGeometry({ s: 5.5 });
  const sc = 0.6, sy = (yA - 0.83 - y0) / Hc;
  for (const zz of [-4.3, 4.3]) for (let x = X0 + 5.2; x < X1 - 6; x += 4.4) {
    const g = colG.clone(); g.scale(sc, sy, sc); g.rotateY(rnd() * 6.28); g.translate(x, y0, cz + zz); parts.push(g);
    colliders.cyls.push([x, cz + zz, 0.62]);
  }
  // stepped platform for the throne
  const px = X0 + 4.2;
  parts.push(box(8.4, 0.45, 2 * Z - 0.6, px, y0 + 0.225, cz, 6), box(6.8, 0.45, 2 * Z - 2.2, px - 0.6, y0 + 0.675, cz, 6));
  colliders.floors.push([px - 4.2, px + 4.2, cz - Z + 0.3, cz + Z - 0.3, y0 + 0.45], [px - 4.0, px + 2.8, cz - Z + 1.1, cz + Z - 1.1, y0 + 0.9]);
  const yP = y0 + 0.9, tx = X0 + 3.0;
  // the colossal empty throne: seat, high back, armrests on sphinx-like posts, footstool
  parts.push(box(3.0, 2.3, 4.4, tx, yP + 1.15, cz, 3));
  parts.push(box(0.7, 7.2, 4.8, tx - 1.85, yP + 3.6, cz, 3));
  for (const sz of [-1, 1]) {
    parts.push(box(3.2, 0.5, 0.55, tx + 0.1, yP + 3.05, cz + sz * 2.45, 3));
    parts.push(box(0.6, 3.0, 0.6, tx + 1.35, yP + 1.5, cz + sz * 2.45, 3));
    gold.push(box(0.7, 0.18, 0.7, tx + 1.35, yP + 3.36, cz + sz * 2.45));
    const orb = new THREE.SphereGeometry(0.42, 20, 14); orb.translate(tx - 1.85, yP + 7.45, cz + sz * 2.15); tag(orb, 5); gold.push(clean(orb));
  }
  gold.push(box(0.9, 0.22, 5.0, tx - 1.85, yP + 7.25, cz), box(3.1, 0.12, 4.5, tx, yP + 2.36, cz), box(0.16, 6.4, 0.16, tx - 1.45, yP + 3.9, cz - 2.3), box(0.16, 6.4, 0.16, tx - 1.45, yP + 3.9, cz + 2.3));
  parts.push(box(1.6, 0.45, 4.0, tx + 2.6, yP + 0.225, cz, 6)); gold.push(box(1.65, 0.08, 4.05, tx + 2.6, yP + 0.47, cz));
  colliders.walls.push([tx - 2.25, tx + 1.7, cz - 2.8, cz + 2.8, yP - 0.5, yP + 7.6]);
  const marble = new THREE.Mesh(mergeGeometries(parts.map(clean)), createMarbleMaterial(td, ctx)); marble.castShadow = true; marble.receiveShadow = true;
  const goldMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(1.0, 0.74, 0.32), metalness: 1.0, roughness: 0.3, envMap: ctx.envMap });
  const goldMesh = new THREE.Mesh(mergeGeometries(gold.map(clean)), goldMat);
  group.add(marble, goldMesh);

  // keraunos: a double-ended thunderbolt of gold, each end a sheaf of zig-zag prongs
  const kg = [];
  const grip = new THREE.CylinderGeometry(0.16, 0.16, 1.3, 16); kg.push(grip);
  for (const yy of [-0.62, -0.3, 0.3, 0.62]) { const r = new THREE.TorusGeometry(0.19, 0.055, 8, 20); r.rotateX(Math.PI / 2); r.translate(0, yy, 0); kg.push(r); }
  for (const end of [-1, 1]) for (let k = 0; k < 5; k++) {
    const a = k / 5 * Math.PI * 2 + (end > 0 ? 0 : 0.6), spread = k === 0 ? 0.0 : 0.38;
    const pts = []; const n = 7;
    for (let i = 0; i <= n; i++) {
      const t = i / n, r = spread * Math.sin(t * Math.PI * 0.9) * (k === 0 ? 0 : 1) + (i % 2 ? 0.09 : -0.09) * (i > 0 && i < n ? 1 : 0);
      pts.push(new THREE.Vector3(Math.cos(a) * r, end * (0.65 + t * (k === 0 ? 2.1 : 1.75)), Math.sin(a) * r));
    }
    const curve = new THREE.CurvePath(); for (let i = 0; i < n; i++) curve.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
    kg.push(new THREE.TubeGeometry(curve, n * 6, k === 0 ? 0.11 : 0.085, 8, false));
  }
  const keraunos = new THREE.Mesh(mergeGeometries(kg.map((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g; })),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(1.0, 0.78, 0.36), metalness: 1.0, roughness: 0.22, envMap: ctx.envMap, emissive: new THREE.Color(1.0, 0.55, 0.18), emissiveIntensity: 1.4 }));
  const kPos = new THREE.Vector3(tx + 1.6, yP + 4.6, cz);
  keraunos.position.copy(kPos); keraunos.rotation.z = Math.PI / 2; keraunos.scale.setScalar(1.35);
  const kLight = new THREE.PointLight(new THREE.Color(1.0, 0.72, 0.4), 70, 40, 2); kLight.position.copy(kPos);
  group.add(keraunos, kLight);

  // fire tripods flanking the approach to the throne
  const bronze = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.5, 0.33, 0.17), metalness: 1.0, roughness: 0.4, envMap: ctx.envMap });
  const flameMat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: 'varying vec3 vP; varying vec3 vW; void main(){ vP = position; vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
    fragmentShader: NOISE + `uniform float time; varying vec3 vP; varying vec3 vW;
      void main(){ float h = clamp(vP.y/1.3 + 0.5, 0.0, 1.0);
        float n = fbm3(vec3(vW.x*3.0, vW.y*2.2 - time*3.5, vW.z*3.0), 4);
        float a = smoothstep(0.25, 0.75, n + 0.55 - h*0.9) * (1.0 - h);
        vec3 c = mix(vec3(4.0,1.3,0.25), vec3(3.0,2.2,1.0), (1.0-h)*smoothstep(0.5,0.9,n));
        gl_FragColor = vec4(c*a*0.9, 0.0); }`,
  });
  const tripods = [];
  for (const sz of [-1, 1]) {
    const x = X0 + 11.5, z = cz + sz * 2.6, tg = new THREE.Group(); tg.position.set(x, y0, z);
    for (let k = 0; k < 3; k++) { const a = k * 2.094; const leg = new THREE.CylinderGeometry(0.04, 0.06, 1.6, 8); leg.translate(0, 0.8, 0); leg.rotateZ(0.16); leg.rotateY(a); leg.translate(Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12); tg.add(new THREE.Mesh(leg, bronze)); }
    const prof = []; for (let i = 0; i <= 12; i++) { const t = i / 12; prof.push(new THREE.Vector2(0.06 + 0.42 * Math.sin(t * Math.PI / 2), t * 0.32)); }
    const bowl = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), bronze); bowl.position.y = 1.55; tg.add(bowl);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.3, 20, 6, true), flameMat); flame.position.y = 1.88 + 0.65 - 0.1; tg.add(flame);
    const flame2 = flame.clone(); flame2.rotation.y = 1.2; flame2.scale.set(0.7, 0.8, 0.7); flame2.position.y -= 0.1; tg.add(flame2);
    const fl = new THREE.PointLight(new THREE.Color(1.0, 0.55, 0.22), 90, 26, 2); fl.position.set(0, 2.4, 0); tg.add(fl);
    tg.traverse((o) => { if (o.isMesh && o.material !== flameMat) o.castShadow = true; });
    group.add(tg); tripods.push(fl);
    colliders.cyls.push([x, z, 0.45]);
  }
  group.userData = { keraunos, kLight, kPos, flameMat, tripods, colliders };
  group.userData.update = (t) => {
    keraunos.position.set(kPos.x, kPos.y + 0.12 * Math.sin(t * 0.9), kPos.z);
    keraunos.rotation.set(0.25 * Math.sin(t * 0.4), t * 0.35, Math.PI / 2);
    kLight.intensity = 70 * (0.92 + 0.08 * Math.sin(t * 5.1) * Math.sin(t * 2.3));
    flameMat.uniforms.time.value = t;
    tripods.forEach((l, i) => (l.intensity = 90 * (0.82 + 0.18 * Math.sin(t * (19 + i * 4)) * Math.sin(t * 6.7 + i))));
  };
  return group;
}
