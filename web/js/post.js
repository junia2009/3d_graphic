// Post-processing pipeline: aerial perspective, volumetric light shafts, clouds composite, bloom,
// camera motion blur, filmic tone-mapping & grade.
import * as THREE from 'three';
import { NOISE } from './glsl.js';
import { MAPS_GLSL } from './terrain.js';

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

export const DEPTH_GLSL = /* glsl */ `
uniform sampler2D tDepth; uniform mat4 projInv; uniform mat4 camWorld; uniform vec3 camPos;
vec3 viewPosFromDepth(vec2 uv, float d){ vec4 c = vec4(uv*2.-1., d*2.-1., 1.); vec4 v = projInv*c; return v.xyz/v.w; }
vec3 worldFromDepth(vec2 uv, float d){ return (camWorld*vec4(viewPosFromDepth(uv,d),1.)).xyz; }
vec3 rayDir(vec2 uv){ vec3 v = viewPosFromDepth(uv, 1.0); return normalize(mat3(camWorld)*v); }
vec2 equiUV(vec3 d){ return vec2(atan(d.z,d.x)*0.15915494+0.5, asin(clamp(d.y,-1.,1.))*0.31830989+0.5); }
`;

export const FOG_GLSL = /* glsl */ `
uniform float fogA; uniform float fogB; uniform float fogH0; uniform vec3 fogExt;
// optical depth of exponential height fog between a and b
float fogOD(vec3 a, vec3 b){
  float d = length(b-a); float dy = b.y - a.y;
  float k = fogB*dy; float f = abs(k) > 1e-4 ? (1.0 - exp(-k))/k : 1.0 - 0.5*k;
  return fogA * exp(-fogB*(a.y - fogH0)) * f * d;
}
`;

function fsMat(frag, uniforms = {}, defines = {}) {
  return new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: frag, uniforms, defines, depthTest: false, depthWrite: false });
}

export class Post {
  constructor(renderer, W, H, ctx) {
    this.r = renderer; this.W = W; this.H = H; this.ctx = ctx;
    const hf = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false };
    const depthTex = new THREE.DepthTexture(W, H, THREE.FloatType);
    this.rtScene = new THREE.WebGLRenderTarget(W, H, { ...hf, depthBuffer: true, samples: ctx.samples ?? 4, depthTexture: depthTex });
    this.rtComp = new THREE.WebGLRenderTarget(W, H, hf);
    this.rtComp2 = new THREE.WebGLRenderTarget(W, H, hf);
    this.vW = Math.ceil(W / 2); this.vH = Math.ceil(H / 2);
    this.rtVol = new THREE.WebGLRenderTarget(this.vW, this.vH, hf);
    this.rtShaft = new THREE.WebGLRenderTarget(Math.ceil(W / 4), Math.ceil(H / 4), hf);
    this.bloom = [];
    let w = W, h = H;
    for (let i = 0; i < 6; i++) { w = Math.ceil(w / 2); h = Math.ceil(h / 2); this.bloom.push({ a: new THREE.WebGLRenderTarget(w, h, hf), b: new THREE.WebGLRenderTarget(w, h, hf), w, h }); }
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.qScene = new THREE.Scene(); this.qScene.add(this.quad); this.qScene.matrixWorldAutoUpdate = false;
    this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const camU = { tDepth: { value: depthTex }, projInv: { value: new THREE.Matrix4() }, camWorld: { value: new THREE.Matrix4() }, camPos: { value: new THREE.Vector3() } };
    this.camU = camU;
    const fogU = ctx.fogUniforms;
    const S = ctx.sunDir;

