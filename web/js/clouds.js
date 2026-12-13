// Volumetric sea of clouds: tiling Perlin-Worley 3D noise + ray-marched lighting (half resolution).
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { NOISE } from './glsl.js';
import { DEPTH_GLSL, FOG_GLSL } from './post.js';
import { MAPS_GLSL } from './terrain.js';
import { CLOUD } from './world.js';

function worleyTile(N, cells, rnd) {
  // tiling worley F1 over an N^3 grid with `cells`^3 feature points
  const pts = new Float32Array(cells * cells * cells * 3);
  for (let i = 0; i < pts.length; i++) pts[i] = rnd();
  const out = new Float32Array(N * N * N);
  const cs = N / cells;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const px = x / cs, py = y / cs, pz = z / cs;
    const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
    let md = 9;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const ix = cx + i, iy = cy + j, iz = cz + k;
      const wx = ((ix % cells) + cells) % cells, wy = ((iy % cells) + cells) % cells, wz = ((iz % cells) + cells) % cells;
      const o = (wz * cells * cells + wy * cells + wx) * 3;
      const dx = ix + pts[o] - px, dy = iy + pts[o + 1] - py, dz = iz + pts[o + 2] - pz;
      const d = dx * dx + dy * dy + dz * dz; if (d < md) md = d;
    }
    out[(z * N + y) * N + x] = Math.min(1, Math.sqrt(md));
  }
  return out;
}
function valueTile(N, cells, rnd) {
  // tiling smooth value noise
  const g = new Float32Array(cells * cells * cells); for (let i = 0; i < g.length; i++) g[i] = rnd();
  const out = new Float32Array(N * N * N); const cs = N / cells;
  const G = (x, y, z) => g[(((z % cells) + cells) % cells) * cells * cells + (((y % cells) + cells) % cells) * cells + (((x % cells) + cells) % cells)];
  const s = t => t * t * (3 - 2 * t);
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const px = x / cs, py = y / cs, pz = z / cs; const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
    const u = s(px - ix), v = s(py - iy), w = s(pz - iz);
    const a = G(ix, iy, iz) * (1 - u) + G(ix + 1, iy, iz) * u, b = G(ix, iy + 1, iz) * (1 - u) + G(ix + 1, iy + 1, iz) * u;
    const c = G(ix, iy, iz + 1) * (1 - u) + G(ix + 1, iy, iz + 1) * u, d = G(ix, iy + 1, iz + 1) * (1 - u) + G(ix + 1, iy + 1, iz + 1) * u;
    out[(z * N + y) * N + x] = (a * (1 - v) + b * v) * (1 - w) + (c * (1 - v) + d * v) * w;
  }
  return out;
}

export function makeCloudNoise() {
  const N = 64, rnd = mulberry32(77);
  const w1 = worleyTile(N, 4, rnd), w2 = worleyTile(N, 8, rnd), w3 = worleyTile(N, 16, rnd);
  const p1 = valueTile(N, 4, rnd), p2 = valueTile(N, 8, rnd), p3 = valueTile(N, 16, rnd);
  const data = new Uint8Array(N * N * N * 4);
  for (let i = 0; i < N * N * N; i++) {
    const wf = (1 - w1[i]) * 0.625 + (1 - w2[i]) * 0.25 + (1 - w3[i]) * 0.125;
    const pf = p1[i] * 0.55 + p2[i] * 0.3 + p3[i] * 0.15;
    // Perlin-Worley: remap perlin by worley
    const pw = Math.min(1, Math.max(0, (pf - (wf - 1)) / 1 - 0.0) * 0.5 + wf * 0.5 - 0.15);
    data[i * 4] = Math.round(255 * Math.min(1, Math.max(0, pw)));
    data[i * 4 + 1] = Math.round(255 * wf);
    data[i * 4 + 2] = Math.round(255 * ((1 - w2[i]) * 0.5 + (1 - w3[i]) * 0.5));
    data[i * 4 + 3] = Math.round(255 * pf);
  }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping; tex.unpackAlignment = 1; tex.needsUpdate = true;
  return tex;
}

