// Living creatures: golden eagles (articulated wings with primary feathers) and a flock of rock doves.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE } from './glsl.js';
import { MAPS_GLSL, mapUniforms } from './terrain.js';
import { mulberry32 } from './noise.js';
import { TEMPLE } from './world.js';

function featherMat(td, base, ctx) {
  const m = new THREE.MeshStandardMaterial({ color: base, roughness: 0.8, metalness: 0, envMap: ctx.envMap, side: THREE.DoubleSide });
  const mu = mapUniforms(td);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, mu);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPb; varying vec3 vLPb;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPb = (modelMatrix*vec4(transformed,1.)).xyz; vLPb = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPb; varying vec3 vLPb;\n' + NOISE + MAPS_GLSL)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float barb = 0.75 + 0.25*sin(vLPb.x*90.0 + vLPb.z*140.0);
        diffuseColor.rgb *= barb * (0.85 + 0.3*vnoise3(vLPb*25.0));`)
      .replace('directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow', 'directLight.color *= terrainShadow(vWPb); directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow');
  };
  return m;
}

// Wing: inner arm + hand with separated primaries; built in local space, root at origin, span along +x
function wingGeo(span, chord, primaries = 6) {
  const parts = [];
  const inner = new THREE.Shape();
  inner.moveTo(0, chord * 0.35); inner.bezierCurveTo(span * 0.25, chord * 0.42, span * 0.5, chord * 0.38, span * 0.62, chord * 0.3);
  inner.lineTo(span * 0.62, -chord * 0.55); inner.bezierCurveTo(span * 0.45, -chord * 0.7, span * 0.2, -chord * 0.72, 0, -chord * 0.62); inner.lineTo(0, chord * 0.35);
  const ig = new THREE.ShapeGeometry(inner, 12); ig.rotateX(-Math.PI / 2); parts.push(ig);
  // primaries: slotted "fingers"
  for (let k = 0; k < primaries; k++) {
    const t = k / (primaries - 1); const len = span * (0.36 + 0.06 * Math.sin(t * Math.PI)); const w = chord * 0.11;
    const f = new THREE.Shape(); f.moveTo(0, -w); f.quadraticCurveTo(len * 0.6, -w * 1.1, len, 0); f.quadraticCurveTo(len * 0.6, w * 1.1, 0, w); f.lineTo(0, -w);
    const fg = new THREE.ShapeGeometry(f, 6); fg.rotateX(-Math.PI / 2);
    fg.rotateY(-(t - 0.35) * 0.55); fg.translate(span * 0.6, 0.0, -chord * 0.48 + t * chord * 0.7);
    parts.push(fg);
  }
  // coverts: slight camber
  const g = mergeGeometries(parts.map(p => { p.deleteAttribute('uv'); return p; }));
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, 0.04 * span * Math.sin(Math.min(1, x / span) * Math.PI) * (1 - Math.abs(z) / chord) ); }
  g.computeVertexNormals(); return g;
}

function buildEagle(td, ctx) {
  const root = new THREE.Group();
  const brown = featherMat(td, new THREE.Color(0.13, 0.08, 0.045), ctx);
  const golden = featherMat(td, new THREE.Color(0.45, 0.3, 0.12), ctx);
  const beakM = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.75, 0.6, 0.2), roughness: 0.4 });
  // body: lathe along z
  const prof = []; for (let i = 0; i <= 20; i++) { const t = i / 20; prof.push(new THREE.Vector2(Math.max(0.01, 0.17 * Math.sin(Math.pow(t, 0.8) * Math.PI) * (1 - 0.3 * t)), t * 0.95 - 0.45)); }
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 16), brown); body.rotation.x = Math.PI / 2; body.scale.set(1, 1, 0.8);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), golden); head.position.set(0, 0.03, -0.5); head.scale.set(1, 0.95, 1.25);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 10), beakM); beak.rotation.x = -Math.PI / 2 - 0.4; beak.position.set(0, 0.0, -0.6);
  const tailS = new THREE.Shape(); tailS.moveTo(-0.06, 0); tailS.lineTo(-0.16, 0.34); tailS.quadraticCurveTo(0, 0.4, 0.16, 0.34); tailS.lineTo(0.06, 0); tailS.lineTo(-0.06, 0);
  const tail = new THREE.Mesh(new THREE.ShapeGeometry(tailS), brown); tail.rotation.x = Math.PI / 2; tail.position.set(0, 0, 0.42);
  root.add(body, head, beak, tail);
  const wg = wingGeo(1.05, 0.5, 6);
  const wings = [];
  for (const s of [1, -1]) {
    const pivot = new THREE.Group(); pivot.position.set(0.06 * s, 0.05, -0.08);
    const w = new THREE.Mesh(wg, brown); if (s < 0) w.scale.x = -1;
    pivot.add(w); root.add(pivot); wings.push({ pivot, s });
  }
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  root.userData.wings = wings;
  return root;
}

export async function setup(ctx) {
  const { td, scene } = ctx;
  // eagles fly scripted arcs relative to the cinematic (positions given as smooth functions of time)
  const eagles = [buildEagle(td, ctx), buildEagle(td, ctx), buildEagle(td, ctx)];
  eagles.forEach(e => { e.scale.setScalar(1.15); scene.add(e); });
  const tmp = new THREE.Vector3();
  // position relative to the camera (forward, right, up offsets) so the eagle crosses the frame as directed
  const rel = (t, f, r, u, flap, bank) => {
    const cp = new THREE.Vector3(...ctx.cameraPath.pos(t)), cl = new THREE.Vector3(...ctx.cameraPath.look(t));
    const fwd = cl.sub(cp).normalize(); const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd);
    return { p: cp.addScaledVector(fwd, f).addScaledVector(right, r).addScaledVector(up, u), flap: flap ? 1 : 0, bank };
  };
  const eagleTrack = [
    // intro: glides across in front of the camera, banking
    (t) => rel(t, 24 - (t - 0.6) * 1.5, 15 - (t - 0.6) * 10.5, -3.0 + 0.8 * Math.sin(t * 1.4), t > 2.4 && t < 3.3, -0.3),
    // circling the summit
    (t) => { const a = t * 0.22 + 1.0; return { p: new THREE.Vector3(TEMPLE.x + Math.cos(a) * 70, 1545 + 6 * Math.sin(t * 0.5), Math.sin(a) * 70), flap: (t % 5) < 0.8 ? 1 : 0, bank: 0.45, dir: new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)) }; },
    // finale: rises past the camera as it pulls back
    (t) => rel(t, 14 + (t - 17) * 3.0, -9 + (t - 17) * 4.5, -3 - (t - 17) * 2.2, t > 17.3 && t < 18.4, 0.3),
  ];
  // interactive walk: no scripted camera, so every eagle soars on its own thermal around the summit
  const walk = !ctx.cameraPath;
  if (walk) {
    const soar = (cx, cz, r, h, sp, ph) => (t) => {
      const a = t * sp + ph; const rr = r * (1 + 0.18 * Math.sin(t * 0.07 + ph));
      return { p: new THREE.Vector3(cx + Math.cos(a) * rr, h + 14 * Math.sin(t * 0.11 + ph), cz + Math.sin(a) * rr),
        flap: (t + ph * 3) % 11 < 1.1 ? 1 : 0, bank: 0.35 * Math.sign(sp), dir: new THREE.Vector3(-Math.sin(a) * Math.sign(sp), 0, Math.cos(a) * Math.sign(sp)) };
    };
    eagleTrack[0] = soar(260, 10, 150, 1470, -0.09, 0.5);     // over the lake basin
    eagleTrack[2] = soar(-40, -30, 210, 1600, 0.07, 2.4);     // high above the precinct
  }
  // flock of doves circling the temple
  const doveGeo = (() => {
    const b = new THREE.SphereGeometry(0.11, 8, 6); b.scale(0.8, 0.7, 1.6);
    const w = new THREE.PlaneGeometry(0.34, 0.14); w.rotateX(-Math.PI / 2);
    const wl = w.clone(); wl.translate(0.18, 0, 0); const wr = w.clone(); wr.translate(-0.18, 0, 0);
    // mark wing vertices for flapping via a 'flap' attribute
    const tagF = (g, v) => { g.deleteAttribute('uv'); g.setAttribute('flap', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1)); return g; };
    return mergeGeometries([tagF(b, 0), tagF(wl, 1), tagF(wr, -1)]);
  })();
  const N = 46, rnd = mulberry32(31);
  const doveMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.55, 0.56, 0.6), roughness: 0.8, side: THREE.DoubleSide, envMap: ctx.envMap });
  const flapT = { value: 0 };
  doveMat.onBeforeCompile = (sh) => {
    sh.uniforms.time = flapT;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float flap; uniform float time;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = instanceMatrix[3].x*1.7 + instanceMatrix[3].z*0.9;
        float ang = sin(time*15.0 + ph)*0.9;
        if (abs(flap) > 0.5) { float d = abs(transformed.x); transformed.y += sin(ang)*d; transformed.x = sign(transformed.x)*cos(ang)*d; }`);
  };
  const doves = new THREE.InstancedMesh(doveGeo, doveMat, N); doves.frustumCulled = false; doves.castShadow = true; scene.add(doves);
  const birds = Array.from({ length: N }, () => ({ r: 35 + rnd() * 30, h: 1512 + rnd() * 22, sp: 0.35 + rnd() * 0.15, ph: rnd() * 6.28, wob: rnd() * 6.28 }));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();

  window.registerExtra({
    update(t) {
      eagles.forEach((e, i) => {
        e.visible = walk || (i === 0 && t > 0.3 && t < 4.2) || i === 1 || (i === 2 && t > 16.9 && t < 20);
        if (!e.visible) return;
        const a = eagleTrack[i](t), b = eagleTrack[i](t + 0.05);
        e.position.copy(a.p);
        const d = a.dir || b.p.clone().sub(a.p).normalize();
        tmp.copy(e.position).sub(d); e.up.set(0, 1, 0); e.lookAt(tmp);   // model faces -z
        e.rotateZ(a.bank);
        const glide = 0.08 * Math.sin(t * 1.3 + i);
        const flapA = a.flap ? Math.sin(t * 9.0 + i) * 0.75 : glide;
        e.userData.wings.forEach(({ pivot, s }) => { pivot.rotation.z = s * (flapA + 0.12); pivot.rotation.x = a.flap ? Math.cos(t * 9.0 + i) * 0.15 : 0.0; });
      });
      flapT.value = t;
      birds.forEach((b, i) => {
        const a = b.ph + t * b.sp;
        const p = new THREE.Vector3(TEMPLE.x + Math.cos(a) * b.r * 1.25, b.h + 3 * Math.sin(t * 0.9 + b.wob), Math.sin(a) * b.r);
        const d = new THREE.Vector3(-Math.sin(a) * 1.25, 0.1 * Math.cos(t * 0.9 + b.wob), Math.cos(a)).normalize();
        q.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), d.clone().negate(), new THREE.Vector3(0, 1, 0)));
        q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.4));
        m4.compose(p, q, new THREE.Vector3(1, 1, 1)); doves.setMatrixAt(i, m4);
      });
      doves.instanceMatrix.needsUpdate = true;
    },
  });
  ctx.eagles = eagles;
}
