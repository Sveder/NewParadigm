# source tools/xenv.sh: DISPLAY and XAUTHORITY of the simulator's Xvfb (tools/sim.sh)
export XAUTHORITY=$(ls -t /tmp/xvfb-run.*/Xauthority | head -1)
export DISPLAY=$(ps -eo args | grep -o "Xvfb :[0-9]* -screen 0 1400x1000" | tail -1 | awk '{print $2}')
