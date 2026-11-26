#!/bin/bash
# Linux: start the official EvenHub simulator under Xvfb, with the 3D room and click look in its
# glasses panel (public/dev-tools/glasses-room.js). Needs the dev server (npm run dev) on 5174.
# The WebKitGTK inspector (127.0.0.1:9333) lets tools/siminject.mjs add the room; the script
# adds it again whenever the glasses panel reloads. Usage: tools/sim.sh [app URL]   (= npm run sim)
cd "$(dirname "$0")/.."
export PATH="$(dirname "$(command -v node)"):$PATH"
export WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9333
BASE=${ROOM_BASE:-http://127.0.0.1:5174}
curl -s -o /dev/null --max-time 3 "$BASE/dev/pose" || echo "warning: no dev server at $BASE (npm run dev)"
RUN=./node_modules/.bin/evenhub-simulator
[ -n "$DISPLAY" ] && [ -z "$SIM_XVFB" ] || RUN="xvfb-run -a -s '-screen 0 1400x1000x24' $RUN"
eval "$RUN --automation-port 9898 '${1:-$BASE/}'" &
SIM=$!
trap 'kill $SIM 2>/dev/null' EXIT
while kill -0 $SIM 2>/dev/null; do
  sleep 3
  state=$(node tools/siminject.mjs -e "document.getElementById('g2-look') ? 'on' : 'off'" 2>/dev/null)
  if [ "$state" = '"off"' ]; then
    { echo "window.__ROOM_BASE='$BASE';"; cat public/dev-tools/glasses-room.js; } > /tmp/g2-room-inject.js
    echo "[room] $(node tools/siminject.mjs /tmp/g2-room-inject.js)"
  fi
done
