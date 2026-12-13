// Title & end card typography, drawn procedurally on a 2D canvas every frame (with a Greek-key meander).
import * as THREE from 'three';

export async function setup(ctx) {
  const { W, H } = ctx;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  const S = W / 1920;
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  function spaced(text, x, y, track, font) {
    g.font = font; const ws = [...text].map(c => g.measureText(c).width);
    const total = ws.reduce((a, b) => a + b, 0) + track * (ws.length - 1);
    let cx = x - total / 2; [...text].forEach((c, i) => { g.fillText(c, cx, y); cx += ws[i] + track; });
    return total;
  }
  function meander(cx, y, width, unit, alpha) {
    // Greek key band drawn as a continuous line
    g.save(); g.globalAlpha = alpha; g.lineWidth = 1.6 * S; g.strokeStyle = 'rgba(232,196,120,0.9)';
    const n = Math.floor(width / (unit * 4)); const x0 = cx - (n * unit * 4) / 2;
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const x = x0 + i * unit * 4; const u = unit;
      const pts = [[0, 2], [0, 0], [3, 0], [3, 2], [1, 2], [1, 1], [2, 1], [2, 1.5]];
      pts.forEach(([px, py], k) => { const X = x + px * u, Y = y - u + py * u * 0.75; if (i === 0 && k === 0) g.moveTo(X, Y); else g.lineTo(X, Y); });
      g.lineTo(x + 2 * u, y - u + 2 * u * 0.75); g.lineTo(x + 4 * u, y - u + 2 * u * 0.75);
    }
    g.stroke(); g.restore();
  }
  function goldFill(y0, y1) { const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, '#fff1c8'); gr.addColorStop(0.45, '#e9bf6a'); gr.addColorStop(1, '#9c6a26'); return gr; }

  ctx.titleTex = (t) => {
    g.clearRect(0, 0, W, H);
    g.textBaseline = 'alphabetic';
    if (t < 22.15) {
      const a = ss(18.4, 19.8, t);
      const track = (26 + 22 * ss(18.4, 22.0, t)) * S;
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 24 * S;
      g.fillStyle = goldFill(H * 0.40, H * 0.52); g.globalAlpha = a;
      spaced('ΟΛΥΜΠΟΣ', W / 2, H * 0.50, track, `500 ${Math.round(118 * S)}px "FreeSerif", "DejaVu Serif", serif`);
      g.shadowBlur = 10 * S; g.fillStyle = 'rgba(244,232,205,0.95)'; g.globalAlpha = ss(19.0, 20.2, t);
      spaced('OLYMPUS  ·  HOME OF THE GODS', W / 2, H * 0.575, 9 * S, `400 ${Math.round(26 * S)}px "Caladea", "FreeSerif", serif`);
      g.restore();
      meander(W / 2, H * 0.62, 520 * S * ss(19.2, 20.6, t), 9 * S, ss(19.2, 20.2, t));
    } else {
      const a = ss(22.3, 23.0, t);
      g.save(); g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 18 * S;
      g.fillStyle = goldFill(H * 0.40, H * 0.5); g.globalAlpha = a;
      spaced('OLYMPUS', W / 2, H * 0.47, 30 * S, `500 ${Math.round(84 * S)}px "FreeSerif", serif`);
      g.globalAlpha = a * 0.92; g.fillStyle = 'rgba(236,226,204,0.95)';
      spaced('Every mountain, cloud, column and sound — generated from code', W / 2, H * 0.545, 2.5 * S, `italic 400 ${Math.round(25 * S)}px "Caladea", "FreeSerif", serif`);
      g.globalAlpha = a * 0.6;
      spaced('THREE.JS  ·  WEBGL  ·  GLSL  ·  PYTHON  ·  FFMPEG', W / 2, H * 0.60, 6 * S, `400 ${Math.round(16 * S)}px "Inter", sans-serif`);
      g.restore();
      meander(W / 2, H * 0.37, 360 * S, 7 * S, a * 0.8);
    }
    tex.needsUpdate = true;
    return tex;
  };
}
