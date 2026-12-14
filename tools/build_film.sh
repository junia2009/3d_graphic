#!/usr/bin/env bash
# The long film (90 s, web/film.html): frames -> soundtrack -> masters -> stills -> inspection.
# Re-runnable: frames that already exist are skipped. SwiftShader draws on one core per browser, so the
# frames are split over JOBS parallel renderers (default: one per core).
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=out/film; mkdir -p $OUT/frames $OUT/stills
JOBS=${JOBS:-$(nproc)}; LAST=2159

# 1) frames, in JOBS contiguous ranges; then the camera path for the spatial audio
pids=()
for ((j = 0; j < JOBS; j++)); do
  a=$(( (LAST + 1) * j / JOBS )); b=$(( (LAST + 1) * (j + 1) / JOBS - 1 ))
  nice -n 10 node tools/render.js --page film.html --frames $a-$b --out $OUT/frames --skipExisting > $OUT/render_$a-$b.log 2>&1 &
  pids+=($!)
done
for p in "${pids[@]}"; do wait $p; done
node tools/render.js --page film.html --times 0 --out $OUT/test --scale 0.25 --exportPath $OUT/camera_path.json > /dev/null

# 2) soundtrack
(cd audio && nice -n 10 python3 synth_film.py ../$OUT/camera_path.json ../$OUT/audio.wav)

# 3) masters: 1080p (archive), web 1080p (< 100 MB, lives in git), smartphone 720p
nice -n 19 ffmpeg -y -loglevel error -framerate 24 -i $OUT/frames/f_%04d.png -i $OUT/audio.wav \
  -c:v libx264 -preset slow -crf 15 -tune film -pix_fmt yuv420p -profile:v high -level 4.2 \
  -x264-params "keyint=48:min-keyint=24" -c:a aac -b:a 256k -ar 48000 -movflags +faststart -t 90 $OUT/OLYMPUS_film_1080p.mp4
nice -n 19 ffmpeg -y -loglevel error -i $OUT/OLYMPUS_film_1080p.mp4 -c:v libx264 -preset slow -crf 21 -maxrate 8M -bufsize 16M \
  -pix_fmt yuv420p -profile:v high -level 4.2 -c:a aac -b:a 192k -movflags +faststart $OUT/OLYMPUS_film_web_1080p.mp4
nice -n 19 ffmpeg -y -loglevel error -i $OUT/OLYMPUS_film_1080p.mp4 -vf "scale=1280:720:flags=lanczos" -c:v libx264 -preset slow -crf 23 \
  -maxrate 3M -bufsize 6M -pix_fmt yuv420p -profile:v main -level 4.0 -c:a aac -b:a 160k -ac 2 -movflags +faststart $OUT/OLYMPUS_film_mobile_720p.mp4

# 4) stills
for f in ${STILLS:-0180 0360 0470 0700 0780 0880 1200 1490 1630 1890}; do
  ffmpeg -y -loglevel error -i $OUT/frames/f_$f.png -q:v 2 $OUT/stills/film_$f.jpg
done
ffmpeg -y -loglevel error -i $OUT/frames/f_${POSTER:-2030}.png -vf scale=1280:-1 -q:v 3 $OUT/stills/film_poster.jpg

# 5) inspection (dark spans: fade-in, the descent into the cave and the Underworld, the end card; cuts between shots)
python3 tools/inspect_frames.py $OUT/frames $OUT/audio.wav 2160 90 "0-1.1,52.4-81.7,88.4-90" \
  "7.4,35.2,38.8,42.8,46.6,53.4,59.6,65.6,70,75,80.6" | tee $OUT/inspection_report.txt
