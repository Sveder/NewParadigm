#!/bin/bash
# Screenshot of the simulator's Xvfb display (the newest xvfb-run). Usage: tools/shot.sh out.png
XA=$(ls -t /tmp/xvfb-run.*/Xauthority | head -1)
D=$(ps -eo args | grep -o "Xvfb :[0-9]* -screen 0 1400x1000" | tail -1 | awk '{print $2}')
XAUTHORITY=$XA ffmpeg -loglevel error -y -f x11grab -video_size 1400x1000 -i $D -frames:v 1 "$1"
