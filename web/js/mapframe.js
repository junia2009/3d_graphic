// The minimap's frame: a gilded bronze medallion in the manner of a Greek shield or a temple's bronze rosette.
// Drawn once into a canvas (and again when the scale changes):
//  - an eight-pointed compass star behind the rim, cardinal rays long and faceted, the northern one crowned
//    by a medallion with Zeus' thunderbolt and the letter N
//  - a beaded astragal, a running Greek key (meander) band in gold on dark bronze, a bevelled gold torus
//  - a laurel wreath (the victor's crown) wrapping the lower half, tied at the bottom with a ribbon over a
//    small cartouche that carries the map scale
// Sizes are relative to r, the radius of the map itself; the canvas reaches K·r beyond the centre.
export const FRAME_K = 1.46;

const TAU = Math.PI * 2;

function goldFill(g, c, R) {
  // light from the upper left, like the sun on polished metal; a bright band, a dark core band, a rim glint
  const lg = g.createLinearGradient(c - R, c - R, c + R, c + R);
  lg.addColorStop(0, '#fff3c4'); lg.addColorStop(0.18, '#e9c770'); lg.addColorStop(0.42, '#a77b2c');
  lg.addColorStop(0.6, '#d9b25c'); lg.addColorStop(0.82, '#7a5420'); lg.addColorStop(1, '#4a3212');
  return lg;
}