    // ---- light shafts: fraction of haze in terrain shadow along the view ray (quarter res) ----
    this.shaftMat = fsMat(NOISE + DEPTH_GLSL + FOG_GLSL + MAPS_GLSL + `
      uniform vec3 sunDir; uniform float frame; varying vec2 vUv;
      uniform sampler2D tShadow; uniform mat4 shadowMat; uniform float useShadow;
      float objShadow(vec3 p){ if(useShadow<0.5) return 1.; vec4 s = shadowMat*vec4(p,1.); s.xyz/=s.w; s.xyz=s.xyz*0.5+0.5;
        if(any(lessThan(s.xy,vec2(0.)))||any(greaterThan(s.xy,vec2(1.)))) return 1.;
        float d = unpackRGBAToDepth(texture2D(tShadow, s.xy)); return step(s.z - 0.002, d); }
      void main(){
        float d = texture2D(tDepth, vUv).r;
        vec3 rd = rayDir(vUv);
        float tmax = d >= 0.99999 ? 9000. : min(length(worldFromDepth(vUv,d) - camPos), 9000.);
        const int N = 40; float jit = hash12(gl_FragCoord.xy + frame*17.31);
        float lit = 0., wsum = 0.;
        float t0 = 0.;
        for(int i=0;i<N;i++){
          float f = (float(i)+jit)/float(N); float t = tmax * f*f; float dt = tmax*(2.*f)/float(N);
          vec3 p = camPos + rd*t;
          float dens = exp(-fogB*(p.y-fogH0)) * dt;
          float sh = terrainShadow(p) * (t < 220. ? objShadow(p) : 1.);
          lit += sh*dens; wsum += dens;
        }
        gl_FragColor = vec4(wsum > 0. ? lit/wsum : 1., 0., 0., 1.);
      }`, { ...camU, ...fogU, ...ctx.mapU, sunDir: { value: S }, frame: { value: 0 }, tShadow: { value: null }, shadowMat: { value: new THREE.Matrix4() }, useShadow: { value: 0 } });
    this.shaftMat.extensions = {};
    this.shaftMat.fragmentShader = '#include <packing>\n' + this.shaftMat.fragmentShader;

    // ---- composite: aerial perspective + shafts + clouds (bilateral upsample) ----
    this.compMat = fsMat(DEPTH_GLSL + FOG_GLSL + `
      uniform sampler2D tScene; uniform sampler2D tVol; uniform sampler2D tShaft; uniform sampler2D tSky;
      uniform float debugVol; uniform vec2 volSize; uniform vec3 sunDir; uniform vec3 sunCol; uniform float shaftStr; uniform float flash; varying vec2 vUv;
      uniform vec4 uwFog;   // w = 1: a sunless realm (walk mode's Underworld): plain dark air of this colour
      float linZ(float d){ return -viewPosFromDepth(vUv, d).z; }
      void main(){
        vec3 col = texture2D(tScene, vUv).rgb;
        float d = texture2D(tDepth, vUv).r;
        vec3 rd = rayDir(vUv);
        float cs = dot(rd, sunDir);
        float sh = texture2D(tShaft, vUv).r;
        vec3 hz = texture2D(tSky, equiUV(normalize(vec3(rd.x, max(rd.y,0.0)*0.6+0.035, rd.z)))).rgb;
        float mie = 0.0;
        if (d < 0.99999) {
          vec3 wp = worldFromDepth(vUv, d);
          float od = fogOD(camPos, wp);
          vec3 T = exp(-od*fogExt);
          // ambient haze colour (from sky) + forward-scattered sun glow, the latter darkened in shadowed haze
          vec3 sunGlow = sunCol * (0.04/pow(1.0001 + 0.64 - 1.6*cs, 1.5)) * 0.35;
          vec3 inscat = hz*0.85 + sunGlow * mix(0.08, 1.0, sh);
          inscat *= mix(0.55, 1.0, sh);
          if (uwFog.w > 0.5) inscat = uwFog.rgb;
          col = col*T + inscat*(1.0-T);
        } else {
          // god rays over the sky: darken sky glow where peaks shadow the haze between us and the horizon
          float k = smoothstep(0.75, 1.0, cs);
          col *= mix(1.0, mix(0.55, 1.0, sh), shaftStr*k*0.8 + 0.15*shaftStr);
          if (uwFog.w > 0.5) col = uwFog.rgb;
        }
        col += flash*vec3(0.06,0.065,0.08);
        // clouds / volumetrics, depth-aware upsample from half resolution
        vec2 hp = vUv*volSize - 0.5; vec2 b = floor(hp); vec2 f = hp - b;
        float zc = linZ(d); vec4 acc = vec4(0.); float wsum = 0.;
        for(int j=0;j<2;j++) for(int i=0;i<2;i++){
          vec2 o = vec2(i,j); vec2 uvn = (b + o + 0.5)/volSize;
          float zn = -viewPosFromDepth(uvn, texture2D(tDepth, uvn).r).z;
          float w = (i==0?1.-f.x:f.x)*(j==0?1.-f.y:f.y) * (1.0/(0.002 + abs(zn-zc)/max(zc,1.)));
          acc += texture2D(tVol, uvn)*w; wsum += w;
        }
        vec4 vol = acc/wsum;
        col = col*vol.a + vol.rgb;
        if (debugVol > 0.5) col = vec3(1.0-vol.a)*4.0 + vec3(0.,0.,vol.a*0.3);
        gl_FragColor = vec4(col, 1.);
      }`, { ...camU, ...fogU, tScene: { value: this.rtScene.texture }, tVol: { value: this.rtVol.texture }, tShaft: { value: this.rtShaft.texture },
      tSky: { value: ctx.skyTex }, volSize: { value: new THREE.Vector2(this.vW, this.vH) }, sunDir: { value: S }, sunCol: { value: ctx.sunCol }, shaftStr: { value: 1 }, flash: { value: 0 }, uwFog: { value: new THREE.Vector4(0, 0, 0, 0) }, debugVol: { value: ctx.debug === 'vol' ? 1 : 0 } });

