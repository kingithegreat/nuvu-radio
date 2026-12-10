#!/usr/bin/env bash
# Generates auditor test fixtures (all synthetic, nothing copyrighted) into ${1:-auditor/.work/fixtures}.
set -euo pipefail
OUT="${1:-auditor/.work/fixtures}"
mkdir -p "$OUT"
# good: a 40 s chord with a little pink noise, normalised to about -14 LUFS
ffmpeg -hide_banner -loglevel error -y \
  -f lavfi -i "sine=frequency=220:duration=40" -f lavfi -i "sine=frequency=277.18:duration=40" \
  -f lavfi -i "sine=frequency=329.63:duration=40" -f lavfi -i "anoisesrc=duration=40:color=pink:amplitude=0.04" \
  -filter_complex "[0][1][2][3]amix=inputs=4,tremolo=f=2:d=0.4,loudnorm=I=-14:TP=-1.5:LRA=11" -ar 44100 -ac 2 -b:a 128k "$OUT/good.mp3"
# silent: 40 s of digital silence
ffmpeg -hide_banner -loglevel error -y -f lavfi -i "anullsrc=r=44100:cl=stereo" -t 40 -b:a 128k "$OUT/silent.mp3"
# corrupt: random bytes with an .mp3 name
head -c 65536 /dev/urandom > "$OUT/corrupt.mp3"
# short: 5 s tone
ffmpeg -hide_banner -loglevel error -y -f lavfi -i "sine=frequency=440:duration=5" -b:a 128k "$OUT/short.mp3"
echo "fixtures in $OUT"
