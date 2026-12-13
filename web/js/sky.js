// Physically based sky (Rayleigh + Mie single scattering, Nishita), baked once to an HDR equirect.
import * as THREE from 'three';
import { SUN_DIR } from './world.js';

export const ATMOS = {
  Re: 6360e3, Ra: 6420e3, Hr: 7994, Hm: 1100,
  betaR: [5.8e-6, 13.5e-6, 33.1e-6], betaM: 26e-6, g: 0.78,
  sunE: 20.0, alt: 1500,
};

// Optical depth from point (altitude h) along direction with elevation mu (cos zenith) to top of atmosphere
function opticalDepth(h, mu, steps = 64) {
  const { Re, Ra, Hr, Hm } = ATMOS;
  const r = Re + h;
  const b = r * mu, c = r * r - Ra * Ra;
  const t = -b + Math.sqrt(b * b - c);
  const ds = t / steps; let odR = 0, odM = 0;
  for (let i = 0; i < steps; i++) {
    const s = (i + 0.5) * ds;
    const hh = Math.sqrt(r * r + s * s + 2 * r * s * mu) - Re;
    if (hh < 0) return [1e9, 1e9];
    odR += Math.exp(-hh / Hr) * ds; odM += Math.exp(-hh / Hm) * ds;
  }
  return [odR, odM];
}
export function sunTransmittance(h = ATMOS.alt) {
  const [odR, odM] = opticalDepth(h, SUN_DIR[1]);
  return ATMOS.betaR.map(b => Math.exp(-(b * odR + ATMOS.betaM * 1.1 * odM)));
}

const SKY_GLSL = /* glsl */ `
uniform vec3 sunDir; uniform vec3 betaR; uniform float betaM; uniform float g; uniform float sunE; uniform float alt;
const float Re = 6360e3, Ra = 6420e3, Hr = 7994., Hm = 1100.;
vec2 raySphere(vec3 ro, vec3 rd, float R){ float b=dot(ro,rd), c=dot(ro,ro)-R*R, d=b*b-c; if(d<0.) return vec2(-1.); d=sqrt(d); return vec2(-b-d,-b+d); }
vec3 skyRadiance(vec3 rd){
  vec3 ro = vec3(0., Re + alt, 0.);
  vec2 ta = raySphere(ro, rd, Ra); float tmax = ta.y;
  vec2 tg = raySphere(ro, rd, Re); bool hitGround = tg.x > 0.;
  if (hitGround) tmax = tg.x;
  const int N = 24; const int L = 8;
  float ds = tmax / float(N);
  vec3 sumR = vec3(0), sumM = vec3(0); float odR = 0., odM = 0.;
  float mu = dot(rd, sunDir);
  float pR = 3./(16.*3.14159)*(1.+mu*mu);
  float pM = 3./(8.*3.14159)*((1.-g*g)*(1.+mu*mu))/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
  for (int i=0;i<N;i++){
    float s = (float(i)+0.5)*ds; vec3 p = ro + rd*s; float h = length(p)-Re;
    float hr = exp(-h/Hr)*ds, hm = exp(-h/Hm)*ds; odR += hr; odM += hm;
    vec2 tl = raySphere(p, sunDir, Ra); float dl = tl.y/float(L); float lR=0., lM=0.; bool ok=true;
    for(int j=0;j<L;j++){ vec3 q = p + sunDir*(float(j)+0.5)*dl; float hq = length(q)-Re; if(hq<0.){ok=false;break;} lR+=exp(-hq/Hr)*dl; lM+=exp(-hq/Hm)*dl; }
    if(ok){ vec3 tau = betaR*(odR+lR) + betaM*1.1*(odM+lM); vec3 att = exp(-tau); sumR += att*hr; sumM += att*hm; }
  }
  vec3 col = sunE*(sumR*betaR*pR + sumM*betaM*pM);
  if (hitGround) {
    // the sea of clouds / land seen below: lit diffuse surface attenuated by the air in-between
    vec3 tau = betaR*odR + betaM*1.1*odM;
    vec3 sunT = exp(-(betaR*Hr*6.0 + betaM*1.1*Hm*6.0));
    vec3 ground = vec3(0.55,0.52,0.5)/3.14159 * (sunE*sunT*max(sunDir.y,0.) + 2.0);
    col += ground*exp(-tau);
  }
  return col;
}
`;

export function createSky(renderer) {
  const W = 1024, H = 512;
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false });
  rt.texture.mapping = THREE.EquirectangularReflectionMapping;
  const uniforms = {
    sunDir: { value: new THREE.Vector3(...SUN_DIR) }, betaR: { value: new THREE.Vector3(...ATMOS.betaR) },
    betaM: { value: ATMOS.betaM }, g: { value: ATMOS.g }, sunE: { value: ATMOS.sunE }, alt: { value: ATMOS.alt },
  };
  const bake = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: SKY_GLSL + `varying vec2 vUv;
      void main(){ float phi=(vUv.x-0.5)*6.2831853; float th=(vUv.y-0.5)*3.14159265;
        vec3 rd=vec3(cos(th)*cos(phi), sin(th), cos(th)*sin(phi));
        gl_FragColor=vec4(skyRadiance(rd),1.); }`,
    depthTest: false, depthWrite: false,
  });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bake);
  const sc = new THREE.Scene(); sc.add(q);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  renderer.setRenderTarget(rt); renderer.render(sc, cam); renderer.setRenderTarget(null);

  // Visible sky dome: baked texture + sun disc with limb darkening
  const sunT = sunTransmittance();
  const domeMat = new THREE.ShaderMaterial({
    uniforms: { skyTex: { value: rt.texture }, sunDir: uniforms.sunDir, sunCol: { value: new THREE.Vector3(...sunT).multiplyScalar(ATMOS.sunE) }, flash: { value: 0 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position = p.xyww; }`,
    fragmentShader: `uniform sampler2D skyTex; uniform vec3 sunDir; uniform vec3 sunCol; uniform float flash; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir);
        vec2 uv = vec2(atan(d.z,d.x)*0.15915494+0.5, asin(clamp(d.y,-1.,1.))*0.31830989+0.5);
        vec3 c = texture2D(skyTex, uv).rgb;
        float cs = dot(d, sunDir); float ang = acos(clamp(cs,-1.,1.));
        float R = 0.0058; // apparent radius, a bit larger than real for the cinematic look
        if (ang < R) { float x = ang/R; float limb = 1. - 0.6*(1.-sqrt(1.-x*x)); c += sunCol * 2600. * limb * smoothstep(R, R*0.92, ang); }
        c += sunCol * (0.06*exp(-ang*90.) + 0.012*exp(-ang*18.));
        c += flash * vec3(0.5,0.55,0.7) * max(0., 0.6 - d.y);
        gl_FragColor = vec4(c, 1.); }`,
    side: THREE.BackSide, depthWrite: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 48), domeMat);
  dome.scale.setScalar(30000); dome.frustumCulled = false; dome.renderOrder = -1000;
  return { texture: rt.texture, dome, sunColor: new THREE.Color(sunT[0], sunT[1], sunT[2]).multiplyScalar(ATMOS.sunE), sunT };
}
