# G2 simulator tools

Dev tools for Even Realities G2 apps built with `@evenrealities/even_hub_sdk`.
Each tool is a separate file, so you can copy one into your own project.
All of them run on the Vite dev server. None of them goes into the app build.

| Tool | Files | What it does |
| --- | --- | --- |
| Browser simulator | `index.html`, `sim.ts`, `glasses.ts`, `shim.js`, `vite-plugin.ts` | Runs the app with no simulator install. The page draws the 576x288 display over a 3D room. |
| Mouse look | `mouselook.ts` | Click a view to capture the mouse. Mouse = head yaw and pitch. Esc = release. |
| 3D world | `world3d.ts`, `world.html`, `world.ts` | three.js room behind the display, driven by the head pose. Can load a glTF/GLB file. |
| Head pose bus | `vite-plugin.ts` (`/dev/pose`) | One fake head pose that views, simulators and the app share. |
| Official simulator add-on | `public/dev-tools/glasses-room.js`, `sim-win.mjs`, `tools/sim.sh` | 3D room and click look inside the official simulator's glasses panel. See the main README. |

## Browser simulator (no install)

Open `http://<dev-server>/sim/` (or `/sim.html`, which redirects).

- Left: the room, with the glasses display on top (green, additive, like light on a lens).
- Right: the app's phone page in an iframe. This is the WebView that the Even app shows on the phone.
- Touch input: buttons, or keys W / S (swipe up / down), Space (tap), D (double tap), hold L (long press).
- Head: click the room for mouse look, arrows turn 5 degrees, N = nod, H = shake, C = centre.

How it works:

1. `vite-plugin.ts` adds `<script src="/sim/shim.js">` to every HTML page of the dev server.
2. The simulator loads the app in an iframe named `g2sim-app`. In that iframe only, `shim.js`
   defines `window.flutter_inappwebview`, the object that the Even app (and the official
   simulator) injects. Every SDK call goes to the simulator page by `postMessage`.
   In every other window the shim does nothing, so the official simulator and real glasses are not affected.
3. `glasses.ts` answers the SDK calls (`createStartUpPageContainer`, `rebuildPageContainer`,
   `textContainerUpgrade`, `updateImageRawData`, `get/setLocalStorage`, `imuControl`, ...), keeps
   the page, draws it, and sends events back in the format that `_listenEvenAppMessage` expects.

The event payloads copy the official simulator 0.9.5 (read from its console):

| Input | Event |
| --- | --- |
| Tap, text page | `sysEvent {eventSource: 1}` |
| Tap, list | `listEvent {containerID, containerName, currentSelectItemIndex}` |
| Swipe, text page | `textEvent {containerID, containerName, eventType: 1 or 2}` |
| Swipe, list | moves the selection; no event |
| Double tap | `sysEvent {eventType: 3, eventSource: 1}` |
| Long press / release | `sysEvent {eventType: 9}` / `{eventType: 10}` |
| Head pose (after `imuControl(true)`) | `sysEvent {eventType: 8, imuData: {x: pitch, y: yaw, z: roll}}` |

Zero values are left out, as on the wire.

URL parameters: `app=/` (app URL), `ppd=12` (display pixels per degree), `world=3d|photo|off`,
`glb=URL&glbScale=1&eye=x,y,z`, `imu=0` (no IMU events), `posebus=0` (do not share the pose).

Differences from the official simulator (`npx @evenrealities/evenhub-simulator`):

- The drawing is a canvas approximation, not the LVGL renderer. Font, list row height (40 px) and
  text line height (27 px) were measured from official simulator screenshots. Use the official
  simulator or real glasses to check a layout to the pixel.
- The browser simulator sends IMU events. The official simulator 0.9.5 rejects `imuControl`.
  The units (degrees, x = pitch, y = yaw) are an assumption, not checked on glasses.
- Not simulated: audio, the context menu, status events, image size limits.
- Packed Gray4 image data: the nibble order is an assumption.

Use in another project: copy this folder, add `g2Sim()` from `vite-plugin.ts` to `plugins` in
`vite.config.ts`, and install `three`.

## Mouse look

```ts
import { attachMouseLook } from './sim/mouselook';
attachMouseLook(viewElement, () => ({ p: pitch, y: yaw }), (p, y) => { pitch = p; yaw = y; },
  { sensitivity: 0.15, pitchLimit: 60, yawLimit: 180 });
```

Click = Pointer Lock. Mouse = turn (0.15 degree per pixel). Esc = release.
Without Pointer Lock (or on a touch screen), a drag does the same.
Used by the browser simulator and by the room view (`/view.html`).

## 3D world

`world3d.ts` builds a room from boxes and canvas textures: two desks, two screens, a laptop, a lamp,
a window with a city, a bookshelf, a plant, a clock, a door and a whiteboard.
It uses no downloaded models, textures or fonts. three.js is MIT.

The camera scale matches the glasses display: `setPxPerDeg(k)` sets the focal length so that
1 degree of head turn moves the world by k pixels at the view centre.
A panel that the app moves by `ppd` pixels per degree then stays on its spot in the room.

- In your page: `createWorld(canvas)`, then `setPose(pitch, yaw, roll)` and `setPxPerDeg(k)`.
- As an iframe: `/sim/world.html?ppd=12&dispw=576&pose=/dev/pose` polls the pose bus,
  or takes `postMessage({type: 'g2sim-pose', p, y, z})` from the parent.
- glTF/GLB instead of the room: `?glb=/models/room.glb&glbScale=1&eye=0,1.2,0`.
  Use models with a free licence (CC0), and note the source.

The official simulator can show the 3D room too: `public/dev-tools/glasses-room.js` adds it behind
the green layers of the simulator's glasses window (photo fallback when there is no WebGL).

## Head pose bus

`GET /dev/pose` returns `{x, y, z, t, src}` (pitch, yaw, roll in degrees). A view `POST`s a pose.
`POST {"act": "nod"}` asks the app to play a gesture.
The room view, the official simulator glasses window, the browser simulator and the app all use
the same pose, so you can drive the official simulator with the mouse from another window.
