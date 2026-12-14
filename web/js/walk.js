// OLYMPUS — walk mode. The film's world rendered in real time, explored on foot (or in flight).
import * as THREE from 'three';
import { LAKE, TEMPLE, BRAZIER, PLATEAU, CLOUD, OUTLET_X, THOLOS, STOA } from './world.js';
import { createSky } from './sky.js';
import { TerrainData, buildTerrainMesh, createTerrainMaterial, mapUniforms } from './terrain.js';
import { Post } from './post.js';
import { createCloudMaterial } from './clouds.js';
import { createLake, createWaterfall } from './water.js';
import { buildTemple, buildBrazier, buildSanctum, T as TD } from './temple.js';
import { WalkAudio } from './walkaudio.js';
import { createMinimap } from './minimap.js';

// ------------------------------------------------------------------ settings
const qs = new URLSearchParams(location.search);
const IS_TOUCH = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
// maxH: internal render height (scaled further by the dynamic-resolution step); out: cap on the displayed
// resolution, which the final pass reaches with a bicubic + contrast-adaptive-sharpening upscale
const PRESETS = {
  low: { maxH: 600, out: 1080, sharp: 0.6, samples: 0, shadow: 2048, tres: 640, grass: 0.35, near: [14, 0.5] },
  mid: { maxH: 900, out: 1440, sharp: 0.55, samples: 2, shadow: 2048, tres: 900, grass: 0.7, near: [22, 0.42] },
  high: { maxH: 1260, out: 2160, sharp: 0.5, samples: 4, shadow: 4096, tres: 1200, grass: 1.0, near: [28, 0.38] },
  // film quality: the film's own settings, held fixed (no dynamic resolution), with film-style motion blur
  film: { maxH: 1440, out: 2160, sharp: 0.5, samples: 4, shadow: 4096, tres: 1200, grass: 1.0, near: [30, 0.36], fixed: true, blur: true },
};
const QKEY = qs.get('q') || localStorage.getItem('olympus.quality') || (IS_TOUCH ? 'low' : 'mid');
const Q = PRESETS[QKEY] || PRESETS.mid;
const SCALES = [1.0, 0.9, 0.8, 0.7, 0.6, 0.5];
const EYE = 1.65, RADIUS = 0.35, STEP = 0.62, GRAV = 22, JUMP = 6.8;
const WALK = 4.6, RUN = 10.5, FLY = 28, FLY_FAST = 95;
const SPAWN = { x: 86, z: 0.5, yaw: Math.PI / 2, pitch: 0.02 };   // on the processional way, facing the temple
const BOUNDS = 5200;

const $ = (id) => document.getElementById(id);
const status = (s, p) => { $('status').textContent = s; if (p != null) $('prog').style.width = (p * 100).toFixed(0) + '%'; };
const fail = (msg) => { $('err').textContent = msg; status('', 0); };
document.body.classList.toggle('is-touch', IS_TOUCH);
for (const b of document.querySelectorAll('#quality button')) {
  b.classList.toggle('on', b.dataset.q === QKEY);
  b.onclick = () => { if (b.dataset.q === QKEY) return; localStorage.setItem('olympus.quality', b.dataset.q); const u = new URL(location.href); u.searchParams.set('q', b.dataset.q); location.href = u.toString(); };
}

const EXTRAS = [];
window.registerExtra = (e) => EXTRAS.push(e);
const tick = () => new Promise((r) => setTimeout(r, 0));

// ------------------------------------------------------------------ terrain data (pre-baked)
async function loadTerrain() {
  try {
    const res = await fetch('assets/terrain.bin.gz');
    if (!res.ok) throw new Error(res.status);
    const total = +res.headers.get('content-length') || 5.6e6;
    const reader = res.body.getReader(); const parts = []; let got = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; status('地形データを読み込み中…', 0.05 + 0.3 * Math.min(1, got / total)); }
    let buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
    if (buf[0] === 0x1f && buf[1] === 0x8b) {   // served as a raw .gz file: inflate here
      const ds = new DecompressionStream('gzip');
      buf = new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(ds)).arrayBuffer());
    }
    return TerrainData.fromBaked(buf);
  } catch (e) {
    console.warn('baked terrain unavailable, computing in the browser', e);
    status('地形を生成中（初回のみ・30秒ほど）…', 0.1); await tick();
    const td = new TerrainData(); td.bake(); return td;
  }
}

// ------------------------------------------------------------------ collision world
class Collider {
  constructor(td) { this.td = td; this.grid = new Map(); this.C = 8; this.holes = []; }
  _add(o, x0, x1, z0, z1) {
    for (let i = Math.floor(x0 / this.C); i <= Math.floor(x1 / this.C); i++) for (let j = Math.floor(z0 / this.C); j <= Math.floor(z1 / this.C); j++) {
      const k = i * 100003 + j; let a = this.grid.get(k); if (!a) this.grid.set(k, (a = [])); a.push(o);
    }
  }
  box(x0, x1, z0, z1, y0, y1, surface = 'stone') { this._add({ t: 0, x0, x1, z0, z1, y0, y1, surface }, x0, x1, z0, z1); }
  // floor: the top can be stood on (within fr, default 3/4 of r: rocks are rounded); otherwise a wall
  cyl(x, z, r, y0, y1, floor = false, surface = 'stone', fr = r * 0.75) { this._add({ t: 1, x, z, r, y0, y1, floor, surface, fr }, x - r, x + r, z - r, z + r); }
  near(x, z, rad) {
    const out = new Set();
    for (let i = Math.floor((x - rad) / this.C); i <= Math.floor((x + rad) / this.C); i++) for (let j = Math.floor((z - rad) / this.C); j <= Math.floor((z + rad) / this.C); j++) {
      const a = this.grid.get(i * 100003 + j); if (a) for (const o of a) out.add(o);
    }
    return out;
  }
  // a hole is a stretch of ground cut into the hill (the cave stair): its own floor, no slope to slip on
  hole(x, z) { for (const o of this.holes) if (x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1) return o; return null; }
  terrain(x, z) { const o = this.holes.length && this.hole(x, z); return o ? o.h(x, z) : this.td.meshHeight(x, z); }
  slope(x, z) { if (this.holes.length && this.hole(x, z)) return 0; const e = 0.6, h = (a, b) => this.td.height(a, b); return Math.hypot(h(x + e, z) - h(x - e, z), h(x, z + e) - h(x, z - e)) / (2 * e); }
  inLake(x, z) { return Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.15; }
  // water (or fire) too deep to wade into, for feet that would stand at g
  deep(x, z, g) { return this.inLake(x, z) && g < LAKE.y - 1.05; }
  terrainSurface(x, z, h) {
    if (this.holes.length && this.hole(x, z)) return 'stone';
    if (this.inLake(x, z) && h < LAKE.y - 0.02) return 'water';
    if (Math.hypot(x - TEMPLE.x, z - TEMPLE.z) < 44 || (x > 18 && x < 102 && Math.abs(z) < 7.5)) return 'stone';
    if (this.slope(x, z) > 0.55) return 'gravel';
    return 'grass';
  }
  // standable surface under (x,z) for feet at y
  ground(x, z, y) {
    let h = this.terrain(x, z), surface = 'terrain';
    for (const o of this.near(x, z, 0.5)) {
      if (o.t === 0) { if (x >= o.x0 && x <= o.x1 && z >= o.z0 && z <= o.z1 && o.y1 <= y + STEP && o.y1 > h) { h = o.y1; surface = o.surface; } }
      else if (o.floor && Math.hypot(x - o.x, z - o.z) < o.fr && o.y1 <= y + STEP && o.y1 > h) { h = o.y1; surface = o.surface; }
    }
    if (surface === 'terrain') surface = this.terrainSurface(x, z, h);
    return { h, surface };
  }
  // push a vertical capsule (feet y, height hgt) out of walls; returns true if anything was hit
  push(p, y, hgt) {
    let hit = false;
    for (const o of this.near(p.x, p.z, RADIUS + 1)) {
      if (o.y1 <= y + STEP || o.y0 >= y + hgt) continue;   // steppable or overhead
      if (o.t === 0) {
        const cx = Math.min(Math.max(p.x, o.x0), o.x1), cz = Math.min(Math.max(p.z, o.z0), o.z1);
        let dx = p.x - cx, dz = p.z - cz; const d = Math.hypot(dx, dz);
        if (d < 1e-6) {   // centre inside the box: leave by the nearest face
          const pen = [p.x - o.x0, o.x1 - p.x, p.z - o.z0, o.z1 - p.z]; const m = Math.min(...pen); const k = pen.indexOf(m);
          if (k === 0) p.x = o.x0 - RADIUS; else if (k === 1) p.x = o.x1 + RADIUS; else if (k === 2) p.z = o.z0 - RADIUS; else p.z = o.z1 + RADIUS;
          hit = true;
        } else if (d < RADIUS) { p.x = cx + dx / d * RADIUS; p.z = cz + dz / d * RADIUS; hit = true; }
      } else {
        const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), r = o.r + RADIUS;
        if (d < r) { const k = d > 1e-6 ? r / d : 0; p.x = o.x + (d > 1e-6 ? dx * k : r); p.z = o.z + (d > 1e-6 ? dz * k : 0); hit = true; }
      }
    }
    return hit;
  }
}