    // ---- temporal anti-aliasing (interactive viewer): the camera is jittered by a sub-pixel Halton offset each
    // frame; history is reprojected through depth, fetched with Catmull-Rom and clipped to the variance box of the
    // current 3x3 neighbourhood, all in a luma-compressed space so bright sparks do not smear ----
    if (ctx.taa) {
      this.rtHist = [new THREE.WebGLRenderTarget(W, H, hf), new THREE.WebGLRenderTarget(W, H, hf)];
      this.histIdx = 0; this.histValid = false;
      this.taaMat = fsMat(DEPTH_GLSL + `
        uniform sampler2D tCur; uniform sampler2D tHist; uniform mat4 prevViewProj; uniform vec2 texel; uniform float histValid; uniform float feedback;
        varying vec2 vUv;
        vec3 tm(vec3 c){ return c / (1.0 + dot(c, vec3(0.2126,0.7152,0.0722))); }
        vec3 itm(vec3 c){ return c / max(1.0 - dot(c, vec3(0.2126,0.7152,0.0722)), 1e-3); }
        vec3 hist(vec2 uv){
          vec2 sp = uv / texel - 0.5, t1 = floor(sp) + 0.5, f = sp - floor(sp);
          vec2 w0 = f*(-0.5 + f*(1.0 - 0.5*f)), w1 = 1.0 + f*f*(-2.5 + 1.5*f), w2 = f*(0.5 + f*(2.0 - 1.5*f)), w3 = f*f*(-0.5 + 0.5*f);
          vec2 w12 = w1 + w2, o12 = w2 / w12;
          vec2 p0 = (t1 - 1.0)*texel, p3 = (t1 + 2.0)*texel, p12 = (t1 + o12)*texel;
          vec3 c = texture2D(tHist, vec2(p12.x, p0.y)).rgb*w12.x*w0.y + texture2D(tHist, vec2(p0.x, p12.y)).rgb*w0.x*w12.y
                 + texture2D(tHist, p12).rgb*w12.x*w12.y + texture2D(tHist, vec2(p3.x, p12.y)).rgb*w3.x*w12.y + texture2D(tHist, vec2(p12.x, p3.y)).rgb*w12.x*w3.y;
          return max(c / (w12.x*w0.y + w0.x*w12.y + w12.x*w12.y + w3.x*w12.y + w12.x*w3.y), 0.0);
        }
        void main(){
          vec3 cur = tm(max(texture2D(tCur, vUv).rgb, 0.0));
          vec3 m1 = vec3(0.), m2 = vec3(0.);
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec3 s = tm(max(texture2D(tCur, vUv + vec2(i, j)*texel).rgb, 0.0)); m1 += s; m2 += s*s; }
          m1 /= 9.0; vec3 sig = sqrt(max(m2/9.0 - m1*m1, 0.0));
          float d = texture2D(tDepth, vUv).r;
          vec3 wp = d >= 0.99999 ? camPos + rayDir(vUv)*20000. : worldFromDepth(vUv, d);
          vec4 pp = prevViewProj*vec4(wp, 1.); vec2 puv = pp.xy/pp.w*0.5 + 0.5;
          vec3 outc = cur;
          if (histValid > 0.5 && all(greaterThan(puv, vec2(0.0))) && all(lessThan(puv, vec2(1.0)))) {
            vec3 h = tm(hist(puv));
            // variance clipping toward the neighbourhood mean
            vec3 dv = h - m1, e = max(abs(dv) / max(sig, 1e-5), vec3(1.0));
            h = m1 + dv / max(e.x, max(e.y, e.z));
            // trust history less as the view moves: still frames converge to a supersampled image, while
            // turning/walking the picture is carried mostly by the current frame (no smearing of fine detail)
            float mv = length((vUv - puv) / texel);
            float fb = mix(feedback, 0.5, smoothstep(0.5, 10.0, mv));
            outc = mix(cur, h, fb);
          }
          gl_FragColor = vec4(itm(outc), 1.);
        }`, { ...camU, tCur: { value: this.rtComp.texture }, tHist: { value: null }, prevViewProj: { value: new THREE.Matrix4() },
        texel: { value: new THREE.Vector2(1 / W, 1 / H) }, histValid: { value: 0 }, feedback: { value: 0.9 } });
    }

