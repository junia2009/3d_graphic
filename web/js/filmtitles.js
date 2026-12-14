// The long film's typography, drawn on a 2D canvas each frame: chapter captions naming the gods
// (Greek in gilt capitals, Japanese beneath), the main title and the end card, with a Greek-key meander.
import * as THREE from 'three';

export async function setup(ctx) {
  const { W, H } = ctx;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  const S = W / 1920;
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const GREEK = '"FreeSerif", "DejaVu Serif", serif', LATIN = '"Caladea", "FreeSerif", serif', JP = '"IPAMincho", "IPA明朝", "IPAPMincho", serif';

  function spaced(text, x, y, track, font, align = 'center') {
    g.font = font; const ws = [...text].map((c) => g.measureText(c).width);
    const total = ws.reduce((a, b) => a + b, 0) + track * (ws.length - 1);
    let cx = align === 'center' ? x - total / 2 : align === 'left' ? x : x - total;
    [...text].forEach((c, i) => { g.fillText(c, cx, y); cx += ws[i] + track; });
    return total;
  }
  function meander(cx, y, width, unit, alpha) {
    g.save(); g.globalAlpha = alpha; g.lineWidth = 1.6 * S; g.strokeStyle = 'rgba(232,196,120,0.9)';
    const n = Math.floor(width / (unit * 4)); const x0 = cx - (n * unit * 4) / 2;
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const x = x0 + i * unit * 4, u = unit;
      const pts = [[0, 2], [0, 0], [3, 0], [3, 2], [1, 2], [1, 1], [2, 1], [2, 1.5]];
      pts.forEach(([px, py], k) => { const X = x + px * u, Y = y - u + py * u * 0.75; if (i === 0 && k === 0) g.moveTo(X, Y); else g.lineTo(X, Y); });
      g.lineTo(x + 2 * u, y - u + 2 * u * 0.75); g.lineTo(x + 4 * u, y - u + 2 * u * 0.75);
    }
    g.stroke(); g.restore();
  }
  const goldFill = (y0, y1) => { const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, '#fff1c8'); gr.addColorStop(0.45, '#e9bf6a'); gr.addColorStop(1, '#9c6a26'); return gr; };

  ctx.titleTex = (t, tl) => {
    g.clearRect(0, 0, W, H);
    g.textBaseline = 'alphabetic';
    if (tl.chapter && tl.chapterA > 0) {
      // lower left: the god's name, a short gilt rule, the epithet in Japanese
      const [t0, , gr, jp] = tl.chapter, a = tl.chapterA, x = W * 0.075, y = H * 0.84;
      const track = (14 + 6 * ss(t0, t0 + 3, t)) * S;
      g.save(); g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 16 * S;
      g.globalAlpha = a; g.fillStyle = goldFill(y - 54 * S, y);
      spaced(gr, x, y, track, `500 ${Math.round(54 * S)}px ${GREEK}`, 'left');
      g.globalAlpha = a * 0.85; g.fillStyle = 'rgba(232,196,120,0.9)';
      g.fillRect(x, y + 16 * S, 120 * S * ss(t0 + 0.2, t0 + 1.4, t), 1.5 * S);
      g.globalAlpha = a * 0.95; g.shadowBlur = 8 * S; g.fillStyle = 'rgba(244,236,218,0.96)';
      spaced(jp, x, y + 52 * S, 6 * S, `400 ${Math.round(26 * S)}px ${JP}`, 'left');
      g.restore();
    }
    if (tl.title > 0) {
      const a = tl.title, t0 = 82.0;
      const track = (26 + 22 * ss(t0, t0 + 4, t)) * S;
      g.save(); g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 24 * S;
      g.fillStyle = goldFill(H * 0.40, H * 0.52); g.globalAlpha = a;
      spaced('ΟΛΥΜΠΟΣ', W / 2, H * 0.50, track, `500 ${Math.round(118 * S)}px ${GREEK}`);
      g.shadowBlur = 10 * S; g.fillStyle = 'rgba(244,232,205,0.95)'; g.globalAlpha = a * ss(t0 + 0.6, t0 + 1.8, t);
      spaced('神々の山と冥界', W / 2, H * 0.585, 16 * S, `400 ${Math.round(30 * S)}px ${JP}`);
      g.restore();
      meander(W / 2, H * 0.635, 520 * S * ss(t0 + 0.8, t0 + 2.2, t), 9 * S, a * ss(t0 + 0.8, t0 + 1.8, t));
    }
    if (tl.card > 0) {
      const a = tl.card;
      g.save(); g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 18 * S;
      g.fillStyle = goldFill(H * 0.40, H * 0.5); g.globalAlpha = a;
      spaced('OLYMPUS', W / 2, H * 0.47, 30 * S, `500 ${Math.round(84 * S)}px ${GREEK}`);
      g.globalAlpha = a * 0.92; g.fillStyle = 'rgba(236,226,204,0.95)';
      spaced('Every mountain, god, river of the dead and sound — generated from code', W / 2, H * 0.545, 2.5 * S, `italic 400 ${Math.round(25 * S)}px ${LATIN}`);
      g.globalAlpha = a * 0.6;
      spaced('THREE.JS  ·  WEBGL  ·  GLSL  ·  PYTHON  ·  FFMPEG', W / 2, H * 0.60, 6 * S, `400 ${Math.round(16 * S)}px "Inter", sans-serif`);
      g.restore();
      meander(W / 2, H * 0.37, 360 * S, 7 * S, a * 0.8);
    }
    tex.needsUpdate = true;
    return tex;
  };
}