// the Underworld: its own ground, rivers and floors; Charon's boat is a floor that moves
class UnderCollider extends Collider {
  constructor(uw) {
    super(null); this.uw = uw;
    const { floors, walls, cyls } = uw.colliders;
    for (const f of floors) { if (f.box) this.box(...f.box, f.top - 3, f.top); else this.cyl(f.x, f.z, f.r, f.top - 3, f.top, true, 'stone', f.r); }
    for (const w of walls) this.box(...w);
    for (const [x, z, r, lo, hi] of cyls) this.cyl(x, z, r, lo, hi);
  }
  terrain(x, z) { return this.uw.height(x, z); }
  slope(x, z) { const e = 0.6, h = this.uw.height; return Math.hypot(h(x + e, z) - h(x - e, z), h(x, z + e) - h(x, z - e)) / (2 * e); }
  inLake() { return false; }
  deep(x, z, g) { return this.uw.deep(x, z, g); }
  terrainSurface(x, z) { return this.uw.surface(x, z); }
  ground(x, z, y) {
    const r = super.ground(x, z, y), b = this.uw.boatFloor(x, z);
    return b !== null && b <= y + STEP && b > r.h ? { h: b, surface: 'stone' } : r;
  }
}

function buildColliders(col, ctx) {
  const { L, Wd, step, nSteps, y0, yA, cella } = TD;
  const cx = TEMPLE.x, cz = TEMPLE.z, base = TEMPLE.y + 0.05;
  // crepidoma: three steps of 0.55 m + the stylobate
  const f0 = L / 2 + step * nSteps + 0.1, g0 = Wd / 2 + step * nSteps + 0.1;
  col.box(cx - f0, cx + f0, cz - g0, cz + g0, base - 3, base);
  for (let s = 0; s < nSteps; s++) { const e = (nSteps - s) * 0.75; col.box(cx - L / 2 - e, cx + L / 2 + e, cz - Wd / 2 - e, cz + Wd / 2 + e, base - 3, base + step * (s + 1)); }
  // columns
  for (const [x, z] of ctx.temple.userData.colPos) col.cyl(x, z, TD.D * 0.52, y0, yA + 4);
  // cella walls, east doorway (4.8 m) and the antae
  const t = cella.t, X0 = cx + cella.x0, X1 = cx + cella.x1, Z = cella.z, top = yA + 4;
  col.box(X0, X1, cz - Z, cz - Z + t, y0, top); col.box(X0, X1, cz + Z - t, cz + Z, y0, top);
  col.box(X0, X0 + t, cz - Z, cz + Z, y0, top);
  const side = (2 * Z - 4.8) / 2;
  col.box(X1 - t, X1, cz - Z, cz - Z + side, y0, top); col.box(X1 - t, X1, cz + Z - side, cz + Z, y0, top);
  for (const sg of [1, -1]) for (const zz of [-1, 1]) { const ax = cx + sg * (cella.x1 + 1.7), az = cz + zz * (Z - 0.62); col.box(ax - 1.7, ax + 1.7, az - 0.63, az + 0.63, y0, top); }
  // the sanctum: throne platform, throne, inner colonnade, tripods
  const sc = ctx.sanctum.userData.colliders;
  for (const [a, b, c, d, tp] of sc.floors) col.box(a, b, c, d, y0 - 1, tp);
  for (const [a, b, c, d, lo, hi] of sc.walls) col.box(a, b, c, d, lo, hi);
  for (const [x, z, r] of sc.cyls) col.cyl(x, z, r, y0, top);
  // brazier: stepped pedestal + bowl on lion-paw legs
  const by = ctx.td.height(BRAZIER.x, BRAZIER.z);
  [[3.1, 0.25], [2.7, 0.75], [2.2, 1.35], [2.4, 1.575]].forEach(([hw, tp]) => col.box(BRAZIER.x - hw, BRAZIER.x + hw, BRAZIER.z - hw, BRAZIER.z + hw, by - 1, by + tp));
  col.cyl(BRAZIER.x, BRAZIER.z, 1.55, by + 1.5, by + 9);
  // vegetation & boulders
  const v = ctx.vegetation || {};
  for (const c of v.cyp || []) col.cyl(c.x, c.z, 0.55 * c.s, c.y, c.y + 14 * c.s, false, 'grass');
  for (const c of v.pines || []) col.cyl(c.x, c.z, 0.42 * c.s, c.y, c.y + 12 * c.s, false, 'grass');
  for (const r of v.rocks || []) col.cyl(r.x, r.z, 0.92 * r.s, r.y - 1, r.y + 0.62 * r.s, true, 'stone');
  for (const o of v.olives || []) col.cyl(o.x, o.z, 0.42 * o.s, o.y, o.y + 3 * o.s, false, 'grass');
  // ruins: tholos steps (round floors), stoa platform, column stumps, wall courses, fallen drums, votive pedestals
  const R = ctx.ruins;
  if (R) {
    for (const f of R.floors) { if (f.box) col.box(...f.box, f.top - 3, f.top); else col.cyl(f.x, f.z, f.r, f.top - 3, f.top, true, 'stone', f.r); }
    for (const w of R.walls) col.box(...w);
    for (const [x, z, r, lo, hi] of R.cyls) col.cyl(x, z, r, lo, hi);
    for (const [x, z, r, top] of R.rocks) col.cyl(x, z, r, top - 2, top, true, 'stone');
  }
  // the cave to the Underworld: its stair is a hole in the hill; the doorway and the dromos walls
  const cv = ctx.cave;
  if (cv) {
    col.holes.push({ x0: cv.x0 - 9, x1: cv.x1, z0: cv.z - cv.hw, z1: cv.z + cv.hw, h: (x) => cv.floor(x) });
    col.holes.push({ x0: cv.x1, x1: cv.x1 + cv.dromos.len, z0: cv.z - cv.dromos.hw, z1: cv.z + cv.dromos.hw, h: () => cv.y1 });
    // trees and boulders on the hill above must not reach down into the tunnel
    const X0 = cv.x0 - 9, X1 = cv.x1 - 0.5, Z0 = cv.z - cv.hw - 0.6, Z1 = cv.z + cv.hw + 0.6;
    for (const [k, a] of col.grid) col.grid.set(k, a.filter((o) => o.t === 0
      ? !(o.x1 > X0 && o.x0 < X1 && o.z1 > Z0 && o.z0 < Z1)
      : !(o.x + o.r > X0 && o.x - o.r < X1 && o.z + o.r > Z0 && o.z - o.r < Z1)));
    for (const w of cv.walls) col.box(...w);
  }
}

