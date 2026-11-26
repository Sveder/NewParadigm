# source tools/xenv.sh: DISPLAY and XAUTHORITY of the simulator's Xvfb (tools/sim.sh).
# The display comes from the Xvfb process inside the newparadigm-sim service, so an
# unrelated Xvfb with the same screen size (an old run, another project) is never picked.
# Fallback when the service does not run: the newest 1400x1000 xvfb-run display.
_np_cg=$(systemctl --user show newparadigm-sim -p ControlGroup --value 2>/dev/null)
_np_args=""
if [ -n "$_np_cg" ] && [ -r "/sys/fs/cgroup$_np_cg/cgroup.procs" ]; then
  for _p in $(cat "/sys/fs/cgroup$_np_cg/cgroup.procs"); do
    _a=$(tr '\0' ' ' < /proc/$_p/cmdline 2>/dev/null)
    case "$_a" in Xvfb\ :*|*/Xvfb\ :*) _np_args="$_a"; break;; esac
  done
fi
if [ -n "$_np_args" ]; then
  export DISPLAY=$(echo "$_np_args" | grep -o "Xvfb :[0-9]*" | awk '{print $2}')
  export XAUTHORITY=$(echo "$_np_args" | grep -o "\-auth [^ ]*" | awk '{print $2}')
else
  export XAUTHORITY=$(ls -t /tmp/xvfb-run.*/Xauthority | head -1)
  export DISPLAY=$(ps -eo args | grep -o "Xvfb :[0-9]* -screen 0 1400x1000[^ ]* .*-auth $XAUTHORITY" | head -1 | awk '{print $2}')
fi
unset _np_cg _np_args _p _a
