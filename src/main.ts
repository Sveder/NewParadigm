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

const HELLOS: [string, string][] = [
  ['English', 'Hello, world!'],
  ['Hebrew', 'שלום עולם!'],
  ['Russian', 'Привет, мир!'],
  ['Spanish', '¡Hola, mundo!'],
  ['Japanese', 'こんにちは、世界！'],
  ['Chinese', '你好，世界！'],
  ['Korean', '안녕하세요, 세계!'],
  ['Arabic', 'مرحبا بالعالم!'],
];

const logEl = document.getElementById('log')!;
const log = (m: string) => { logEl.textContent += m + '\n'; console.log(m); };

async function main() {
  log('waiting for the Even app bridge...');
  const bridge = await waitForEvenAppBridge();
  log('bridge ready');

  const items = HELLOS.map(([lang, text]) => `${lang}: ${text}`);
  const page = {
    containerTotalNum: 3,
    textObject: [new TextContainerProperty({
      xPosition: 0, yPosition: 0, width: 420, height: 48,
      containerID: 1, containerName: 'title',
      content: 'G2 Hello - tap a line',
      isEventCapture: 0,
    })],
    listObject: [new ListContainerProperty({
      xPosition: 0, yPosition: 52, width: 420, height: 236,
      containerID: 2, containerName: 'langs',
      itemContainer: new ListItemContainerProperty({ itemCount: items.length, itemName: items }),
      isEventCapture: 1,
    })],
    imageObject: [new ImageContainerProperty({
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
  const img = await bridge.updateImageRawData(new ImageRawDataUpdate({
    containerID: 3, containerName: 'earth', imageData: Array.from(png),
  }));
  log('earth image: ' + img);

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
    if (sys) {
      log('sys event: ' + sys.eventType);
      if (sys.eventType === OsEventTypeList.DOUBLE_CLICK_EVENT) {
        await bridge.shutDownPageContainer(0);
      }
    }
  });
}

main().catch((e) => log('error: ' + e));