// ------------------------------------------------------------------ input
const input = { f: 0, r: 0, up: 0, run: false, jump: false, fly: false, lookX: 0, lookY: 0, stickX: 0, stickY: 0, touchRun: false };
const keys = new Set();
function bindInput(onToggleFly, onReset, onMute, onPause) {
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'Space') { input.jump = true; e.preventDefault(); }
    if (e.code === 'KeyF') onToggleFly();
    if (e.code === 'KeyR') onReset();
    if (e.code === 'KeyM') onMute();
    if (e.code === 'KeyN') window.__walk?.ctx.minimap?.zoom();
    if (e.code === 'KeyP') { const f = $('fps'); f.style.display = f.style.display === 'block' ? 'none' : 'block'; }
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  addEventListener('mousemove', (e) => { if (document.pointerLockElement) { input.lookX += e.movementX; input.lookY += e.movementY; } });
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && !IS_TOUCH) onPause(); });

  if (!IS_TOUCH) return;
  // touch: left half = floating joystick, right half = look, buttons
  const stick = $('stick'), knob = stick.firstElementChild, tz = $('touch');
  let moveId = null, lookId = null, sx = 0, sy = 0, lx = 0, ly = 0;
  tz.addEventListener('pointerdown', (e) => {
    if (e.target.classList.contains('tbtn')) return;
    if (e.clientX < innerWidth * 0.45 && moveId === null) { moveId = e.pointerId; sx = e.clientX; sy = e.clientY; stick.style.left = sx + 'px'; stick.style.top = sy + 'px'; stick.style.display = 'block'; }
    else if (lookId === null) { lookId = e.pointerId; lx = e.clientX; ly = e.clientY; }
  });
  tz.addEventListener('pointermove', (e) => {
    if (e.pointerId === moveId) {
      let dx = (e.clientX - sx) / 48, dy = (e.clientY - sy) / 48; const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
      input.stickX = dx; input.stickY = -dy; knob.style.transform = `translate(${dx * 34}px, ${dy * 34}px)`;
    } else if (e.pointerId === lookId) { input.lookX += (e.clientX - lx) * 2.2; input.lookY += (e.clientY - ly) * 2.2; lx = e.clientX; ly = e.clientY; }
  });
  const end = (e) => {
    if (e.pointerId === moveId) { moveId = null; input.stickX = input.stickY = 0; stick.style.display = 'none'; knob.style.transform = ''; }
    if (e.pointerId === lookId) lookId = null;
  };
  tz.addEventListener('pointerup', end); tz.addEventListener('pointercancel', end);
  const btn = (id, down, up) => { const b = $(id); b.addEventListener('pointerdown', (e) => { e.stopPropagation(); down(b); }); if (up) { b.addEventListener('pointerup', () => up(b)); b.addEventListener('pointercancel', () => up(b)); } };
  btn('bJump', () => { input.jump = true; });
  btn('bRun', (b) => { input.touchRun = !input.touchRun; b.classList.toggle('on', input.touchRun); });
  btn('bFly', () => onToggleFly());
  btn('bMenu', () => onPause());
  btn('bUp', () => { input.touchUp = 1; }, () => { input.touchUp = 0; });
  btn('bDown', () => { input.touchUp = -1; }, () => { input.touchUp = 0; });
}
function readInput() {
  const k = (c) => keys.has(c);
  input.f = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0) + input.stickY;
  input.r = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0) + input.stickX;
  input.up = (k('Space') || k('KeyE') ? 1 : 0) - (k('KeyC') || k('KeyQ') || k('ControlLeft') ? 1 : 0) + (input.touchUp || 0);
  input.run = k('ShiftLeft') || k('ShiftRight') || input.touchRun || Math.hypot(input.stickX, input.stickY) > 0.97;
}

