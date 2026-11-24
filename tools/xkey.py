"""Press keys on an X display through XTest. Usage: xkey.py n s Up Right c"""
import ctypes, sys, time
x11 = ctypes.cdll.LoadLibrary('libX11.so.6'); xt = ctypes.cdll.LoadLibrary('libXtst.so.6')
x11.XOpenDisplay.restype = ctypes.c_void_p
x11.XStringToKeysym.restype = ctypes.c_ulong
d = ctypes.c_void_p(x11.XOpenDisplay(None))
for name in sys.argv[1:]:
    code = x11.XKeysymToKeycode(d, ctypes.c_ulong(x11.XStringToKeysym(name.encode())))
    xt.XTestFakeKeyEvent(d, code, 1, 0); x11.XFlush(d); time.sleep(0.05)
    xt.XTestFakeKeyEvent(d, code, 0, 0); x11.XFlush(d); time.sleep(0.3)
x11.XCloseDisplay(d)
