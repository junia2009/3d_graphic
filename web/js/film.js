// OLYMPUS — the long film. The whole world of the walk mode (sanctuaries of the gods, the cave and the
// Underworld) rendered deterministically, one frame at a time, along a scripted multi-shot camera path
// (filmcam.js) with the film's post chain: MSAA, 180° camera motion blur, bloom, grade, titles.
import * as THREE from 'three';
import { SUN_DIR } from './world.js';
import { createSky } from './sky.js';
import { TerrainData, buildTerrainMesh, createTerrainMaterial, mapUniforms } from './terrain.js';
import { Post } from './post.js';
import { createCloudMaterial } from './clouds.js';
import { createLake, createWaterfall } from './water.js';
import { buildTemple, buildBrazier, buildSanctum } from './temple.js';

const qs = new URLSearchParams(location.search);
const W = +qs.get('w') || 1920, H = +qs.get('h') || 1080;
const log = (...a) => console.log(...a);
const SHORT = qs.get('cut') === 'short';   // the vertical short (shortcam.js; its type is set in post-production)
const EXTRAS = [];
window.registerExtra = (e) => EXTRAS.push(e);

async function loadTerrain() {
  try {
    const res = await fetch('assets/terrain.bin.gz');
    if (!res.ok) throw new Error(res.status);
    let buf = new Uint8Array(await res.arrayBuffer());
    if (buf[0] === 0x1f && buf[1] === 0x8b) buf = new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    return TerrainData.fromBaked(buf);
  } catch (e) { log('baked terrain unavailable, computing', e); const td = new TerrainData(); td.bake(); return td; }
}

