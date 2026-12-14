#!/usr/bin/env bash
# Full pipeline: render frames -> synthesize audio -> encode masters -> stills -> inspection.
# Re-runnable: frame rendering skips frames that already exist.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p out/frames out/stills

# 1) frames (headless Chromium + SwiftShader WebGL2), lowest CPU priority, rests every 30 frames
nice -n 19 node tools/render.js --frames 0-575 --out out/frames --skipExisting --exportPath out/camera_path.json

# 2) soundtrack (needs the exported camera path for spatial audio)
nice -n 10 python3 audio/synth.py out/camera_path.json out/olympus_audio.wav

# 3) master: 1920x1080, 24 fps, H.264 High + AAC
nice -n 19 ffmpeg -y -loglevel error -framerate 24 -i out/frames/f_%04d.png -i out/olympus_audio.wav \
  -c:v libx264 -preset slow -crf 15 -tune film -pix_fmt yuv420p -profile:v high -level 4.2 \
  -x264-params "keyint=48:min-keyint=24" -c:a aac -b:a 256k -ar 48000 -movflags +faststart \
  -t 24 out/OLYMPUS_1080p.mp4

# 4) smartphone version: 1280x720, lighter bitrate, widely compatible profile
nice -n 19 ffmpeg -y -loglevel error -i out/OLYMPUS_1080p.mp4 \
  -vf "scale=1280:720:flags=lanczos" -c:v libx264 -preset slow -crf 22 -maxrate 4M -bufsize 8M \
  -pix_fmt yuv420p -profile:v main -level 4.0 -c:a aac -b:a 160k -ac 2 -movflags +faststart \
  out/OLYMPUS_mobile_720p.mp4

# 4b) web version for GitHub Pages (1080p, < 100 MB so it can live in git)
nice -n 19 ffmpeg -y -loglevel error -i out/OLYMPUS_1080p.mp4 -c:v libx264 -preset slow -crf 19 -maxrate 14M -bufsize 28M \
  -pix_fmt yuv420p -profile:v high -level 4.2 -c:a aac -b:a 192k -movflags +faststart out/OLYMPUS_web_1080p.mp4

# 5) representative stills
for f in 0040 0150 0245 0290 0350 0470; do
  ffmpeg -y -loglevel error -i out/frames/f_$f.png -q:v 2 out/stills/olympus_$f.jpg
done
ffmpeg -y -loglevel error -i out/frames/f_0470.png -vf scale=1280:-1 -q:v 3 out/stills/poster.jpg

# 6) inspection of every frame and the soundtrack
python3 tools/inspect_frames.py out/frames out/olympus_audio.wav | tee out/inspection_report.txt
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames,sample_rate,channels:format=duration,size,bit_rate -of default=nw=1 out/OLYMPUS_1080p.mp4
ffprobe -v error -show_entries stream=codec_name,width,height:format=duration,size -of default=nw=1 out/OLYMPUS_mobile_720p.mp4
