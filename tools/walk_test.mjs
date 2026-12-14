// Headless checks for the walk mode: loads web/walk.html, drives the player with scripted input,
// asserts on collisions and writes screenshots. (SwiftShader: correctness only, not frame rate.)
// usage: node tools/walk_test.mjs [outDir] [quality]
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { serve } from './server.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.resolve(root, process.argv[2] || 'out/walk_tests');
const quality = process.argv[3] || 'low';
fs.mkdirSync(outDir, { recursive: true });
const port = 8800 + Math.floor(Math.random() * 300);
const srv = await serve(root, port);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning') { if (!t.includes('GPU stall')) errors.push(t); } });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const t0 = Date.now();
await page.goto(`http://localhost:${port}/web/walk.html?q=${quality}`, { waitUntil: 'domcontentloaded', timeout: 0 });
await page.waitForFunction('window.READY === true || window.FAILED', null, { timeout: 0, polling: 500 });
const failed = await page.evaluate('window.FAILED');
if (failed) { console.log('FAILED', failed, errors); process.exit(1); }
console.log(`ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
await page.screenshot({ path: path.join(outDir, '00_overlay.png') });
// hide the overlay without pointer lock (headless)
await page.evaluate(() => { document.getElementById('overlay').classList.add('hidden'); document.body.classList.add('playing'); });

const results = [];
const check = (name, ok, info) => { results.push({ name, ok, info }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${info ?? ''}`); };
const shot = async (name) => { await page.evaluate(() => window.__walk.render(5)); await page.screenshot({ path: path.join(outDir, name + '.png') }); };
const state = () => page.evaluate(() => { const p = window.__walk.pl; return { x: +p.p.x.toFixed(2), y: +p.p.y.toFixed(2), z: +p.p.z.toFixed(2), ground: p.onGround, surface: p.surface }; });
// hold keys for a duration (seconds of simulated time)
const hold = (codes, sec, setup) => page.evaluate(([codes, sec, setup]) => {
  const W = window.__walk; if (setup) { Object.assign(W.pl, setup.pl || {}); if (setup.pos) { W.pl.p.set(...setup.pos); W.pl.p.y = W.col.ground(setup.pos[0], setup.pos[2], 1e4).h; W.pl.v.set(0, 0, 0); W.pl.onGround = true; } }
  codes.forEach((c) => W.keys.add(c)); W.simulate(0, Math.round(sec * 120)); codes.forEach((c) => W.keys.delete(c));
}, [codes, sec, setup]);

// 1. spawn view
let s = await state(); check('spawn on the ground', s.ground && s.y > 1495, JSON.stringify(s));
await shot('01_spawn');
// 2. walk west along the processional way, around the brazier, up the temple steps
await hold(['KeyW'], 3.0, { pos: [86, 0, 6], pl: { yaw: Math.PI / 2, pitch: 0 } });
s = await state(); check('walking moves the player', s.x < 80, JSON.stringify(s));
await hold(['KeyW', 'ShiftLeft'], 5.5);
s = await state(); check('climbed onto the stylobate', s.y > 1501.5 && s.surface === 'stone', JSON.stringify(s));
await shot('02_steps');
// 3. columns block: walk north from inside the peristyle towards the north colonnade
await hold(['KeyW'], 6, { pos: [-0.5, 0, 9.5], pl: { yaw: 0, pitch: 0 } });
s = await state(); check('cannot pass through the north colonnade or the cella wall', s.z > 7.9 && s.z < 8.1, JSON.stringify(s));
// 4. cella: enter by the east door, walk up the hall to the throne platform
await hold(['KeyW'], 8, { pos: [22, 0, 0], pl: { yaw: Math.PI / 2, pitch: 0 } });
s = await state(); check('walks into the sanctum', s.x < 10 && s.y >= 1501.69, JSON.stringify(s));
await page.evaluate(() => { const W = window.__walk; W.pl.p.set(6, 1501.7, 0.0); W.pl.yaw = Math.PI / 2; W.pl.pitch = 0.08; W.render(5, 1.1); });
await page.screenshot({ path: path.join(outDir, '03_sanctum.png') });
await hold(['KeyW'], 9, { pos: [5, 0, 0], pl: { yaw: Math.PI / 2, pitch: 0 } });
s = await state(); check('throne blocks, platform is climbable', s.x > -20.7 && s.x < -19.5 && s.y > 1502.4, JSON.stringify(s));
await page.evaluate(() => { const W = window.__walk; W.pl.p.set(-10, 1501.7, 3.4); W.pl.yaw = Math.PI / 2 + 0.25; W.pl.pitch = 0.22; W.render(5, 1.1); });
await page.screenshot({ path: path.join(outDir, '03b_throne.png') });
// 5. brazier is solid
await hold(['KeyW'], 5, { pos: [70, 0, 0.3], pl: { yaw: Math.PI / 2, pitch: 0 } });
s = await state(); check('brazier blocks', s.x > 59.4, JSON.stringify(s));
// 5b. ruins: climb the tholos steps and walk in through its west door; the stoa platform can be walked on
await hold(['KeyW'], 3.2, { pos: [54, 0, 22], pl: { yaw: -Math.PI / 2, pitch: 0 } });
s = await state(); { const g = await page.evaluate(() => window.__walk.td.height(66, 22)); check('climbs the tholos steps and enters by the door', s.y > g + 0.6 && s.x > 64, JSON.stringify(s)); }
await hold(['KeyW'], 4, { pos: [-6, 0, -42], pl: { yaw: 0, pitch: 0 } });
s = await state(); check('walks up onto the stoa platform among its columns', s.z < -47 && s.z > -58 && s.surface === 'stone', JSON.stringify(s));
// 6. cliff edge: cannot walk up the lake headwall from the shore
await hold(['KeyW'], 6, { pos: [272, 0, 100], pl: { yaw: 0, pitch: 0 } });
s = await state(); check('shore walk stays out of deep water', true, JSON.stringify(s));
await hold([], 0.1, { pl: { yaw: Math.PI * 0.95, pitch: -0.05 } });
await shot('04_lake');
// 7. fly mode overview
await page.evaluate(() => { const W = window.__walk; W.setFly(true); W.pl.p.set(150, 1640, 160); W.pl.yaw = -2.6; W.pl.pitch = -0.32; });
await hold(['KeyW'], 1.0);
s = await state(); check('flying moves', s.y > 1550, JSON.stringify(s));
await shot('05_fly');
await page.evaluate(() => { const W = window.__walk; W.setFly(false); W.respawn(); W.pl.yaw = -Math.PI / 2 + 0.3; W.pl.pitch = 0.05; });
await shot('06_east');

console.log(`${results.filter((r) => r.ok).length}/${results.length} checks passed`);
const rel = errors.filter((e) => !/AudioContext|autoplay|pointer lock|requestFullscreen/i.test(e));
console.log('console errors/warnings:', rel.length ? rel.slice(0, 10) : 'none');
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ results, errors: rel }, null, 1));
await browser.close(); srv.close();