async function init() {
  const t0 = performance.now(), lap = (s) => log(s, (performance.now() - t0).toFixed(0));
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; document.body.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene(), fxScene = new THREE.Scene();
  const sky = createSky(renderer);
  const envMap = new THREE.PMREMGenerator(renderer).fromEquirectangular(sky.texture).texture;
  scene.add(sky.dome);
  const td = await loadTerrain(); lap('terrain data');
  const terrain = new THREE.Mesh(buildTerrainMesh(td, +qs.get('tres') || 1200), createTerrainMaterial(td, envMap));
  terrain.receiveShadow = true; terrain.frustumCulled = false; scene.add(terrain);

  const sunDir = new THREE.Vector3(...SUN_DIR);
  const SH = +qs.get('shadow') || 4096;
  const sun = new THREE.DirectionalLight(sky.sunColor.clone(), 1.0);
  sun.castShadow = true; sun.shadow.mapSize.set(SH, SH);
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 1200;
  Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95 });
  sun.shadow.bias = -0.00025; sun.shadow.normalBias = 0.04; sun.shadow.radius = 2;
  scene.add(sun, sun.target);

  const near = 0.15, far = 40000;
  const camera = new THREE.PerspectiveCamera(50, W / H, near, far);
  const sunCol = new THREE.Vector3(sky.sunColor.r, sky.sunColor.g, sky.sunColor.b);
  const fogUniforms = { fogA: { value: 1 / 9000 }, fogB: { value: 1 / 900 }, fogH0: { value: 1500 }, fogExt: { value: new THREE.Vector3(0.75, 0.95, 1.25) } };
  const post = new Post(renderer, W, H, { fogUniforms, sunDir, skyTex: sky.texture, sunCol, mapU: mapUniforms(td), samples: +(qs.get('samples') ?? 4) });
  const cloudMat = createCloudMaterial({ camU: post.camU, fogU: fogUniforms, mapU: mapUniforms(td), skyTex: sky.texture, sunDir, sunCol });
  lap('post');

  const S = Math.min(W, H) / 1080;
  const ctx = { W, H, sunDir, sunCol, skyTex: sky.texture, envMap, td, fogUniforms, depthU: { tDepth: post.camU.tDepth, nf: { value: new THREE.Vector2(near, far) } },
    reflFog: new THREE.Fog(new THREE.Color(0.55, 0.6, 0.68), 300, 9000), camera, scene, fxScene, renderer, post, qs,
    grassScale: +(qs.get('grass') || 1), nearGrass: { radius: 30, spacing: 0.36 / Math.min(1, Math.max(0.5, S)) } };
  const temple = buildTemple(td, ctx); scene.add(temple);
  temple.traverse((o) => { if (o.material === temple.userData.innerShade) o.visible = false; });   // the real sanctum instead
  const sanctum = buildSanctum(td, ctx); scene.add(sanctum); ctx.sanctum = sanctum;
  const brazier = buildBrazier(td, ctx); scene.add(brazier);
  const lake = createLake(td, ctx); scene.add(lake.mesh);
  const waterfall = createWaterfall(td, ctx); fxScene.add(waterfall);
  Object.assign(ctx, { temple, brazier, lake, waterfall, terrain, sun, sky });
  for (const mod of ['./vegetation.js', './ruins.js', './life.js', './fx.js', './ambient.js', './waterfall.js', './snowfields.js', './pantheon.js', './underworld.js', ...(SHORT ? ['./shortcam.js'] : ['./filmcam.js', './filmtitles.js'])]) {
    const m = await import(mod); if (m.setup) await m.setup(ctx); lap(mod);
  }
  const uw = ctx.underworld, film = ctx.film;

  // realms: the island and the Underworld
  let realm = 'over';
  const fogSave = { a: fogUniforms.fogA.value, b: fogUniforms.fogB.value };
  const setRealm = (r) => {
    if (r === realm) return; realm = r;
    if (r === 'under') { fogUniforms.fogA.value = uw.fog.a; fogUniforms.fogB.value = 0; post.compMat.uniforms.uwFog.value.set(uw.fog.col.x, uw.fog.col.y, uw.fog.col.z, 1); }
    else { fogUniforms.fogA.value = fogSave.a; fogUniforms.fogB.value = fogSave.b; post.compMat.uniforms.uwFog.value.w = 0; }
  };
  const lm = new THREE.Matrix4().lookAt(new THREE.Vector3(), sunDir.clone().negate(), new THREE.Vector3(0, 1, 0)), lInv = lm.clone().invert();
  const vpOf = (cam) => { cam.updateMatrixWorld(); return new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); };
  const fakePl = { p: new THREE.Vector3(), film: true, ferry: 0 };

  window.renderFrame = async (t) => {
    const frame = Math.round(t * 24);
    const shot = film.shot(t);
    // 180° shutter: the previous view half a frame back, within the same shot (no blur across a cut)
    film.apply(camera, Math.max(shot.t0, t - 0.5 / 24)); const pvp = vpOf(camera);
    film.apply(camera, t); camera.updateMatrixWorld();
    const o = window.CAM_OVERRIDE;
    if (o) { camera.position.set(o[0], o[1], o[2]); camera.up.set(0, 1, 0); camera.lookAt(o[3], o[4], o[5]); camera.fov = o[6] || 50; camera.updateProjectionMatrix(); camera.updateMatrixWorld(); }
    setRealm(window.REALM_OVERRIDE || shot.realm);
    const under = realm === 'under';
    const tl = film.timeline(t);
    ctx.frameState = tl;

    if (under) {
      fakePl.p.copy(camera.position).y -= 1.6; fakePl.ferry = tl.ferry ?? 0;
      for (let i = 0; i < 4; i++) uw.update(1, t, fakePl);   // Cerberus' heads settle on the camera
    } else {
      for (const e of EXTRAS) e.update?.(t, ctx, tl);
      lake.mat.uniforms.time.value = t; waterfall.material.uniforms.time.value = t;
      brazier.userData.coal.material.uniforms.time.value = t;
      sanctum.userData.update(t);
      brazier.userData.fireLight.intensity = 700 * (0.85 + 0.15 * Math.sin(t * 23.0) * Math.sin(t * 7.3 + 1.0));
      const fw = camera.getWorldDirection(new THREE.Vector3());
      const focus = camera.position.clone().addScaledVector(fw.setY(0).normalize(), tl.shadowAhead ?? 55);
      const texel = (2 * 95) / SH; const fl = focus.clone().applyMatrix4(lInv);
      fl.x = Math.round(fl.x / texel) * texel; fl.y = Math.round(fl.y / texel) * texel; focus.copy(fl.applyMatrix4(lm));
      sun.target.position.copy(focus); sun.position.copy(focus).addScaledVector(sunDir, 600);
      sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
      if (ctx.nearGrass.update) { const agl = camera.position.y - td.height(camera.position.x, camera.position.z); ctx.nearGrass.update(camera.position.x, camera.position.z, agl < 45); }
    }

    if (under) {
      renderer.setRenderTarget(post.rtScene); renderer.setClearColor(0x000000, 1); renderer.clear();
      renderer.render(uw.scene, camera);
      post.updateCamera(camera);
      renderer.setRenderTarget(post.rtShaft); renderer.setClearColor(0xffffff, 1); renderer.clear();
      renderer.setRenderTarget(post.rtVol); renderer.setClearColor(0x000000, 1); renderer.clear();
      post.compMat.uniforms.flash.value = 0;
      post.pass(post.compMat, post.rtComp);
      renderer.setRenderTarget(post.rtComp); renderer.autoClear = false; renderer.render(uw.fx, camera); renderer.autoClear = true;
    } else {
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
    const bloomTex = post.runBloom(post.rtComp);
    const fu = post.finalMat.uniforms;
    fu.tBloom.value = bloomTex; fu.frame.value = frame; fu.prevViewProj.value.copy(pvp);
    fu.blurScale.value = tl.blur ?? 0.65;
    fu.exposure.value = tl.exposure; fu.fade.value = tl.fade;
    fu.titleA.value = tl.titleA || 0;
    if (ctx.titleTex && fu.titleA.value > 0) fu.tTitle.value = ctx.titleTex(t, tl);
    const sp = camera.position.clone().addScaledVector(sunDir, 10000).project(camera);
    fu.sunScreen.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
    let vis = 0;
    const fwd = camera.getWorldDirection(new THREE.Vector3());
    if (!under && fwd.dot(sunDir) > 0 && Math.abs(sp.x) < 1.3 && Math.abs(sp.y) < 1.3) {
      vis = td.shadowReq(camera.position.x, camera.position.z, 0.5) < camera.position.y - 2 ? 1 : 0;
      vis *= Math.max(0, 1 - Math.max(Math.abs(sp.x), Math.abs(sp.y)) / 1.3);
    }
    fu.sunVis.value = vis * (tl.flare ?? 0.06);
    renderer.setRenderTarget(null); post.pass(post.finalMat, null);
  };
  window.grab = () => canvas.toDataURL('image/png');
  window.FILM = { ctx, film, get realm() { return realm; } };
  window.exportPath = () => film.exportPath();
  // compile every shader (both realms) before the first frame
  for (const tt of film.warmTimes) await window.renderFrame(tt);
  lap('init done');
  window.READY = true;
}
init().catch((e) => { console.log('INIT ERROR', e.stack || e); window.FAILED = true; });