    // ---- bloom ----
    this.bloomDown = fsMat(`uniform sampler2D tSrc; uniform vec2 texel; uniform float thresh; varying vec2 vUv;
      vec3 s(vec2 o){ return texture2D(tSrc, vUv + o*texel).rgb; }
      void main(){ vec3 c = s(vec2(0))*0.25 + (s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1)))*0.125
                 + (s(vec2(-2,0))+s(vec2(2,0))+s(vec2(0,-2))+s(vec2(0,2)))*0.0625;
        if (thresh > 0.) { float l = max(c.r,max(c.g,c.b)); c *= smoothstep(thresh, thresh*3., l); c = min(c, vec3(400.)); }
        gl_FragColor = vec4(c,1.); }`, { tSrc: { value: null }, texel: { value: new THREE.Vector2() }, thresh: { value: 0 } });
    this.bloomUp = fsMat(`uniform sampler2D tSrc; uniform sampler2D tAdd; uniform vec2 texel; uniform float w; varying vec2 vUv;
      void main(){ vec3 c = vec3(0.);
        for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ float k = (i==0?2.:1.)*(j==0?2.:1.); c += k*texture2D(tSrc, vUv + vec2(i,j)*texel).rgb; }
        gl_FragColor = vec4(c/16.*w + texture2D(tAdd, vUv).rgb, 1.); }`, { tSrc: { value: null }, tAdd: { value: null }, texel: { value: new THREE.Vector2() }, w: { value: 1 } });

