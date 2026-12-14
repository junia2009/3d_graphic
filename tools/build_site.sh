#!/usr/bin/env bash
# Assembles the GitHub Pages site into _site/: the film page and the interactive walk mode (/walk/).
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf _site && mkdir -p _site/media _site/walk
# film page
cp site/index.html site/manifest.webmanifest site/pwa.js _site/
cp -r site/icons _site/
cp out/OLYMPUS_web_1080p.mp4 _site/media/OLYMPUS_1080p.mp4
cp out/OLYMPUS_mobile_720p.mp4 _site/media/OLYMPUS_720p.mp4
cp out/stills/*.jpg _site/media/
# the long film (90 s): main player on the page
cp out/film/OLYMPUS_film_web_1080p.mp4 _site/media/OLYMPUS_film_1080p.mp4
cp out/film/OLYMPUS_film_mobile_720p.mp4 _site/media/OLYMPUS_film_720p.mp4
cp out/film/stills/*.jpg _site/media/
# walk mode: pre-baked terrain, three.js runtime, sources and audio
[ -f web/assets/terrain.bin.gz ] || node tools/bake_terrain.mjs web/assets/terrain.bin.gz
./tools/vendor.sh
cp web/walk.html _site/walk/index.html
cp -r web/js web/assets web/vendor _site/walk/
touch _site/.nojekyll
# PWA: service worker with the precache list and a content-hash version
node tools/make_sw.mjs _site
du -sh _site _site/walk
