# NewParadigm

An app for Even Realities G2 glasses. You pin chats to places around your desk.
Look at a place to read its chat. Nod to reply.

- `src/main.ts` app logic. `src/slide.ts` moves the chat panels with the head, so they look fixed in the room.
- `src/chats.ts` chat data (mock now; a Telegram source can replace it).
- `src/fakeImu.ts` fake head sensor and nod/shake detector for simulators.

## Run

```
npm install
npm run dev          # Vite on port 5174
```

Three ways to see the app:

1. **Browser simulator, no install:** open `http://<host>:5174/sim/`. See [sim/README.md](sim/README.md).
2. **Official simulator:** `npx @evenrealities/evenhub-simulator http://<host>:5174/`.
   On Windows, `node public/dev-tools/sim-win.mjs` also adds the 3D room behind the glasses display.
   On a Linux server, `tools/sim.sh` runs it under Xvfb with the automation API on port 9898.
3. **Room view:** `http://<host>:5174/view.html` shows the official simulator's display (through the
   automation API) over the 3D room or the room photo, with mouse look.

## Simulator improvements

All in [sim/](sim/README.md), written to be reusable in other G2 projects:

- Sliding panels (app side, `src/slide.ts`): `?ppd=N` sets display pixels per degree (default 12),
  `?clip=soft` cuts the text instead of sending positions off the display.
- Mouse look: `sim/mouselook.ts`.
- 3D world: `sim/world3d.ts`, `sim/world.html`.
- Browser simulator: `sim/index.html`, `sim/glasses.ts`, `sim/shim.js`, `sim/vite-plugin.ts`.