    // ---- final: motion blur, bloom, sun flare, grade, grain, vignette, titles ----
    this.finalMat = fsMat(NOISE + DEPTH_GLSL + `
      uniform sampler2D tComp; uniform sampler2D tBloom; uniform sampler2D tTitle; uniform mat4 prevViewProj;
      uniform float exposure; uniform float frame; uniform float blurScale; uniform float fade; uniform float titleA;
      uniform vec2 sunScreen; uniform float sunVis; uniform vec2 res; uniform float bloomStr; uniform float aberr;
      varying vec2 vUv;
      vec3 aces(vec3 x){ const float a=2.51,b=0.03,c=2.43,d=0.59,e=0.14; return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.,1.); }
      uniform vec2 srcTexel; uniform float sharp; uniform float grainAmt; uniform float sCurve;
      vec3 sampleC(vec2 uv){ return texture2D(tComp, uv).rgb; }
      // upscaling from the internal render resolution to the display: Catmull-Rom bicubic (9 taps folded into 5
      // bilinear fetches) followed by contrast-adaptive sharpening clamped to the local range (no halos)
      vec3 upscale(vec2 uv){
        vec2 sp = uv / srcTexel - 0.5, t1 = floor(sp) + 0.5, f = sp - floor(sp);
        vec2 w0 = f*(-0.5 + f*(1.0 - 0.5*f)), w1 = 1.0 + f*f*(-2.5 + 1.5*f), w2 = f*(0.5 + f*(2.0 - 1.5*f)), w3 = f*f*(-0.5 + 0.5*f);
        vec2 w12 = w1 + w2, o12 = w2 / w12;
        vec2 p0 = (t1 - 1.0)*srcTexel, p3 = (t1 + 2.0)*srcTexel, p12 = (t1 + o12)*srcTexel;
        vec3 c = sampleC(vec2(p12.x, p0.y))*w12.x*w0.y
               + sampleC(vec2(p0.x, p12.y))*w0.x*w12.y + sampleC(p12)*w12.x*w12.y + sampleC(vec2(p3.x, p12.y))*w3.x*w12.y
               + sampleC(vec2(p12.x, p3.y))*w12.x*w3.y;
        c /= w12.x*w0.y + w0.x*w12.y + w12.x*w12.y + w3.x*w12.y + w12.x*w3.y;
        if (sharp > 0.0) {
          vec3 n = sampleC(uv + vec2(0., -srcTexel.y)), s = sampleC(uv + vec2(0., srcTexel.y));
          vec3 e = sampleC(uv + vec2(srcTexel.x, 0.)), w = sampleC(uv + vec2(-srcTexel.x, 0.));
          vec3 mn = min(min(n, s), min(e, w)), mx = max(max(n, s), max(e, w));
          mn = min(mn, c); mx = max(mx, c);
          // CAS-style weight: less sharpening where local contrast is already high
          vec3 amp = sqrt(clamp(min(mn, 1.0 - min(mx, 1.0)) / max(mx, 1e-4), 0.0, 1.0));
          c = clamp(c + (c - 0.25*(n + s + e + w)) * amp * sharp, mn, mx);
        }
        return max(c, 0.0);
      }
      void main(){
        // ---- camera motion blur (reprojection) ----
        float d = texture2D(tDepth, vUv).r;
        vec3 wp = d >= 0.99999 ? camPos + rayDir(vUv)*20000. : worldFromDepth(vUv, d);
        vec4 pp = prevViewProj*vec4(wp,1.); vec2 puv = pp.xy/pp.w*0.5+0.5;
        vec2 vel = (vUv - puv)*blurScale;
        float vl = length(vel*res); if (vl > 60.) vel *= 60./vl;
        vec3 col = vec3(0.); float jit = hash12(gl_FragCoord.xy + frame*3.7) - 0.5;
        const int NB = ${ctx.motionBlur === false ? 1 : ctx.motionBlur === 'adaptive' ? 10 : 12};
        ${ctx.motionBlur === 'adaptive' ? 'if (length(vel*res) < 0.75) col = upscale(vUv); else { for(int i=0;i<NB;i++){ float t = (float(i)+0.5+jit)/float(NB) - 0.5; col += sampleC(vUv + vel*t); } col /= float(NB); }' : ctx.motionBlur === false ? 'col = upscale(vUv);' : 'for(int i=0;i<NB;i++){ float t = (float(i)+0.5+jit)/float(NB) - 0.5; col += sampleC(vUv + vel*t); }\n        col /= float(NB);'}
        ${ctx.debug === 'nan' ? `{ vec3 c0 = sampleC(vUv); bool bad = any(isnan(c0)) || any(isinf(c0)) || max(c0.r,max(c0.g,c0.b)) > 60000.; bool neg = min(c0.r,min(c0.g,c0.b)) < 0.0;
          vec3 cb = texture2D(tBloom, vUv).rgb; bool bb = !(cb.r==cb.r) || !(cb.g==cb.g) || !(cb.b==cb.b);
          if (bad) { gl_FragColor = vec4(1,0,0,1); return; } if (neg) { gl_FragColor = vec4(0,0,1,1); return; } if (bb) { gl_FragColor = vec4(1,1,0,1); return; } }` : ''}
        // (lens chromatic aberration disabled: it re-sampled R/B without the motion blur and fringed moving edges)
        vec2 cc = vUv - 0.5;
        // ---- bloom ----
        col += texture2D(tBloom, vUv).rgb * bloomStr;
        // ---- anamorphic-ish sun flare & ghosts ----
        if (sunVis > 0.001) {
          vec2 sp = sunScreen; vec2 dv = (vUv - sp)*vec2(res.x/res.y, 1.);
          float streak = exp(-abs(dv.y)*260.) * exp(-abs(dv.x)*2.2) * 0.9;
          vec3 fl = vec3(1.0,0.75,0.45)*streak;
          for(int k=1;k<=4;k++){ vec2 gp = mix(sp, vec2(0.5), 1.0 + float(k)*0.42); vec2 g = (vUv-gp)*vec2(res.x/res.y,1.);
            float rr = 0.02 + 0.025*float(k); fl += vec3(0.4,0.6,1.0)*(0.035/float(k))*smoothstep(rr, rr*0.7, length(g)); }
          col += fl*sunVis*8.0;
        }
        // ---- exposure, filmic curve, grade ----
        col *= exposure;
        // warm highlights / teal shadows split-tone in linear space
        float lum = dot(col, vec3(0.2126,0.7152,0.0722));
        col = mix(col, col*vec3(0.92,1.0,1.08), smoothstep(0.25,0.0,lum)*0.5);
        col = mix(col, col*vec3(1.06,1.0,0.9), smoothstep(0.3,1.5,lum)*0.5);
        col = aces(col);
        float l2 = dot(col, vec3(0.2126,0.7152,0.0722));
        col = mix(vec3(l2), col, 1.08);
        col = pow(col, vec3(1.0/2.2));
        // optional S-curve (interactive viewer): restores mid-tone contrast that the haze veils
        if (sCurve > 0.0) col = mix(col, col*col*(3.0 - 2.0*col), sCurve);
        // vignette
        col *= mix(1.0, 0.58, smoothstep(0.15, 0.9, length(cc*vec2(1.0,0.8))*1.35));
        // titles
        col *= fade;
        if (titleA > 0.0) { vec4 tt = texture2D(tTitle, vUv); col = mix(col, tt.rgb, tt.a*titleA); }
        // film grain (luma-weighted)
        float gr = hash12(gl_FragCoord.xy*1.37 + frame*91.7) + hash12(gl_FragCoord.xy*0.71 - frame*13.1) - 1.0;
        col += gr*grainAmt*(0.4 + 0.6*(1.0-l2));
        // dither
        col += (hash12(gl_FragCoord.xy + 0.5*frame) - 0.5)/255.;
        gl_FragColor = vec4(clamp(col,0.,1.), 1.);
      }`, { ...camU, tComp: { value: (ctx.debug === 'scene' || ctx.debug === 'nan') ? this.rtScene.texture : this.rtComp.texture }, tBloom: { value: null }, tTitle: { value: null }, prevViewProj: { value: new THREE.Matrix4() },
      exposure: { value: 1 }, frame: { value: 0 }, blurScale: { value: 0.65 }, fade: { value: 1 }, titleA: { value: 0 }, sunScreen: { value: new THREE.Vector2() }, sunVis: { value: 0 },
      res: { value: new THREE.Vector2(W, H) }, bloomStr: { value: 0.07 }, aberr: { value: 0.0 },
      srcTexel: { value: new THREE.Vector2(1 / W, 1 / H) }, sharp: { value: 0 }, grainAmt: { value: 0.022 }, sCurve: { value: 0 } });
  }

  // resize every render target (interactive viewer: dynamic resolution / window resize)
  setSize(W, H) {
    this.W = W; this.H = H;
    this.rtScene.setSize(W, H); this.rtComp.setSize(W, H); this.rtComp2.setSize(W, H);
    this.vW = Math.ceil(W / 2); this.vH = Math.ceil(H / 2);
    this.rtVol.setSize(this.vW, this.vH); this.rtShaft.setSize(Math.ceil(W / 4), Math.ceil(H / 4));
    let w = W, h = H;
    for (const L of this.bloom) { w = Math.ceil(w / 2); h = Math.ceil(h / 2); L.a.setSize(w, h); L.b.setSize(w, h); L.w = w; L.h = h; }
    this.compMat.uniforms.volSize.value.set(this.vW, this.vH);
    this.finalMat.uniforms.res.value.set(W, H);
    this.finalMat.uniforms.srcTexel.value.set(1 / W, 1 / H);
    if (this.rtHist) { for (const rt of this.rtHist) rt.setSize(W, H); this.taaMat.uniforms.texel.value.set(1 / W, 1 / H); this.histValid = false; }
  }

  // TAA resolve of rtComp; returns the render target to feed bloom and the final pass
  runTAA(prevViewProj) {
    const u = this.taaMat.uniforms, src = this.rtHist[this.histIdx], dst = this.rtHist[1 - this.histIdx];
    u.tHist.value = src.texture; u.prevViewProj.value.copy(prevViewProj); u.histValid.value = this.histValid ? 1 : 0;
    this.pass(this.taaMat, dst);
    this.histIdx = 1 - this.histIdx; this.histValid = true;
    return dst;
  }
  resetHistory() { this.histValid = false; }

  pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.qScene, this.qCam); }

  updateCamera(cam) {
    this.camU.projInv.value.copy(cam.projectionMatrixInverse);
    this.camU.camWorld.value.copy(cam.matrixWorld);
    this.camU.camPos.value.setFromMatrixPosition(cam.matrixWorld);
  }

  runBloom(src) {
    let s = src, sw = this.W, sh = this.H;
    for (let i = 0; i < this.bloom.length; i++) {
      const L = this.bloom[i];
      this.bloomDown.uniforms.tSrc.value = s.texture; this.bloomDown.uniforms.texel.value.set(1 / sw, 1 / sh);
      this.bloomDown.uniforms.thresh.value = i === 0 ? 1.2 : 0;
      this.pass(this.bloomDown, L.a); s = L.a; sw = L.w; sh = L.h;
    }
    for (let i = this.bloom.length - 1; i > 0; i--) {
      const L = this.bloom[i], P = this.bloom[i - 1];
      this.bloomUp.uniforms.tSrc.value = (i === this.bloom.length - 1 ? L.a : L.b).texture;
      this.bloomUp.uniforms.tAdd.value = P.a.texture; this.bloomUp.uniforms.texel.value.set(1 / L.w, 1 / L.h);
      this.bloomUp.uniforms.w.value = 1.0;
      this.pass(this.bloomUp, P.b);
    }
    return this.bloom[0].b.texture;
  }
}
