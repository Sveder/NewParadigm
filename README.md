# NewParadigms

An app for Even Realities G2 glasses. You pin panels to places around you. The panels stay in place
when you turn your head. Look at a place to read its panel.
Example panels: your Telegram chats, stock quotes and your calendar. Nod to answer, with a reply from
Claude or from your voice.

- `src/main.ts` app logic. `src/slide.ts` moves the chat panels with the head, so they look fixed in the room.
- `src/stable.ts` gives the pose the panels are drawn from: a nod or shake freezes it (the detector still reads the raw sensor), a focused chat ignores head motion under 7 degrees and lets go past 15 degrees, and a low-pass (120 ms) removes jitter. Values are tuned in the simulator, not on real glasses.
- `src/chats.ts` chat data: your real Telegram chats after login, or sample chats for a demo.
- `src/fakeImu.ts` fake head sensor and nod/shake detector for simulators.

## What existed before Nov 23

Nothing existed.
All app code in this repo was written during the hackathon. The first commit is 2026-11-24.
Existing parts that the app uses: the Even Hub SDK, the EvenHub CLI and the official EvenHub simulator,
GramJS (`telegram`) for the Telegram login, `qrcode-generator`, three.js for the 3D room, and Vite.

## Run

```
npm install
npm run dev          # Vite on port 5174 (on the home server it runs as systemd --user newparadigm-dev)
```

Three ways to see the app:

1. **Official simulator with the 3D room and click look** (recommended). See the next section.
2. **Browser simulator, no install:** open `http://<host>:5174/sim/`. See [sim/README.md](sim/README.md).
3. **Room view:** `http://<host>:5174/view.html` shows the official simulator's display (through the
   automation API) over the 3D room or the room photo, with mouse look.

## Smoke test

`tools/smoke.sh [outdir]` drives the browser simulator (`/sim/`) in Demo mode with headless Chrome
and checks the glasses page after each step: setup and pinning, sliding panels, stocks and
calendar panels, unread arrow and shiver, priority alert, Claude suggestions (one small real call),
send safety (a nod or a fast tap never sends; shake cancels), voice reply (test clip to
faster-whisper), saved layouts, re-centre, the login QR preview, forward by look. It saves a full
screenshot and the glasses display for each step, and exits 1 on any failure. Needs the dev server
and puppeteer (`PUPPETEER_DIR`). `SKIP_AI=1` and `SKIP_VOICE=1` skip the two server calls.
Unit tests: `node tools/test-cat.ts`, `node tools/test-stable.ts`. Manifest: `npm run check:manifest`.

## Static demo build (no dev server)

A copy of the browser simulator that any static web server can serve, for judges to try.
Mock chats, no Telegram login (the build has no api_id), and no keys in the bundle.

```
npm run demo:suggestions   # optional: record Claude replies for the demo chats (dev server must run; ~16 small calls)
npm run build:demo         # -> demo-dist/
cd demo-dist && python3 -m http.server 5180
```

Open `http://<host>:5180/sim/`. The folder also works under a sub-path (`/anything/sim/`).

What differs from the dev server:
- Reply suggestions come from `public/demo-suggestions.json` (Claude answers recorded at build time,
  keyed by chat and last message); a chat state that is not in the file gets the canned replies.
- Voice reply: no speech server, so any recording gives the words of the test clip.
- No `/dev/pose` bus, no live stock prices, no calendar ICS URL.

Test it: `BASE=http://<host>:5180 tools/smoke.sh` runs the full smoke test against the static build.
Local only. Do not put it on a public host.

## Official simulator: 3D room and click look

`public/dev-tools/glasses-room.js` runs inside the glasses panel of the official simulator
(`@evenrealities/evenhub-simulator` 0.9.5). It puts the three.js room (`/sim/world.html`) behind the
green display and adds click look. Nothing in `node_modules` is changed: a launcher starts the
simulator with a webview debug port and runs the script through that port. The launcher runs the
script again when the glasses panel reloads.

### Windows

Needs Node.js 22 or newer. The dev server (`npm run dev`) runs on this machine or on another one.
You do not need the repo. In PowerShell or cmd (replace `localhost` with the dev server host):

```
curl.exe -o sim-win.mjs http://localhost:5174/dev-tools/sim-win.mjs
node sim-win.mjs
```

With the repo checked out, `npm run sim:win` does the same. Another dev server:
`node sim-win.mjs http://<host>:5174`. Another debug port: `set G2_DEBUG_PORT=9444` first.
The script starts `npx @evenrealities/evenhub-simulator@0.9.5 http://localhost:5174/` with
`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`. When the room is in, the
console shows `[room] 3D room + click look on`. If it says `no debug port`, the simulator still
works, without the room.

### Linux

```
npm run sim          # = tools/sim.sh: Xvfb when there is no DISPLAY, automation API on 9898
```

On the home server it runs as `systemd --user newparadigm-sim`. The WebKitGTK inspector
(`WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9333`) is the debug port; `tools/siminject.mjs` uses it.

