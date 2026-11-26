#!/bin/bash
# Start the EvenHub simulator on this server with the room photo in its glasses panel.
# The WebKit inspector (127.0.0.1:9333) lets tools/siminject.mjs add the photo; it is
# re-added whenever the glasses panel reloads.
cd "$(dirname "$0")/.."
export PATH="$(dirname "$(command -v node)"):$PATH"
export WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9333
xvfb-run -a -s "-screen 0 1400x1000x24" ./node_modules/.bin/evenhub-simulator --automation-port 9898 "${1:-http://127.0.0.1:5174/}" &
SIM=$!
while kill -0 $SIM 2>/dev/null; do
  sleep 3
  state=$(node tools/siminject.mjs -e "document.getElementById('g2-room') ? 'on' : 'off'" 2>/dev/null)
  [ "$state" = '"off"' ] && node tools/siminject.mjs -e "window.__ROOM_BASE='${ROOM_BASE:-http://127.0.0.1:5174}';$(cat public/dev-tools/glasses-room.js)"
done
