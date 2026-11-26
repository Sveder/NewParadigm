"""Test click look under Xvfb: click at x,y, then move the mouse by dx,dy in steps (XTest).
Usage: python3 tools/xlook.py click X,Y | move DX,DY [steps] [delay] | key NAME"""
import ctypes, sys, time
x11 = ctypes.cdll.LoadLibrary('libX11.so.6'); xt = ctypes.cdll.LoadLibrary('libXtst.so.6')
x11.XOpenDisplay.restype = ctypes.c_void_p
x11.XStringToKeysym.restype = ctypes.c_ulong
d = ctypes.c_void_p(x11.XOpenDisplay(None))
cmd = sys.argv[1]
if cmd == 'click':
    x, y = map(int, sys.argv[2].split(','))
    for dx in (0, 1, 0):
        xt.XTestFakeMotionEvent(d, -1, x + dx, y, 0); x11.XFlush(d); time.sleep(0.3)
    xt.XTestFakeButtonEvent(d, 1, 1, 0); x11.XFlush(d); time.sleep(0.08)
    xt.XTestFakeButtonEvent(d, 1, 0, 0); x11.XFlush(d); time.sleep(0.4)
elif cmd == 'move':
    dx, dy = map(int, sys.argv[2].split(','))
    n = int(sys.argv[3]) if len(sys.argv) > 3 else 20
    delay = float(sys.argv[4]) if len(sys.argv) > 4 else 0.03
    for i in range(n):
        xt.XTestFakeRelativeMotionEvent(d, round(dx * (i + 1) / n) - round(dx * i / n), round(dy * (i + 1) / n) - round(dy * i / n), 0)
        x11.XFlush(d); time.sleep(delay)
elif cmd == 'key':
    kc = x11.XKeysymToKeycode(d, x11.XStringToKeysym(sys.argv[2].encode()))
    xt.XTestFakeKeyEvent(d, kc, 1, 0); x11.XFlush(d); time.sleep(0.08)
    xt.XTestFakeKeyEvent(d, kc, 0, 0); x11.XFlush(d)
x11.XCloseDisplay(d)
