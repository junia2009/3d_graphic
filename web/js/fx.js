// Effects composited after the atmosphere: ray-marched brazier fire, embers, smoke, floating dust motes,
// waterfall spray, and lightning bolts crawling over the cloud sea.
import * as THREE from 'three';
import { NOISE } from './glsl.js';
import { mulberry32 } from './noise.js';
import { LAKE, OUTLET_X, CLOUD } from './world.js';

const SOFT = /* glsl */`
uniform sampler2D tDepth; uniform vec2 nf; uniform vec2 res;
float linD(float d){ float z = d*2.-1.; return 2.*nf.x*nf.y/(nf.y+nf.x - z*(nf.y-nf.x)); }
float sceneDist(){ return linD(texture2D(tDepth, gl_FragCoord.xy/res).r); }
`;

export async function setup(ctx) {
  const { fxScene, brazier, W, H } = ctx;
  const common = { ...ctx.depthU, res: { value: new THREE.Vector2(W, H) }, time: { value: 0 } };
  const fp = brazier.userData.firePos;

  // ---------- fire: ray-marched emissive volume inside a box ----------
  const fireMat = new THREE.ShaderMaterial({
    uniforms: { ...common, center: { value: fp.clone() } },
    vertexShader: `varying vec3 vWP; void main(){ vec4 w = modelMatrix*vec4(position,1.); vWP = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: NOISE + SOFT + /* glsl */`
      uniform float time; uniform vec3 center; varying vec3 vWP;
      vec3 blackbody(float t){ // t in [0,1] -> fire colour ramp (linear HDR)
        return vec3(1.0, 0.32, 0.06)*smoothstep(0.0,0.35,t)*3.0 + vec3(0.0,0.55,0.25)*smoothstep(0.35,0.75,t)*4.0 + vec3(0.0,0.0,0.4)*smoothstep(0.75,1.0,t)*5.0; }
      float flame(vec3 p){
        vec3 q = p - center; float hgt = q.y + 1.2;           // 0 at the coal bed
        if (hgt < 0.0) return 0.0;
        vec3 w = vec3(q.x, hgt*0.9 - time*3.2, q.z);
        float n = fbm3(w*1.25 + vec3(0.0, 0.0, time*0.3), 4);
        float n2 = vnoise3(w*3.1 - vec3(time*0.7));
        float r = length(q.xz + vec2(sin(hgt*1.3 - time*4.0), cos(hgt*1.1 - time*3.3))*0.12*hgt);
        float shape = 1.55*(1.0 - hgt/5.8) - r;           // cone
        float d = shape + (n - 0.5)*1.6 + (n2-0.5)*0.4;
        return clamp(d*1.4, 0.0, 1.0) * smoothstep(0.0, 0.3, hgt);
      }
      void main(){
        vec3 ro = cameraPosition, rd = normalize(vWP - cameraPosition);
        // box entry/exit
        vec3 bmin = center - vec3(2.0,1.3,2.0), bmax = center + vec3(2.0,5.2,2.0);
        vec3 t0 = (bmin - ro)/rd, t1 = (bmax - ro)/rd; vec3 tmn = min(t0,t1), tmx = max(t0,t1);
        float ta = max(max(max(tmn.x,tmn.y),tmn.z), 0.0), tb = min(min(tmx.x,tmx.y),tmx.z);
        float sd = sceneDist(); vec3 fw = normalize((inverse(viewMatrix)*vec4(0.,0.,-1.,0.)).xyz);
        tb = min(tb, sd/max(dot(rd, fw), 0.05));
        if (tb <= ta) discard;
        const int N = 28; float dt = (tb-ta)/float(N);
        float jit = hash12(gl_FragCoord.xy + time*60.0);
        vec3 acc = vec3(0.); float T = 1.0;
        for (int i=0;i<N;i++){
          vec3 p = ro + rd*(ta + (float(i)+jit)*dt);
          float d = flame(p);
          if (d > 0.001) {
            float hgt = p.y - center.y + 1.2;
            float temp = clamp(d*1.3 - hgt*0.06, 0.0, 1.0);
            vec3 em = blackbody(temp) * (2.5 + 6.0*temp);
            float a = 1.0 - exp(-d*dt*1.6);
            acc += T*em*a; T *= 1.0 - a*0.35;    // flames are mostly emissive, weakly absorbing
          }
        }
        gl_FragColor = vec4(acc, 0.0);
      }`,
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  const fireBox = new THREE.Mesh(new THREE.BoxGeometry(4, 6.5, 4), fireMat);
  fireBox.position.copy(fp).add(new THREE.Vector3(0, 1.95, 0)); fireBox.material.side = THREE.BackSide; fireBox.frustumCulled = false;
  fxScene.add(fireBox);

  // ---------- particles (embers, dust, spray, smoke) share one point shader ----------
  const pointMat = (kind, count, extraU = {}) => new THREE.ShaderMaterial({
    uniforms: { ...common, ...extraU },
    vertexShader: NOISE + /* glsl */`
      uniform float time; attribute vec4 seed; varying float vA; varying vec3 vCol; varying float vSoftZ;
      uniform vec3 origin; uniform vec3 camPosU; uniform vec3 sunDirU; uniform float dustAmt;
      void main(){
        vec3 p; float size; vA = 1.0; vCol = vec3(1.);
        ${kind === 'ember' ? `
          float life = 2.6 + seed.w*1.8; float age = mod(time + seed.w*17.0, life); float u = age/life;
          p = origin + vec3((seed.x-0.5)*2.6, 0.0, (seed.z-0.5)*2.6);
          p.y += age*(2.4 + seed.y*2.0);
          p.x += sin(age*2.3 + seed.x*20.0)*0.6*u + age*0.6; p.z += cos(age*1.7 + seed.z*20.0)*0.6*u + age*0.25;
          vA = smoothstep(0.0,0.05,u)*(1.0-u)*(0.6+0.4*sin(time*20.0+seed.y*50.0));
          vCol = mix(vec3(6.0,1.6,0.3), vec3(3.0,0.5,0.08), u)*1.5; size = 0.06 + 0.05*seed.y;`
        : kind === 'dust' ? `
          // motes in a box wrapped around the camera, drifting with the breeze
          vec3 box = vec3(36.0, 18.0, 36.0);
          vec3 q = seed.xyz*box + vec3(time*0.6, sin(time*0.3+seed.w*6.0)*0.6, time*0.25) + vec3(sin(time*0.7+seed.w*31.0), 0.0, cos(time*0.5+seed.w*17.0))*0.8;
          p = camPosU + mod(q - camPosU + box*0.5, box) - box*0.5;
          float fwd = pow(max(dot(normalize(p - camPosU), sunDirU), 0.0), 5.0);
          vA = (0.18*fwd) * (0.4 + 0.6*seed.w) * dustAmt;
          vCol = vec3(1.0,0.85,0.6)*2.0; size = 0.012 + 0.02*seed.y;`
        : kind === 'spray' ? `
          float life = 1.8; float age = mod(time*1.0 + seed.w*7.0, life); float u = age/life;
          p = origin + vec3(age*2.0 + seed.x*3.0, -age*age*4.0 - seed.y*60.0*u, (seed.z-0.5)*14.0 + sin(seed.w*40.0+age)*1.5);
          vA = (1.0-u)*0.12; vCol = vec3(0.9); size = 0.25 + seed.y*0.5 + u*1.2;`
        : `
          float life = 9.0; float age = mod(time + seed.w*life, life); float u = age/life;
          p = origin + vec3((seed.x-0.5)*1.5, 2.0 + age*1.6, (seed.z-0.5)*1.5);
          p.x += age*age*0.12 + sin(age*0.8+seed.y*9.0)*0.6*u; p.z += age*0.3;
          vA = smoothstep(0.0,0.15,u)*(1.0-u)*0.22; vCol = vec3(0.28,0.26,0.25); size = 1.0 + u*6.0;`}
        vec4 mv = viewMatrix*vec4(p,1.); gl_Position = projectionMatrix*mv;
        vSoftZ = -mv.z;
        gl_PointSize = clamp(size * ${(H / 2 / Math.tan((50 * Math.PI / 180) / 2)).toFixed(1)} / -mv.z, 1.0, 256.0);
        ${kind === 'dust' ? 'float coc = clamp(abs(-mv.z - 6.0)*0.6, 0.0, 6.0); gl_PointSize += coc; vA /= (1.0 + coc*0.4);' : ''}
      }`,
    fragmentShader: SOFT + /* glsl */`
      varying float vA; varying vec3 vCol; varying float vSoftZ;
      void main(){
        vec2 c = gl_PointCoord - 0.5; float r = length(c); if (r > 0.5) discard;
        float soft = clamp((sceneDist() - vSoftZ)*${kind === 'smoke' || kind === 'spray' ? '0.3' : '3.0'}, 0.0, 1.0);
        float a = vA * soft * ${kind === 'smoke' || kind === 'spray' ? 'smoothstep(0.5, 0.0, r)' : 'smoothstep(0.5, 0.15, r)'};
        ${kind === 'smoke' ? 'gl_FragColor = vec4(vCol*a, a);' : 'gl_FragColor = vec4(vCol*a, 0.0);'}
      }`,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: kind === 'smoke' ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor,
  });
  const pts = (n, seedN) => {
    const r = mulberry32(seedN); const g = new THREE.BufferGeometry();
    const s = new Float32Array(n * 4); for (let i = 0; i < s.length; i++) s[i] = r();
    g.setAttribute('seed', new THREE.BufferAttribute(s, 4)); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    return g;
  };
  const camPosU = { value: new THREE.Vector3() }, sunDirU = { value: ctx.sunDir }, dustAmt = { value: 1 };
  const smoke = new THREE.Points(pts(60, 5), pointMat('smoke', 60, { origin: { value: fp.clone().add(new THREE.Vector3(0, 2.5, 0)) }, camPosU, sunDirU, dustAmt }));
  const embers = new THREE.Points(pts(500, 7), pointMat('ember', 500, { origin: { value: fp.clone().add(new THREE.Vector3(0, 0.5, 0)) }, camPosU, sunDirU, dustAmt }));
  const dust = new THREE.Points(pts(3500, 9), pointMat('dust', 3500, { origin: { value: new THREE.Vector3() }, camPosU, sunDirU, dustAmt }));
  const spray = new THREE.Points(pts(500, 11), pointMat('spray', 500, { origin: { value: new THREE.Vector3(OUTLET_X + 2, LAKE.y, LAKE.z) }, camPosU, sunDirU, dustAmt }));
  for (const p of [smoke, embers, dust, spray]) { p.frustumCulled = false; fxScene.add(p); }
  ctx.fxSpray = spray;
  ctx.fxPoints = { pointMat, pts, camPosU, sunDirU, dustAmt };
  smoke.renderOrder = 1; fireBox.renderOrder = 2; embers.renderOrder = 3; dust.renderOrder = 4;

  // ---------- lightning: branched bolts as camera-facing glowing ribbons ----------
  const boltMat = new THREE.ShaderMaterial({
    uniforms: { ...common, intensity: { value: 0 } },
    vertexShader: `attribute float w; attribute vec3 dir; varying float vU; varying float vW;
      void main(){ vec3 p = (modelMatrix*vec4(position,1.)).xyz; vec3 v = normalize(cameraPosition - p);
        vec3 side = normalize(cross(dir, v)); vU = uv.x; vW = w;
        p += side*(uv.x-0.5)*w; gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); }`,
    fragmentShader: `uniform float intensity; varying float vU; varying float vW;
      void main(){ float x = abs(vU-0.5)*2.0; float core = exp(-x*x*18.0); float glow = exp(-x*x*3.0)*0.35;
        gl_FragColor = vec4(vec3(0.75,0.82,1.0)*(core*30.0 + glow*6.0)*intensity*min(vW,3.0)/3.0, 0.0); }`,
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  function boltGeometry(start, end, seedN) {
    const r = mulberry32(seedN); const segs = [];
    const branch = (a, b, width, depth) => {
      const n = 22; let prev = a.clone();
      const dirv = b.clone().sub(a); const len = dirv.length();
      for (let i = 1; i <= n; i++) {
        const t = i / n; const p = a.clone().lerp(b, t);
        const off = new THREE.Vector3(r() - 0.5, (r() - 0.5) * 0.4, r() - 0.5).multiplyScalar(len * 0.09 * Math.sin(Math.PI * t));
        p.add(off);
        segs.push([prev.clone(), p.clone(), width * (1 - t * 0.5)]);
        if (depth < 2 && r() < 0.22) {
          const bd = dirv.clone().normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), (r() - 0.5) * 2.0).multiplyScalar(len * (0.2 + r() * 0.3));
          bd.y -= len * 0.05 * r();
          branch(p.clone(), p.clone().add(bd), width * 0.45, depth + 1);
        }
        prev = p;
      }
    };
    branch(start, end, 3.0, 0);
    const pos = [], uv = [], w = [], dir = [], idx = [];
    segs.forEach(([a, b, wd], k) => {
      const d = b.clone().sub(a).normalize(); const base = k * 4;
      for (const [p, u] of [[a, 0], [a, 1], [b, 0], [b, 1]]) { pos.push(p.x, p.y, p.z); uv.push(u, 0); w.push(wd); dir.push(d.x, d.y, d.z); }
      idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('w', new THREE.Float32BufferAttribute(w, 1)); g.setAttribute('dir', new THREE.Float32BufferAttribute(dir, 3)); g.setIndex(idx);
    return g;
  }
  const bolts = [];
  const mkBolt = (a, b, s) => { const m = new THREE.Mesh(boltGeometry(new THREE.Vector3(...a), new THREE.Vector3(...b), s), boltMat.clone()); m.frustumCulled = false; m.visible = false; fxScene.add(m); bolts.push(m); return m; };
  const yT = CLOUD.top - 25;
  mkBolt([-420, yT + 10, 900], [-40, yT - 10, 1250], 3);     // intro, crawling across the cloud tops (left of frame)
  mkBolt([-900, yT + 5, -500], [-600, yT - 15, -850], 8);     // intro second strike (right)
  mkBolt([-1150, yT + 10, -1000], [-700, yT - 10, -620], 13);   // finale
  ctx.bolts = bolts;

  window.registerExtra({
    update(t, c, tl) {
      for (const m of [fireMat, smoke.material, embers.material, dust.material, spray.material, boltMat]) m.uniforms.time.value = t;
      camPosU.value.copy(c.camera.position);
      { const p = c.camera.position; const agl = p.y - c.td.height(p.x, p.z); dustAmt.value = Math.max(0, Math.min(1, (90 - agl) / 60)); }
      bolts.forEach((b, i) => { const v = (tl.bolt && tl.bolt[i]) || 0; b.visible = v > 0.001; b.material.uniforms.intensity.value = v; });
    },
  });
}
