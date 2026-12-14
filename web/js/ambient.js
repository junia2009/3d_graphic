// Small life around the viewer (walk mode): butterflies dancing over the meadow and pollen / dust motes
// that only light up where they float in sunlight, strongest when looking towards the low sun.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { NOISE } from './glsl.js';
import { MAPS_GLSL, mapUniforms } from './terrain.js';
import { TEMPLE, LAKE, THOLOS, STOA } from './world.js';
import { T as TD } from './temple.js';

const SUN = new THREE.Vector3(-0.93, 0.205, 0.29).normalize();

function wingGeometry() {
  // fore + hind wing on each side, body along +z; x>0 right wing, x<0 left wing
  const pos = [], uvs = [];
  const wing = (s) => {
    const fore = [[0, 0.004], [0.026 * s, 0.03], [0.052 * s, 0.022], [0.048 * s, -0.004], [0, -0.006]];
    const hind = [[0, -0.004], [0.04 * s, -0.012], [0.034 * s, -0.034], [0.012 * s, -0.036], [0, -0.016]];
    for (const poly of [fore, hind]) for (let i = 1; i < poly.length - 1; i++) for (const v of [poly[0], poly[i], poly[i + 1]]) { pos.push(v[0], 0, v[1]); uvs.push(Math.abs(v[0]) / 0.052, (v[1] + 0.036) / 0.066); }
  };
  wing(1); wing(-1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

export async function setup(ctx) {
  const { scene, td, camera } = ctx;
  const timeU = { value: 0 };

  // ---------------- butterflies ----------------
  const N = 26;
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.time = timeU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float time; varying vec2 vUv2;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vUv2 = uv;
        float ph = dot(instanceMatrix[3].xyz, vec3(1.7, 0.0, 2.3));
        float flap = 0.15 + 1.15*(0.5 + 0.5*sin(time*(17.0 + 4.0*fract(ph)) + ph));
        float side = sign(position.x); float ax = abs(position.x);
        transformed = vec3(side*ax*cos(flap), ax*sin(flap), position.z);
        objectNormal = normalize(vec3(-side*sin(flap), cos(flap), 0.0));`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vUv2;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // dark wing margins and a pair of eye-spots
        float edge = smoothstep(0.72, 0.95, vUv2.x) + smoothstep(0.2, 0.02, vUv2.y)*0.6;
        float spot = smoothstep(0.09, 0.05, length(vUv2 - vec2(0.62, 0.78)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.025, 0.02), clamp(edge, 0.0, 1.0)*0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.85, 0.7), spot*0.8);`);
  };
  const bf = new THREE.InstancedMesh(wingGeometry(), mat, N);
  bf.frustumCulled = false; bf.castShadow = false; bf.receiveShadow = true;
  const palette = [[0.95, 0.45, 0.06], [0.95, 0.85, 0.7], [0.35, 0.55, 0.95], [0.98, 0.8, 0.15], [0.9, 0.9, 0.92]];
  const rnd = mulberry32(99);
  const flies = [];
  for (let i = 0; i < N; i++) {
    const c = palette[i % palette.length]; bf.setColorAt(i, new THREE.Color(...c));
    flies.push({ ax: 1e9, az: 1e9, p: rnd() * 100, w1: 0.35 + rnd() * 0.4, w2: 0.3 + rnd() * 0.45, r: 0.8 + rnd() * 1.8, lastX: 0, lastZ: 0 });
  }
  scene.add(bf);
  const meadow = (x, z) => {
    const y = td.height(x, z);
    if (Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.05) return false;
    if (Math.abs(x - TEMPLE.x) < TD.L / 2 + 4 && Math.abs(z - TEMPLE.z) < TD.Wd / 2 + 4) return false;
    if (Math.hypot(x - THOLOS.x, z - THOLOS.z) < THOLOS.r) return false;
    if (x > STOA.x0 && x < STOA.x1 && Math.abs(z - STOA.z) < STOA.d / 2 + 1) return false;
    return y > LAKE.y + 0.5;
  };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);

  // ---------------- motes ----------------
  const M = 900, BOX = 14;
  const base = new Float32Array(M * 3), seed = new Float32Array(M);
  for (let i = 0; i < M; i++) { base[i * 3] = (rnd() * 2 - 1) * BOX; base[i * 3 + 1] = (rnd() * 2 - 1) * BOX; base[i * 3 + 2] = (rnd() * 2 - 1) * BOX; seed[i] = rnd(); }
  const mg = new THREE.BufferGeometry();
  mg.setAttribute('position', new THREE.BufferAttribute(base, 3)); mg.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const moteMat = new THREE.ShaderMaterial({
    uniforms: { ...mapUniforms(td), time: timeU, camP: { value: new THREE.Vector3() }, sunDir: { value: SUN }, res: { value: new THREE.Vector2(1280, 720) }, amount: { value: 1 } },
    vertexShader: NOISE + MAPS_GLSL + `
      uniform float time; uniform vec3 camP; uniform vec3 sunDir; uniform vec2 res; uniform float amount;
      attribute float seed; varying float vI;
      void main(){
        // drift with the breeze, wrapped into a box that travels with the viewer
        vec3 drift = vec3(0.35, 0.05, 0.12)*time + 0.25*vec3(sin(time*0.7 + seed*40.0), sin(time*0.9 + seed*17.0), cos(time*0.6 + seed*23.0));
        vec3 rel = mod(position + drift - camP + ${BOX.toFixed(1)}, ${(2 * BOX).toFixed(1)}) - ${BOX.toFixed(1)};
        vec3 wp = camP + rel;
        vec4 mv = viewMatrix*vec4(wp, 1.0);
        gl_Position = projectionMatrix*mv;
        float d = length(rel);
        // forward scattering towards the sun, only where the mote is in sunlight
        float fwd = pow(max(dot(normalize(rel), sunDir), 0.0), 5.0);
        float lit = terrainShadow(wp);
        vI = amount * lit * (0.06 + 2.2*fwd) * smoothstep(${BOX.toFixed(1)}, ${(BOX * 0.55).toFixed(1)}, d) * smoothstep(0.4, 1.6, d) * (0.5 + 0.5*seed);
        gl_PointSize = clamp(0.014 * res.y * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.1), 1.0, 6.0);
      }`,
    fragmentShader: `varying float vI;
      void main(){ vec2 c = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.1, length(c)); gl_FragColor = vec4(vec3(1.0, 0.82, 0.55)*vI*a, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const motes = new THREE.Points(mg, moteMat); motes.frustumCulled = false; scene.add(motes);

  window.registerExtra({
    update(t) {
      timeU.value = t;
      const cp = camera.position;
      const agl = cp.y - td.height(cp.x, cp.z);
      moteMat.uniforms.camP.value.copy(cp);
      moteMat.uniforms.amount.value = THREE.MathUtils.clamp(1.4 - agl / 30, 0, 1);
      const show = agl < 25; bf.visible = show; if (!show) return;
      const fw = camera.getWorldDirection(v).setY(0).normalize(); const fx = fw.x, fz = fw.z;
      flies.forEach((f, i) => {
        if (Math.hypot(f.ax - cp.x, f.az - cp.z) > 20) {
          // re-home somewhere ahead in the meadow
          for (let k = 0; k < 12; k++) {
            const a = Math.atan2(fz, fx) + (rnd() - 0.5) * 2.0, d = 3 + rnd() * 9;
            const x = cp.x + Math.cos(a) * d, z = cp.z + Math.sin(a) * d;
            if (meadow(x, z)) { f.ax = x; f.az = z; break; }
          }
          if (f.ax > 1e8) return;
        }
        const tt = t + f.p;
        const x = f.ax + Math.sin(tt * f.w1) * f.r + Math.sin(tt * 2.3 + f.p) * 0.25;
        const z = f.az + Math.cos(tt * f.w2) * f.r + Math.cos(tt * 1.9 + f.p) * 0.25;
        const y = td.height(x, z) + 0.75 + 0.8 * (0.5 + 0.5 * Math.sin(tt * 0.8)) + 0.07 * Math.sin(tt * 11.0);
        const hd = Math.atan2(x - f.lastX, z - f.lastZ); f.lastX = x; f.lastZ = z;
        e.set(0.25 * Math.sin(tt * 3.0), hd, 0.3 * Math.sin(tt * 2.1)); q.setFromEuler(e);
        m4.compose(v.set(x, y, z), q, one.setScalar(1.7));
        bf.setMatrixAt(i, m4);
      });
      bf.instanceMatrix.needsUpdate = true;
    },
  });
}