Walk-through test of the official simulator (Demo mode, no Telegram): `npm run sim:walk [outdir]`
(= `tools/official-walk.mjs`). It resets the anchors, pins Family and Work with the fake head
sensor, glances at both, replies (nod, pick, a nod does not send, a tap sends), cancels with a
shake and opens the QR login preview. Input goes through the automation API (9898), the head pose
through `/dev/pose`, and the checks read `window.__npGlasses` (a copy of the last glasses page)
through the inspector. Screenshots: the 576x288 glasses framebuffer, flattened on black.

### Use

- Click the glasses display: mouse look on (Pointer Lock). Move the mouse: the head turns, and the
  chat panels slide. Esc: release. If the webview refuses Pointer Lock, drag with the left button.
- Keys in the glasses panel: Left / Right = turn 5 degrees, N = nod, M = shake, C = centre.
  The simulator's own keys still work: W / Up = swipe up, S / Down = swipe down,
  Space / Enter = tap, Space twice = double tap, H = long press.
- The pose goes to the dev server bus `/dev/pose`. The app reads it, so the app's head sensor,
  the room and the panels move together.
- No WebGL in the webview: the room photo (`/world-desk.jpg`) is the fallback.
  `window.__ROOM_MODE = 'photo'` before the script forces it.

### App flow in the simulator

1. Long press (H), or "Setup mode" on the phone page: the viewfinder.
2. Look at a place, tap (Space): pick a chat (Down, Space). "Place another" or "Done".
3. Glance: the pinned chats are panels fixed in the room. Turn the head: they slide.
4. Look at a chat, nod (N): reply list. Tap a reply: the confirm screen. Tap again: sent. A nod never sends. Double tap or shake (M): cancel.
5. Double tap: re-centre (straight ahead = yaw 0).
6. Forward by look: look at a chat, hold the long press. Turn to another chat (thick frame), release:
   the forward confirm screen. Tap = forward. Shake or double tap = cancel. In `/sim/`: hold L.
   A host that sends no release event: a tap while carrying also drops the message.

Known limits of the official simulator 0.9.5: it has no IMU (`imuControl` is rejected), so the
head pose always comes from the bus. `createStartUpPageContainer` works once per app session; after
a page reload the app skips it and uses `rebuildPageContainer` (before, this showed
"startup page: 1"). Only one view should move the bus at a time: an open `/sim/` tab posts its pose
when you move its head.

## Layouts

A layout is a saved set of panels and their places, for example "Desk" or "Train".

- Save: on the phone page, type a name under "Layouts" and press "Save current". The app also saves
  the phone position with the layout (Even app location API first, then `navigator.geolocation`).
- Load by hand: swipe in the chat view on the glasses, then tap the layout name. Or press "Load" on the phone page.
- Auto-load by location: when the phone is within 150 m of the place of a saved layout, the nearest
  layout loads and the glasses show "Layout: <name>". It loads again only after you go more than
  200 m away and come back. It waits while you are in setup or in a reply.
- The setting "Auto-load layout by location" is at the top of the Layouts section on the phone page.
  It is on by default. Clear it to load layouts only by hand.
- Simulators have no GPS. The phone page has a "Fake location (dev)" panel with the presets Desk
  (Azrieli Center, Tel Aviv) and Train (Tel Aviv Savidor Center station), free lat/lon, and
  "Real position". Scripts can set it on the dev server bus: `POST /dev/loc` with `{"lat": 32.0838, "lon": 34.7976}`,
  or `{"off": 1}` to go back to the real position. `GET /dev/loc` returns the last value.
- Tests: `tools/smoke.cjs` and `tools/official-walk.mjs` save Train and Desk at their places,
  move to Train (Train loads), then clear the setting and move to Desk (nothing loads).

## Simulator improvements

All in [sim/](sim/README.md), written to be reusable in other G2 projects:

- Sliding panels (app side, `src/slide.ts`): `?ppd=N` sets display pixels per degree (default 12),
  `?clip=soft` cuts the text instead of sending positions off the display.
- Mouse look: `sim/mouselook.ts`.
- 3D world: `sim/world3d.ts`, `sim/world.html`.
- Browser simulator: `sim/index.html`, `sim/glasses.ts`, `sim/shim.js`, `sim/vite-plugin.ts`.

## Telegram login (v4)

The app is a Telegram user client (GramJS, MTProto over WebSocket) inside the app page. No server
and no bot sit in the middle. `src/telegram.ts` holds the login and `TelegramChatSource`.

- **QR on the glasses** (default): the app calls `auth.exportLoginToken` and shows
  `tg://login?token=...` as a QR code on the glasses: light modules on the dark display, 288 px tall
  (two 288x144 image tiles), 7 px a module. On the phone: Telegram > Settings > Devices >
  Link Desktop Device, then point the phone at the inside of the lens. The token is refreshed 5 s
  before it expires. A DC switch (`LoginTokenMigrateTo` + `auth.importLoginToken`) and the 2FA
  password (typed on the phone page) are handled. After 4 minutes the app stops asking for new
  tokens; tap = new code.
