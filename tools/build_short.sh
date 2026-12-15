#!/usr/bin/env bash
# The vertical short (1080x1920, 31.25 s, web/film.html?cut=short): frames -> split-screen halves -> type
# & grade (short_overlay.py) -> soundtrack -> master. Re-runnable: frames that already exist are skipped.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=out/short; mkdir -p $OUT/frames $OUT/qtop $OUT/qbot $OUT/comp
MAIN=590; LAST=750; MID=670   # frames 0-590: full-frame shots; 591-750: the split screen (two 1080x960 halves)
R="nice -n 10 node tools/render.js --page film.html --q cut=short"
QB="window.rf=window.renderFrame;window.renderFrame=(t)=>window.rf(t+15.4);"   # qbot runs on its own clock (shortcam.js)
J=4; pids=()
for ((j = 0; j < J; j++)); do
  a=$(( (MAIN + 1) * j / J )); b=$(( (MAIN + 1) * (j + 1) / J - 1 ))
  case $j in
    0) extra="$R --w 1080 --h 960 --frames 591-$MID --out $OUT/qtop --skipExisting";;
    1) extra="$R --w 1080 --h 960 --frames $((MID + 1))-$LAST --out $OUT/qtop --skipExisting";;
    2) extra="$R --w 1080 --h 960 --frames 591-$MID --out $OUT/qbot --skipExisting --eval $QB";;
    3) extra="$R --w 1080 --h 960 --frames $((MID + 1))-$LAST --out $OUT/qbot --skipExisting --eval $QB";;
  esac
  ( $R --w 1080 --h 1920 --frames $a-$b --out $OUT/frames --skipExisting > $OUT/render_$a-$b.log 2>&1; $extra > $OUT/render_q$j.log 2>&1 ) &
  pids+=($!)
done
for p in "${pids[@]}"; do wait $p; done
node tools/render.js --page film.html --q cut=short --times 0 --w 270 --h 480 --out $OUT/test --exportPath $OUT/camera_path.json > /dev/null
[ -n "${ONLY_FRAMES:-}" ] && exit 0

python3 tools/short_overlay.py $OUT
(cd audio && nice -n 10 python3 synth_short.py ../$OUT/camera_path.json ../$OUT/audio.wav)
ffmpeg -y -loglevel error -framerate 24 -i $OUT/comp/c_%04d.png -i $OUT/audio.wav \
  -c:v libx264 -preset slow -crf 18 -maxrate 16M -bufsize 32M -tune film -pix_fmt yuv420p -profile:v high -level 4.2 -x264-params "keyint=48:min-keyint=24" \
  -c:a aac -b:a 256k -ar 48000 -movflags +faststart -t 31.25 $OUT/OLYMPUS_short_1080x1920.mp4
