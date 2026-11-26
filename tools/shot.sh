#!/bin/bash
# Screenshot of the official simulator's Xvfb display. Usage: tools/shot.sh out.png
# The display comes from tools/xenv.sh (the Xvfb inside the newparadigm-sim service).
. "$(dirname "$0")/xenv.sh"
[ -n "$DISPLAY" ] || { echo "shot.sh: no simulator Xvfb found (is newparadigm-sim running?)" >&2; exit 1; }
ffmpeg -loglevel error -y -f x11grab -video_size 1400x1000 -i "$DISPLAY" -frames:v 1 "$1"
