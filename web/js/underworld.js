// The way down to Hades (walk mode).
//  - On the island: a cave under the western crags above the Dionysian terraces, entered through a Mycenaean
//    doorway (massive jambs, a lintel, the relieving triangle) at the end of a walled dromos. A rock-cut stair runs
//    down into the dark; at its foot the world fades out and you come down into the Underworld.
//  - The Underworld is a scene of its own (its own ground, lights and air; see walk.js for the switch): a vast
//    cavern. From the foot of the stair the road leads to the Styx, where Charon's boat waits at the jetty and
//    ferries whoever steps aboard; on the far bank Cerberus watches the bronze gates in the Cyclopean wall; beyond
//    them lie the Asphodel Meadows, where the shades drift, and at the end the palace of Hades and Persephone,
//    the two enthroned, a pomegranate tree at the door, the springs of Lethe (by the white cypress) and of Memory.
//    Along the east side the Phlegethon flows, a river of fire.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, snoise } from './noise.js';
import { NOISE } from './glsl.js';
import { MAPS_GLSL, mapUniforms } from './terrain.js';
import { flutedShaft, capital } from './ruins.js';
import { cerberusGeometry, cerberusHead, CERB_NECKS, CERB_EYES, charonGeometry, CHARON_EYES, shadeGeometry, hadesGeometry, persephoneGeometry } from './figures.js';

const PI = Math.PI;
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------------ the cave on the island
export const CAVE = { x1: -195.5, x0: -228.5, z: 218, hw: 2.4, y1: 1346.3, tread: 0.55, rise: 0.2 };
const LAND = 2.0;
export const DROMOS = { len: 9.8, hw: 3.72 };   // the paved approach between the dromos walls   // the landing inside the door before the first step
export const caveFloor = (x) => { const s = CAVE.x1 - LAND - x; return s <= 0 ? CAVE.y1 : CAVE.y1 - CAVE.rise * Math.ceil(s / CAVE.tread); };
const caveLine = (x) => CAVE.y1 - Math.max(0, CAVE.x1 - LAND - x) * CAVE.rise / CAVE.tread;

// ------------------------------------------------------------------ the Underworld's ground
const WY = -1.2;                                         // the Styx
const styxZ = (x) => -70 + 6 * Math.sin(x / 45), STYX_HW = 17;
const phlX = (z) => 150 + 10 * Math.sin(z / 40), PHL_HW = 8;
const LAVA_Y = -1.4;
const PALACE = { x: 0, z: 168, w: 36, d: 30 };
const LETHE = { x: -44, z: 126, r: 5 }, MNEMO = { x: 44, z: 126, r: 5 };
const ARRIVE = { x: 0, z: -150, yaw: PI };
const STAIR = { z0: -156, z1: -176, top: 9, end: -184 };
const GATE = { z: -11, t: 6, h: 14, open: 5 };
const JET = { n: -100, n1: -86.5, s: -53.5, s1: -40 };   // jetty extents (z)

function groundH(x, z) {
  let h = 1.0 * snoise(x * 0.012, z * 0.012) + 0.35 * snoise(x * 0.045 + 3.1, z * 0.045 - 1.7);
  // the cavern closes in: the floor climbs into its walls
  const r = Math.hypot(x / 215, (z - 20) / 180), w = Math.max(0, r - 1) * 180;
  h += w * 1.1 + w * w * 0.045 * (1 + 0.35 * snoise(x * 0.025, z * 0.025));
  // the road: level along x = 0
  const ax = Math.abs(x);
  h = mix(0.15 * snoise(z * 0.01, 7.7), h, sstep(4, 13, ax));
  // the palace terrace
  const pd = Math.hypot(x - PALACE.x, (z - PALACE.z) * 0.9);
  h = mix(0, h, sstep(28, 46, pd));
  // the stair cleft in the north wall
  if (z < STAIR.z0 + 4) {
    const line = Math.min(STAIR.top, Math.max(0, (STAIR.z0 - z) * STAIR.top / (STAIR.z0 - STAIR.z1)));
    h = mix(line, h, sstep(3.2, 7, ax));
  }
  // the Styx and the Phlegethon in their beds
  const ds = Math.abs(z - styxZ(x));
  h = mix(h, WY - 3.2, sstep(STYX_HW + 5, STYX_HW - 1.5, ds));
  const dp = Math.abs(x - phlX(z));
  h = mix(h, LAVA_Y - 1.6, sstep(PHL_HW + 4, PHL_HW - 1, dp));
  // the two springs
  for (const s of [LETHE, MNEMO]) { const d = Math.hypot(x - s.x, z - s.z); h = mix(-1.1, h, sstep(s.r - 0.6, s.r + 1.2, d)); }
  return h;
}
const ceilH = (x, z) => 118 - 0.0011 * ((x / 1.1) ** 2 + (z - 20) ** 2) + 9 * snoise(x * 0.01 + 4, z * 0.01) + 3 * snoise(x * 0.045, z * 0.045);

// ------------------------------------------------------------------ shaders
// flames: camera-facing (about the vertical) instanced quads, additive; depth-tested by hand against the scene
const FLAME_VS = /* glsl */`
  attribute vec4 inst; attribute vec4 col;
  varying vec2 vUv; varying vec4 vCol; varying float vZ;
  void main(){
    vUv = uv; vCol = col;
    vec3 camR = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
    vec3 wp = inst.xyz + camR*(uv.x - 0.5)*inst.w*0.9 + vec3(0.,1.,0.)*(uv.y - 0.08)*inst.w*1.7;
    vec4 mv = viewMatrix*vec4(wp, 1.); vZ = -mv.z;
    gl_Position = projectionMatrix*mv;
  }`;
const DEPTH_FS = /* glsl */`
  uniform sampler2D tDepth; uniform vec2 nf; uniform vec2 res;
  float linD(float d){ float z = d*2.-1.; return 2.*nf.x*nf.y/(nf.y+nf.x - z*(nf.y-nf.x)); }
  float sceneDist(){ return linD(texture2D(tDepth, gl_FragCoord.xy/res).r); }
  float h12(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
  float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
`;
const FLAME_FS = DEPTH_FS + /* glsl */`
  uniform float time; varying vec2 vUv; varying vec4 vCol; varying float vZ;
  void main(){
    float sd = sceneDist(); if (vZ > sd + 0.1) discard;
    vec2 p = vUv; float t = time*2.4 + vCol.a*10.;
    float nn = n2(vec2(p.x*4., p.y*3. - t*1.7))*0.6 + n2(vec2(p.x*9. + 3., p.y*6. - t*2.9))*0.4;
    float w = 1. - abs(p.x - 0.5 + (nn - 0.5)*0.3*p.y)*2.;
    float shape = w - p.y*0.9 - (nn - 0.5)*0.55*p.y;
    float a = smoothstep(0.0, 0.25, shape)*smoothstep(0.0, 0.1, p.y)*smoothstep(0., 0.4, sd - vZ + 0.1);
    float core = smoothstep(0.3, 0.75, shape);
    vec3 c = mix(vCol.rgb, vec3(1.0), core*0.55)*(1.2 + core*3.5);
    gl_FragColor = vec4(c*a, 1.);
  }`;
function makeFlames(list, depthU, W, H) {
  const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0));
  g.instanceCount = list.length;
  g.setAttribute('inst', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((f) => [f.x, f.y, f.z, f.s])), 4));
  g.setAttribute('col', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((f, i) => [...f.c, i * 0.37])), 4));
  const m = new THREE.ShaderMaterial({ uniforms: { ...depthU, res: { value: new THREE.Vector2(W, H) }, time: { value: 0 } }, vertexShader: FLAME_VS, fragmentShader: FLAME_FS,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5;
  return mesh;
}
const BLUE = [0.25, 0.55, 1.6], GREEN = [0.4, 1.4, 0.9], ORANGE = [1.6, 0.55, 0.12];

// a standard material whose direct light is cut by the island's terrain shadow (the overworld cave mouth)
function shadowed(td, params) {
  const m = new THREE.MeshStandardMaterial(params);
  const mu = mapUniforms(td);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, mu);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP2;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP2 = (modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP2;\n' + NOISE + MAPS_GLSL + '\nfloat gTS;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ngTS = terrainShadow(vWP2);\ndiffuseColor.rgb *= 0.8 + 0.4*fbm3(vWP2*1.3, 3);')
      .replace('directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow', 'directLight.color *= gTS; directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow');
  };
  m.customProgramCacheKey = () => 'uwshadowed';
  return m;
}
// rough noise-displaced block (rock-cut masonry, boulders)
function rockBox(w, h, d, seed, amp = 0.06) {
  const g = new THREE.BoxGeometry(w, h, d, Math.max(1, Math.round(w * 2)), Math.max(1, Math.round(h * 2)), Math.max(1, Math.round(d * 2)));
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const n = snoise(x * 1.1 + seed, y * 1.1 + z * 0.7) * amp; p.setXYZ(i, x * (1 + n / w), y * (1 + n / h), z * (1 + n / d)); }
  g.computeVertexNormals(); g.translate(0, h / 2, 0);
  return g;
}
const colorize = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g; };

