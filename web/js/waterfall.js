// 天の滝 (walk mode): a volumetric waterfall instead of a painted ribbon.
//  - the lake draws down into a glassy tongue over the lip, then leaves the rock on true ballistic paths
//    (quadratic drag, terminal velocity), each column of the curtain with its own launch speed, so the fall bows out
//  - the curtain has thickness: several nested sheets plus free "horsetail" jets that peel off the edges
//  - the surface pattern is indexed by travel time, so foam ropes advect at the real fall speed and stretch as it
//    accelerates; the curtain aerates from glass to white water and breaks into clumps and holes lower down
//  - wet rock film with trickles behind it, droplets flung from the curtain, a billowing mist cloud at the impact
//    lit by the low sun, and the runoff tumbling down the talus into the gorge until it vanishes into the cloud sea
import * as THREE from 'three';
import { NOISE } from './glsl.js';
import { MAPS_GLSL, mapUniforms } from './terrain.js';
import { mulberry32, snoise } from './noise.js';
import { LAKE, OUTLET_X } from './world.js';

const G = 9.81, VT = 17; // a thin fall breaks into clumps and drops: low terminal speed
const fallY = (t) => (VT * VT / G) * Math.log(Math.cosh(G * t / VT));
const fallV = (t) => VT * Math.tanh(G * t / VT);

const COMMON_GLSL = /* glsl */`
uniform sampler2D tDepth; uniform vec2 nf; uniform vec2 res; uniform sampler2D tSky;
uniform float time; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 camP;
float linD(float d){ float z = d*2.-1.; return 2.*nf.x*nf.y/(nf.y+nf.x - z*(nf.y-nf.x)); }
float sceneDist(){ return linD(texture2D(tDepth, gl_FragCoord.xy/res).r); }
vec2 equiUV(vec3 d){ return vec2(atan(d.z,d.x)*0.15915494+0.5, asin(clamp(d.y,-1.,1.))*0.31830989+0.5); }
vec3 skyAt(vec3 d){ return texture2D(tSky, equiUV(normalize(vec3(d.x, max(d.y, 0.03), d.z)))).rgb; }
// ambient light reaching a surface in the gorge: the cliff hides the western half of the sky
vec3 ambientAt(vec3 n, float occl){
  vec3 up = texture2D(tSky, vec2(0.5, 0.97)).rgb;
  vec3 side = skyAt(vec3(n.x, 0.25, n.z));
  vec3 a = mix(side, up, 0.45);
  return mix(vec3(dot(a, vec3(0.3, 0.5, 0.2))), a, 0.35) * occl;
}
`;