export function drawFrame(fc, r, dpr, scaleLabel) {
  const g = fc.getContext('2d');
  const S = fc.width, c = S / 2;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S);
  const gold = goldFill(g, c, r * FRAME_K);
  const dark = '#20170c', u = r / 100;                               // u: one "unit" = 1% of the map radius

  // ---------- compass star (behind everything) ----------
  g.save(); g.translate(c, c);
  g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 6 * dpr; g.shadowOffsetY = 2 * dpr;
  for (let k = 0; k < 8; k++) {
    const a = k / 8 * TAU - Math.PI / 2, card = k % 2 === 0;
    const L = card ? r * (k === 0 ? 1.3 : 1.43) : r * 1.33, w = card ? 9 * u : 6 * u;
    g.save(); g.rotate(a + Math.PI / 2);
    // two facets: the lit one and the shaded one, like a cut metal ray
    g.beginPath(); g.moveTo(0, -L); g.lineTo(w, -r * 1.14); g.lineTo(0, -r * 1.08); g.closePath();
    g.fillStyle = k < 4 ? '#f2d488' : '#b58a3c'; g.fill();
    g.shadowColor = 'transparent';
    g.beginPath(); g.moveTo(0, -L); g.lineTo(-w, -r * 1.14); g.lineTo(0, -r * 1.08); g.closePath();
    g.fillStyle = k < 4 ? '#9c7230' : '#e4c26f'; g.fill();
    g.strokeStyle = 'rgba(40,26,8,0.8)'; g.lineWidth = 0.8 * dpr;
    g.beginPath(); g.moveTo(0, -L); g.lineTo(w, -r * 1.14); g.lineTo(0, -r * 1.08); g.lineTo(-w, -r * 1.14); g.closePath(); g.stroke();
    g.restore();
    g.shadowColor = 'rgba(0,0,0,0.55)';
  }
  g.restore();

  // ---------- laurel wreath around the lower half ----------
  const leaf = (x, y, ang, len, wid, lit) => {
    g.save(); g.translate(x, y); g.rotate(ang);
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * 0.5, -wid, len, 0); g.quadraticCurveTo(len * 0.5, wid, 0, 0);
    g.fillStyle = lit ? '#e8c873' : '#9a7031'; g.fill();
    g.strokeStyle = 'rgba(45,28,8,0.85)'; g.lineWidth = 0.7 * dpr; g.stroke();
    g.beginPath(); g.moveTo(len * 0.1, 0); g.lineTo(len * 0.85, 0); g.strokeStyle = lit ? 'rgba(120,82,25,0.7)' : 'rgba(240,210,140,0.35)'; g.stroke();   // midrib
    g.restore();
  };
  const RW = r * 1.25;
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 4 * dpr; g.shadowOffsetY = 1.5 * dpr;
  for (const side of [-1, 1]) {
    // stem: from the bottom tie up the side to ~ 35° above the horizontal
    const a0 = Math.PI / 2 + side * 0.16, a1 = Math.PI / 2 + side * 2.15;
    g.beginPath(); g.strokeStyle = '#7d5a22'; g.lineWidth = 2.2 * dpr;
    for (let i = 0; i <= 30; i++) { const a = a0 + (a1 - a0) * i / 30; const x = c + Math.cos(a) * RW, y = c + Math.sin(a) * RW; i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
    const n = 13;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, a = a0 + (a1 - a0) * t, x = c + Math.cos(a) * RW, y = c + Math.sin(a) * RW;
      const len = (15 - 5 * t) * u, wid = (5.2 - 1.6 * t) * u;
      const along = Math.atan2(Math.cos(a) * (a1 > a0 ? 1 : -1), -Math.sin(a) * (a1 > a0 ? 1 : -1));
      leaf(x, y, along - 0.55, len, wid, true);                     // outer leaf
      leaf(x, y, along + 0.55, len * 0.9, wid * 0.9, false);        // inner leaf
    }
    // a berry here and there
    for (const t of [0.22, 0.48, 0.74]) {
      const a = a0 + (a1 - a0) * t, x = c + Math.cos(a) * (RW + 7 * u), y = c + Math.sin(a) * (RW + 7 * u);
      g.beginPath(); g.arc(x, y, 2.4 * u, 0, TAU); g.fillStyle = '#f5dc95'; g.fill(); g.strokeStyle = 'rgba(45,28,8,0.8)'; g.lineWidth = 0.7 * dpr; g.stroke();
    }
  }
  g.restore();

  // ---------- the rim: astragal, meander band, torus ----------
  const r0 = r, rB0 = r + 3 * u, rB1 = r + 15 * u, rT = r + 20 * u;
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 8 * dpr; g.shadowOffsetY = 2 * dpr;
  // outer torus (bevelled gold)
  g.beginPath(); g.arc(c, c, rT, 0, TAU); g.arc(c, c, r0, 0, TAU, true); g.fillStyle = gold; g.fill();
  g.restore();
  // torus highlight/shadow: a thin bright arc top-left and a dark one bottom-right
  g.lineWidth = 1.6 * dpr;
  g.strokeStyle = 'rgba(255,247,215,0.85)'; g.beginPath(); g.arc(c, c, rT - 1.5 * u, Math.PI * 0.95, Math.PI * 1.65); g.stroke();
  g.strokeStyle = 'rgba(40,24,6,0.7)'; g.beginPath(); g.arc(c, c, rT - 1.2 * u, Math.PI * 1.95, Math.PI * 2.65); g.stroke();
  // meander band: dark bronze ground with a gold key running round it
  g.beginPath(); g.arc(c, c, rB1, 0, TAU); g.arc(c, c, rB0, 0, TAU, true); g.fillStyle = dark; g.fill();
  {
    const N = Math.max(18, Math.round(TAU * (rB0 + rB1) / 2 / (13 * u)));
    const P = (uu, vv) => { const a = uu / N * TAU - Math.PI / 2, rr = rB0 + 1.6 * u + (rB1 - rB0 - 3.2 * u) * vv; return [c + Math.cos(a) * rr, c + Math.sin(a) * rr]; };
    g.strokeStyle = '#e2bf68'; g.lineWidth = Math.max(1, 1.35 * u); g.lineJoin = 'miter'; g.lineCap = 'square';
    // the key, on a 4×4 grid per unit, all hanging from the inner baseline: up, across, down, back, in
    const KEY = [[0, 0], [0, 1], [0.75, 1], [0.75, 0.25], [0.31, 0.25], [0.31, 0.62]];
    for (let k = 0; k < N; k++) {
      g.beginPath();
      KEY.forEach(([a, b], i) => { const p = P(k + a, b); i ? g.lineTo(...p) : g.moveTo(...p); });
      g.stroke();
    }
    g.beginPath(); for (let i = 0; i <= 200; i++) { const p = P(i / 200 * N, 0); i ? g.lineTo(...p) : g.moveTo(...p); } g.stroke();   // baseline
  }
  // rules either side of the band
  g.lineWidth = 1 * dpr; g.strokeStyle = 'rgba(255,236,180,0.7)';
  for (const rr of [rB0, rB1]) { g.beginPath(); g.arc(c, c, rr, 0, TAU); g.stroke(); }
  // astragal: a string of beads on the inner edge of the band
  {
    const nB = Math.round(TAU * (r + 1.5 * u) / (4.2 * u));
    for (let i = 0; i < nB; i++) {
      const a = i / nB * TAU, x = c + Math.cos(a) * (r + 1.6 * u), y = c + Math.sin(a) * (r + 1.6 * u);
      g.beginPath(); g.arc(x, y, 1.5 * u, 0, TAU);
      const lit = Math.cos(a + Math.PI * 0.75);                    // upper-left beads catch the light
      g.fillStyle = lit > 0 ? '#f7e2a0' : '#a98035'; g.fill();
    }
  }
  // inner lip: a dark groove so the map sits *in* the frame
  g.beginPath(); g.arc(c, c, r, 0, TAU); g.strokeStyle = 'rgba(15,10,4,0.9)'; g.lineWidth = 1.6 * dpr; g.stroke();

  // ---------- the northern medallion: thunderbolt and N ----------
  {
    const my = c - r * 1.28, mr = 13 * u;
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 6 * dpr; g.shadowOffsetY = 2 * dpr;
    g.beginPath(); g.arc(c, my, mr, 0, TAU); g.fillStyle = goldFill(g, c, mr * 2); g.fill();
    g.restore();
    g.beginPath(); g.arc(c, my, mr - 2.6 * u, 0, TAU); g.fillStyle = dark; g.fill();
    g.beginPath(); g.arc(c, my, mr - 1.2 * u, 0, TAU); g.strokeStyle = '#f1d68e'; g.lineWidth = 1 * dpr; g.stroke();
    // a little keraunos behind the letter
    g.save(); g.translate(c, my); g.rotate(-0.5);
    g.beginPath(); g.moveTo(-1.5 * u, -9 * u); g.lineTo(2.2 * u, -2 * u); g.lineTo(-0.6 * u, -1.2 * u); g.lineTo(1.5 * u, 9 * u); g.lineTo(-2.2 * u, 2 * u); g.lineTo(0.6 * u, 1.2 * u); g.closePath();
    g.fillStyle = 'rgba(226,191,104,0.35)'; g.fill();
    g.restore();
    g.font = `700 ${Math.round(13 * u)}px "Times New Roman", "Hiragino Mincho ProN", serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#f6dc92'; g.fillText('N', c, my + 0.8 * u);
  }

  // ---------- the bottom: ribbon tie and the scale cartouche ----------
  {
    const by = c + r * 1.18, w = 40 * u, h = 13 * u;
    // ribbon tails
    g.fillStyle = '#7e1f17';
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(c + s * 6 * u, by - 3 * u); g.lineTo(c + s * 26 * u, by + 13 * u); g.lineTo(c + s * 21 * u, by + 14 * u); g.lineTo(c + s * 23 * u, by + 19 * u); g.lineTo(c + s * 2 * u, by + 2 * u); g.closePath(); g.fill();
    }
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 5 * dpr; g.shadowOffsetY = 1.5 * dpr;
    // a tabula ansata (tablet with dovetail handles), the Greco-Roman inscription plaque
    g.beginPath();
    g.moveTo(c - w / 2, by - h / 2); g.lineTo(c + w / 2, by - h / 2); g.lineTo(c + w / 2 + 6 * u, by - h / 2 - 2 * u); g.lineTo(c + w / 2 + 6 * u, by + h / 2 + 2 * u);
    g.lineTo(c + w / 2, by + h / 2); g.lineTo(c - w / 2, by + h / 2); g.lineTo(c - w / 2 - 6 * u, by + h / 2 + 2 * u); g.lineTo(c - w / 2 - 6 * u, by - h / 2 - 2 * u); g.closePath();
    g.fillStyle = goldFill(g, c, w); g.fill();
    g.restore();
    g.fillStyle = dark; g.fillRect(c - w / 2 + 2 * u, by - h / 2 + 2 * u, w - 4 * u, h - 4 * u);
    g.font = `600 ${Math.round(8.5 * u)}px "Times New Roman", "Hiragino Mincho ProN", serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#f1d68e'; g.fillText(scaleLabel, c, by + 0.5 * u);
  }
}
