// Fills in site/sw.js for a built site: lists every file the walk mode needs (plus the film page shell)
// and stamps the worker with a content hash, so each deploy with changes installs a fresh cache.
// Usage: node tools/make_sw.mjs [_site]
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = process.argv[2] || '_site';
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const rel = (p) => relative(root, p).split(sep).join('/');

// what goes offline: the whole walk mode, the icons/manifest and the film page shell (not the videos)
const files = [
  ...walk(join(root, 'walk')),
  ...walk(join(root, 'icons')),
  join(root, 'manifest.webmanifest'),
  join(root, 'pwa.js'),
  join(root, 'index.html'),
  join(root, 'media', 'poster.jpg'),
].map(rel).filter((f) => !f.endsWith('.map')).sort();

const hash = createHash('sha256');
let bytes = 0;
for (const f of files) {
  const b = readFileSync(join(root, f));
  bytes += b.length;
  hash.update(f).update(b);
}
const version = hash.digest('hex').slice(0, 12);

// directory URLs are what people navigate to, so cache the pages under those keys
const urls = files.map((f) => (f === 'index.html' ? './' : f.endsWith('/index.html') ? f.slice(0, -'index.html'.length) : f));

const src = readFileSync('site/sw.js', 'utf8')
  .replace('__VERSION__', version)
  .replace('__PRECACHE__', JSON.stringify(urls, null, 2));
writeFileSync(join(root, 'sw.js'), src);
console.log(`sw.js: version ${version}, ${urls.length} files, ${(bytes / 1048576).toFixed(1)} MB precached`);
