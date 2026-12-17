#!/usr/bin/env bash
# build.sh <spec.json> <outDir> <music: cinematic|piano|pulse|none> <formats...>
# formats: landscape4k | landscape | portrait | square        e.g. build.sh spec.json out cinematic landscape4k portrait
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; SPEC="$(realpath "$1")"; OUT="$(realpath -m "$2")"; MUSIC="$3"; shift 3
NAME="$(python3 -c "import json,sys,re;s=json.load(open(sys.argv[1]));print(re.sub(r'[^a-z0-9]+','-',(s.get('name') or s['brand']['name']).lower()).strip('-'))" "$SPEC")"
mkdir -p "$OUT/work"
for F in "$@"; do
  case "$F" in landscape4k) FMT=landscape; SCALE=2; TAG=16x9-4k;; landscape) FMT=landscape; SCALE=1; TAG=16x9;; portrait) FMT=portrait; SCALE=1; TAG=9x16;; square) FMT=square; SCALE=1; TAG=1x1;; *) echo "unknown format $F"; exit 1;; esac
  FR="$OUT/work/frames-$TAG"; rm -rf "$FR"
  node "$HERE/render.cjs" "$SPEC" "$FMT" "$FR" "$SCALE" 30
  if [ ! -f "$OUT/work/music.wav" ] && [ "$MUSIC" != none ]; then python3 "$HERE/music.py" "$FR/timeline.json" "$MUSIC" "$OUT/work/music.wav"; fi
  MP4="$OUT/$NAME-trailer-$TAG.mp4"
  if [ "$MUSIC" != none ]; then
    ffmpeg -y -loglevel error -framerate 30 -i "$FR/f%05d.jpg" -i "$OUT/work/music.wav" \
      -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p -profile:v high -movflags +faststart \
      -af "loudnorm=I=-14:TP=-1.5:LRA=11" -c:a aac -b:a 256k -ar 48000 -shortest "$MP4"
  else
    ffmpeg -y -loglevel error -framerate 30 -i "$FR/f%05d.jpg" -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p -movflags +faststart "$MP4"
  fi
  # thumbnail: the end card once its text has landed
  LAST=$(ls "$FR"/f*.jpg | wc -l); THUMB=$(( LAST - 45 )); cp "$FR/f$(printf %05d $THUMB).jpg" "$OUT/$NAME-thumbnail-$TAG.jpg"
  echo "wrote $MP4"
done
# subtitles file for the voice-over script, if the spec has one
python3 - "$SPEC" "$OUT/$NAME-voiceover.srt" <<'PY'
import json, sys
s = json.load(open(sys.argv[1])); subs = s.get('subtitles') or []
if subs:
    f = lambda x: '%02d:%02d:%02d,%03d' % (x // 3600, x % 3600 // 60, x % 60, round(x * 1000) % 1000)
    open(sys.argv[2], 'w').write('\n'.join(f"{i+1}\n{f(c['at'])} --> {f(c['at']+c['dur'])}\n{c['text']}\n" for i, c in enumerate(subs)))
    print('wrote', sys.argv[2])
PY
echo "done: $OUT"