- **Phone page**: the same QR (dark on light) for a second device, or phone number + code.
- **Demo mode**: double tap on the login screen, or the "Demo mode" button. Fixed chats, no network.
- **Login QR preview**: the phone page button "Preview login QR (demo)" shows the login screen on the
  glasses with a sample code (`tg://login?token=DEMO-PREVIEW-...`), with no call to Telegram. It works
  in a build with no api_id. Double tap = back.
- The session string is stored only with `bridge.setLocalStorage` (plus `localStorage` on the dev
  server). It is never logged. GramJS logging is off.
- api_id / api_hash: `.telegram.env` (`TG_API_ID`, `TG_API_HASH`) or `.env.local`
  (`VITE_TG_API_ID`, `VITE_TG_API_HASH`). Both are gitignored. A client-side MTProto app ships these
  two values in its bundle; they identify the app, not the user.
- `app.json` whitelists the Telegram WebSocket hosts (`wss://{pluto,venus,aurora,vesta,flora}[-1].web.telegram.org`).

## Reply suggestions (v4)

`src/suggest.ts`: `SuggestionSource` interface. `DevServerSuggestions` posts the last 8 messages to
`/dev/api/suggest` on the Vite dev server (`dev/api-plugin.ts`). The server calls Claude
(`claude-haiku-5-5`, or `NP_SUGGEST_MODEL`) with `ANTHROPIC_API_KEY` from `.env.local` or the
process environment. The key never goes into the app bundle. With no key, no dev server, or an error,
the app shows the canned replies. Suggestions are fetched when a chat gets the focus, so they are
ready when you nod. The reply list: 3 suggestions + "Voice" + "Cancel".
This route works on the dev server only. A store build needs a hosted endpoint (not set up: no public deploy).

## Voice reply (v4)

Reply list > "Voice": the app opens the G2 microphone (`bridge.audioControl(true, AudioInputSource.Glasses)`;
PCM arrives as `audioEvent.audioPcm`, 16 kHz, s16le, mono). Tap = stop, double tap = cancel, 20 s max.
`src/voice.ts`: `Recorder` and the `SttSource` interface. `DevServerStt` posts the PCM to
`/dev/api/stt`: faster-whisper (`base`, int8, CPU) runs on the home server in a persistent worker
(`dev/stt_worker.py`). Audio goes to no third party. Measured: 3.2 s of speech -> 1.7 s.
`NP_STT_MODEL` (tiny / base / small), `NP_STT_PYTHON` (a Python with faster-whisper).

Browser simulator: "Mic" = test sentence (`public/sim-voice-test.wav`, streamed in 100 ms chunks as
audio events) or the computer microphone (getUserMedia, resampled to 16 kHz).

Findings (for a store build with no dev server):
- Web Speech API: Android WebView does not have it (Chromium hides it). iOS WKWebView has the object,
  but it fails unless the host app declares the speech permission. Do not rely on it.
- `getUserMedia` for the phone mic failed in the Even app (everything-evenhub issue #11). Use the SDK mic.
- On-device Whisper in the WebView: whisper.cpp WASM tiny is about 31 MB and needs SharedArrayBuffer
  (cross-origin isolation); transformers.js whisper-tiny is about 40-75 MB. Expect about real time or
  slower on a phone. Possible for short push-to-talk clips; not tested on a phone.
- Other G2 apps send the PCM to a cloud STT (Soniox, Deepgram, Whisper on a VPS).

## Other panels (v4)

`src/panels.ts`: `PanelSource` (title + short lines). In setup, the pick list shows "Stocks (panel)"
and "Calendar (panel)" after the chats. A nod on a panel does nothing (it is not a chat).
- **Stocks**: Yahoo's chart endpoint (free, no key). It sends no CORS header, so the dev server
  fetches it: `/dev/api/quotes?s=AAPL,MSFT`. Stooq's CSV route returns 404 now. Demo mode shows fake
  prices unless "live prices in demo mode" is on. Refresh: once a minute.
- **Calendar**: the user pastes an ICS URL (for Google: the "secret address in iCal format").
  `/dev/api/ics` fetches the file (https only, no local hosts, must start with BEGIN:VCALENDAR);
  the app parses it on the phone and shows the next 3 events. Repeating events (RRULE) are not
  expanded. TZID times are read as local time. No URL = a demo calendar.

## Priority filter (v4)

A message from a chat with **no anchor** shows a one-line alert at the top for 8 s (the arrow
shivers too). While the alert shows, a nod opens the reply list for that chat. Rules (phone page):
- it mentions me: Telegram's `message.mentioned` flag (an @mention or a reply to me), or my
  @username or first name in the text;
- the sender is on my Telegram **close friends** list (`User.close_friend`);
- the sender is on my priority list (names, comma separated).

What Telegram offers (checked in the MTProto docs): no VIP or priority-contacts list exists in the
API. Usable signals: `message.mentioned`, `dialog.unread_mentions_count` (+ `messages.getUnreadMentions`),
`user.close_friend` (the stories close-friends list), `contact` / `mutual_contact`, pinned dialogs,
chat folders (`messages.getDialogFilters`: a user-made "VIP" folder is a possible next step), and
per-chat notification settings.
