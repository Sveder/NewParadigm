"""Click at x,y on an X display through XTest (for testing the simulator under Xvfb)."""
import ctypes, sys, time
x11 = ctypes.cdll.LoadLibrary('libX11.so.6'); xt = ctypes.cdll.LoadLibrary('libXtst.so.6')
x11.XOpenDisplay.restype = ctypes.c_void_p
d = ctypes.c_void_p(x11.XOpenDisplay(None))
for pair in sys.argv[1:]:
    x, y = map(int, pair.split(','))
    for dx in (0, 1, 0):  # WebKitGTK reads the hover position late: move, wiggle, wait
        xt.XTestFakeMotionEvent(d, -1, x + dx, y, 0); x11.XFlush(d); time.sleep(0.3)
    xt.XTestFakeButtonEvent(d, 1, 1, 0); x11.XFlush(d); time.sleep(0.05)
    xt.XTestFakeButtonEvent(d, 1, 0, 0); x11.XFlush(d); time.sleep(0.4)
x11.XCloseDisplay(d)