export async function setup(ctx) {
  const { td, fxScene } = ctx;
  const rnd = mulberry32(4242);
  const uni = {
    ...mapUniforms(td), ...ctx.depthU, res: { value: new THREE.Vector2(ctx.W, ctx.H) }, tSky: { value: ctx.skyTex },
    time: { value: 0 }, sunDir: { value: ctx.sunDir }, sunCol: { value: ctx.sunCol }, camP: { value: new THREE.Vector3() },
  };
  const H = (x, z) => td.height(x, z);
  const TOP = LAKE.y + 0.04, DRAW = 0.55; // lake level and the draw-down at the brink

  // ---------- where the water leaves the rock ----------
  const lipX = (z) => { let x = OUTLET_X - 6; while (x < OUTLET_X + 10 && H(x, z) > LAKE.y - 3.0) x += 0.1; return x - 0.3; };
  // half-width of the overflow (the notch), measured at the brink
  let zA = LAKE.z, zB = LAKE.z;
  for (let z = LAKE.z; z > LAKE.z - 30; z -= 0.25) { if (H(OUTLET_X - 4, z) > LAKE.y - 0.25) break; zA = z; }
  for (let z = LAKE.z; z < LAKE.z + 30; z += 0.25) { if (H(OUTLET_X - 4, z) > LAKE.y - 0.25) break; zB = z; }
  const ZC = (zA + zB) / 2, HW = Math.max(2.2, Math.min(3.2, (zB - zA) / 2 - 0.3));

  // a point of the flow: column u ∈ [-1,1], travel time t (t<0: still on the lake, approaching the brink)
  const colParams = (u, layer) => {
    const k = snoise(u * 1.7 + layer * 3.1, 0.37 + layer);
    return {
      v0: 1.7 * (1 - 0.3 * u * u) * (1 + 0.14 * k) * (1 + 0.05 * layer), // critical-depth speed over a ~0.4 m deep spillway
      zw: snoise(u * 2.3 + 9.1, layer * 1.3) * 0.5, // lateral wander amplitude
    };
  };
  const spread = (t) => 0.32 * t + 0.07 * t * t;
  function flowPoint(u, t, layer, out = [0, 0, 0]) {
    const { v0, zw } = colParams(u, layer);
    const z0 = ZC + u * HW;
    const lx = lipX(z0);
    let x, y, z;
    if (t < 0) {
      x = lx + v0 * t * (1 + 0.18 * t); // decelerates backwards: the lake is nearly still a few metres upstream
      y = TOP - DRAW * Math.exp(1.6 * t);
      z = ZC + u * HW * (1 - 0.12 * t);
    } else {
      const out1 = (layer === 3 ? -0.2 : layer === 1 ? 0.25 + 0.12 * t : layer === 2 ? 0.5 + 0.3 * t : 0);
      x = lx + v0 * t + out1;
      y = TOP - DRAW - fallY(t);
      z = ZC + u * (HW + spread(t)) + zw * t * 0.6 + Math.sin(t * 1.3 + u * 5) * 0.15 * t;
    }
    out[0] = x; out[1] = y; out[2] = z; return out;
  }
  // march a column until it strikes the rock
  function impactT(u, layer) {
    const p = [0, 0, 0];
    for (let t = 1.2; t < 8; t += 0.02) { flowPoint(u, t, layer, p); if (H(p[0], p[2]) > p[1] - 0.2) return t; }
    return 8;
  }

  // ---------- geometry builders ----------
  const geos = [];
  const build = (pos, w, k, idx) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(w, 4));
    g.setAttribute('aK', new THREE.Float32BufferAttribute(k, 4));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  const grid = (cols, rows, idx, base) => { for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) { const a = base + j * cols + i, b = a + 1, c = a + cols, d = c + 1; idx.push(a, c, b, b, c, d); } };

  // curtain sheets: 0 core, 3 back (against the rock), 1 middle, 2 front veil
  const SHEETS = [{ layer: 3, dens: 0.4, w: 1.1, seed: 0.71 }, { layer: 0, dens: 0.9, w: 1.0, seed: 0.13 }, { layer: 1, dens: 0.5, w: 1.2, seed: 0.42 }, { layer: 2, dens: 0.38, w: 1.5, seed: 0.89 }];
  let impactPts = [];
  {
    const pos = [], w = [], k = [], idx = [];
    const COLS = 24, ROWS = 170, T0 = -3.0;
    for (const S of SHEETS) {
      const base = pos.length / 3;
      const tEnd = [];
      for (let i = 0; i < COLS; i++) { const u = (i / (COLS - 1) * 2 - 1) * S.w; tEnd.push(impactT(u, S.layer) + 0.25); }
      for (let j = 0; j < ROWS; j++) {
        const s = j / (ROWS - 1);
        for (let i = 0; i < COLS; i++) {
          const uu = i / (COLS - 1) * 2 - 1, u = uu * S.w;
          // dense rows over the brink, stretching out as the water accelerates
          const tl = S.layer === 2 ? 0.35 : S.layer === 1 ? 0.0 : T0;
          const t = tl + (tEnd[i] - tl) * Math.pow(s, 1.35);
          const p = flowPoint(u, t, S.layer);
          // keep clear of the rock: slide outwards where a column grazes the face
          for (let n = 0; n < 40 && t > 0.1 && H(p[0], p[2]) > p[1] - 0.15 && t < tEnd[i] - 0.3; n++) p[0] += 0.25;
          pos.push(p[0], p[1], p[2]);
          const lateralM = (u * (HW + spread(Math.max(t, 0))));
          w.push(t, lateralM, S.seed, 1 - Math.abs(uu));
          k.push(S.dens, 0, S.layer === 3 ? 0.55 : S.layer === 0 ? 0.75 : 1.0, 0);
          if (S.layer === 0 && j === ROWS - 1 && i % 3 === 1) impactPts.push([p[0], p[1], p[2]]);
        }
      }
      grid(COLS, ROWS, idx, base);
    }
    geos.push({ g: build(pos, w, k, idx), order: 2 });
  }

  // horsetail jets peeling off the curtain: real tubes with their own trajectories
  {
    const pos = [], w = [], k = [], idx = [];
    const SEG = 8, ROWS = 110;
    for (let jn = 0; jn < 6; jn++) {
      const side = jn % 2 ? 1 : -1;
      const u = side * (0.5 + rnd() * 0.9);
      const layer = 4 + jn, t0 = 0.25 + rnd() * 1.2;
      const r0 = 0.1 + rnd() * 0.18, kick = 0.3 + rnd() * 0.9, seed = rnd();
      const te = impactT(u, 0) + 0.2;
      const base = pos.length / 3;
      for (let j = 0; j < ROWS; j++) {
        const s = j / (ROWS - 1), t = t0 + (te - t0) * Math.pow(s, 1.25);
        const p = flowPoint(u, t, 0);
        const dt = t - t0; p[0] += kick * dt * 0.5 + 0.4; p[2] += side * dt * (0.15 + 0.25 * seed);
        const r = r0 * (0.4 + 0.6 * Math.min(1, dt * 2)) * (1 + 0.18 * dt);
        for (let i = 0; i < SEG; i++) {
          const a = i / (SEG - 1) * Math.PI * 2;
          pos.push(p[0] + Math.cos(a) * r, p[1], p[2] + Math.sin(a) * r);
          w.push(t, a * r * 1.2 + jn * 7.3, seed, Math.min(1, dt * 3) * (1 - 0.6 * Math.pow(s, 4)));
          k.push(0.85, 0, 1.0, 1);
        }
      }
      grid(SEG, ROWS, idx, base);
    }
    geos.push({ g: build(pos, w, k, idx), order: 3 });
  }

  { const lo = Math.min(...impactPts.map((p) => p[1])); impactPts = impactPts.filter((p) => p[1] < lo + 12); }
  // wet rock film behind the curtain: dark sheen and trickling glints
  {
    const pos = [], w = [], k = [], idx = [];
    const COLS = 40, ROWS = 90;
    const yb = Math.min(...impactPts.map((p) => p[1])) - 4;
    for (let j = 0; j < ROWS; j++) {
      const y = LAKE.y - 0.6 - (LAKE.y - 0.6 - yb) * (j / (ROWS - 1));
      for (let i = 0; i < COLS; i++) {
        const uu = i / (COLS - 1) * 2 - 1, f = (LAKE.y - y) / 100;
        const z = ZC + uu * (HW + 0.8 + f * 5);
        let x = OUTLET_X - 6; while (x < OUTLET_X + 40 && H(x, z) > y) x += 0.2;
        pos.push(x + 0.3, y, z);
        w.push(-y / 3, uu * (HW + 0.8 + f * 5), 0.5, 1 - Math.abs(uu));
        k.push(1, 3, 0.5, 0);
      }
    }
    grid(COLS, ROWS, idx, 0);
    geos.push({ g: build(pos, w, k, idx), order: 1 });
  }

  // runoff: follow the steepest descent from the impact down the talus and the gorge floor
  {
    const ic = impactPts.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]).map((v) => v / impactPts.length);
    const path = [];
    let x = ic[0] + 1, z = ic[2], dx = 1, dz = 0, s = 0;
    for (let i = 0; i < 260; i++) {
      const e = 1.5, gx = (H(x + e, z) - H(x - e, z)) / (2 * e), gz = (H(x, z + e) - H(x, z - e)) / (2 * e), gl = Math.hypot(gx, gz) + 1e-6;
      path.push({ x, z, s, slope: gl, dx, dz });
      if (H(x, z) < 1212) break; // well inside the cloud sea
      dx = dx * 0.82 - gx / gl * 0.18; dz = dz * 0.82 - gz / gl * 0.18; const dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
      x += dx * 0.5; z += dz * 0.5; s += 0.5;
    }
    // smooth the course so the ribbon does not kink
    for (let it = 0; it < 14; it++) for (let i = 1; i < path.length - 1; i++) { path[i].x = (path[i - 1].x + 2 * path[i].x + path[i + 1].x) / 4; path[i].z = (path[i - 1].z + 2 * path[i].z + path[i + 1].z) / 4; }
    const pos = [], w = [], k = [], idx = [];
    const COLS = 16, tImp = impactT(0, 0);
    for (let j = 0; j < path.length; j++) {
      const P = path[j], Q = path[Math.min(path.length - 1, j + 1)], R = path[Math.max(0, j - 1)];
      let tx = Q.x - R.x, tz = Q.z - R.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const width = 2.6 * Math.exp(-P.s / 8) + 1.5 + 0.35 * snoise(P.s * 0.05, 3.3);
      const sl = path.slice(Math.max(0, j - 6), j + 7).reduce((a, q) => a + q.slope, 0) / Math.min(13, path.length);
      for (let i = 0; i < COLS; i++) {
        const uu = i / (COLS - 1) * 2 - 1;
        const px = P.x - tz * uu * width, pz = P.z + tx * uu * width;
        // sit in the channel: never higher than the bed under the centreline
        const hc = H(P.x, P.z), hp = H(px, pz);
        // the water pools in the channel: banks that rise above it stay dry
        const y = hp + 0.3 + 0.9 * Math.min(1, sl);
        pos.push(px, y, pz);
        const bank = Math.max(0, Math.min(1, 1 - (Math.abs(hp - hc) - 1.5) / 1.5));
        // speed ~ 7 m/s on the talus, slower on the floor
        w.push(tImp + P.s / (3 + 5 * Math.min(1, sl)), uu * width, 0.33, (1 - Math.abs(uu)) * bank * Math.min(1, P.s / 8));
        k.push(1, 2, Math.min(1, sl * 1.2) + Math.max(0, 1 - P.s / 18), 0);
      }
    }
    grid(COLS, path.length, idx, 0);
    geos.push({ g: build(pos, w, k, idx), order: 1.5 });
    ctx.waterfallRun = path;
  }

  // ---------- the water material ----------
  const waterMat = new THREE.ShaderMaterial({
    uniforms: uni,
    vertexShader: /* glsl */`
      attribute vec4 aW; attribute vec4 aK; uniform float time;
      varying vec3 vWP; varying vec3 vN; varying vec4 vW; varying vec4 vK;
      void main(){
        vW = aW; vK = aK;
        vec3 p = position;
        // the lower curtain sways in the draught it makes
        float sw = smoothstep(1.0, 5.0, aW.x) * step(aK.y, 1.5);
        p.x += sw * (0.35*sin(time*0.8 + p.y*0.05 + aW.z*6.0) + 0.2*sin(time*1.7 + p.z*0.3));
        p.z += sw * 0.3*sin(time*0.6 + p.y*0.04);
        vec4 w = modelMatrix*vec4(p, 1.); vWP = w.xyz; vN = normalize(mat3(modelMatrix)*normal);
        gl_Position = projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: NOISE + MAPS_GLSL + COMMON_GLSL + /* glsl */`
      varying vec3 vWP; varying vec3 vN; varying vec4 vW; varying vec4 vK;
      void main(){
        float fd = linD(gl_FragCoord.z), sd = sceneDist();
        float kind = vK.y;
        float soft = kind > 2.5 ? clamp((sd - fd + 0.5)*2.0, 0., 1.) : clamp((sd - fd)*(kind > 1.5 ? 0.9 : 0.7), 0., 1.);
        if (soft <= 0.) discard;
        vec3 V = normalize(vWP - camP);
        vec3 N = normalize(vN); if (dot(N, V) > 0.) N = -N;
        float sh = terrainShadow(vWP + vec3(0., 1.5, 0.));
        float tt = vW.x, U = vW.y, s = vW.z*17.3;
        float T = tt - time;                    // material coordinate: moves with the water
        if (kind > 2.5) {
          // wet rock: darkening film with thin trickles catching the sky
          float edge = smoothstep(0.0, 0.45, vW.w + 0.25*(vnoise2(vec2(U*0.3, vWP.y*0.05)) - 0.5));
          float tr = vnoise2(vec2(U*1.8, vWP.y*0.08 + time*0.9)) * vnoise2(vec2(U*0.5 + 3.0, vWP.y*0.15 + time*1.6));
          float glint = smoothstep(0.35, 0.7, tr);
          float fr = 0.04 + 0.96*pow(1. - abs(dot(N, -V)), 5.);
          vec3 refl = skyAt(reflect(V, N));
          float a = 0.38*edge*smoothstep(0.0, 3.0, ${(LAKE.y - 1).toFixed(1)} - vWP.y);
          gl_FragColor = vec4(refl*(fr*0.8 + 0.1)*glint*edge*0.6*soft, a*soft);
          return;
        }
        float ground = step(1.5, kind);
        float aer = ground > 0.5 ? 1.0 : smoothstep(-0.4, 1.4, tt);
        float brk = ground > 0.5 ? 0.0 : smoothstep(0.5, 3.6, tt) * vK.z;
        // flow-aligned density: ropes across the curtain (~1 m), streaks along it that stretch as the water speeds up
        float big = fbm2(vec2(U*0.32 + s, T*0.9), 3);
        float mid = fbm2(vec2(U*1.1 + s*1.3, T*2.8), 3);
        float fine = vnoise2(vec2(U*3.4 + s, T*9.0));
        float rope = 0.5 + 0.5*sin(U*3.1 + big*9.0 + mid*3.0 + s);
        rope = rope*rope;
        float clump = smoothstep(0.35, 0.75, vnoise2(vec2(U*0.45 + s*2.0, T*1.6)));
        float d = big*0.5 + mid*0.45 + rope*0.24 + fine*0.22 + clump*0.25*smoothstep(0.5, 2.5, tt) - 0.3;
        float edge = smoothstep(0.0, 0.3, vW.w + (mid - 0.45)*0.6);
        float a = vK.x * edge;
        float foam, dens;
        if (ground > 0.5) {
          // whitewater over dark running water; rapids where the bed is steep
          float rough = vK.z;
          float fw = fbm2(vec2(U*0.9 + s, T*2.2), 4)*0.8 + 0.3*fine + 0.2*rope;
          foam = smoothstep(0.55 - 0.25*rough, 0.85 - 0.15*rough, fw) * (0.35 + 0.5*rough);
          edge = smoothstep(0.0, 0.45, vW.w + (mid - 0.5)*0.7); a = vK.x * edge;
          dens = 0.6 + 0.4*foam;
          a *= 0.95;
          N = normalize(N + vec3((fine - 0.5)*0.5, 0., (mid - 0.5)*0.5));
        } else {
          float th = mix(0.12, 0.5, brk);
          float cover = smoothstep(th, th + mix(0.28, 0.12, brk), d);
          // lower down the curtain is clumps and mist: keep a faint veil between the clumps
          cover = max(cover, 0.22*brk*smoothstep(0.05, 0.45, d));
          a *= mix(1.0, cover, smoothstep(0.05, 0.7, tt));
          // glassy tongue over the brink: nearly opaque water that turns white as it aerates
          a = mix(0.92*edge*vK.x*smoothstep(-2.2, -1.2, tt), a, smoothstep(-0.25, 0.5, tt));
          dens = smoothstep(0.15, 0.85, d);
          foam = aer;
          N = normalize(N + vec3(0., (fine - 0.5)*0.3, (rope - 0.5)*0.7*(1. - aer*0.5)));
        }
        if (a < 0.004) discard;
        // lighting: multiply-scattered foam (wrap diffuse) + sky; glassy water (Fresnel sky + sun glint)
        vec3 L = sunDir;
        float occl = mix(0.55, 0.95, vK.z) * (ground > 0.5 ? 0.85 : 1.0);
        vec3 amb = ambientAt(N, occl);
        float wrap = pow(clamp(dot(N, L)*0.5 + 0.5, 0., 1.), 1.6);
        float back = pow(max(dot(V, L), 0.), 5.0) * (1.0 - dens*0.6);
        // thick ropes scatter more light back out: brighter; thin veils read grey
        vec3 foamC = vec3(0.9, 0.93, 0.95) * (0.45 + 0.65*dens) * (amb*1.35 + sunCol*sh*wrap*0.9) + sunCol*sh*back*0.9;
        float fr = 0.03 + 0.97*pow(1. - abs(dot(N, -V)), 5.);
        vec3 R = reflect(V, N);
        vec3 glass = mix(vec3(0.012, 0.03, 0.03) + amb*0.05, skyAt(R)*0.9, fr) + sunCol*sh*pow(max(dot(R, L), 0.), 160.)*4.0;
        vec3 col = mix(glass, foamC, foam);
        gl_FragColor = vec4(col*a*soft, a*soft);
      }`,
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const meshes = geos.sort((a, b) => a.order - b.order).map(({ g }, i) => { const m = new THREE.Mesh(g, waterMat); m.frustumCulled = false; m.renderOrder = 10 + i; fxScene.add(m); return m; });

  // ---------- mist: camera-facing puffs billowing out of the impact ----------
  const MN = 520;
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const sp = new Float32Array(MN * 3), ve = new Float32Array(MN * 3), sd = new Float32Array(MN * 4);
  for (let i = 0; i < MN; i++) {
    let p;
    if (i < MN * 0.45) p = impactPts[Math.floor(rnd() * impactPts.length)];
    else { const t = 2.5 + rnd() * (impactT(0, 0) - 2.5); p = flowPoint((rnd() * 2 - 1) * 0.95, t, 1); }
    sp[i * 3] = p[0] + 1; sp[i * 3 + 1] = p[1] + 1; sp[i * 3 + 2] = p[2];
    const a = (rnd() - 0.5) * 2.6;
    const spd = 1.5 + rnd() * 4;
    ve[i * 3] = Math.cos(a) * spd; ve[i * 3 + 1] = 1 + rnd() * 3; ve[i * 3 + 2] = Math.sin(a) * spd;
    sd[i * 4] = rnd(); sd[i * 4 + 1] = rnd(); sd[i * 4 + 2] = rnd(); sd[i * 4 + 3] = i < MN * 0.45 ? 0 : 1;
  }
  quad.setAttribute('aSpawn', new THREE.InstancedBufferAttribute(sp, 3));
  quad.setAttribute('aVel', new THREE.InstancedBufferAttribute(ve, 3));
  quad.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 4));
  quad.instanceCount = MN;
  const mistMat = new THREE.ShaderMaterial({
    uniforms: uni,
    vertexShader: MAPS_GLSL + /* glsl */`
      uniform float time; uniform vec3 camP; uniform vec3 sunDir;
      attribute vec3 aSpawn; attribute vec3 aVel; attribute vec4 aSeed;
      varying vec2 vQ; varying float vA; varying float vLit; varying float vZ; varying vec3 vWP; varying float vSeed;
      void main(){
        float life = mix(5.0, 10.0, aSeed.x) * (aSeed.w > 0.5 ? 0.7 : 1.0);
        float age = mod(time + aSeed.y*37.0, life), u = age/life;
        float k = 0.85;
        vec3 p = aSpawn + aVel*(1.0 - exp(-k*age))/k;
        p += vec3(0.9, 0.0, 0.25)*age + vec3(0., 1.0, 0.)*age*(0.5 + aSeed.z);          // breeze down the gorge, buoyancy
        if (aSeed.w > 0.5) p.y -= age*(3.0 + age*0.6);                                               // curtain spray sinks with the fall
        float size = mix(1.5, 8.0, sqrt(u)) * (0.6 + 0.8*aSeed.z) * (aSeed.w > 0.5 ? 0.6 : 1.0);
        vec3 toC = normalize(camP - p);
        vec3 rt = normalize(cross(vec3(0., 1., 0.), toC)), up = cross(toC, rt);
        float rot = aSeed.x*6.28 + age*0.15*(aSeed.z - 0.5);
        vec2 q = mat2(cos(rot), -sin(rot), sin(rot), cos(rot))*position.xy;
        vec3 wp = p + (rt*q.x + up*q.y)*size;
        vQ = position.xy; vWP = wp; vSeed = aSeed.y;
        vA = smoothstep(0.0, 0.08, u)*pow(1.0 - u, 1.6);
        vLit = terrainShadow(p + vec3(0., 2., 0.));
        vec4 mv = viewMatrix*vec4(wp, 1.); vZ = -mv.z;
        // fade puffs that would fill the screen
        vA *= smoothstep(0.5, 3.0, vZ/size);
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: NOISE + COMMON_GLSL + /* glsl */`
      varying vec2 vQ; varying float vA; varying float vLit; varying float vZ; varying vec3 vWP; varying float vSeed;
      void main(){
        float r = length(vQ); if (r > 1.0) discard;
        float soft = clamp((sceneDist() - vZ)*0.25, 0., 1.);
        float n = fbm2(vQ*2.3 + vSeed*31.0 + time*0.08, 4);
        float m = clamp(n*1.6 - r*r*1.1 + 0.05, 0., 1.);
        float a = vA * m*m * 0.42 * soft;
        if (a < 0.002) discard;
        vec3 V = normalize(vWP - camP);
        float g = 0.6, c = dot(V, sunDir);
        float hg = (1.0 - g*g) / pow(1.0 + g*g - 2.0*g*c, 1.5) * 0.08;
        vec3 col = ambientAt(-V, 0.9)*1.1 + sunCol*vLit*(0.12 + hg*1.3);
        gl_FragColor = vec4(col*a, a);
      }`,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mist = new THREE.Mesh(quad, mistMat); mist.frustumCulled = false; mist.renderOrder = 30; fxScene.add(mist);

  // ---------- droplets flung from the curtain ----------
  const DN = 1000;
  const dg = new THREE.BufferGeometry();
  const dsp = new Float32Array(DN * 3), dve = new Float32Array(DN * 3), dsd = new Float32Array(DN * 2);
  for (let i = 0; i < DN; i++) {
    const edgeBias = rnd() < 0.5;
    const u = edgeBias ? Math.sign(rnd() - 0.5) * (0.75 + rnd() * 0.3) : rnd() * 2 - 1;
    const tImp = impactT(u, 0);
    const near = rnd() < 0.35; // a share bursts up out of the impact
    const t = near ? tImp - 0.05 : 0.4 + rnd() * (tImp - 0.6);
    const p = flowPoint(u, t, 2);
    const vy = -fallV(t);
    dsp.set(p, i * 3);
    if (near) { const a = rnd() * Math.PI * 2; dve.set([3 + Math.cos(a) * 4 + rnd() * 3, 4 + rnd() * 8, Math.sin(a) * 6], i * 3); }
    else dve.set([1 + rnd() * 3.5, vy * (0.6 + rnd() * 0.3) + rnd() * 2, (rnd() - 0.5) * 3 + u * 1.5], i * 3);
    dsd[i * 2] = rnd(); dsd[i * 2 + 1] = rnd();
  }
  dg.setAttribute('position', new THREE.BufferAttribute(dsp, 3));
  dg.setAttribute('aVel', new THREE.BufferAttribute(dve, 3));
  dg.setAttribute('aSeed', new THREE.BufferAttribute(dsd, 2));
  const dropMat = new THREE.ShaderMaterial({
    uniforms: uni,
    vertexShader: MAPS_GLSL + /* glsl */`
      uniform float time; uniform vec2 res; attribute vec3 aVel; attribute vec2 aSeed;
      varying float vA; varying float vLit; varying float vZ;
      void main(){
        float life = 0.9 + aSeed.x*1.3; float age = mod(time + aSeed.y*13.0, life), u = age/life;
        vec3 p = position + aVel*age + vec3(0., -4.9, 0.)*age*age;
        vec4 mv = viewMatrix*vec4(p, 1.); gl_Position = projectionMatrix*mv; vZ = -mv.z;
        float size = 0.05 + 0.09*aSeed.x;
        float px = size*projectionMatrix[1][1]*res.y*0.5/max(vZ, 0.1);
        gl_PointSize = max(px, 1.5);
        vA = smoothstep(0.0, 0.1, u)*(1.0 - u) * min(1.0, px/1.5) * 0.9;
        vLit = terrainShadow(p + vec3(0., 1.0, 0.));
      }`,
    fragmentShader: COMMON_GLSL + /* glsl */`
      varying float vA; varying float vLit; varying float vZ;
      void main(){
        vec2 c = gl_PointCoord - 0.5; float r = length(c); if (r > 0.5) discard;
        float soft = clamp((sceneDist() - vZ)*2.0, 0., 1.);
        float a = vA*smoothstep(0.5, 0.1, r)*soft;
        vec3 col = ambientAt(vec3(1., 0., 0.), 0.9)*1.2 + sunCol*vLit*0.8;
        gl_FragColor = vec4(col*a, a*0.6);
      }`,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const drops = new THREE.Points(dg, dropMat); drops.frustumCulled = false; drops.renderOrder = 25; fxScene.add(drops);

  // the old painted ribbon and its spray give way to this one
  if (ctx.waterfall) ctx.waterfall.visible = false;
  if (ctx.fxSpray) ctx.fxSpray.visible = false;
  ctx.waterfall3d = { meshes, mist, drops, impact: impactPts, lip: [lipX(ZC), TOP, ZC], halfWidth: HW };

  window.registerExtra({
    update(t) { uni.time.value = t; uni.camP.value.copy(ctx.camera.position); },
  });
}
