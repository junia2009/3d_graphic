// Minimap (walk mode): a round, north-up map in the top-right corner, centred on the player.
// The base image is shaded once from the terrain data (hillshade over meadow / rock / lake / cloud-sea colours);
// on top: the sanctuaries with their god's name, the summit monuments, the falls, and the player as an arrow.
// Places outside the map are pinned to its rim so you can see which way to go. Tap / click it to zoom.
import { drawFrame, FRAME_K } from './mapframe.js';
import { LAKE, TEMPLE, BRAZIER, THOLOS, STOA, OUTLET_X, CLOUD, SHRINES, SUN_DIR } from './world.js';

const REGION = { x0: -760, x1: 1060, z0: -860, z1: 760 };   // what the base image covers (metres)
const PX = 1.6;                                              // metres per base-image pixel
const ZOOMS = [180, 480];                                    // map radius in metres

export function createMinimap(td, ctx) {
  // ---------- DOM ----------
  const wrap = document.createElement('div'); wrap.id = 'minimap';
  const cv = document.createElement('canvas'); wrap.appendChild(cv);
  const fc = document.createElement('canvas'); fc.className = 'frame'; wrap.appendChild(fc);
  document.body.appendChild(wrap);
  const g = cv.getContext('2d');

  // ---------- base image ----------
  const W = Math.round((REGION.x1 - REGION.x0) / PX), H = Math.round((REGION.z1 - REGION.z0) / PX);
  const base = document.createElement('canvas'); base.width = W; base.height = H;
  {
    const bg = base.getContext('2d'), img = bg.createImageData(W, H), d = img.data;
    const hs = new Float32Array((W + 1) * (H + 1));
    for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) hs[j * (W + 1) + i] = td.height(REGION.x0 + i * PX, REGION.z0 + j * PX);
    const L = [SUN_DIR[0], SUN_DIR[1] * 1.6, SUN_DIR[2]], ll = Math.hypot(...L);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const h = hs[j * (W + 1) + i], hx = hs[j * (W + 1) + i + 1] - h, hz = hs[(j + 1) * (W + 1) + i] - h;
      const nx = -hx / PX, nz = -hz / PX, nl = Math.hypot(nx, 1, nz);
      const shade = Math.max(0, (nx * L[0] + L[1] + nz * L[2]) / (nl * ll));
      const slope = 1 - 1 / nl;
      const x = REGION.x0 + i * PX, z = REGION.z0 + j * PX;
      let c;
      if (Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.15 && h < LAKE.y - 0.2) c = [52, 104, 128];
      else if (h < CLOUD.top - 5) c = [196, 202, 210];                   // the cloud sea
      else {
        const grass = [112, 128, 72], rock = [176, 168, 150];
        const t = Math.min(1, Math.max(0, (slope - 0.32) / 0.22));
        c = grass.map((v, k) => v + (rock[k] - v) * t);
      }
      const f = h < CLOUD.top - 5 ? 0.9 + 0.1 * shade : 0.45 + 0.75 * shade;
      const k = (j * W + i) * 4;
      d[k] = Math.min(255, c[0] * f); d[k + 1] = Math.min(255, c[1] * f); d[k + 2] = Math.min(255, c[2] * f); d[k + 3] = 255;
    }
    bg.putImageData(img, 0, 0);
    // the river below the falls and the brooks feeding the lake
    bg.lineCap = bg.lineJoin = 'round';
    const line = (path, w, col) => { if (!path || path.length < 2) return; bg.strokeStyle = col; bg.lineWidth = w; bg.beginPath(); path.forEach((p, i) => { const X = (p.x - REGION.x0) / PX, Y = (p.z - REGION.z0) / PX; i ? bg.lineTo(X, Y) : bg.moveTo(X, Y); }); bg.stroke(); };
    line(ctx.waterfallRun, 9, 'rgba(70,128,150,0.9)');
    for (const b of ctx.brooks || []) line(b.path, 2.5, 'rgba(70,128,150,0.9)');
  }

  // ---------- markers ----------
  const marks = [
    { n: 'ゼウスの神殿', x: TEMPLE.x, z: TEMPLE.z, k: 'main' },
    { n: 'ヘラ', ...SHRINES.hera, k: 'shrine' }, { n: 'アテナ', ...SHRINES.athena, k: 'shrine' },
    { n: 'ポセイドン', ...SHRINES.poseidon, k: 'shrine' }, { n: 'アフロディテ', ...SHRINES.aphrodite, k: 'shrine' },
    { n: 'ヘパイストス', ...SHRINES.hephaestus, k: 'fire' }, { n: 'アルテミス', ...SHRINES.artemis, k: 'shrine' },
    { n: 'デメテル', ...SHRINES.demeter, k: 'shrine' }, { n: 'ディオニュソス', ...SHRINES.dionysus, k: 'shrine' },
    { n: 'アポロン', x: THOLOS.x, z: THOLOS.z, k: 'shrine' },
    { n: '天の滝', x: OUTLET_X + 4, z: LAKE.z, k: 'water' },
    { n: '聖火', x: BRAZIER.x, z: BRAZIER.z, k: 'fire' },
    { n: '列柱廊', x: (STOA.x0 + STOA.x1) / 2, z: STOA.z, k: 'ruin' },
    { n: '鏡の湖', x: LAKE.x, z: LAKE.z, k: 'label' },
  ];
  if (ctx.cave) marks.splice(1, 0, { n: '冥界の入口', x: ctx.cave.x1 + 3, z: ctx.cave.z, k: 'cave' });
  // realms: the island, and (once built) the Underworld with its own base image and marks
  const realms = { over: { base, region: REGION, px: PX, marks, bg: '#c4cad2', wash: 'rgb(236,220,190)' } };
  let cur = realms.over;

  // ---------- state ----------
  let zoom = 0, on = localStorage.getItem('olympus.map') !== 'off', size = 0, dpr = 1;
  const resize = () => {
    size = wrap.clientWidth; dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cv.height = Math.round(size * dpr);
    fc.width = fc.height = Math.round(size * FRAME_K * dpr);
    redrawFrame();
  };
  const redrawFrame = () => { if (size) drawFrame(fc, size / 2 * dpr, dpr, `${ZOOMS[zoom] * 2} m`); };
  const setOn = (v) => {
    on = v; localStorage.setItem('olympus.map', v ? 'on' : 'off');
    document.body.classList.toggle('map-on', v);
    for (const b of document.querySelectorAll('#mapopt button')) b.classList.toggle('on', (b.dataset.map === 'on') === v);
    if (v) resize();
  };
  for (const b of document.querySelectorAll('#mapopt button')) b.onclick = () => setOn(b.dataset.map === 'on');
  const cycle = () => { zoom = (zoom + 1) % ZOOMS.length; redrawFrame(); };
  wrap.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); cycle(); });
  addEventListener('resize', () => on && resize());
  setOn(on);

  const font = '"Hiragino Mincho ProN", "Yu Mincho", serif';
  return {
    toggle: () => setOn(!on),
    addRealm: (name, r) => { realms[name] = { bg: '#141214', wash: 'rgb(210,200,190)', ...r }; },
    setRealm: (name) => { cur = realms[name] || realms.over; },
    zoom: cycle,
    get on() { return on; },
    update(P, yaw) {
      if (!on) return;
      if (wrap.clientWidth !== size) resize();
      if (!size) return;
      const R = ZOOMS[zoom], S = cv.width, s = S / (2 * R);           // pixels per metre
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S);
      g.save(); g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.clip();
      const { base, region: REGION, px: PX, marks } = cur;
      g.fillStyle = cur.bg; g.fillRect(0, 0, S, S);
      // base image, north up: screen x = east (+x), screen y = south (+z)
      g.imageSmoothingEnabled = true;
      g.drawImage(base, (P.x - R - REGION.x0) / PX, (P.z - R - REGION.z0) / PX, 2 * R / PX, 2 * R / PX, 0, 0, S, S);
      // antique toning: a warm wash, darkening towards the rim like an old engraved map under glass
      g.globalCompositeOperation = 'multiply'; g.fillStyle = cur.wash; g.fillRect(0, 0, S, S);
      g.globalCompositeOperation = 'source-over';
      const vg = g.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S / 2);
      vg.addColorStop(0, 'rgba(20,12,4,0)'); vg.addColorStop(0.8, 'rgba(20,12,4,0.18)'); vg.addColorStop(1, 'rgba(20,12,4,0.55)');
      g.fillStyle = vg; g.fillRect(0, 0, S, S);
      // markers; those beyond the rim are pinned to it (no label)
      const fs = Math.round(10.5 * dpr);
      g.font = `600 ${fs}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'top';
      const boxes = [];
      const fits = (x0, y0, w, h) => { if (boxes.some((b) => x0 < b[2] && x0 + w > b[0] && y0 < b[3] && y0 + h > b[1])) return false; boxes.push([x0, y0, x0 + w, y0 + h]); return true; };
      for (const m of marks) {
        let X = (m.x - P.x) * s, Y = (m.z - P.z) * s;
        const r = Math.hypot(X, Y), lim = S / 2 - 7 * dpr, out = r > lim;
        if (out) { X *= lim / r; Y *= lim / r; }
        X += S / 2; Y += S / 2;
        if (m.k === 'label') { const tw = g.measureText(m.n).width; if (!out && fits(X - tw / 2, Y - fs / 2, tw, fs)) { g.fillStyle = 'rgba(225,238,245,0.85)'; g.fillText(m.n, X, Y - fs / 2); } continue; }
        const col = m.k === 'main' ? '#f3d98f' : m.k === 'fire' ? '#ff9a4a' : m.k === 'water' ? '#9fd6f0' : m.k === 'ruin' ? '#d8cfbd' : m.k === 'cave' ? '#6a4c8c' : '#ead9a8';
        g.fillStyle = col; g.strokeStyle = 'rgba(0,0,0,0.65)'; g.lineWidth = 1.5 * dpr;
        g.beginPath();
        const q = (out ? 3 : m.k === 'main' ? 5.5 : 4) * dpr;
        if (m.k === 'water') g.arc(X, Y, q, 0, Math.PI * 2);
        else { g.moveTo(X, Y - q); g.lineTo(X + q, Y); g.lineTo(X, Y + q); g.lineTo(X - q, Y); g.closePath(); }   // a diamond: a sanctuary
        g.fill(); g.stroke();
        if (!out) {
          // label below the marker, else above, else left out where it would collide with a more important one
          const tw = g.measureText(m.n).width + 2 * dpr;
          let ty = null;
          if (fits(X - tw / 2, Y + q + 2 * dpr, tw, fs)) ty = Y + q + 2 * dpr;
          else if (fits(X - tw / 2, Y - q - 2 * dpr - fs, tw, fs)) ty = Y - q - 2 * dpr - fs;
          if (ty !== null) {
            g.lineWidth = 3 * dpr; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.strokeText(m.n, X, ty);
            g.fillStyle = 'rgba(250,244,228,0.95)'; g.fillText(m.n, X, ty);
          }
        }
      }
      g.restore();
      // the player: an arrow pointing where you look
      g.save(); g.translate(S / 2, S / 2); g.rotate(-yaw);
      const a = 7 * dpr;
      g.beginPath(); g.moveTo(0, -a * 1.4); g.lineTo(a, a); g.lineTo(0, a * 0.45); g.lineTo(-a, a); g.closePath();
      g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,0.75)'; g.lineWidth = 1.5 * dpr; g.fill(); g.stroke();
      g.restore();
      // a faint glint across the glass
      const gl = g.createLinearGradient(0, 0, S, S);
      gl.addColorStop(0, 'rgba(255,255,255,0.10)'); gl.addColorStop(0.35, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
      g.save(); g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.clip(); g.fillStyle = gl; g.fillRect(0, 0, S, S); g.restore();
    },
  };
}
