// Lake surface with planar reflection, depth-based absorption, caustics, wind ripples; plus the waterfall.
import * as THREE from 'three';
import { NOISE } from './glsl.js';
import { MAPS_GLSL, mapUniforms } from './terrain.js';
import { LAKE, OUTLET_X } from './world.js';

export function createLake(td, ctx) {
  const W = Math.ceil(ctx.W / 2), H = Math.ceil(ctx.H / 2);
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 2 });
  const geo = new THREE.CircleGeometry(1, 128); geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...mapUniforms(td), tRefl: { value: rt.texture }, time: { value: 0 }, sunDir: { value: ctx.sunDir }, sunCol: { value: ctx.sunCol },
      tSky: { value: ctx.skyTex }, lakeY: { value: LAKE.y }, res: { value: new THREE.Vector2(ctx.W, ctx.H) }, flowTo: { value: new THREE.Vector2(OUTLET_X, LAKE.z) },
    },
    vertexShader: `varying vec3 vWP; void main(){ vec4 w = modelMatrix*vec4(position,1.); vWP = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: NOISE + MAPS_GLSL + /* glsl */`
      uniform sampler2D tRefl; uniform sampler2D tSky; uniform float time; uniform vec3 sunDir; uniform vec3 sunCol; uniform float lakeY; uniform vec2 res; uniform vec2 flowTo;
      varying vec3 vWP;
      float waveH(vec2 p){
        vec2 fl = normalize(flowTo - p + 1e-3) * 0.25;
        float h = 0.0;
        h += 0.06*vnoise2(p*0.35 + vec2(time*0.25, time*0.11) + fl*time);
        h += 0.035*vnoise2(p*0.9 - vec2(time*0.4, -time*0.2));
        h += 0.016*vnoise2(p*2.3 + vec2(-time*0.7, time*0.5));
        h += 0.007*vnoise2(p*5.7 + vec2(time*1.1, time*0.9));
        // wind gust patches (cat's paws)
        float gust = smoothstep(0.45, 0.8, fbm2(p*0.02 + vec2(time*0.05, 0.), 3));
        h += gust*0.012*vnoise2(p*9.0 + time*1.7);
        return h;
      }
      void main(){
        vec4 ts = terrainSample(vWP.xz);
        float depth = lakeY - ts.x;
        if (depth < -0.05) discard;
        if (vWP.x > flowTo.x - 2.0) discard; // the brink: beyond it the water is the waterfall, not a sheet over the gorge
        vec3 V = normalize(cameraPosition - vWP); float dist = length(cameraPosition - vWP);
        float e = 0.05 + dist*0.002;
        float h0 = waveH(vWP.xz), hx = waveH(vWP.xz + vec2(e,0.)), hz = waveH(vWP.xz + vec2(0.,e));
        float amp = mix(1.0, 0.35, smoothstep(30., 400., dist));
        vec3 N = normalize(vec3(-(hx-h0)/e*amp, 1.0, -(hz-h0)/e*amp));
        float NdV = max(dot(N, V), 0.0);
        float F = 0.02 + 0.98*pow(1.0 - NdV, 5.0);
        // reflection (planar, distorted by ripples)
        vec2 suv = gl_FragCoord.xy/res;
        vec2 dist2 = N.xz * 0.06 * clamp(12.0/dist, 0.15, 1.0);
        vec3 refl = texture2D(tRefl, vec2(1.0 - suv.x, suv.y) + vec2(-dist2.x, dist2.y)).rgb;
        // refraction: bottom stones + caustics, absorbed with depth
        vec2 bp = vWP.xz - N.xz*depth*0.6;
        float stones = smoothstep(0.2, 0.0, voronoi2(bp*1.6, bp).x) ;
        vec3 bottom = mix(vec3(0.34,0.32,0.26), vec3(0.48,0.45,0.37), vnoise2(bp*2.0)) * (0.75 + 0.35*stones);
        bottom *= mix(1.0, 0.6, smoothstep(0.5, 0.7, fbm2(bp*0.15, 3)));   // algae patches
        vec2 cc;
        float ca = voronoi2(bp*0.9 + vec2(time*0.3, time*0.17), cc).x; float cb = voronoi2(bp*1.3 - vec2(time*0.21, -time*0.33), cc).x;
        float caustic = pow(1.0 - min(ca, cb), 6.0);
        float sh = terrainShadow(vec3(vWP.x, lakeY, vWP.z));
        vec3 Ein = sunCol*max(sunDir.y,0.)*sh;
        vec3 lightB = bottom/3.14159*(Ein*(0.6 + 1.8*caustic) + vec3(0.5,0.6,0.7)*2.2);
        float path = depth / max(NdV, 0.15);
        vec3 absorb = exp(-path*vec3(0.42, 0.11, 0.07));
        vec3 deepCol = vec3(0.004, 0.03, 0.035) + Ein*vec3(0.002,0.012,0.012);
        vec3 refr = lightB*absorb + deepCol*(1.0 - absorb);
        vec3 col = mix(refr, refl, F);
        // sun glitter
        vec3 Hh = normalize(sunDir + V); float spec = pow(max(dot(N, Hh), 0.0), 900.0) * 900.0 * 0.08 + pow(max(dot(N,Hh),0.0), 120.0)*0.6;
        col += sunCol * spec * sh * F * 6.0;
        // shoreline foam and wet fringe
        float foam = smoothstep(0.22, 0.0, depth) * (0.5 + 0.5*vnoise2(vWP.xz*3.0 + time*0.6));
        col = mix(col, (Ein*0.8 + vec3(0.8,0.9,1.0))*0.28, foam*0.6);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(LAKE.x, LAKE.y, LAKE.z); mesh.scale.set(LAKE.rx * 1.35, 1, LAKE.rz * 1.35);
  mesh.renderOrder = 1;

  const mirrorCam = new THREE.PerspectiveCamera();
  const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), -LAKE.y + 0.05);
  function renderReflection(renderer, scene, camera, hideList) {
    // visible?
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const sphere = new THREE.Sphere(new THREE.Vector3(LAKE.x, LAKE.y, LAKE.z), LAKE.rx * 1.3);
    if (!frustum.intersectsSphere(sphere) || camera.position.y < LAKE.y) { mesh.visible = false; return false; }
    mesh.visible = true;
    mirrorCam.copy(camera);
    // mirror about the water plane; flip x in texture lookup compensates handedness
    const m = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * LAKE.y, 0, 0, 1, 0, 0, 0, 0, 1);
    mirrorCam.matrixWorld.copy(m).multiply(camera.matrixWorld).multiply(new THREE.Matrix4().makeScale(-1, 1, 1));
    mirrorCam.matrixWorldInverse.copy(mirrorCam.matrixWorld).invert();
    mirrorCam.matrixAutoUpdate = false; mirrorCam.matrixWorldAutoUpdate = false;
    mirrorCam.projectionMatrix.copy(camera.projectionMatrix); mirrorCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    const vis = hideList.map(o => o.visible); hideList.forEach(o => (o.visible = false));
    mesh.visible = false;
    renderer.clippingPlanes = [clip];
    scene.fog = ctx.reflFog;
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, mirrorCam);
    renderer.clippingPlanes = []; scene.fog = null;
    hideList.forEach((o, i) => (o.visible = vis[i]));
    mesh.visible = true;
    return true;
  }
  return { mesh, mat, renderReflection, rt };
}

