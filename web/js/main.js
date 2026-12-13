// OLYMPUS — procedural cinematic. Scene assembly and deterministic frame rendering.
import * as THREE from 'three';
import { SUN_DIR, LAKE, TEMPLE } from './world.js';
import { createSky } from './sky.js';
import { TerrainData, buildTerrainMesh, createTerrainMaterial, mapUniforms } from './terrain.js';
import { Post } from './post.js';
import { createCloudMaterial } from './clouds.js';
import { createLake, createWaterfall } from './water.js';
import { buildTemple, buildBrazier } from './temple.js';

const qs = new URLSearchParams(location.search);
const W = +qs.get('w') || 1920, H = +qs.get('h') || 1080;
const log = (...a) => console.log(...a);
const EXTRAS = [];   // modules registering per-frame updates: { update(t, ctx) }
window.registerExtra = (e) => EXTRAS.push(e);

async function init() {
  await new Promise(r => setTimeout(r, 50));
  const t0 = performance.now();
  const lap = (s) => log(s, (performance.now() - t0).toFixed(0));
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; document.body.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  const fxScene = new THREE.Scene();   // transparent effects composited after the atmosphere
  window.__scene = scene; window.__THREE = THREE;
  const sky = createSky(renderer);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromEquirectangular(sky.texture).texture;
  scene.add(sky.dome);
  lap('sky');

  const td = new TerrainData(); lap('heightmaps+erosion');
  td.bake(); lap('baked shadow/ao');
  const tgeo = buildTerrainMesh(td, +qs.get('tres') || 1200); lap('terrain mesh');
  const tmat = createTerrainMaterial(td, envMap);
  const terrain = new THREE.Mesh(tgeo, tmat); terrain.receiveShadow = true; terrain.frustumCulled = false;
  scene.add(terrain);

  const sunDir = new THREE.Vector3(...SUN_DIR);
  const sun = new THREE.DirectionalLight(sky.sunColor.clone(), 1.0);
  sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 1200;
  Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95 });
  sun.shadow.bias = -0.00025; sun.shadow.normalBias = 0.04; sun.shadow.radius = 2;
  scene.add(sun); scene.add(sun.target);

  const near = 0.2, far = 40000;
  const camera = new THREE.PerspectiveCamera(50, W / H, near, far);
  const sunCol = new THREE.Vector3(sky.sunColor.r, sky.sunColor.g, sky.sunColor.b);
  const fogUniforms = { fogA: { value: +(qs.get('fogA') || 1 / 9000) }, fogB: { value: 1 / 900 }, fogH0: { value: 1500 }, fogExt: { value: new THREE.Vector3(0.75, 0.95, 1.25) } };
  const post = new Post(renderer, W, H, { fogUniforms, sunDir, skyTex: sky.texture, sunCol, mapU: mapUniforms(td), samples: 4, debug: qs.get('debug') });
  const cloudMat = createCloudMaterial({ camU: post.camU, fogU: fogUniforms, mapU: mapUniforms(td), skyTex: sky.texture, sunDir, sunCol });
  lap('cloud noise');

  const ctx = { W, H, sunDir, sunCol, skyTex: sky.texture, envMap, td, fogUniforms, depthU: { tDepth: post.camU.tDepth, nf: { value: new THREE.Vector2(near, far) } },
    reflFog: new THREE.Fog(new THREE.Color(0.55, 0.6, 0.68), 300, 9000), camera, scene, fxScene, renderer, post, qs };

  const temple = buildTemple(td, ctx); scene.add(temple); lap('temple');
  const brazier = buildBrazier(td, ctx); scene.add(brazier);
  const lake = createLake(td, ctx); scene.add(lake.mesh);
  const waterfall = createWaterfall(td, ctx); fxScene.add(waterfall);
  Object.assign(ctx, { temple, brazier, lake, waterfall, terrain, sun, sky });

  // optional modules (vegetation, life, fx, camera path, titles) register themselves
  for (const mod of ['./vegetation.js', './life.js', './fx.js', './camera.js', './titles.js']) {
    try { const m = await import(mod); if (m.setup) await m.setup(ctx); lap(mod); } catch (e) { if (!String(e).includes('Failed to fetch')) log('module', mod, e.stack || e); }
  }
  window.WORLD = ctx;

  function placeCamera(t) {
    const o = window.CAM_OVERRIDE;
    if (o) { camera.position.set(o[0], o[1], o[2]); camera.up.set(0, 1, 0); camera.lookAt(o[3], o[4], o[5]); camera.fov = o[6] || 50; camera.updateProjectionMatrix(); return; }
    if (ctx.cameraPath) ctx.cameraPath.apply(camera, t);
  }
  function vpOf(cam) { cam.updateMatrixWorld(); return new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); }
  const timeline = (t) => (ctx.timeline ? ctx.timeline(t) : { exposure: +qs.get('exp') || 0.55, fade: 1, title: 0, flash: 0 });

  window.renderFrame = async (t) => {
    const frame = Math.round(t * 24);
    placeCamera(t - 0.5 / 24); const pvp = vpOf(camera);   // half-frame back: 180° shutter
    placeCamera(t); camera.updateMatrixWorld();
    const tl = timeline(t);
    ctx.frameState = tl;
    for (const e of EXTRAS) e.update?.(t, ctx, tl);
    // per-frame uniforms
    lake.mat.uniforms.time.value = t; waterfall.material.uniforms.time.value = t;
    temple.userData.innerShade.uniforms.time.value = t;
    brazier.userData.coal.material.uniforms.time.value = t;
    brazier.userData.fireLight.intensity = 700 * (0.85 + 0.15 * Math.sin(t * 23.0) * Math.sin(t * 7.3 + 1.0));

    // sun shadow frustum follows the region of interest in front of the camera
    const fwd = camera.getWorldDirection(new THREE.Vector3());
    const focus = camera.position.clone().addScaledVector(fwd, 55);
    const texel = (2 * 95) / 4096; // snap to texels to avoid shimmering
    const lm = new THREE.Matrix4().lookAt(new THREE.Vector3(), sunDir.clone().negate(), new THREE.Vector3(0, 1, 0));
    const lInv = lm.clone().invert(); const fl = focus.clone().applyMatrix4(lInv);
    fl.x = Math.round(fl.x / texel) * texel; fl.y = Math.round(fl.y / texel) * texel; focus.copy(fl.applyMatrix4(lm));
    sun.target.position.copy(focus); sun.position.copy(focus).addScaledVector(sunDir, 600);
    sun.target.updateMatrixWorld(); sun.updateMatrixWorld();

    // planar reflection for the lake
    lake.renderReflection(renderer, scene, camera, [lake.mesh]);
    window.__dbg = { lake, renderer, post };

    renderer.setRenderTarget(post.rtScene); renderer.setClearColor(0x000000, 1); renderer.clear();
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    post.updateCamera(camera);
    // light shafts (quarter res)
    post.shaftMat.uniforms.frame.value = frame;
    if (sun.shadow.map) { post.shaftMat.uniforms.tShadow.value = sun.shadow.map.texture; post.shaftMat.uniforms.shadowMat.value.copy(sun.shadow.matrix); post.shaftMat.uniforms.useShadow.value = 1; }
    post.pass(post.shaftMat, post.rtShaft);
    // clouds (half res)
    cloudMat.uniforms.time.value = t; cloudMat.uniforms.frame.value = frame;
    cloudMat.uniforms.flash.value = tl.flash || 0; if (tl.flashPos) cloudMat.uniforms.flashPos.value.copy(tl.flashPos);
    post.pass(cloudMat, post.rtVol);
    post.compMat.uniforms.flash.value = (tl.flash || 0) * 0.15;
    post.pass(post.compMat, post.rtComp);
    // transparent effects over the composited image
    renderer.setRenderTarget(post.rtComp); renderer.autoClear = false; renderer.render(fxScene, camera); renderer.autoClear = true;
    const bloomTex = post.runBloom(post.rtComp);
    const fu = post.finalMat.uniforms;
    fu.tBloom.value = bloomTex; fu.frame.value = frame; fu.prevViewProj.value.copy(pvp);
    fu.exposure.value = tl.exposure; fu.fade.value = tl.fade; fu.titleA.value = t < 22.15 ? (tl.title || 0) : (tl.card || 0);
    if (ctx.titleTex && fu.titleA.value > 0) fu.tTitle.value = ctx.titleTex(t);
    // sun flare visibility
    const sp = camera.position.clone().addScaledVector(sunDir, 10000).project(camera);
    fu.sunScreen.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
    let vis = 0;
    if (fwd.dot(sunDir) > 0 && Math.abs(sp.x) < 1.3 && Math.abs(sp.y) < 1.3) {
      vis = td.shadowReq(camera.position.x, camera.position.z, 0.5) < camera.position.y - 2 ? 1 : 0;
      vis *= Math.max(0, 1 - Math.max(Math.abs(sp.x), Math.abs(sp.y)) / 1.3);
    }
    fu.sunVis.value = vis * (tl.flare ?? 0.06);
    renderer.setRenderTarget(null); post.pass(post.finalMat, null);
  };
  window.grab = () => canvas.toDataURL('image/png');
  lap('init done');
  window.READY = true;
}
init().catch(e => { console.log('INIT ERROR', e.stack || e); window.FAILED = true; });