// ------------------------------------------------------------------ setup
export async function setup(ctx) {
  const { td, scene, fxScene, renderer } = ctx;
  const rnd = mulberry32(4040);
  const W0 = ctx.W, H0 = ctx.H;
  const timed = [];                     // materials with a time uniform

  // =========================== the cave mouth on the island ===========================
  CAVE.y1 = td.height(CAVE.x1 + 0.4, CAVE.z) - 0.05;
  const zc = CAVE.z, x1 = CAVE.x1, y1 = CAVE.y1;
  const caveCol = { floors: [], walls: [] };
  {
    const parts = [];
    const put = (g, x, y, z, c, ry = 0) => { if (ry) g.rotateY(ry); g.translate(x, y, z); parts.push(colorize(g, c)); return g; };
    const dark = [0.16, 0.15, 0.145], black = [0.05, 0.045, 0.05], ston = [0.15, 0.142, 0.135];
    // the doorway: jambs, the lintel, the relieving triangle filled with a dark slab, framing courses
    for (const sz of [-1, 1]) {
      put(rockBox(3.8, 5.2, 1.75, 1 + sz, 0.05), x1 - 1.3, y1 - 1.2, zc + sz * 3.12, ston);
      caveCol.walls.push([x1 - 3.2, x1 + 0.6, zc + (sz > 0 ? 2.25 : -4.0), zc + (sz > 0 ? 4.0 : -2.25), y1 - 2, y1 + 6]);
      put(rockBox(3.6, 3.8, 2.7, 3 + sz, 0.08), x1 - 1.6, y1 + 5.3, zc + sz * 3.9, ston);
    }
    put(rockBox(4.2, 1.45, 8.8, 7, 0.04), x1 - 1.3, y1 + 4.0, zc, ston);
    {
      const s = new THREE.Shape(); s.moveTo(-2.55, 0); s.lineTo(2.55, 0); s.lineTo(0, 2.7); s.closePath();
      const tri = new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelEnabled: false }); tri.rotateY(PI / 2); tri.translate(0, 0, 0);
      put(tri, x1 + 0.05, y1 + 5.45, zc, black);
      const tri2 = new THREE.ExtrudeGeometry(s, { depth: 3.0, bevelEnabled: false }); tri2.rotateY(PI / 2); tri2.scale(1, 1.25, 1.25);
      put(tri2, x1 - 3.0, y1 + 5.3, zc, ston);
    }
    // threshold
    put(new THREE.BoxGeometry(1.2, 0.3, 4.6), x1 - 0.2, y1 - 0.25, zc, ston);
    // the dromos is paved level with the threshold (the hill's slope is cut away between its walls)
    for (let k = 0; k < 13; k++) for (let j = 0; j < 5; j++) {
      const w = 1.52, d = (2 * DROMOS.hw) / 5, v = 0.36 + 0.05 * Math.sin(k * 3.1 + j * 1.7);
      put(new THREE.BoxGeometry(w * 0.97, 0.6, d * 0.96), x1 + 0.1 + (k + 0.5) * (DROMOS.len / 13), y1 - 0.6 - 0.02 * ((k + j) % 2), zc - DROMOS.hw + (j + 0.5) * d, [v, v * 0.9, v * 0.8]);
    }
    // the dromos: two walls of great blocks stepping down towards the apron
    for (const sz of [-1, 1]) for (let k = 0; k < 6; k++) {
      const h = k < 5 ? 4.3 + 0.2 * Math.sin(k * 2.1) : 3.0, xa = x1 + 0.6 + k * 1.5;
      const gy = Math.min(td.height(xa + 0.75, zc + sz * 4.4), y1);
      put(rockBox(1.55, h + (y1 - gy) + 0.8, 1.4, k * 3 + sz, 0.07), xa + 0.75, gy - 0.8, zc + sz * 4.4, ston);
      caveCol.walls.push([xa, xa + 1.5, zc + sz * 4.4 - 0.7, zc + sz * 4.4 + 0.7, gy - 1, y1 + h]);
    }
    // two black stelae with bronze bowls of blue fire at the mouth of the dromos
    const flames = [];
    for (const sz of [-1, 1]) {
      const sx = x1 + 10.2, sz2 = zc + sz * 4.4, gy = td.height(sx, sz2) - 0.1;
      put(rockBox(0.8, 2.6, 0.8, 11 + sz, 0.03), sx, gy, sz2, black);
      const bowl = new THREE.CylinderGeometry(0.55, 0.3, 0.35, 16); put(bowl, sx, gy + 2.75, sz2, [0.3, 0.2, 0.12]);
      caveCol.walls.push([sx - 0.45, sx + 0.45, sz2 - 0.45, sz2 + 0.45, gy - 1, gy + 3]);
      flames.push({ x: sx, y: gy + 2.85, z: sz2, s: 0.9, c: BLUE });
    }
    // torches inside the door
    for (const sz of [-1, 1]) {
      const tx = x1 - 3.6, tz = zc + sz * 2.05, ty = caveFloor(tx) + 2.3;
      const br = new THREE.CylinderGeometry(0.06, 0.04, 0.5, 6); br.rotateX(sz * 0.5); put(br, tx, ty - 0.2, tz, [0.15, 0.1, 0.06]);
      flames.push({ x: tx, y: ty + 0.05, z: tz - sz * 0.1, s: 0.42, c: BLUE });
    }
    // the stair, cut in the rock
    const nSt = Math.ceil((CAVE.x1 - LAND - (CAVE.x0 - 8)) / CAVE.tread);
    put(new THREE.BoxGeometry(LAND + 0.2, 1, CAVE.hw * 2 + 0.6), x1 - LAND / 2, y1 - 1, zc, dark);
    for (let k = 0; k < nSt; k++) {
      const xa = CAVE.x1 - LAND - (k + 1) * CAVE.tread, top = caveFloor(xa + 0.01);
      const ao = Math.exp(-Math.max(0, CAVE.x1 - xa - 1.5) / 6.0);
      put(new THREE.BoxGeometry(CAVE.tread + 0.01, 1.2, CAVE.hw * 2 + 0.3), xa + CAVE.tread / 2, top - 1.2, zc, dark.map((v) => v * ao));
    }
    // the tunnel: a rough vault, dimming into the dark
    const xs = [], ringN = 30, pos = [], col = [], idx = [];
    for (let x = x1 + 0.3; x > CAVE.x0 - 9; x -= 0.45) xs.push(x);
    xs.forEach((x, i) => {
      const depth = x1 - x, V = mix(4.55, 3.5, sstep(1, 6, depth)), fl = caveLine(x) - 0.05;
      const ao = Math.max(0.0, Math.exp(-Math.max(0, depth - 1.5) / 6.0));
      for (let j = 0; j <= ringN; j++) {
        const ph = -0.3 + (PI + 0.6) * j / ringN;
        const n = 1 + 0.1 * snoise(x * 0.45, ph * 2.1) + 0.05 * snoise(x * 1.4 + 9, ph * 5.0);
        const zz = zc - Math.cos(ph) * (CAVE.hw + 0.4) * n, yy = fl + (ph > 0 && ph < PI ? Math.sin(ph) * V * n : Math.sin(ph) * 0.9);
        pos.push(x, yy, zz);
        const v = (0.36 + 0.12 * snoise(x * 0.8, ph * 3)) * ao;
        col.push(v, v * 0.96, v * 0.93);
      }
    });
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ringN; j++) { const a = i * (ringN + 1) + j, b = a + 1, c = a + ringN + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    const tube = new THREE.BufferGeometry(); tube.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); tube.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); tube.setIndex(idx); tube.computeVertexNormals();
    parts.push(tube.toNonIndexed());
    const end = new THREE.PlaneGeometry(9, 9); end.rotateY(PI / 2); put(end, CAVE.x0 - 8.8, caveLine(CAVE.x0 - 8.8), zc, [0, 0, 0]);
    const mat = shadowed(td, { vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide, envMap: ctx.envMap, envMapIntensity: 0.8 });
    const m = new THREE.Mesh(mergeGeometries(parts), mat); m.receiveShadow = true; m.castShadow = true; scene.add(m);
    const fl = makeFlames(flames, ctx.depthU, W0, H0); fxScene.add(fl); timed.push(fl.material);
    // the island's terrain opens where the tunnel runs into the hill
    const tm = ctx.terrain.material;
    tm.userData.cave.caveA.value.set(CAVE.x0 - 9, x1, zc, CAVE.hw + 0.05);
    tm.userData.cave.caveB.value.set(y1, CAVE.rise / CAVE.tread, 4.75, 1);
    tm.userData.cave.caveC.value.set(x1 + DROMOS.len, DROMOS.hw, 0, 0);
  }

  // =========================== the Underworld ===========================
  const U = new THREE.Scene(), UF = new THREE.Scene();
  // an environment for reflections: black below, a faint violet vault, the fire-river's glow in the east
  const envTex = (() => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#1c1a2a'); gr.addColorStop(0.5, '#0d0c12'); gr.addColorStop(1, '#030303'); g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
    const glow = (x, y, r, col) => { const rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, col); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.fillRect(0, 0, 256, 128); };
    glow(64, 66, 60, 'rgba(255,110,30,0.55)'); glow(128, 70, 40, 'rgba(70,120,255,0.25)'); glow(200, 64, 40, 'rgba(70,120,255,0.2)');
    const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
    const pm = new THREE.PMREMGenerator(renderer); const e = pm.fromEquirectangular(t).texture; pm.dispose(); return e;
  })();
  const M = {
    rock: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0, envMap: envTex, envMapIntensity: 0.3 }),
    stone: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, envMap: envTex, envMapIntensity: 0.12 }),
    black: new THREE.MeshStandardMaterial({ color: new THREE.Color(0.035, 0.032, 0.04), roughness: 0.16, metalness: 0, envMap: envTex, envMapIntensity: 1.2 }),
    darkBronze: new THREE.MeshStandardMaterial({ color: new THREE.Color(0.16, 0.12, 0.1), roughness: 0.34, metalness: 1, envMap: envTex, envMapIntensity: 1.8 }),
    bronze: new THREE.MeshStandardMaterial({ color: new THREE.Color(0.5, 0.33, 0.18), roughness: 0.42, metalness: 1, envMap: envTex, envMapIntensity: 1.6 }),
    gold: new THREE.MeshStandardMaterial({ color: new THREE.Color(1.0, 0.75, 0.38), roughness: 0.28, metalness: 1, envMap: envTex, envMapIntensity: 1.8 }),
    wood: new THREE.MeshStandardMaterial({ color: new THREE.Color(0.08, 0.055, 0.04), roughness: 0.8, metalness: 0, envMap: envTex, envMapIntensity: 0.5 }),
    dog: new THREE.MeshStandardMaterial({ color: new THREE.Color(0.03, 0.026, 0.026), roughness: 0.48, metalness: 0.15, envMap: envTex, envMapIntensity: 1.0 }),
    pale: new THREE.MeshStandardMaterial({ color: new THREE.Color(0.75, 0.72, 0.68), roughness: 0.38, metalness: 0, envMap: envTex, envMapIntensity: 0.8 }),
    cloak: new THREE.MeshStandardMaterial({ color: new THREE.Color(0.025, 0.025, 0.03), roughness: 0.95, metalness: 0, envMap: envTex, envMapIntensity: 0.4 }),
    eye: new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 1.1, 0.25) }),
    ghostEye: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 2.6, 2.2) }),
    fruit: new THREE.MeshStandardMaterial({ color: new THREE.Color(0.5, 0.04, 0.04), roughness: 0.35, emissive: new THREE.Color(0.9, 0.05, 0.05), envMap: envTex }),
    leaf: new THREE.MeshStandardMaterial({ color: new THREE.Color(0.04, 0.07, 0.04), roughness: 0.8, envMap: envTex, envMapIntensity: 0.5 }),
    whiteTree: new THREE.MeshStandardMaterial({ color: new THREE.Color(0.8, 0.82, 0.86), roughness: 0.7, emissive: new THREE.Color(0.05, 0.06, 0.08), envMap: envTex }),
  };
  // black marble: pale veins
  M.black.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP3;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP3 = (modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP3;\n' + NOISE).replace('#include <map_fragment>', `#include <map_fragment>
      { vec3 q = vWP3*0.35; float w = fbm3(q*0.7, 4);
        float v = pow(1.0 - abs(sin((q.x*0.9 + q.y*1.3 + q.z*0.7)*1.6 + w*10.0)), 14.0);
        float v2 = pow(1.0 - abs(sin((q.x*-0.5 + q.y*0.8 + q.z*1.1)*3.3 + fbm3(q*1.4 + 5., 3)*8.0)), 30.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.28, 0.27), pow(v, 2.5)*0.3 + v2*0.12); }`);
  };
  M.black.customProgramCacheKey = () => 'uwblack';

  // ---------- ground & vault ----------
  const X0 = -300, X1 = 300, Z0 = -262, Z1 = 300, ST = 2;
  {
    const nx = Math.round((X1 - X0) / ST) + 1, nz = Math.round((Z1 - Z0) / ST) + 1;
    const pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = X0 + i * ST, z = Z0 + j * ST, h = groundH(x, z), k = (j * nx + i) * 3;
      pos[k] = x; pos[k + 1] = h; pos[k + 2] = z;
      const sl = Math.min(1, Math.abs(groundH(x + 1, z) - groundH(x - 1, z)) / 2 + Math.abs(groundH(x, z + 1) - groundH(x, z - 1)) / 2);
      const nz1 = 0.5 + 0.5 * snoise(x * 0.08, z * 0.08), nz2 = 0.5 + 0.5 * snoise(x * 0.3 + 5, z * 0.3);
      let c = [0.1, 0.088, 0.08].map((v) => v * (0.75 + 0.5 * nz1) * (0.85 + 0.3 * nz2));
      const meadow = sstep(-14, -2, z) * sstep(150, 132, z) * sstep(140, 120, Math.abs(x - 10));
      c = c.map((v, q) => mix(v, [0.12, 0.12, 0.105][q] * (0.8 + 0.4 * nz1), meadow * 0.8));
      const fire = sstep(PHL_HW + 30, PHL_HW, Math.abs(x - phlX(z)));
      c = c.map((v, q) => mix(v, [0.2, 0.08, 0.04][q] * (0.7 + 0.6 * nz2), fire * 0.85));
      const wet = sstep(STYX_HW + 8, STYX_HW - 2, Math.abs(z - styxZ(x)));
      c = c.map((v) => v * (1 - 0.45 * wet));
      const road = sstep(3.4, 2.2, Math.abs(x)) * (1 - wet) * sstep(STAIR.z0 + 2, STAIR.z0 + 6, z);
      c = c.map((v, q) => mix(v, [0.2, 0.19, 0.175][q] * (0.85 + 0.3 * nz2), road * 0.9));
      c = c.map((v, q) => mix(v, [0.12, 0.11, 0.11][q], sl * 0.7));
      col.set(c, k);
    }
    const idx = [];
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, M.rock); m.frustumCulled = false; U.add(m);
    // the vault: dark rock high overhead, with stalactites
    const cs = 6, cx = Math.round((X1 - X0) / cs) + 1, cz = Math.round((Z1 - Z0) / cs) + 1;
    const cp = new Float32Array(cx * cz * 3), cc = new Float32Array(cx * cz * 3);
    for (let j = 0; j < cz; j++) for (let i = 0; i < cx; i++) {
      const x = X0 + i * cs, z = Z0 + j * cs, k = (j * cx + i) * 3; cp[k] = x; cp[k + 1] = Math.max(ceilH(x, z), groundH(x, z) + 1); cp[k + 2] = z;
      const glow = sstep(80, 0, Math.abs(x - phlX(z)));
      cc.set([0.1 + 0.25 * glow, 0.09 + 0.08 * glow, 0.1], k);
    }
    const ci = [];
    for (let j = 0; j < cz - 1; j++) for (let i = 0; i < cx - 1; i++) { const a = j * cx + i, b = a + 1, c = a + cx, d = c + 1; ci.push(a, b, c, b, d, c); }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.BufferAttribute(cp, 3)); cg.setAttribute('color', new THREE.BufferAttribute(cc, 3)); cg.setIndex(ci); cg.computeVertexNormals();
    const stal = [];
    for (let k = 0; k < 260; k++) {
      const x = X0 + 30 + rnd() * (X1 - X0 - 60), z = Z0 + 30 + rnd() * (Z1 - Z0 - 60), top = ceilH(x, z); if (top < groundH(x, z) + 30) continue;
      const len = 6 + rnd() * 22, r = 1.2 + rnd() * 2.2;
      const c = new THREE.ConeGeometry(r, len, 7); c.rotateX(PI); c.translate(x, top - len / 2 + 1, z); stal.push(colorize(c, [0.11, 0.1, 0.105]));
    }
    const vm = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.1, 0.095, 0.1), roughness: 0.95, envMap: envTex, envMapIntensity: 0.5, emissive: 0xffffff });
    vm.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 glow; varying vec3 vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vGlow;');
    };
    const vg = mergeGeometries([cg.toNonIndexed(), ...stal]);
    { const p = vg.attributes.position, gl = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), y = p.getY(i); const f = sstep(110, 0, Math.abs(x - phlX(z))) * (0.6 + 0.4 * snoise(x * 0.03, z * 0.03)); const low = sstep(90, 20, y);
        gl.set([0.012 + 0.22 * f * f + 0.01 * low, 0.011 + 0.06 * f * f, 0.016], i * 3); }
      vg.setAttribute('glow', new THREE.BufferAttribute(gl, 3)); vg.deleteAttribute('color'); }
    const vault = new THREE.Mesh(vg, vm); vault.frustumCulled = false; U.add(vault);
  }

  // ---------- builders ----------
  const parts = { stone: [], black: [], bronze: [], gold: [], wood: [] };
  const P = (kind, g, x, y, z, ry = 0, c = [0.4, 0.38, 0.36]) => { if (ry) g.rotateY(ry); g.translate(x, y, z); parts[kind].push(kind === 'stone' ? colorize(g, c) : (() => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g; })()); return g; };
  const floors = [], walls = [], cyls = [];
  const flames = [], lights = [];
  const light = (x, y, z, c, I, d = 60) => { const l = new THREE.PointLight(new THREE.Color(...c), I, d, 1.6); l.position.set(x, y, z); U.add(l); lights.push(l); return l; };
  const brazier = (x, z, h = 1.6, s = 1.0, c = BLUE) => {
    const gy = groundH(x, z) - 0.1;
    P('black', new THREE.CylinderGeometry(0.32 * s, 0.45 * s, h, 12).translate(0, h / 2, 0), x, gy, z);
    P('bronze', new THREE.CylinderGeometry(0.7 * s, 0.32 * s, 0.4 * s, 18).translate(0, h + 0.2 * s, 0), x, gy, z);
    flames.push({ x, y: gy + h + 0.32 * s, z, s: 1.2 * s, c });
    cyls.push([x, z, 0.6 * s, gy - 1, gy + h + 0.4]);
  };

  // ---------- the arrival: the stair down the cleft, a rough cave mouth at its head ----------
  {
    const n = Math.round((STAIR.z0 - STAIR.z1) / 0.45);
    for (let k = 0; k < n; k++) {
      const za = STAIR.z0 - k * 0.45, top = Math.min(STAIR.top, (k + 1) * STAIR.top / n);
      P('stone', new THREE.BoxGeometry(5.6, 1.4, 0.47), 0, top - 1.4, za - 0.225, 0, [0.3, 0.29, 0.27]);
      floors.push({ box: [-2.8, 2.8, za - 0.45, za], top });
    }
    P('stone', new THREE.BoxGeometry(5.6, 1.4, STAIR.z1 - STAIR.end + 1), 0, STAIR.top - 1.4, (STAIR.z1 + STAIR.end) / 2, 0, [0.3, 0.29, 0.27]);
    floors.push({ box: [-2.8, 2.8, STAIR.end, STAIR.z1], top: STAIR.top });
    // the cleft's walls: great leaning slabs of rock
    for (const sx of [-1, 1]) for (let k = 0; k < 9; k++) {
      const z = STAIR.z0 + 3 - k * 3.4, h = 7 + k * 2.2 + rnd() * 3, gy = groundH(sx * 4.2, z) - 1;
      const g = rockBox(3.4, h, 3.8, k * 7 + sx, 0.5); g.rotateZ(-sx * (0.06 + rnd() * 0.05)); P('stone', g, sx * (4.6 + rnd() * 0.6), Math.min(gy, groundH(0, z)) - 1.5, z, rnd() * 0.3, [0.16, 0.15, 0.15]);
      walls.push([sx > 0 ? 3.0 : -6.2, sx > 0 ? 6.2 : -3.0, z - 1.9, z + 1.9, -5, 60]);
    }
    // the mouth: an arch of boulders and darkness behind
    for (let k = 0; k <= 8; k++) {
      const a = k / 8 * PI, r = 3.6;
      const g = rockBox(2.0, 2.0, 2.4, 40 + k, 0.45); P('stone', g, Math.cos(a) * r, STAIR.top - 0.8 + Math.sin(a) * (r + 0.6), STAIR.end + 1.2, rnd(), [0.14, 0.13, 0.13]);
    }
    const hole = new THREE.PlaneGeometry(9, 9); P('stone', hole, 0, STAIR.top + 3, STAIR.end - 0.5, 0, [0, 0, 0]);
    walls.push([-6, 6, STAIR.end - 6, STAIR.end - 0.4, -5, 60]);
    for (const sx of [-1, 1]) brazier(sx * 3.6, -151, 1.5, 0.9);
    light(0, 4.5, -149, [0.4, 0.6, 1.0], 32, 70);
  }

  // ---------- the Styx: dark water, mist, the jetties, Charon's boat ----------
  const water = (() => {
    const g = new THREE.PlaneGeometry(X1 - X0, 2 * STYX_HW + 16, 200, 20); g.rotateX(-PI / 2); g.translate(0, WY, -70);
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + 6 * Math.sin(p.getX(i) / 45));
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.006, 0.012, 0.014), roughness: 0.07, metalness: 0.0, envMap: envTex, envMapIntensity: 1.0 });
    const tU = { value: 0 }; timed.push({ uniforms: { time: tU } });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.time = tU;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP4;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP4 = (modelMatrix*vec4(transformed,1.)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP4; uniform float time;\n' + NOISE)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec2 q = vWP4.xz*vec2(0.35, 0.5) + vec2(time*0.25, 0.0);
            float e = 0.15; float h0 = fbm2(q, 3), hx = fbm2(q + vec2(e, 0.), 3), hz = fbm2(q + vec2(0., e), 3);
            vec3 wn = normalize(vec3(-(hx - h0)/e*0.25, 1.0, -(hz - h0)/e*0.25));
            normal = normalize((viewMatrix*vec4(wn, 0.)).xyz); }`);
    };
    m.customProgramCacheKey = () => 'styx';
    const mesh = new THREE.Mesh(g, m); U.add(mesh); return mesh;
  })();
  // mist drifting low over the river (fx: depth-faded sheets)
  {
    const g = new THREE.PlaneGeometry(X1 - X0, 2 * STYX_HW + 10, 1, 1); g.rotateX(-PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...ctx.depthU, res: { value: new THREE.Vector2(W0, H0) }, time: { value: 0 } },
      vertexShader: 'varying vec3 vP; varying float vZ; void main(){ vec4 w = modelMatrix*vec4(position,1.); vP = w.xyz; vec4 mv = viewMatrix*w; vZ = -mv.z; gl_Position = projectionMatrix*mv; }',
      fragmentShader: DEPTH_FS + `uniform float time; varying vec3 vP; varying float vZ;
        void main(){ float sd = sceneDist(); if (vZ > sd) discard;
          vec2 q = vP.xz*0.045 + vec2(time*0.02, time*0.006);
          float n = n2(q)*0.55 + n2(q*2.7 + 4.)*0.3 + n2(q*6.1 - time*0.05)*0.15;
          float edge = smoothstep(${(STYX_HW + 6).toFixed(1)}, ${(STYX_HW - 6).toFixed(1)}, abs(vP.z - (-70. + 6.*sin(vP.x/45.))));
          float a = smoothstep(0.35, 0.85, n)*edge*smoothstep(0., 3., sd - vZ)*smoothstep(1.0, 12.0, vZ)*0.32;
          gl_FragColor = vec4(vec3(0.16, 0.2, 0.26)*a, 1.); }`,
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    });
    for (const [y, s] of [[WY + 0.5, 0], [WY + 1.6, 1], [WY + 3.2, 2]]) { const m = new THREE.Mesh(g, mat); m.position.set(0, y, -70); m.frustumCulled = false; m.renderOrder = 2; m.rotation.y = s * 0.002; UF.add(m); }
    timed.push(mat);
  }
  // jetties (dark timber on stone piers) and their braziers
  const deckY = WY + 1.05;
  for (const [za, zb] of [[JET.n, JET.n1], [JET.s, JET.s1]]) {
    P('wood', new THREE.BoxGeometry(4.4, 0.3, zb - za).translate(0, -0.3, 0), 0, deckY, (za + zb) / 2);
    for (let z = za + 1; z < zb; z += 2.6) for (const sx of [-1, 1]) P('wood', new THREE.CylinderGeometry(0.16, 0.18, 5, 8).translate(0, -2.6, 0), sx * 2.0, deckY + 0.5, z);
    floors.push({ box: [-2.2, 2.2, za, zb], top: deckY });
  }
  for (const sx of [-1, 1]) { brazier(sx * 3.6, JET.n - 3, 1.6, 1.0); brazier(sx * 3.6, JET.s1 + 2, 1.6, 1.0); }
  light(0, 4, JET.n - 2, [0.4, 0.6, 1.0], 50, 60);
  // the boat: a long black punt with a high curling prow, a lantern hung from it; Charon at the stern
  const BOAT = { L: 9.2, W: 2.3, zN: JET.n1 + 4.0, zS: JET.s - 4.0, deck: WY + 0.55 };
  const boat = new THREE.Group(); U.add(boat);
  const charonEyes = [];
  {
    const s = new THREE.Shape(); const hl = BOAT.L / 2, hw = BOAT.W / 2;
    s.moveTo(0, hl); s.quadraticCurveTo(hw * 1.15, hl * 0.55, hw, 0); s.quadraticCurveTo(hw, -hl * 0.7, 0.3, -hl); s.lineTo(-0.3, -hl); s.quadraticCurveTo(-hw, -hl * 0.7, -hw, 0); s.quadraticCurveTo(-hw * 1.15, hl * 0.55, 0, hl);
    const hull = new THREE.ExtrudeGeometry(s, { depth: 0.9, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 2 });
    hull.rotateX(PI / 2); hull.translate(0, 0.35, 0);
    const inner = new THREE.BoxGeometry(BOAT.W - 0.5, 0.06, BOAT.L - 2.2); inner.translate(0, -0.2, 0.2);
    const prow = new THREE.TorusGeometry(0.75, 0.13, 8, 20, PI * 1.25); prow.rotateY(PI / 2); prow.translate(0, 1.0, BOAT.L / 2 - 0.2);
    const post = new THREE.CylinderGeometry(0.09, 0.09, 1.4, 8); post.translate(0, 1.15, -BOAT.L / 2 + 0.6);
    const strip = (g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g; };
    boat.add(new THREE.Mesh(mergeGeometries([hull, inner, prow, post].map(strip)), M.wood));
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 3.2, 2.4) }));
    lantern.position.set(0, 0.95, BOAT.L / 2 + 0.45); boat.add(lantern);
    const ll = new THREE.PointLight(new THREE.Color(0.55, 1.0, 0.8), 6, 40, 1.6); ll.position.copy(lantern.position).add(new THREE.Vector3(0, 1.5, 0.6)); boat.add(ll); lights.push(ll);
    const ch = new THREE.Mesh(charonGeometry(), M.cloak); ch.position.set(0, -0.2, -BOAT.L / 2 + 1.0); ch.rotation.y = 0; boat.add(ch);
    for (const e of CHARON_EYES) { const em = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), M.ghostEye); em.position.set(e[0], e[1] - 0.2, e[2] - BOAT.L / 2 + 1.0); boat.add(em); charonEyes.push(em); }
    const pole = new THREE.CylinderGeometry(0.04, 0.05, 6.5, 8); pole.rotateX(0.35); pole.translate(0.33, -0.6 + 1.05, -BOAT.L / 2 + 1.25);
    boat.add(new THREE.Mesh(pole, M.wood));
    boat.position.set(0, BOAT.deck, BOAT.zN);
  }

  // ---------- the far bank: the Cyclopean wall, the bronze gates, Cerberus ----------
  {
    const c0 = [0.15, 0.142, 0.136];
    // one brightness per block (three draws kept so the rest of the realm's random layout stays the same)
    const shade = (c) => { const k = 0.8 + 0.4 * rnd(); rnd(); rnd(); return c.map((v) => v * k); };
    // polygonal masonry: irregular great blocks in courses
    for (let x = -262; x < 262;) {
      const bw = 2.4 + rnd() * 2.2;
      if (Math.abs(x + bw / 2) < GATE.open + 4) { x += bw; continue; }
      let y = groundH(x + bw / 2, GATE.z) - 2;
      const top = GATE.h + 0.5 * snoise(x * 0.1, 3);
      while (y < top) { const bh = 1.6 + rnd() * 1.3; P('stone', rockBox(bw - 0.06, Math.min(bh, top - y) - 0.06, GATE.t, x * 3 + y, 0.18), x + bw / 2, y, GATE.z, 0, shade(c0)); y += bh; }
      x += bw;
    }
    walls.push([-270, -GATE.open - 4, GATE.z - GATE.t / 2, GATE.z + GATE.t / 2, -10, 60], [GATE.open + 4, 270, GATE.z - GATE.t / 2, GATE.z + GATE.t / 2, -10, 60]);
    // the gate towers, the lintel, the doors standing open
    for (const sx of [-1, 1]) {
      P('stone', rockBox(8, GATE.h + 6, 9, 70 + sx, 0.35), sx * (GATE.open + 4), -1.5, GATE.z, 0, [0.12, 0.115, 0.11]);
      walls.push([sx * (GATE.open + 4) - 4, sx * (GATE.open + 4) + 4, GATE.z - 4.5, GATE.z + 4.5, -10, 60]);
      const door = new THREE.BoxGeometry(GATE.open, GATE.h - 2, 0.4); door.translate(sx * GATE.open / 2, (GATE.h - 2) / 2, 0); door.rotateY(-sx * 1.25);
      P('bronze', door, sx * GATE.open, 0, GATE.z + GATE.t / 2, 0);
      for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) { const st = new THREE.SphereGeometry(0.18, 8, 6); st.translate(sx * (0.8 + j * 1.6), 1.6 + k * 2.8, 0.25); st.rotateY(-sx * 1.25); P('gold', st, sx * GATE.open, 0, GATE.z + GATE.t / 2, 0); }
      const [dx, dz] = [sx * GATE.open + Math.cos(-sx * 1.25) * sx * GATE.open / 2, GATE.z + GATE.t / 2 + Math.sin(sx * 1.25) * GATE.open / 2];
      cyls.push([dx, dz, 0.6, -2, 20]);
    }
    P('stone', rockBox(2 * GATE.open + 2, 3, GATE.t + 0.6, 90, 0.1), 0, GATE.h - 2, GATE.z, 0, [0.2, 0.19, 0.19]);
    for (const sx of [-1, 1]) brazier(sx * 7.5, GATE.z - 9, 2.2, 1.2);
    light(0, 6, GATE.z - 12, [0.4, 0.6, 1.0], 90, 80);
    light(13, 9, GATE.z - 26, [1.0, 0.35, 0.25], 45, 30);   // a red glow on the hound
  }
  // Cerberus: sitting beside the road before the gate, three heads that follow the living
  const cerb = { x: 13, z: GATE.z - 18, heads: [], growl: 0 };
  {
    const gy = groundH(cerb.x, cerb.z);
    P('stone', rockBox(9, 1.2, 9, 120, 0.3), cerb.x, gy - 0.6, cerb.z, 0, [0.16, 0.15, 0.15]);
    const body = new THREE.Mesh(cerberusGeometry(), M.dog);
    const grp = new THREE.Group(); grp.position.set(cerb.x, gy + 0.55, cerb.z); grp.rotation.y = PI + 0.35; grp.scale.setScalar(1.55); U.add(grp); grp.add(body);
    const hg = cerberusHead();
    for (const n of CERB_NECKS) {
      const pv = new THREE.Group(); pv.position.set(...n); grp.add(pv);
      const hm = new THREE.Mesh(hg, M.dog); pv.add(hm);
      for (const e of CERB_EYES) { const em = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), M.eye); em.position.set(...e); pv.add(em); }
      pv.userData.base = Math.atan2(n[0], 1.2);   // the side heads look a little outward
      cerb.heads.push(pv);
    }
    cerb.grp = grp; cerb.body = body;
    cyls.push([cerb.x, cerb.z, 4.6, gy - 1, gy + 8]);
  }

  // ---------- the Asphodel Meadows: pale flowers, the shades ----------
  {
    const stalk = new THREE.CylinderGeometry(0.01, 0.015, 0.75, 4); stalk.translate(0, 0.375, 0);
    const fl = [];
    for (let k = 0; k < 9; k++) { const s = new THREE.SphereGeometry(0.026, 5, 3); s.scale(1, 0.5, 1); s.translate(Math.cos(k * 2.4) * 0.04, 0.55 + k * 0.028, Math.sin(k * 2.4) * 0.04); fl.push(s); }
    const leaves = new THREE.ConeGeometry(0.09, 0.35, 5); leaves.translate(0, 0.17, 0);
    const g = mergeGeometries([colorize(stalk, [0.12, 0.13, 0.11]), colorize(leaves, [0.1, 0.12, 0.09]), ...fl.map((q) => colorize(q, [0.62, 0.62, 0.6]))]);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, emissive: new THREE.Color(0.012, 0.014, 0.018), envMap: envTex, envMapIntensity: 0.5 });
    const N = 7000, im = new THREE.InstancedMesh(g, mat, N); let n = 0;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = new THREE.Vector3(), v3 = new THREE.Vector3(), e = new THREE.Euler();
    for (let k = 0; k < N * 3 && n < N; k++) {
      const x = -150 + rnd() * 300, z = -2 + rnd() * 140;
      if (Math.abs(x) < 4.5 || Math.abs(x - phlX(z)) < PHL_HW + 6 || Math.hypot(x - PALACE.x, z - PALACE.z) < 34) continue;
      if (Math.hypot(x - LETHE.x, z - LETHE.z) < 7 || Math.hypot(x - MNEMO.x, z - MNEMO.z) < 7) continue;
      if (snoise(x * 0.04, z * 0.04) < -0.25) continue;                  // clumps and clearings
      const h = groundH(x, z); if (h > 3) continue;
      const sc = 0.7 + rnd() * 0.7;
      e.set((rnd() - 0.5) * 0.25, rnd() * 6.28, (rnd() - 0.5) * 0.25); q.setFromEuler(e); s3.set(sc, sc, sc); v3.set(x, h - 0.05, z);
      im.setMatrixAt(n++, m4.compose(v3, q, s3));
    }
    im.count = n; im.frustumCulled = false; U.add(im);
  }
  const shades = [];
  {
    const g = shadeGeometry();
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...ctx.depthU, res: { value: new THREE.Vector2(W0, H0) }, time: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vZ; varying float vY; void main(){ vec4 w = modelMatrix*vec4(position,1.); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition - w.xyz); vY = position.y; vec4 mv = viewMatrix*w; vZ = -mv.z; gl_Position = projectionMatrix*mv; }',
      fragmentShader: DEPTH_FS + `uniform float time; varying vec3 vN; varying vec3 vV; varying float vZ; varying float vY;
        void main(){ float sd = sceneDist(); if (vZ > sd + 0.05) discard;
          float fr = pow(1.0 - abs(dot(normalize(vN), vV)), 2.0);
          float fade = smoothstep(0.0, 0.7, vY)*(0.75 + 0.25*sin(time*1.3 + vY*4.0));
          float a = (0.18 + 1.1*fr)*fade*smoothstep(1.5, 6.0, vZ)*smoothstep(0., 0.5, sd - vZ + 0.05);
          gl_FragColor = vec4(vec3(0.55, 0.7, 0.85)*a, 1.); }`,
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    });
    timed.push(mat);
    for (let k = 0; k < 26; k++) {
      const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 3; UF.add(m);
      shades.push({ m, cx: (rnd() - 0.5) * 220, cz: 10 + rnd() * 110, ax: 8 + rnd() * 22, az: 6 + rnd() * 14, w: 0.012 + rnd() * 0.02, ph: rnd() * 6.28, s: 0.92 + rnd() * 0.2 });
    }
  }

  // ---------- the palace of Hades and Persephone ----------
  const thrones = {};
  {
    const { x: px, z: pz, w, d } = PALACE, front = pz - d / 2, yP = 2.4;
    // podium and the broad stair
    P('black', new THREE.BoxGeometry(w, yP + 2, d).translate(0, (yP - 2) / 2, 0), px, 0, pz);
    floors.push({ box: [px - w / 2, px + w / 2, front, front + d], top: yP });
    for (let k = 0; k < 8; k++) { const top = yP * (k + 1) / 9, za = front - (8 - k) * 0.5; P('black', new THREE.BoxGeometry(22, top + 2, 0.5).translate(0, top / 2 - 1, 0), px, 0, za - 0.25); floors.push({ box: [px - 11, px + 11, za - 0.5, za], top }); }
    // the front colonnade: eight black Doric columns with gilt capitals
    const Hc = 9.5, R0 = 0.72, R1 = 0.58;
    for (let k = 0; k < 8; k++) {
      const x = px - 15.75 + k * 4.5, z = front + 2.2;
      P('black', flutedShaft(R0, R1, Hc - 0.66, k * 3.3, false), x, yP, z);
      for (const g of capital(R1, 1.3)) P('gold', g, x, yP + Hc - 0.66, z);
      cyls.push([x, z, R0 + 0.1, yP, yP + Hc]);
    }
    // the hall: side and back walls, the roof slab, a frieze of gilt rosettes
    for (const sx of [-1, 1]) { P('black', new THREE.BoxGeometry(1.4, Hc, d - 4).translate(0, Hc / 2, 0), px + sx * (w / 2 - 1.2), yP, pz + 1.5); walls.push([px + sx * (w / 2 - 1.2) - 0.7, px + sx * (w / 2 - 1.2) + 0.7, front + 3.5, front + d, yP - 1, yP + Hc]); }
    P('black', new THREE.BoxGeometry(w - 1, Hc, 1.4).translate(0, Hc / 2, 0), px, yP, front + d - 1.2); walls.push([px - w / 2, px + w / 2, front + d - 1.9, front + d - 0.5, yP - 1, yP + Hc]);
    P('black', new THREE.BoxGeometry(w + 1.2, 1.4, d + 1).translate(0, 0.7, 0), px, yP + Hc, pz);
    P('black', new THREE.BoxGeometry(w + 2, 0.5, d + 2).translate(0, 0.25, 0), px, yP + Hc + 1.4, pz);
    for (let k = 0; k < 18; k++) { const r = new THREE.TorusGeometry(0.32, 0.08, 6, 14); P('gold', r, px - w / 2 + 1.5 + k * (w - 3) / 17, yP + Hc + 0.7, front - 0.52); }
    // pediment, black with a gilt rim
    { const s = new THREE.Shape(); s.moveTo(-w / 2 - 0.6, 0); s.lineTo(w / 2 + 0.6, 0); s.lineTo(0, 4.2); s.closePath(); const pd = new THREE.ExtrudeGeometry(s, { depth: d + 1, bevelEnabled: false }); pd.translate(0, 0, -(d + 1) / 2); P('black', pd, px, yP + Hc + 1.9, pz); }
    // the dais, the thrones, the enthroned king and queen
    const dz = front + d - 7.5, dy = yP + 1.0;
    P('black', new THREE.BoxGeometry(16, 1.0, 7).translate(0, 0.5, 0), px, yP, dz); floors.push({ box: [px - 8, px + 8, dz - 3.5, dz + 3.5], top: dy });
    for (let k = 0; k < 3; k++) { P('black', new THREE.BoxGeometry(10, 0.33 * (k + 1), 0.45).translate(0, 0.165 * (k + 1), 0), px, yP, dz - 3.5 - (3 - k) * 0.45 + 0.22); floors.push({ box: [px - 5, px + 5, dz - 3.5 - (3 - k) * 0.45, dz - 3.5 - (2 - k) * 0.45], top: yP + 0.33 * (k + 1) }); }
    const K = 2.9;   // statue scale: the seated figures ~5.8 m
    // the thrones and the king and queen face the door (north): everything is built facing +z and turned round
    const throne = (x, kind) => {
      const seat = 0.86 * K, R = PI;
      P('black', new THREE.BoxGeometry(1.5 * K * 0.62, seat, 0.75 * K).translate(0, seat / 2, 0.08 * K), x, dy, dz, R);
      P('black', new THREE.BoxGeometry(1.5 * K * 0.62, 2.05 * K, 0.18 * K).translate(0, 1.025 * K, -0.3 * K), x, dy, dz, R);
      for (const sx of [-1, 1]) { P('black', new THREE.BoxGeometry(0.12 * K, 0.42 * K, 0.7 * K).translate(sx * 0.42 * K, seat + 0.21 * K, 0.08 * K), x, dy, dz, R); P('gold', new THREE.SphereGeometry(0.08 * K, 10, 8).translate(sx * 0.42 * K, seat + 0.45 * K, 0.42 * K), x, dy, dz, R); }
      P('gold', new THREE.BoxGeometry(1.5 * K * 0.64, 0.06 * K, 0.2 * K).translate(0, 2.08 * K, -0.3 * K), x, dy, dz, R);
      walls.push([x - 0.5 * K, x + 0.5 * K, dz - 0.5 * K, dz + 0.4 * K, dy - 1, dy + 2.1 * K]);
      thrones[kind] = { x, z: dz };
    };
    const HX = px - 3.4, QX = px + 3.4;
    throne(HX, 'hades'); throne(QX, 'persephone');
    {
      const H = hadesGeometry(), g = H.g.clone().scale(K, K, K); g.rotateY(PI); g.translate(HX, dy, dz); U.add(new THREE.Mesh(g, M.darkBronze));
      // the bident and the crown in gold
      const b = H.bident, bx = HX - b.x * K, bz = dz - b.z * K;
      P('gold', new THREE.CylinderGeometry(0.035 * K, 0.04 * K, b.y1 * K, 8).translate(0, b.y1 * K / 2, 0), bx, dy, bz);
      for (const sx of [-1, 1]) { const t = new THREE.CylinderGeometry(0.025 * K, 0.03 * K, 0.35 * K, 6); t.translate(sx * 0.08 * K, b.y1 * K + 0.12 * K, 0); P('gold', t, bx, dy, bz); P('gold', new THREE.ConeGeometry(0.05 * K, 0.15 * K, 4).translate(sx * 0.08 * K, b.y1 * K + 0.36 * K, 0), bx, dy, bz); }
      P('gold', new THREE.BoxGeometry(0.2 * K, 0.03 * K, 0.04 * K).translate(0, b.y1 * K - 0.04 * K, 0), bx, dy, bz);
      P('gold', new THREE.CylinderGeometry(0.1 * K, 0.098 * K, 0.04 * K, 18, 1, true).translate(0, 1.9 * K, 0.0), HX, dy, dz);
    }
    {
      const Pp = persephoneGeometry(), g = Pp.g.clone().scale(K, K, K); g.rotateY(PI); g.translate(QX, dy, dz);
      const pm = new THREE.Mesh(g, M.pale); U.add(pm);
      const f = Pp.fruit, t = Pp.torch, tx = QX - t[0] * K, tz = dz - t[2] * K;
      const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.05 * K, 14, 10), M.fruit); fruit.position.set(QX - f[0] * K, dy + f[1] * K - 0.01 * K, dz - f[2] * K); U.add(fruit);
      P('gold', new THREE.CylinderGeometry(0.018 * K, 0.014 * K, 0.6 * K, 8), tx, dy + t[1] * K, tz);
      P('gold', new THREE.CylinderGeometry(0.05 * K, 0.025 * K, 0.08 * K, 10), tx, dy + t[1] * K + 0.32 * K, tz);
      flames.push({ x: tx, y: dy + t[1] * K + 0.34 * K, z: tz, s: 0.7, c: [1.6, 0.8, 0.3] });
    }
    light(px, yP + 7, dz - 6, [1.0, 0.75, 0.5], 90, 40);
    for (const sx of [-1, 1]) brazier(px + sx * 9, front - 6, 2.0, 1.3);
    for (const sx of [-1, 1]) light(px + sx * 9, 6, front - 7, [0.45, 0.6, 1.0], 55, 60);
    // the pomegranate tree by the door
    {
      const tx = px - 24, tz = front - 4, gy = groundH(tx, tz) - 0.1;
      P('wood', new THREE.CylinderGeometry(0.22, 0.38, 3.2, 8).translate(0, 1.6, 0), tx, gy, tz);
      for (let k = 0; k < 9; k++) { const a = k * 2.4, r = 1.0 + rnd() * 1.2, y = 3.2 + rnd() * 1.6; const b = new THREE.SphereGeometry(1.1 + rnd() * 0.5, 10, 8); b.scale(1, 0.75, 1); b.translate(tx + Math.cos(a) * r, gy + y, tz + Math.sin(a) * r); const lm = new THREE.Mesh(b, M.leaf); U.add(lm); }
      for (let k = 0; k < 24; k++) { const a = rnd() * 6.28, r = 1.2 + rnd() * 1.6, y = 2.6 + rnd() * 2.6; const fm = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), M.fruit); fm.position.set(tx + Math.cos(a) * r, gy + y, tz + Math.sin(a) * r); U.add(fm); }
      cyls.push([tx, tz, 0.5, gy - 1, gy + 4]);
    }
  }
  // the springs: Lethe beside the white cypress, Memory with a marble lip
  const springs = [];
  for (const s of [LETHE, MNEMO]) {
    const ring = new THREE.TorusGeometry(s.r + 0.2, 0.3, 8, 40); ring.rotateX(PI / 2); P('stone', ring, s.x, -0.2, s.z, 0, s === MNEMO ? [0.7, 0.68, 0.64] : [0.2, 0.2, 0.2]);
    const wtr = new THREE.Mesh(new THREE.CircleGeometry(s.r + 0.1, 40).rotateX(-PI / 2), s === LETHE
      ? new THREE.MeshStandardMaterial({ color: new THREE.Color(0.02, 0.02, 0.025), roughness: 0.05, envMap: envTex, envMapIntensity: 1.4, emissive: new THREE.Color(0.02, 0.03, 0.06) })
      : new THREE.MeshStandardMaterial({ color: new THREE.Color(0.02, 0.05, 0.06), roughness: 0.05, envMap: envTex, envMapIntensity: 1.4, emissive: new THREE.Color(0.05, 0.16, 0.18) }));
    wtr.position.set(s.x, -0.45, s.z); U.add(wtr); springs.push(wtr);
    cyls.push([s.x, s.z, s.r - 0.3, -5, 0.3]);
  }
  {
    // the white cypress
    const tx = LETHE.x - 7, tz = LETHE.z + 2, gy = groundH(tx, tz) - 0.1;
    const tr = new THREE.CylinderGeometry(0.18, 0.3, 4, 8); tr.translate(tx, gy + 2, tz); U.add(new THREE.Mesh(tr, M.whiteTree));
    for (let k = 0; k < 7; k++) { const c = new THREE.ConeGeometry(1.05 - k * 0.11, 3.0, 10); c.translate(tx, gy + 2.6 + k * 1.5, tz); U.add(new THREE.Mesh(c, M.whiteTree)); }
    cyls.push([tx, tz, 0.6, gy - 1, gy + 12]);
    flames.push({ x: MNEMO.x + 4.8, y: groundH(MNEMO.x + 4.8, MNEMO.z) + 1.7, z: MNEMO.z, s: 0.8, c: GREEN });
    P('black', new THREE.CylinderGeometry(0.25, 0.35, 1.6, 10).translate(0, 0.8, 0), MNEMO.x + 4.8, groundH(MNEMO.x + 4.8, MNEMO.z) - 0.05, MNEMO.z);
  }

  // ---------- the Phlegethon: a river of fire ----------
  {
    const len = 520, g = new THREE.PlaneGeometry(2 * PHL_HW + 8, len, 12, 260); g.rotateX(-PI / 2);
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i) + 20; p.setX(i, p.getX(i) + phlX(z)); p.setZ(i, z); p.setY(i, LAVA_Y); }
    const mat = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      vertexShader: 'varying vec3 vP; void main(){ vec4 w = modelMatrix*vec4(position,1.); vP = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
      fragmentShader: `uniform float time; varying vec3 vP;
        float h12(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec2 q = vec2(vP.x*0.22, vP.z*0.08 - time*0.35);
          float n = n2(q)*0.5 + n2(q*2.3 + 7.)*0.3 + n2(q*5.1 - time*0.2)*0.2;
          float crust = smoothstep(0.42, 0.62, n2(q*1.4 + vec2(0., time*0.1))*0.7 + n*0.3);
          float hot = 1.0 - crust;
          vec3 c = mix(vec3(0.05, 0.012, 0.004), vec3(6.0, 1.5, 0.25), hot) + vec3(4.0, 2.4, 0.8)*pow(hot, 6.0);
          gl_FragColor = vec4(c, 1.); }`,
    });
    timed.push(mat);
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; U.add(m);
    for (const z of [-150, -40, 70, 180]) light(phlX(z) - 10, 7, z, [1.0, 0.45, 0.12], 260, 140);
    // sparks and smoke above it: flames standing in the river
    for (let k = 0; k < 40; k++) { const z = -230 + k * 12 + rnd() * 6; flames.push({ x: phlX(z) + (rnd() - 0.5) * 10, y: LAVA_Y - 0.2, z, s: 1.6 + rnd() * 2.2, c: ORANGE }); }
  }

  // ---------- merge, light, finish ----------
  const add = (list, mat) => { if (!list.length) return; const m = new THREE.Mesh(mergeGeometries(list), mat); m.frustumCulled = false; U.add(m); };
  add(parts.stone, M.stone); add(parts.black, M.black); add(parts.bronze, M.bronze); add(parts.gold, M.gold); add(parts.wood, M.wood);
  U.add(new THREE.HemisphereLight(new THREE.Color(0.24, 0.23, 0.34), new THREE.Color(0.09, 0.05, 0.035), 1.25));
  const uwFlames = makeFlames(flames, ctx.depthU, W0, H0); UF.add(uwFlames); timed.push(uwFlames.material);

  // ---------- the realm's interface for walk.js ----------
  const inRiver = (x, z) => Math.abs(z - styxZ(x)) < STYX_HW + 1.5;
  const inFire = (x, z) => Math.abs(x - phlX(z)) < PHL_HW + 1.5;
  const onBoat = (x, z) => Math.abs(x - boat.position.x) < BOAT.W / 2 - 0.15 && Math.abs(z - boat.position.z) < BOAT.L / 2 - 0.5;
  const ferry = { state: 'N', t: 0, wait: 0 };
  const places = [
    { name: '冥界への降り口', x: 0, z: -160, r: 14 },
    { name: 'カロンの渡し舟', test: (p) => onBoat(p.x, p.z) },
    { name: 'ステュクスの渡し', x: 0, z: JET.n - 2, r: 13 },
    { name: 'ステュクス河の向こう岸', x: 0, z: JET.s1, r: 10 },
    { name: 'ケルベロス', x: cerb.x, z: cerb.z, r: 11 },
    { name: '冥府の門', x: 0, z: GATE.z, r: 12 },
    { name: 'ハデスとペルセポネの玉座', x: PALACE.x, z: PALACE.z + 6, r: 12 },
    { name: 'ハデスの宮殿', x: PALACE.x, z: PALACE.z, r: 28 },
    { name: '柘榴の木', x: PALACE.x - 24, z: PALACE.z - 19, r: 6 },
    { name: 'レーテーの泉（忘却）', x: LETHE.x, z: LETHE.z, r: 11 },
    { name: 'ムネモシュネの泉（記憶）', x: MNEMO.x, z: MNEMO.z, r: 10 },
    { name: 'プレゲトン（炎の河）', test: (p) => Math.abs(p.x - phlX(p.z)) < PHL_HW + 22 },
    { name: 'アスポデロスの野', test: (p) => p.z > -2 && p.z < 140 },
    { name: 'ステュクス河', test: (p) => Math.abs(p.z - styxZ(p.x)) < STYX_HW + 12 },
  ];
  const tmpV = new THREE.Vector3();
  const realm = {
    scene: U, fx: UF, arrive: ARRIVE, lights, boat, cerb, M,
    fog: { a: 1 / 260, col: new THREE.Vector3(0.012, 0.013, 0.02) },
    exposure: 1.5,
    height: groundH,
    colliders: { floors, walls, cyls },
    // deep water / fire under foot that a walker may not enter
    deep: (x, z, g) => (inRiver(x, z) && g < WY - 0.4 && !onBoat(x, z)) || (inFire(x, z) && g < LAVA_Y + 0.6),
    why: (x, z) => (inFire(x, z) ? 'プレゲトンの炎は渡れない' : inRiver(x, z) ? 'ステュクスは泳いで渡れない…カロンの舟へ' : ''),
    surface: (x, z) => (Math.abs(x) < 3.2 ? 'stone' : Math.abs(z - styxZ(x)) < STYX_HW + 4 ? 'gravel' : 'gravel'),
    audioPoints: (p) => ({ styx: { x: p.x, y: WY, z: styxZ(p.x) }, fire: { x: phlX(p.z), y: LAVA_Y, z: p.z }, cerb: { x: cerb.x, y: 3, z: cerb.z }, growl: cerb.growl }),
    boatFloor: (x, z) => (onBoat(x, z) ? BOAT.deck + 0.05 : null),
    inReturn: (p) => p.z < STAIR.end + 3.2 && Math.abs(p.x) < 3,
    bound: (x, z) => Math.hypot(x / 290, (z - 20) / 270) < 1,
    ceiling: (x, z) => ceilH(x, z) - 3,
    places(p) {
      for (const s of places) { if (s.test ? s.test(p) : Math.hypot(p.x - s.x, p.z - s.z) < s.r) return s.name; }
      return '冥　界';
    },
    // per frame: the ferry, Cerberus, the shades; moves the player with the boat. Returns a HUD message or ''
    update(dt, t, pl, onMsg) {
      let msg = '';
      // ferry: step aboard and Charon pushes off; the crossing takes about fifteen seconds
      const aboard = !pl.film && onBoat(pl.p.x, pl.p.z) && Math.abs(pl.p.y - (BOAT.deck + 0.05)) < 0.6;
      if (pl.film) {   // the film drives the crossing by its own clock: 0 = north jetty, 1 = south jetty
        const e = Math.min(1, Math.max(0, pl.ferry ?? 0)), s = e * e * (3 - 2 * e);
        boat.position.z = BOAT.zN + (BOAT.zS - BOAT.zN) * s;
        boat.rotation.z = 0.015 * Math.sin(t * 0.9); boat.position.y = BOAT.deck + 0.04 * Math.sin(t * 1.3);
      } else if (ferry.state === 'N' || ferry.state === 'S') {
        ferry.wait = aboard ? ferry.wait + dt : 0;
        if (ferry.wait > 1.4) { ferry.from = ferry.state; ferry.state = 'go'; ferry.t = 0; msg = ferry.from === 'N' ? 'カロンが舟を出す…' : 'カロンが生者の岸へ舟を返す…'; }
      } else {
        ferry.t += dt / 15;
        const a = ferry.from === 'N' ? BOAT.zN : BOAT.zS, b = ferry.from === 'N' ? BOAT.zS : BOAT.zN;
        const e = ferry.t >= 1 ? 1 : ferry.t * ferry.t * (3 - 2 * ferry.t);
        const nz = a + (b - a) * e, dz = nz - boat.position.z;
        if (aboard) { pl.p.z += dz; }
        boat.position.z = nz;
        boat.rotation.z = 0.015 * Math.sin(t * 0.9); boat.position.y = BOAT.deck + 0.04 * Math.sin(t * 1.3);
        if (ferry.t >= 1) { ferry.state = ferry.from === 'N' ? 'S' : 'N'; ferry.wait = -3; boat.position.y = BOAT.deck; msg = ferry.state === 'S' ? '対岸に着いた。冥府の門へ' : '生者の側の岸に着いた'; }
      }
      // Cerberus: the heads turn to whoever comes near; he breathes, and growls when you are close
      const lp = cerb.grp.worldToLocal(tmpV.copy(pl.p).setY(pl.p.y + 1.6));
      const near = Math.hypot(pl.p.x - cerb.x, pl.p.z - cerb.z);
      cerb.heads.forEach((h, i) => {
        const dx = lp.x - h.position.x, dz = lp.z - h.position.z, dy = lp.y - h.position.y;
        const want = near < 45 ? Math.atan2(dx, dz) : h.userData.base + 0.3 * Math.sin(t * 0.3 + i * 2);
        const yaw = Math.max(-1.1, Math.min(1.1, want));
        h.rotation.y += (yaw - h.rotation.y) * (1 - Math.exp(-dt * 2.5));
        const pitch = near < 45 ? Math.max(-0.6, Math.min(0.5, -Math.atan2(dy, Math.hypot(dx, dz)))) : 0.1 * Math.sin(t * 0.5 + i);
        h.rotation.x += (pitch - h.rotation.x) * (1 - Math.exp(-dt * 2.5));
      });
      const br = 1 + 0.018 * Math.sin(t * (near < 15 ? 2.6 : 1.3));
      cerb.body.scale.set(br, 1 + 0.01 * Math.sin(t * (near < 15 ? 2.6 : 1.3)), br);
      cerb.growl = near < 16 ? 1 : 0;
      // the shades drift on slow loops through the meadow
      for (const s of shades) {
        const a = t * s.w + s.ph, x = s.cx + Math.sin(a) * s.ax, z = s.cz + Math.sin(a * 0.7 + 1) * s.az;
        const dx = Math.cos(a) * s.ax, dz = Math.cos(a * 0.7 + 1) * 0.7 * s.az;
        s.m.position.set(x, groundH(x, z) + 0.25 + 0.15 * Math.sin(t * 0.8 + s.ph), z);
        s.m.rotation.y = Math.atan2(dx, dz); s.m.scale.setScalar(s.s);
      }
      for (const m of timed) m.uniforms.time.value = t;
      for (const e of charonEyes) e.visible = true;
      return msg;
    },
    // a map of the realm for the minimap
    mapBase() {
      const R = { x0: X0, x1: X1, z0: Z0, z1: Z1 }, PX = 1.2;
      const Wd = Math.round((R.x1 - R.x0) / PX), Hd = Math.round((R.z1 - R.z0) / PX);
      const c = document.createElement('canvas'); c.width = Wd; c.height = Hd;
      const g = c.getContext('2d'), img = g.createImageData(Wd, Hd), d = img.data;
      for (let j = 0; j < Hd; j++) for (let i = 0; i < Wd; i++) {
        const x = R.x0 + i * PX, z = R.z0 + j * PX, h = groundH(x, z), hx = groundH(x + PX, z) - h, hz = groundH(x, z + PX) - h;
        const shade = Math.max(0, Math.min(1, 0.65 + (-hx * 0.7 - hz * 0.5) / PX * 0.35));
        let col = h > 8 ? [58, 52, 50] : [92, 86, 80];
        if (inRiver(x, z) && h < WY) col = [24, 40, 48];
        if (Math.abs(x - phlX(z)) < PHL_HW && h < LAVA_Y) col = [220, 90, 30];
        if (Math.abs(x) < 2.6 && z > STAIR.z0 && !(inRiver(x, z) && h < WY)) col = [150, 140, 124];
        for (const s of [LETHE, MNEMO]) if (Math.hypot(x - s.x, z - s.z) < s.r) col = s === LETHE ? [30, 30, 36] : [60, 120, 130];
        const k = (j * Wd + i) * 4; d[k] = col[0] * shade; d[k + 1] = col[1] * shade; d[k + 2] = col[2] * shade; d[k + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      g.fillStyle = '#141216'; g.strokeStyle = '#c9a24a'; g.lineWidth = 1.5;
      const bx = (PALACE.x - PALACE.w / 2 - R.x0) / PX, bz = (PALACE.z - PALACE.d / 2 - R.z0) / PX; g.fillRect(bx, bz, PALACE.w / PX, PALACE.d / PX); g.strokeRect(bx, bz, PALACE.w / PX, PALACE.d / PX);
      g.fillStyle = '#2a2624'; g.fillRect(0, (GATE.z - GATE.t / 2 - R.z0) / PX, Wd, GATE.t / PX); g.fillStyle = '#7a5a30'; g.fillRect((-GATE.open - R.x0) / PX, (GATE.z - GATE.t / 2 - R.z0) / PX, 2 * GATE.open / PX, GATE.t / PX);
      return { base: c, region: R, px: PX, marks: [
        { n: '降り口', x: 0, z: STAIR.end + 4, k: 'cave' }, { n: 'ステュクス', x: -60, z: styxZ(-60), k: 'label' },
        { n: '渡し場', x: 0, z: JET.n, k: 'water' }, { n: 'ケルベロス', x: cerb.x, z: cerb.z, k: 'fire' }, { n: '冥府の門', x: 0, z: GATE.z, k: 'ruin' },
        { n: 'ハデスの宮殿', x: PALACE.x, z: PALACE.z, k: 'main' }, { n: 'レーテー', x: LETHE.x, z: LETHE.z, k: 'water' }, { n: 'ムネモシュネ', x: MNEMO.x, z: MNEMO.z, k: 'water' },
        { n: 'プレゲトン', x: phlX(40), z: 40, k: 'label' }, { n: 'アスポデロスの野', x: -70, z: 60, k: 'label' },
      ] };
    },
  };
  ctx.underworld = realm;
  ctx.cave = { ...CAVE, dromos: DROMOS, floor: caveFloor, walls: caveCol.walls, inDromos: (x, z) => x >= CAVE.x1 && x < CAVE.x1 + DROMOS.len && Math.abs(z - CAVE.z) < DROMOS.hw, inTunnel: (x, z) => x < CAVE.x1 && x > CAVE.x0 - 8 && Math.abs(z - CAVE.z) < CAVE.hw };
  window.registerExtra({ update(t) { for (const m of timed) m.uniforms.time.value = t; } });
}
