// Headless render driver: loads the WebGL page in Chromium (SwiftShader) and writes PNG frames.
// usage: node tools/render.js --frames 0-575 --out out/frames      (final)
//        node tools/render.js --times 1.5,8,12 --out out/tests --scale 0.5  (test stills)
//        --page film.html  renders the long film (web/film.html) instead of the 24 s cut (web/index.html)
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright'); // global install (matches the bundled Chromium)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { serve } from './server.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? a.concat([[v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]]) : a), []));
const FPS = 24;
const outDir = path.resolve(root, args.out || 'out/frames');
fs.mkdirSync(outDir, { recursive: true });
const scale = +(args.scale || 1);
const W = args.w ? +args.w : Math.round(1920 * scale), H = args.h ? +args.h : Math.round(1080 * scale);

let jobs = [];
if (args.frames) { const [a, b] = String(args.frames).split('-').map(Number); for (let f = a; f <= (b ?? a); f++) jobs.push({ f, t: f / FPS, name: `f_${String(f).padStart(4, '0')}.png` }); }
if (args.times) for (const t of String(args.times).split(',')) jobs.push({ f: Math.round(+t * FPS), t: +t, name: `t_${(+t).toFixed(2)}${args.tag ? '_' + args.tag : ''}.png` });
if (args.skipExisting) jobs = jobs.filter(j => !fs.existsSync(path.join(outDir, j.name)));

const port = 8123 + Math.floor(Math.random() * 500);
const srv = await serve(root, port);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--max-old-space-size=8192'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('console', m => { const t = m.text(); if (!t.includes('GPU stall')) console.log('[page]', t); });
page.on('pageerror', e => console.log('[pageerror]', e.message));
const q = new URLSearchParams({ w: W, h: H, ...(args.debug ? { debug: args.debug } : {}), ...(args.quality ? { quality: args.quality } : {}), ...(args.q ? Object.fromEntries(String(args.q).split('&').map(kv => kv.split('='))) : {}) });
const t0 = Date.now();
await page.goto(`http://localhost:${port}/web/${args.page || 'index.html'}?${q}`, { waitUntil: 'domcontentloaded', timeout: 0 });
await page.waitForFunction('window.READY === true || window.FAILED', null, { timeout: 0, polling: 500 });
if (await page.evaluate('window.FAILED')) { console.log('init failed'); process.exit(1); }
console.log(`init ${((Date.now() - t0) / 1000).toFixed(1)}s`);

if (args.cam) await page.evaluate(c => { window.CAM_OVERRIDE = c.split(',').map(Number); }, String(args.cam));
if (args.eval) await page.evaluate(String(args.eval));
if (args.exportPath) {
  const data = await page.evaluate(() => window.exportPath());
  fs.writeFileSync(path.resolve(root, args.exportPath), JSON.stringify(data));
  console.log('path exported');
}
let n = 0; const tStart = Date.now();
for (const j of jobs) {
  const ts = Date.now();
  const url = await page.evaluate(async ([t, post]) => { await window.renderFrame(t); if (post) await eval(post); return window.grab(); }, [j.t, args.post ? fs.readFileSync(String(args.post), 'utf8') : null]);
  fs.writeFileSync(path.join(outDir, j.name), Buffer.from(url.split(',')[1], 'base64'));
  n++;
  const el = (Date.now() - tStart) / 1000, per = el / n;
  console.log(`${j.name} t=${j.t.toFixed(3)} ${((Date.now() - ts) / 1000).toFixed(1)}s  avg ${per.toFixed(1)}s  eta ${((jobs.length - n) * per / 60).toFixed(1)}min`);
  if (n % 30 === 0) await new Promise(r => setTimeout(r, 3000)); // brief rest every 30 frames
}
await browser.close(); srv.close();