// Waterfall ribbon hugging the cliff below the outlet
export function createWaterfall(td, ctx) {
  const segH = 90, segW = 24;
  const pos = [], uv = [], idx = [];
  const top = LAKE.y + 0.2;
  // follow the cliff: for each height, find x where terrain drops below it
  for (let j = 0; j <= segH; j++) {
    const v = j / segH; const y = top - v * 100;
    for (let i = 0; i <= segW; i++) {
      const u = i / segW; const z = LAKE.z + (u - 0.5) * (11 + v * 12);
      let x = OUTLET_X - 4;
      // free-fall parabola away from the lip, but never inside rock
      const fall = OUTLET_X - 2 + Math.sqrt(Math.max(0, top - y)) * 1.6;
      x = fall;
      for (let k = 0; k < 80 && td.height(x, z) > y - 0.5; k++) x += 0.5;
      pos.push(x + 0.6, y, z); uv.push(u, v);
    }
  }
  for (let j = 0; j < segH; j++) for (let i = 0; i < segW; i++) {
    const a = j * (segW + 1) + i, b = a + 1, c = a + segW + 1, d = c + 1; idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  const mat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, sunCol: { value: ctx.sunCol }, ...ctx.depthU, res: { value: new THREE.Vector2(ctx.W, ctx.H) } },
    vertexShader: `varying vec2 vUv; varying vec3 vWP; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.); vWP = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: NOISE + `uniform float time; uniform vec3 sunCol; uniform sampler2D tDepth; uniform vec2 res; uniform vec2 nf; varying vec2 vUv; varying vec3 vWP;
      float lin(float d){ float z = d*2.-1.; return 2.*nf.x*nf.y/(nf.y+nf.x - z*(nf.y-nf.x)); }
      void main(){
        float sd = texture2D(tDepth, gl_FragCoord.xy/res).r;
        float soft = clamp((lin(sd) - lin(gl_FragCoord.z))*0.8, 0., 1.);
        if (soft <= 0.) discard;
        float v = vUv.y, u = vUv.x;
        // several strands that braid and break up as they fall
        float strands = 0.5 + 0.5*sin(u*18.0 + fbm2(vec2(u*3.0, v*2.0 - time*0.3), 3)*6.0);
        float edgeN = fbm2(vec2(v*6.0 - time*2.5, u*2.0), 3)*0.25;
        float edge = smoothstep(0.0, 0.12 + v*0.15 + edgeN, u) * smoothstep(1.0, 0.88 - v*0.15 - edgeN, u);
        float spd = 1.0 + v*3.0;
        float s1 = fbm2(vec2(u*16.0, v*6.0 - time*spd*1.7), 4);
        float s2 = vnoise2(vec2(u*48.0, v*26.0 - time*spd*4.5));
        float streak = smoothstep(0.32, 0.78, s1*0.7 + s2*0.4);
        float a = edge * (0.25 + 0.75*streak) * mix(0.55, 1.0, strands) * (0.75 + 0.25*smoothstep(0.0,0.1,v));
        float mist = smoothstep(0.7, 1.0, v);
        a = mix(a, a*0.6 + 0.25*edge, mist);
        vec3 c = vec3(0.85,0.9,0.95) * (0.9 + 0.6*streak) * 0.9 + sunCol*0.02*streak;
        gl_FragColor = vec4(c*a*soft, a*soft);
      }`,
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  return new THREE.Mesh(g, mat);
}
