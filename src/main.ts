import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  RebuildPageContainer,
  ListContainerProperty,
  ListItemContainerProperty,
  OsEventTypeList,
  TextContainerProperty,
  TextContainerUpgrade,
  StartUpPageCreateResult,
  waitForEvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import { ImuReportPace } from '@evenrealities/even_hub_sdk';
import { makeGestureDetector, startFakeImu, type ImuSample } from './fakeImu';
import { startSimWorld, tileContainers } from './simWorld';

// Old experiment: room photo as green tiles in the glasses display. Off unless ?world=1.
// The colour room view is view.html now.
const WORLD = new URLSearchParams(location.search).get('world') === '1';

const HELLOS: [string, string][] = [
  ['English', 'Hello, Michael!'],
  ['Russian', 'Привет, Михаил!'],
  ['Spanish', '¡Hola, Michael!'],
  ['Japanese', 'こんにちは、マイケル！'],
  ['Chinese', '你好，迈克尔！'],
  ['Korean', '안녕하세요, 마이클!'],
];

const logEl = document.getElementById('log')!;
const log = (m: string) => { logEl.textContent += m + '\n'; console.log(m); };

async function main() {
  log('waiting for the Even app bridge...');
  const bridge = await waitForEvenAppBridge();
  log('bridge ready');

  const items = HELLOS.map(([lang, text]) => `${lang}: ${text}`);
  const page = {
    containerTotalNum: WORLD ? 7 : 4,
    textObject: [new TextContainerProperty({
      xPosition: 0, yPosition: 0, width: 420, height: 48,
      containerID: 1, containerName: 'title',
      content: 'G2 Hello - tap a line',
      isEventCapture: 0,
    }), new TextContainerProperty({
      xPosition: 420, yPosition: 224, width: 156, height: 64,
      containerID: 4, containerName: 'head',
      content: 'head: -',
      isEventCapture: 0,
    })],
    listObject: [new ListContainerProperty({
      xPosition: 0, yPosition: 52, width: 420, height: 236,
      containerID: 2, containerName: 'langs',
      itemContainer: new ListItemContainerProperty({ itemCount: items.length, itemName: items }),
      isEventCapture: 1,
    })],
    imageObject: WORLD ? tileContainers() : [new ImageContainerProperty({
      xPosition: 432, yPosition: 72, width: 144, height: 144,
      containerID: 3, containerName: 'earth',
    })],
  };
  const result = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page));
  log('startup page: ' + result);
  if (result !== StartUpPageCreateResult.success) {
    // A page already exists (for example after a reload): rebuild it instead.
    const ok = await bridge.rebuildPageContainer(new RebuildPageContainer(page));
    log('rebuild page: ' + ok);
  }

  // The Earth picture: a 144x144 greyscale PNG; the host converts it to 4-bit grey.
  const png = new Uint8Array(await (await fetch('/earth.png')).arrayBuffer());
  let moveWorld = (_p: number, _y: number) => {};
  if (WORLD) {
    // The Earth is drawn into the world tiles, at the same place as before.
    moveWorld = await startSimWorld(bridge, '/world-desk.jpg', { png, x: 432, y: 72 });
    moveWorld(0, 0);
    log('world view: on (simulator only)');
  } else {
    const img = await bridge.updateImageRawData(new ImageRawDataUpdate({
      containerID: 3, containerName: 'earth', imageData: Array.from(png),
    }));
    log('earth image: ' + img);
  }

  // Head movement: real IMU on glasses, fake sensor in the simulator.
  let lastGesture = '';
  let latest: ImuSample = { x: 0, y: 0, z: 0 };
  const detect = makeGestureDetector((g) => {
    lastGesture = g === 'nod' ? 'NOD = yes' : 'SHAKE = no';
    log('gesture: ' + g);
    setTimeout(() => { lastGesture = ''; }, 2000);
  });
  const onImu = (s: ImuSample) => { latest = s; detect(s); moveWorld(s.x, s.y); };
  let shown = '';
  setInterval(async () => {
    const t = lastGesture || `p${Math.round(latest.x)} y${Math.round(latest.y)} r${Math.round(latest.z)}`;
    if (t === shown) return;
    shown = t;
    await bridge.textContainerUpgrade(new TextContainerUpgrade({
      containerID: 4, containerName: 'head', content: t,
    }));
  }, 250);
  // Fake head pose: from the viewer page (view.html) when it is open, else from the local panel.
  let remoteUntil = 0;
  // The local panel also publishes its pose, so the room photo in the glasses panel can follow it.
  let lastPost = 0, lastKey = '';
  startFakeImu(document.getElementById('fakeimu')!, (s) => {
    if (Date.now() <= remoteUntil) return;
    onImu(s);
    // Post only when the pose changes, so an idle simulator does not overwrite another one.
    const key = `${Math.round(s.x)},${Math.round(s.y)},${Math.round(s.z)}`;
    if (key !== lastKey && Date.now() - lastPost > 90) {
      lastPost = Date.now(); lastKey = key;
      fetch('/dev/pose?src=app', { method: 'POST', body: JSON.stringify(s) }).catch(() => {});
    }
  });
  setInterval(async () => {
    try {
      const p = await (await fetch('/dev/pose', { cache: 'no-store' })).json();
      if (Date.now() - p.t < 1500 && p.src === 'view') { remoteUntil = Date.now() + 1500; onImu({ x: p.x, y: p.y, z: p.z }); }
    } catch { /* no dev server */ }
  }, 100);
  bridge.imuControl(true, ImuReportPace.P100).then(
    (r) => log('real IMU on: ' + r), (e) => log('real IMU not available: ' + e));

  bridge.onEvenHubEvent(async (event) => {
    if (event.listEvent) {
      const idx = event.listEvent.currentSelectItemIndex ?? 0;
      const name = event.listEvent.currentSelectItemName ?? items[idx] ?? '';
      log('list event: ' + JSON.stringify(event.listEvent));
      await bridge.textContainerUpgrade(new TextContainerUpgrade({
        containerID: 1, containerName: 'title', content: name,
      }));
    }
    const sys = event.sysEvent;
    if (sys?.eventType === OsEventTypeList.IMU_DATA_REPORT && sys.imuData) {
      onImu({ x: sys.imuData.x ?? 0, y: sys.imuData.y ?? 0, z: sys.imuData.z ?? 0 });
      return;
    }
    if (sys) {
      log('sys event: ' + sys.eventType);
      if (sys.eventType === OsEventTypeList.DOUBLE_CLICK_EVENT) {
        await bridge.shutDownPageContainer(0);
      }
    }
  });
}

main().catch((e) => log('error: ' + e));