// ------------------------------------------------------------------ main
async function init() {
  status('レンダラーを準備中…', 0.02); await tick();
  const canvas = $('view');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    if (!renderer.capabilities.isWebGL2) throw new Error('WebGL2');
  } catch (e) { fail('このブラウザでは WebGL2 が使えないため表示できません。最新の Chrome / Edge / Safari / Firefox でお試しください。'); return; }
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;

  let scaleIdx = 0;
  // display (drawing-buffer) size: the screen's real pixels, capped per preset
  const display = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2), vw = innerWidth, vh = innerHeight;
    const h = Math.round(Math.min(Q.out, vh * dpr));
    return [Math.round(h * vw / vh), h];
  };
  // internal render size: what the scene, clouds and post passes are rendered at
  const target = () => {
    const [, dh] = display();
    const h = Math.max(240, Math.round(Math.min(Q.maxH, dh) * SCALES[scaleIdx]));
    return [Math.round(h * innerWidth / innerHeight), h];
  };
  let [W, H] = target(), [DW, DH] = display();
  renderer.setSize(DW, DH, false);

  const scene = new THREE.Scene(), fxScene = new THREE.Scene();
  const sky = createSky(renderer);
  const envMap = new THREE.PMREMGenerator(renderer).fromEquirectangular(sky.texture).texture;
  scene.add(sky.dome);

  const td = await loadTerrain();
  status('地形メッシュを構築中…', 0.4); await tick();
  const terrain = new THREE.Mesh(buildTerrainMesh(td, Q.tres), createTerrainMaterial(td, envMap));
  terrain.receiveShadow = true; terrain.frustumCulled = false; scene.add(terrain);

  const sunDir = new THREE.Vector3(-0.93, 0.205, 0.29).normalize();
  const sun = new THREE.DirectionalLight(sky.sunColor.clone(), 1.0);
  sun.castShadow = true; sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 1200;
  Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95 });
  sun.shadow.bias = -0.00025; sun.shadow.normalBias = 0.04; sun.shadow.radius = 2;
  scene.add(sun, sun.target);

  const near = 0.12, far = 40000;
  const camera = new THREE.PerspectiveCamera(72, W / H, near, far);
  const sunCol = new THREE.Vector3(sky.sunColor.r, sky.sunColor.g, sky.sunColor.b);
  const fogUniforms = { fogA: { value: 1 / 9000 }, fogB: { value: 1 / 900 }, fogH0: { value: 1500 }, fogExt: { value: new THREE.Vector3(0.75, 0.95, 1.25) } };
  const post = new Post(renderer, W, H, { fogUniforms, sunDir, skyTex: sky.texture, sunCol, mapU: mapUniforms(td), samples: Q.samples, motionBlur: 'adaptive', taa: true });
  post.finalMat.uniforms.blurScale.value = 0;
  post.finalMat.uniforms.grainAmt.value = 0.011;
  post.finalMat.uniforms.sCurve.value = 0.3;   // grain is drawn at display resolution: keep it fine and light
  post.finalMat.uniforms.sharp.value = Q.sharp * Math.min(1.5, 1.0 + (DH / H - 1));   // TAA softens a little: sharpen back
  const cloudMat = createCloudMaterial({ camU: post.camU, fogU: fogUniforms, mapU: mapUniforms(td), skyTex: sky.texture, sunDir, sunCol });

  status('神殿と聖火台を建立中…', 0.55); await tick();
  const ctx = { W, H, sunDir, sunCol, skyTex: sky.texture, envMap, td, fogUniforms, depthU: { tDepth: post.camU.tDepth, nf: { value: new THREE.Vector2(near, far) } },
    reflFog: new THREE.Fog(new THREE.Color(0.55, 0.6, 0.68), 300, 9000), camera, scene, fxScene, renderer, post, qs, grassScale: Q.grass, nearGrass: { radius: Q.near[0], spacing: Q.near[1] } };
  const temple = buildTemple(td, ctx); scene.add(temple);
  // walk mode: the cella is a real hall you can enter (the film used a glowing backdrop instead)
  temple.traverse((o) => { if (o.material === temple.userData.innerShade) o.visible = false; });
  const sanctum = buildSanctum(td, ctx); scene.add(sanctum); ctx.sanctum = sanctum;
  const brazier = buildBrazier(td, ctx); scene.add(brazier);
  const lake = createLake(td, ctx); scene.add(lake.mesh);
  const waterfall = createWaterfall(td, ctx); fxScene.add(waterfall);
  Object.assign(ctx, { temple, brazier, lake, waterfall, terrain, sun, sky });

  const stages = [['./vegetation.js', '糸杉とオリーブ、野の花を植えています…', 0.62], ['./ruins.js', '円形神殿と列柱廊の遺跡を据えています…', 0.68], ['./life.js', '鷲と鳩を放っています…', 0.74], ['./fx.js', '炎と大気を灯しています…', 0.8], ['./ambient.js', '蝶と光の粒を放っています…', 0.84], ['./waterfall.js', '天の滝を落としています…', 0.88], ['./snowfields.js', '残雪を置いています…', 0.9], ['./pantheon.js', '神々の祠を祀っています…', 0.92], ['./underworld.js', '冥界への道を拓いています…', 0.95]];
  for (const [mod, msg, p] of stages) { status(msg, p); await tick(); const m = await import(mod); if (m.setup) await m.setup(ctx); }

  const colO = new Collider(td); buildColliders(colO, ctx);
  let col = colO;
  const uw = ctx.underworld, colU = uw ? new UnderCollider(uw) : null;
  const minimap = createMinimap(td, ctx); ctx.minimap = minimap;
  if (uw) minimap.addRealm('under', uw.mapBase());

  // every material uniform that depends on the drawing-buffer size
  const resUniforms = [];
  const scanRes = (root) => root.traverse((o) => { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) if (m?.uniforms?.res?.value?.isVector2) resUniforms.push(m.uniforms.res); });
  scanRes(scene); scanRes(fxScene); if (uw) { scanRes(uw.scene); scanRes(uw.fx); }
  const resize = () => {
    [W, H] = target(); [DW, DH] = display();
    renderer.setSize(DW, DH, false); post.setSize(W, H);
    post.finalMat.uniforms.sharp.value = Q.sharp * Math.min(1.5, 1.0 + (DH / H - 1));   // TAA softens a little: sharpen back
    lake.rt.setSize(Math.ceil(W / 2), Math.ceil(H / 2));
    for (const u of resUniforms) u.value.set(W, H);
    lake.mat.uniforms.res.value.set(W, H);
    camera.aspect = W / H; camera.updateProjectionMatrix();
  };
  addEventListener('resize', () => { clearTimeout(resize.t); resize.t = setTimeout(resize, 150); });

  // ---------------- player
  const pl = { p: new THREE.Vector3(), v: new THREE.Vector3(), yaw: SPAWN.yaw, pitch: SPAWN.pitch, onGround: false, fly: false, bob: 0, lastStep: 0, fallStart: 0, surface: 'grass', fov: 72 };
  // ---------------- realms: the island and the Underworld
  let realm = 'over', transit = false;
  const fogSave = { a: fogUniforms.fogA.value, b: fogUniforms.fogB.value };
  const setRealm = (r) => {
    if (!uw) return;
    realm = r; col = r === 'under' ? colU : colO;
    if (r === 'under') { fogUniforms.fogA.value = uw.fog.a; fogUniforms.fogB.value = 0; post.compMat.uniforms.uwFog.value.set(uw.fog.col.x, uw.fog.col.y, uw.fog.col.z, 1); }
    else { fogUniforms.fogA.value = fogSave.a; fogUniforms.fogB.value = fogSave.b; post.compMat.uniforms.uwFog.value.w = 0; }
    minimap.setRealm(r); audio?.setRealm(r); post.resetHistory();
    document.body.classList.toggle('under', r === 'under');
  };
  const respawn = () => {
    if (realm !== 'over') setRealm('over');
    pl.p.set(SPAWN.x, 0, SPAWN.z); pl.p.y = col.ground(pl.p.x, pl.p.z, 1e4).h; pl.v.set(0, 0, 0);
    pl.yaw = SPAWN.yaw; pl.pitch = SPAWN.pitch; pl.onGround = true; pl.fallStart = pl.p.y;
    post.resetHistory();   // a teleport: no history to blend or blur from
  };
  respawn();
  var audio = new WalkAudio(); audio.firePos = brazier.userData.firePos;
  // go down to the Underworld or back up: fade to black, move, fade in
  const travel = (r, at, yaw, msg) => {
    if (transit || !uw) return; transit = true;
    const f = $('fade'); f.classList.add('dark'); f.style.opacity = 1;
    hud(r === 'under' ? '冥界へ降りていく…' : '光のほうへ登っていく…', 2);
    setTimeout(() => {
      setRealm(r);
      pl.fly = false; document.body.classList.remove('flying'); $('bFly')?.classList.remove('on');
      pl.p.set(at.x, 0, at.z); pl.p.y = col.ground(at.x, at.z, 1e4).h; pl.v.set(0, 0, 0);
      pl.yaw = yaw; pl.pitch = 0; pl.onGround = true; pl.fallStart = pl.p.y;
      post.resetHistory();
      setTimeout(() => { f.style.opacity = 0; hud(msg, 5); setTimeout(() => { f.classList.remove('dark'); transit = false; }, 1500); }, 250);
    }, 1300);
  };
  let flyHint = false;
  const setFly = (on) => {
    pl.fly = on; document.body.classList.toggle('flying', on); $('bFly')?.classList.toggle('on', on);
    if (on) { pl.v.y = 0; pl.onGround = false; } else pl.fallStart = pl.p.y;
    hud(on ? '飛行モード　<kbd>Space</kbd> 上昇　<kbd>C</kbd> 下降　<kbd>Shift</kbd> 加速　<kbd>F</kbd> 歩行に戻る' : '歩行モード', 3.5);
    flyHint = true;
  };

  // ---------------- HUD helpers
  let hudT = 0; const hud = (html, sec = 4) => { const h = $('hud'); h.innerHTML = html; h.classList.add('show'); hudT = sec; };
  let placeName = '', placeT = 0;
  const places = (p) => {
    if (realm === 'under') return uw.places(p);
    if (ctx.cave && Math.hypot(p.x - (ctx.cave.x1 + 6), p.z - ctx.cave.z) < 14 || ctx.cave?.inTunnel(p.x, p.z)) return '冥界の入口';
    const inCella = p.x > TEMPLE.x + TD.cella.x0 && p.x < TEMPLE.x + TD.cella.x1 && Math.abs(p.z - TEMPLE.z) < TD.cella.z;
    if (inCella) return '聖　域';
    if (Math.abs(p.x - TEMPLE.x) < TD.L / 2 + 3 && Math.abs(p.z - TEMPLE.z) < TD.Wd / 2 + 3) return 'ゼウスの神殿';
    if (Math.hypot(p.x - BRAZIER.x, p.z - BRAZIER.z) < 12) return '聖　火';
    if (Math.hypot(p.x - THOLOS.x, p.z - THOLOS.z) < THOLOS.r + 6) return 'アポロンの円形神殿跡';
    if (p.x > STOA.x0 - 4 && p.x < STOA.x1 + 4 && Math.abs(p.z - STOA.z) < STOA.d / 2 + 8) return '列柱廊の跡';
    if (Math.hypot(p.x - (OUTLET_X - 4), p.z - LAKE.z) < 26) return '天の滝';
    for (const s of ctx.pantheon?.places || []) if (Math.hypot(p.x - s.x, p.z - s.z) < s.r) return s.name;
    if (Math.hypot((p.x - LAKE.x) / LAKE.rx, (p.z - LAKE.z) / LAKE.rz) < 1.3 && p.y < LAKE.y + 12) return '鏡の湖';
    if (Math.hypot(p.x - PLATEAU.x, p.z - PLATEAU.z) < PLATEAU.r) return 'オリンポス山頂';
    if (p.y > 1650) return '雲海の上';
    return '';
  };

  // ---------------- timeline: lightning over the cloud sea, eye adaptation
  const boltFlash = [[-250, 1180, 1080], [-760, 1170, -680], [-920, 1170, -800]];
  let nextStrike = 9 + Math.random() * 8, strike = null, exposure = 0.55;
  const flashCurve = (d) => (d < 0 || d > 0.55 ? 0 : Math.exp(-d * 9) * (0.7 + 0.3 * Math.sin(d * 70)) + (d > 0.12 ? Math.exp(-(d - 0.12) * 14) * 0.8 : 0));

  // ---------------- simulation step
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), tmp = new THREE.Vector3();
  let deepHit = false, deepHintT = 0;
  function simulate(dt, t) {
    readInput();
    const sens = IS_TOUCH ? 0.0016 : 0.0022;
    pl.yaw -= input.lookX * sens; pl.pitch -= input.lookY * sens; input.lookX = input.lookY = 0;
    pl.pitch = Math.max(-1.45, Math.min(1.45, pl.pitch));
    fwd.set(-Math.sin(pl.yaw), 0, -Math.cos(pl.yaw)); right.set(Math.cos(pl.yaw), 0, -Math.sin(pl.yaw));
    let mf = input.f, mr = input.r; const ml = Math.hypot(mf, mr); if (ml > 1) { mf /= ml; mr /= ml; }

    if (pl.fly) {
      const sp = input.run ? FLY_FAST : FLY;
      const look = new THREE.Vector3(-Math.sin(pl.yaw) * Math.cos(pl.pitch), Math.sin(pl.pitch), -Math.cos(pl.yaw) * Math.cos(pl.pitch));
      const wish = look.multiplyScalar(mf).addScaledVector(right, mr); wish.y += input.up; if (wish.length() > 1) wish.normalize();
      pl.v.lerp(wish.multiplyScalar(sp), 1 - Math.exp(-dt * 2.6));
      const old = pl.p.clone();
      pl.p.addScaledVector(pl.v, dt);
      const g = col.ground(pl.p.x, pl.p.z, pl.p.y).h;
      if (pl.p.y < g + 1.0) { pl.p.y = g + 1.0; pl.v.y = Math.max(0, pl.v.y); }
      pl.p.y = Math.min(pl.p.y, realm === 'under' ? uw.ceiling(pl.p.x, pl.p.z) : 3200);
      col.push(pl.p, pl.p.y, EYE + 0.2);
      if (realm === 'under' ? !uw.bound(pl.p.x, pl.p.z) : Math.abs(pl.p.x) > BOUNDS || Math.abs(pl.p.z) > BOUNDS) { pl.p.x = old.x; pl.p.z = old.z; }
      input.jump = false;
      return;
    }

    // walking
    const speed = input.run ? RUN : WALK;
    const wish = tmp.copy(fwd).multiplyScalar(mf).addScaledVector(right, mr).multiplyScalar(speed);
    const acc = pl.onGround ? 11 : 1.6;
    pl.v.x += (wish.x - pl.v.x) * (1 - Math.exp(-dt * acc)); pl.v.z += (wish.z - pl.v.z) * (1 - Math.exp(-dt * acc));
    if (pl.surface === 'water' && pl.onGround) { pl.v.x *= 1 - dt * 3.5; pl.v.z *= 1 - dt * 3.5; }
    if (input.jump && pl.onGround) { pl.v.y = JUMP; pl.onGround = false; audio.footstep(pl.surface, 0.2); }
    input.jump = false;
    pl.v.y -= GRAV * dt;

    const ox = pl.p.x, oz = pl.p.z, oy = pl.p.y;
    const curG = col.ground(ox, oz, oy).h;
    // horizontal move with sliding against terrain that is too steep to climb
    const tryMove = (nx, nz) => {
      const g = col.ground(nx, nz, oy).h;
      if (g > oy + STEP) return false;                                       // a ledge / cliff above us
      if (pl.onGround && g > curG + 0.02 && col.slope(nx, nz) > 1.05 && (!col.near(nx, nz, 0.3).size)) return false;   // > ~46°: slip
      if (col.deep(nx, nz, g)) { deepHit = true; return false; }   // too deep to wade (piers, islets and boats are fine)
      return true;
    };
    let nx = ox + pl.v.x * dt, nz = oz + pl.v.z * dt;
    if (!tryMove(nx, nz)) {
      if (tryMove(nx, oz)) { nz = oz; pl.v.z *= 0.3; } else if (tryMove(ox, nz)) { nx = ox; pl.v.x *= 0.3; } else { nx = ox; nz = oz; pl.v.x = pl.v.z = 0; }
    }
    pl.p.x = nx; pl.p.z = nz;
    if (col.push(pl.p, oy, EYE + 0.15)) { if (!tryMove(pl.p.x, pl.p.z)) { pl.p.x = ox; pl.p.z = oz; } }
    if (realm === 'under' ? !uw.bound(pl.p.x, pl.p.z) : Math.abs(pl.p.x) > BOUNDS || Math.abs(pl.p.z) > BOUNDS) { pl.p.x = ox; pl.p.z = oz; }

    pl.p.y += pl.v.y * dt;
    const gr = col.ground(pl.p.x, pl.p.z, Math.max(oy, pl.p.y));
    const wasGround = pl.onGround;
    if (pl.p.y <= gr.h || (wasGround && pl.v.y <= 0 && pl.p.y - gr.h < 0.45)) {   // land / stick to slopes & steps going down
      if (!wasGround) { const drop = pl.fallStart - gr.h; audio.footstep(gr.surface, Math.min(1, Math.max(0, (drop - 0.4) / 4))); }
      pl.p.y = gr.h; pl.v.y = 0; pl.onGround = true; pl.fallStart = gr.h;
    } else {
      if (wasGround) pl.fallStart = pl.p.y;
      pl.onGround = false; pl.fallStart = Math.max(pl.fallStart, pl.p.y);
    }
    pl.surface = gr.surface;

    // head bob & footsteps
    const hs = Math.hypot(pl.v.x, pl.v.z);
    if (pl.onGround && hs > 0.6) {
      const prev = pl.bob; pl.bob += dt * hs * (input.run ? 1.05 : 1.35);
      if (Math.floor(prev / Math.PI) !== Math.floor(pl.bob / Math.PI)) audio.footstep(pl.surface, 0);
    }
  }

  // ---------------- render
  const vpOf = (cam) => { cam.updateMatrixWorld(); return new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); };
  let frame = 0;
  const lm = new THREE.Matrix4().lookAt(new THREE.Vector3(), sunDir.clone().negate(), new THREE.Vector3(0, 1, 0)), lInv = lm.clone().invert();
  const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  let prevVP = null, prevT = null;
  function renderWorld(t, tl) {
    frame++;
    const under = realm === 'under';
    // temporal AA: remember the un-jittered view-projection, then shift the projection by a sub-pixel offset
    const curVP = vpOf(camera);
    const jx = halton((frame % 8) + 1, 2) - 0.5, jy = halton((frame % 8) + 1, 3) - 0.5;
    camera.projectionMatrix.elements[8] += jx * 2 / W; camera.projectionMatrix.elements[9] += jy * 2 / H;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    const dtFrame = prevT === null ? 0 : t - prevT; prevT = t;
    if (!under) for (const e of EXTRAS) e.update?.(t, ctx, tl);
    lake.mat.uniforms.time.value = t; waterfall.material.uniforms.time.value = t;
    temple.userData.innerShade.uniforms.time.value = t;
    brazier.userData.coal.material.uniforms.time.value = t;
    sanctum.userData.update(t);
    brazier.userData.fireLight.intensity = 700 * (0.85 + 0.15 * Math.sin(t * 23.0) * Math.sin(t * 7.3 + 1.0));
    // shadow frustum follows the region in front of the viewer (texel-snapped)
    const fw = camera.getWorldDirection(new THREE.Vector3());
    const focus = camera.position.clone().addScaledVector(fw.clone().setY(0).normalize(), 55);
    const texel = (2 * 95) / Q.shadow; const fl = focus.clone().applyMatrix4(lInv);
    fl.x = Math.round(fl.x / texel) * texel; fl.y = Math.round(fl.y / texel) * texel; focus.copy(fl.applyMatrix4(lm));
    sun.target.position.copy(focus); sun.position.copy(focus).addScaledVector(sunDir, 600);
    sun.target.updateMatrixWorld(); sun.updateMatrixWorld();

    if (under) {
      // the Underworld: no sun, no sky, no clouds; dark air (compMat's uwFog) and its own lights
      renderer.setRenderTarget(post.rtScene); renderer.setClearColor(0x000000, 1); renderer.clear();
      renderer.render(uw.scene, camera);
      post.updateCamera(camera);
      renderer.setRenderTarget(post.rtShaft); renderer.setClearColor(0xffffff, 1); renderer.clear();
      renderer.setRenderTarget(post.rtVol); renderer.setClearColor(0x000000, 1); renderer.clear();
      post.compMat.uniforms.flash.value = 0;
      post.pass(post.compMat, post.rtComp);
      renderer.setRenderTarget(post.rtComp); renderer.autoClear = false; renderer.render(uw.fx, camera); renderer.autoClear = true;
    } else {
    if (ctx.nearGrass.update) { const agl = camera.position.y - td.height(camera.position.x, camera.position.z); ctx.nearGrass.update(camera.position.x, camera.position.z, agl < 45); }
    lake.renderReflection(renderer, scene, camera, [lake.mesh]);
    renderer.setRenderTarget(post.rtScene); renderer.setClearColor(0x000000, 1); renderer.clear();
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    post.updateCamera(camera);
    post.shaftMat.uniforms.frame.value = frame;
    if (sun.shadow.map) { post.shaftMat.uniforms.tShadow.value = sun.shadow.map.texture; post.shaftMat.uniforms.shadowMat.value.copy(sun.shadow.matrix); post.shaftMat.uniforms.useShadow.value = 1; }
    post.pass(post.shaftMat, post.rtShaft);
    cloudMat.uniforms.time.value = t; cloudMat.uniforms.frame.value = frame;
    cloudMat.uniforms.flash.value = tl.flash || 0; if (tl.flashPos) cloudMat.uniforms.flashPos.value.copy(tl.flashPos);
    post.pass(cloudMat, post.rtVol);
    post.compMat.uniforms.flash.value = (tl.flash || 0) * 0.15;
    post.pass(post.compMat, post.rtComp);
    renderer.setRenderTarget(post.rtComp); renderer.autoClear = false; renderer.render(fxScene, camera); renderer.autoClear = true;
    }
    if (!post.histValid) prevVP = null;
    const resolved = post.runTAA(prevVP || curVP);
    const bloomTex = post.runBloom(resolved);
    const fu = post.finalMat.uniforms;
    fu.tComp.value = resolved.texture;
    fu.tBloom.value = bloomTex; fu.frame.value = frame; fu.prevViewProj.value.copy(prevVP || curVP);
    // film-quality mode: camera motion blur with a fixed 1/100 s shutter, whatever the frame rate (the film's own
    // ~1/40 s reads as smearing when the viewer steers the camera)
    fu.blurScale.value = Q.blur && dtFrame > 1e-4 ? Math.min(1.0, 0.01 / dtFrame) : 0;
    prevVP = curVP;
    fu.exposure.value = tl.exposure; fu.fade.value = 1; fu.titleA.value = 0;
    const sp = camera.position.clone().addScaledVector(sunDir, 10000).project(camera);
    fu.sunScreen.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
    let vis = 0;
    if (!under && fw.dot(sunDir) > 0 && Math.abs(sp.x) < 1.3 && Math.abs(sp.y) < 1.3) {
      vis = td.shadowReq(camera.position.x, camera.position.z, 2.0) < camera.position.y - 2 ? 1 : 0;
      vis *= Math.max(0, 1 - Math.max(Math.abs(sp.x), Math.abs(sp.y)) / 1.3);
    }
    fu.sunVis.value = vis * 0.06;
    renderer.setRenderTarget(null); post.pass(post.finalMat, null);
  }

  function placeCamera(dt) {
    const run = !pl.fly && input.run && Math.hypot(pl.v.x, pl.v.z) > WALK + 1;
    pl.fov += ((pl.fly ? 74 + Math.min(10, pl.v.length() / 10) : run ? 76 : 72) - pl.fov) * (1 - Math.exp(-dt * 4));
    const hs = Math.hypot(pl.v.x, pl.v.z), amp = pl.onGround && !pl.fly ? Math.min(1, hs / RUN) : 0;
    const bobY = Math.abs(Math.sin(pl.bob)) * 0.055 * amp - 0.02 * amp, bobX = Math.cos(pl.bob) * 0.025 * amp;
    camera.position.set(pl.p.x, pl.p.y + (pl.fly ? 0 : EYE) + bobY, pl.p.z).addScaledVector(right, bobX);
    camera.rotation.set(0, 0, 0); camera.rotation.order = 'YXZ'; camera.rotation.y = pl.yaw; camera.rotation.x = pl.pitch;
    // bank into turns while flying
    camera.rotation.z = pl.fly ? THREE.MathUtils.clamp(-pl.v.dot(right) * 0.004, -0.25, 0.25) : 0;
    camera.fov = pl.fov; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  }

  // ---------------- warm-up: compile every shader before the curtain lifts
  status('シェーダーを準備中…', 0.88); await tick();
  const warm = [[SPAWN.x, SPAWN.z, SPAWN.yaw, 0], [300, -95, Math.PI * 0.95, -0.15], [-6, 30, 0, 0.1]];
  for (const [x, z, yaw, pitch] of warm) {
    pl.p.set(x, col.ground(x, z, 1e4).h, z); pl.yaw = yaw; pl.pitch = pitch; fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)); right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    placeCamera(1); renderWorld(0, { exposure: 0.55, flash: 0, bolt: [0, 0, 0] }); await tick();
  }
  if (uw) {   // compile the Underworld's shaders too
    setRealm('under');
    for (const [x, z, yaw] of [[uw.arrive.x, uw.arrive.z, uw.arrive.yaw], [0, 120, Math.PI]]) { pl.p.set(x, col.ground(x, z, 1e4).h, z); pl.yaw = yaw; pl.pitch = 0; placeCamera(1); renderWorld(0, { exposure: uw.exposure, flash: 0, bolt: [0, 0, 0] }); await tick(); }
    setRealm('over');
  }
  respawn(); placeCamera(1);
  renderWorld(0, { exposure: 0.55, flash: 0, bolt: [0, 0, 0] });

  // ---------------- run loop
  let running = false, simT = 0, last = performance.now(), acc = 0, fpsAcc = 0, fpsN = 0, fpsT = 0, lastScale = 0, slowSince = 0;
  const pause = () => {
    if (!running) return; running = false;
    document.body.classList.remove('playing'); $('overlay').classList.remove('hidden');
    $('subtitle').textContent = '一時停止中'; $('go').textContent = '再開する';
  };
  const resume = async () => {
    $('overlay').classList.add('hidden'); document.body.classList.add('playing');
    if (!IS_TOUCH) { try { await canvas.requestPointerLock(); } catch (e) { /* user can click again */ } }
    else if (document.documentElement.requestFullscreen && !document.fullscreenElement) { document.documentElement.requestFullscreen().catch(() => {}); }
    audio.start().catch((e) => console.warn(e)); audio.setMusic(musicOn ? 0.5 : 0);
    if (!running) { running = true; last = performance.now(); requestAnimationFrame(loop); }
    if (!resume.once) { resume.once = true; hud(IS_TOUCH ? '左で移動・右で見回す' : '<kbd>W A S D</kbd> 移動　<kbd>マウス</kbd> 見回す　<kbd>Shift</kbd> 走る　<kbd>F</kbd> 飛ぶ', 6); }
  };
  let musicOn = localStorage.getItem('olympus.music') !== 'off';
  for (const b of document.querySelectorAll('#music button')) {
    b.classList.toggle('on', (b.dataset.m === 'on') === musicOn);
    b.onclick = () => { musicOn = b.dataset.m === 'on'; localStorage.setItem('olympus.music', musicOn ? 'on' : 'off'); for (const c of document.querySelectorAll('#music button')) c.classList.toggle('on', c === b); audio.setMusic(musicOn ? 0.5 : 0); };
  }
  bindInput(() => setFly(!pl.fly), () => { setFly(false); respawn(); hud('スタート地点に戻りました', 2.5); },
    () => { audio.setMuted(!audio.muted); hud(audio.muted ? '消音' : '音声オン', 1.5); }, pause);
  canvas.addEventListener('click', () => { if (running && !IS_TOUCH && !document.pointerLockElement) canvas.requestPointerLock(); });
  $('go').onclick = resume;
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  function loop(now) {
    if (!running) return;
    requestAnimationFrame(loop);
    let dt = Math.min(0.1, (now - last) / 1000); last = now;
    // the Underworld's ferry carries whoever stands on it; Cerberus watches
    if (realm === 'under') { const m = uw.update(dt, simT, pl); if (m) hud(m, 4); }
    // fixed-step physics for stable collisions
    acc += dt; const h = 1 / 120; let n = 0;
    while (acc >= h && n < 12) { simulate(h, simT); simT += h; acc -= h; n++; }
    if (n === 12) acc = 0;
    // fell into the cloud sea: white-out and return to the summit
    if (realm === 'under' && pl.p.y < -40) { pl.p.set(uw.arrive.x, colU.ground(uw.arrive.x, uw.arrive.z, 1e4).h, uw.arrive.z); pl.v.set(0, 0, 0); }
    if (!transit && realm === 'over' && ctx.cave?.inTunnel(pl.p.x, pl.p.z) && pl.p.x < ctx.cave.x0) travel('under', uw.arrive, uw.arrive.yaw, '冥界　—　ハデスの国へようこそ');
    if (!transit && realm === 'under' && uw.inReturn(pl.p)) travel('over', { x: ctx.cave.x0 + 7, z: ctx.cave.z }, -Math.PI / 2, '地上へ戻ってきた');
    if (deepHit) { deepHit = false; if (realm === 'under' && simT > deepHintT) { const w = uw.why(pl.p.x - Math.sin(pl.yaw) * 3, pl.p.z - Math.cos(pl.yaw) * 3); if (w) { hud(w, 3); deepHintT = simT + 6; } } }
    if (realm === 'over' && pl.p.y < CLOUD.top + 15) { $('fade').style.opacity = 1; setTimeout(() => { pl.fly = false; document.body.classList.remove('flying'); respawn(); $('fade').style.opacity = 0; hud('雲海に落ちて、山頂に戻されました', 3); }, 650); pl.p.y = CLOUD.top + 200; pl.v.set(0, 0, 0); pl.fly = true; }

    // lightning
    let flash = 0, flashPos = null; const bolt = [0, 0, 0];
    if (simT > nextStrike && !strike) { const i = Math.floor(Math.random() * 3); strike = { i, t0: simT }; nextStrike = simT + 11 + Math.random() * 16; const fp = new THREE.Vector3(...boltFlash[i]); audio.thunder(fp, fp.distanceTo(camera.position)); }
    if (strike) { const d = simT - strike.t0; const f = flashCurve(d); flash = f; bolt[strike.i] = f; flashPos = new THREE.Vector3(...boltFlash[strike.i]); if (d > 0.6) strike = null; }
    // eye adaptation: brighter under the colonnade, more inside the sanctum
    const P = pl.p, inPeri = Math.abs(P.x - TEMPLE.x) < TD.L / 2 && Math.abs(P.z - TEMPLE.z) < TD.Wd / 2 && P.y > TD.y0 - 0.4;
    const inCella = inPeri && P.x > TEMPLE.x + TD.cella.x0 && P.x < TEMPLE.x + TD.cella.x1 && Math.abs(P.z - TEMPLE.z) < TD.cella.z;
    const target = realm === 'under' ? uw.exposure : 0.55 + (inPeri ? 0.2 : 0) + (inCella ? 0.35 : 0) + (ctx.cave?.inTunnel(P.x, P.z) ? 0.5 : 0);
    exposure += (target - exposure) * (1 - Math.exp(-dt * 1.6));

    placeCamera(dt);
    renderWorld(simT, { exposure, flash, flashPos, bolt });

    const cf = camera.getWorldDirection(new THREE.Vector3()), cu = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    audio.update(dt, simT, camera, { fwd: cf, up: cu, speed: pl.v.length(), ground: col.terrain(P.x, P.z), indoor: inCella || !!ctx.cave?.inTunnel(P.x, P.z), eagles: ctx.eagles, under: realm === 'under' ? uw.audioPoints(P) : null });

    // HUD timers, place names
    if (hudT > 0 && (hudT -= dt) <= 0) $('hud').classList.remove('show');
    minimap.update(P, pl.yaw);
    const pn = places(P);
    if (pn !== placeName) { placeName = pn; placeT = pn ? 4 : 0; const el = $('place'); el.classList.remove('dim'); if (pn) { el.textContent = pn; el.classList.add('show'); } else el.classList.remove('show'); }
    if (placeT > 0 && (placeT -= dt) <= 0) $('place').classList.add('dim');   // stays readable while you are there

    // dynamic resolution: keep the frame rate smooth
    fpsAcc += dt; fpsN++; fpsT += dt;
    if (fpsT > 1.0) {
      const fps = fpsN / fpsAcc;
      $('fps').textContent = `${fps.toFixed(0)} fps · ${W}×${H} → ${DW}×${DH} · ${QKEY}`;
      if (!Q.fixed && now - lastScale > 2500) {
        if (fps < 45 && scaleIdx < SCALES.length - 1) { if (!slowSince) slowSince = now; if (now - slowSince > 1200) { scaleIdx++; resize(); lastScale = now; slowSince = 0; } }
        else if (fps > 58 && scaleIdx > 0 && now - lastScale > 4000) { scaleIdx--; resize(); lastScale = now; slowSince = 0; }
        else slowSince = 0;
      }
      fpsAcc = fpsN = fpsT = 0;
    }
  }

  // test hook (headless checks): place the viewer and render one frame
  window.__walk = { ctx, pl, get col() { return col; }, setRealm, travel, get realm() { return realm; }, simulate: (s, n = 120) => { for (let i = 0; i < n; i++) simulate(1 / 120, s); }, input, keys, render: (t = 1, ex) => { placeCamera(1); renderWorld(t, { exposure: ex ?? exposure, flash: 0, bolt: [0, 0, 0] }); }, setFly, respawn, td };
  $('overlay').querySelector('.card').classList.add('ready');
  status('', 1);
  window.READY = true;
}
init().catch((e) => { console.error(e); fail('読み込み中にエラーが発生しました：' + (e.message || e)); window.FAILED = String(e.stack || e); });