export function createCloudMaterial(ctx) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `precision highp sampler3D;\n` + NOISE + DEPTH_GLSL + FOG_GLSL + MAPS_GLSL + /* glsl */`
      uniform sampler3D tNoise; uniform sampler2D tSky; uniform vec3 sunDir; uniform vec3 sunCol; uniform float time; uniform float frame;
      uniform float cBase; uniform float cTop; uniform vec3 flashPos; uniform float flash; uniform vec3 wind;
      varying vec2 vUv;
      float remap(float v, float a, float b, float c, float d){ return c + (v-a)/(b-a)*(d-c); }
      float coverage(vec2 xz){
        float c = fbm2(xz*0.00035 + vec2(3.1,7.7), 4)*1.25 + 0.16*fbm2(xz*0.0013 - vec2(5.2,1.1), 3);
        // sea of clouds is denser far from the summit, torn open around the peaks
        float r = length(xz - vec2(150.,0.));
        c += 0.12*smoothstep(500., 2500., r) - 0.25*smoothstep(900., 300., r);
        return clamp(c*1.3 - 0.18, 0., 1.);
      }
      float topHeight(vec2 xz, float cov){
        float b1 = texture(tNoise, vec3(xz*0.0010, 0.31)).g;
        float b2 = texture(tNoise, vec3(xz*0.0031 + 0.37, 0.63)).g;
        float b3 = texture(tNoise, vec3(xz*0.0093 + 0.71, 0.17)).g;
        return cTop - 95. + 120.*b1*b1 + 40.*b2 + 12.*b3 + 70.*(cov-0.5);
      }
      float cloudDensity(vec3 p, bool detail){
        vec3 q = p + wind*time;
        if (p.y < cBase || p.y > cTop + 120.) return 0.0;
        float cov = coverage(q.xz);
        float th = topHeight(q.xz, cov);
        float depth = th - p.y;
        if (depth < -15.0) return 0.0;
        float d = smoothstep(-8.0, 30.0, depth) * smoothstep(cBase, cBase + 80., p.y);
        vec4 n = texture(tNoise, q*vec3(0.0016,0.0024,0.0016));
        d *= 0.55 + 0.45*n.r;
        d *= smoothstep(0.05, 0.35, cov);
        if (detail && depth < 40.0) {
          vec4 dn = texture(tNoise, q*0.0065 + vec3(0.,time*0.004,0.));
          float er = dn.b*0.6 + dn.a*0.4;
          d = clamp(d - er*0.75*(1.0 - smoothstep(5.0, 40.0, depth)), 0.0, 1.0);
        }
        return d;
      }
      float hg(float c, float g){ float g2=g*g; return (1.-g2)/(4.*3.14159*pow(1.+g2-2.*g*c,1.5)); }
      void main(){
        vec2 uv = vUv;
        float d = texture2D(tDepth, uv).r;
        vec3 rd = rayDir(uv);
        float tScene = d >= 0.99999 ? 1e9 : length(worldFromDepth(uv,d) - camPos);
        float yTop = cTop + 120.;
        // slab intersection
        float t0, t1;
        if (abs(rd.y) < 1e-4) { if (camPos.y < cBase || camPos.y > yTop) { gl_FragColor = vec4(0,0,0,1); return; } t0 = 0.; t1 = 30000.; }
        else { float ta = (cBase - camPos.y)/rd.y, tb = (yTop - camPos.y)/rd.y; t0 = max(min(ta,tb),0.); t1 = max(ta,tb); }
        t1 = min(min(t1, tScene), 30000.);
        if (t1 <= t0) { gl_FragColor = vec4(0,0,0,1); return; }
        const int N = 64;
        float seg = t1 - t0;
        float jit = hash12(gl_FragCoord.xy + frame*7.13);
        float T = 1.0; vec3 L = vec3(0.);
        float cs = dot(rd, sunDir);
        float ph = mix(hg(cs, 0.7), hg(cs, -0.15), 0.35);
        float ph2 = mix(hg(cs, 0.3), hg(cs, -0.1), 0.5);
        vec3 ambTop = texture2D(tSky, vec2(0.5, 0.97)).rgb*1.2 + texture2D(tSky, equiUV(normalize(vec3(-sunDir.x,0.25,-sunDir.z)))).rgb*0.6;
        vec3 ambBot = vec3(0.32,0.34,0.4)*0.35;
        float wDist = 0., wSum = 0.;
        float t = t0;
        float stepBase = clamp(seg/float(N), 4.0, 300.0);
        t += stepBase*jit;
        for (int i=0;i<N;i++){
          if (t > t1 || T < 0.015) break;
          vec3 p = camPos + rd*t;
          float ds = stepBase * (1.0 + t*0.00005);
          float dens = cloudDensity(p, t < 6000.);
          if (dens > 0.0) {
            // light march towards the sun
            float od = 0.; float lt = 8.0;
            for (int k=0;k<4;k++){ vec3 q = p + sunDir*lt; od += cloudDensity(q, false)*lt*0.9; lt *= 2.4; }
                        float sigma = 0.04;
            float shadowT = terrainShadow(p);
            // multiple scattering approximation (3 octaves)
            vec3 sunL = vec3(0.);
            float a = 1.0, b = 1.0, c = 1.0;
            sunL = vec3(1.0)*(exp(-sigma*od)*ph + 0.6*exp(-sigma*od*0.3)*ph2 + 0.35*exp(-sigma*od*0.1)*0.08);
            float powder = 1.0 - exp(-dens*sigma*120.0);
            sunL *= mix(0.6, 1.0, powder);
            vec3 Ls = sunCol*sunL*shadowT;
            vec3 amb = mix(ambBot, ambTop, smoothstep(cTop-160., cTop+40., p.y)) * 0.55;
            vec3 emis = flash * vec3(0.75,0.8,1.0) * 42.0 * exp(-length(p - flashPos)/190.0);
            vec3 S = (Ls + amb + emis);
            float st = exp(-dens*sigma*ds);
            L += T * S * (1.0 - st);  // energy-conserving integration (albedo ~1)
            wDist += T*(1.0-st)*t; wSum += T*(1.0-st);
            T *= st;
          }
          t += ds;
        }
        // aerial perspective on the clouds themselves
        if (wSum > 0.0) {
          float tc = wDist/wSum; vec3 pc = camPos + rd*tc;
          vec3 Tf = exp(-fogOD(camPos, pc)*fogExt);
          vec3 hz = texture2D(tSky, equiUV(normalize(vec3(rd.x, max(rd.y,0.)*0.6+0.035, rd.z)))).rgb;
          L = L*Tf + (1.0-T)*hz*(1.0-Tf);
        }
        gl_FragColor = vec4(L, T);
      }`,
    uniforms: {
      ...ctx.camU, ...ctx.fogU, ...ctx.mapU,
      tNoise: { value: makeCloudNoise() }, tSky: { value: ctx.skyTex }, sunDir: { value: ctx.sunDir }, sunCol: { value: ctx.sunCol },
      time: { value: 0 }, frame: { value: 0 }, cBase: { value: CLOUD.base }, cTop: { value: CLOUD.top },
      flashPos: { value: new THREE.Vector3() }, flash: { value: 0 }, wind: { value: new THREE.Vector3(6, 0, 2.5) },
    },
    depthTest: false, depthWrite: false,
  });
  return mat;
}
