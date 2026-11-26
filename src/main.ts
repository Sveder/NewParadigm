// NewParadigm: world-anchored chat panels for Even Realities G2.
// Pin chats to head directions around the desk; glance there to read them; nod to reply.
import {
  CreateStartUpPageContainer,
  ListContainerProperty,
  ListItemContainerProperty,
  OsEventTypeList,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  ImuReportPace,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import { makeGestureDetector, startFakeImu, type ImuSample } from './fakeImu';
import { MockChatSource, type Chat, type ChatSource } from './chats';
import { place, edgeHint, PANEL_W, PANEL_H } from './slide';
import { angDist, loadAnchors, saveAnchors, MAX_ANCHORS, ZONE_DEG, ZONE_EXIT_DEG, type Anchor } from './anchors';

const logEl = document.getElementById('log')!;
const log = (m: string) => {
  logEl.textContent = (m + '\n' + logEl.textContent).slice(0, 4000);
  console.log(m);
};

const CANNED = ['On my way.', 'Yes, OK.', 'Later, I am busy.'];
const VOICE_STUB = 'Speak (voice: not yet)';

// ---------- glasses display: one queue, so a rebuild and an update never overlap ----------
type Page = { containerTotalNum: number; textObject?: TextContainerProperty[]; listObject?: ListContainerProperty[] };

class Display {
  private q: Promise<unknown> = Promise.resolve();
  private pending = 0;
  /** True while a page change or text update still waits in the queue. */
  get busy() { return this.pending > 0; }
  private first = true;
  private gen = 0;
  private shown = new Map<string, string>();
  page = '';
  constructor(private bridge: EvenAppBridge) {}
  private run<T>(f: () => Promise<T>) {
    this.pending++;
    const p = this.q.then(f, f).finally(() => this.pending--);
    this.q = p.catch(() => {});
    return p;
  }

  show(name: string, page: Page) {
    this.gen++;
    this.page = name;
    this.shown.clear();
    for (const t of page.textObject ?? []) this.shown.set(t.containerName!, t.content ?? '');
    return this.run(async () => {
      // The host accepts createStartUpPageContainer once per app session. A page reload (Vite
      // reload, F5) keeps the session, and a second call returns 1 (invalid). sessionStorage
      // survives a reload but not an app restart, so it tells the two cases apart.
      if (this.first) {
        this.first = false;
        let started = false;
        try { started = sessionStorage.getItem('np-startup') === '1'; } catch { /* no storage */ }
        if (!started) {
          const r = await this.bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page));
          if (r === StartUpPageCreateResult.success) { try { sessionStorage.setItem('np-startup', '1'); } catch { /* */ } return; }
          log('startup page: ' + r + ' (' + StartUpPageCreateResult[r] + '), rebuild instead');
        }
      }
      const ok = await this.bridge.rebuildPageContainer(new RebuildPageContainer(page));
      if (ok) return;
      // A new host session with an old sessionStorage flag: no startup page yet. Make one.
      const r = await this.bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page));
      if (r !== StartUpPageCreateResult.success) log('rebuild failed: ' + name + ', startup page: ' + r);
    });
  }

  /** Change one text container of the current page. Skips the call when nothing changed. */
  text(id: number, name: string, content: string) {
    if (this.shown.get(name) === content) return;
    this.shown.set(name, content);
    const gen = this.gen;
    return this.run(async () => {
      if (gen !== this.gen) return;   // the page changed meanwhile
      await this.bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: id, containerName: name, content }));
    });
  }
}

const txt = (id: number, name: string, x: number, y: number, w: number, h: number, content: string, extra: Partial<TextContainerProperty> = {}) =>
  new TextContainerProperty({ containerID: id, containerName: name, xPosition: x, yPosition: y, width: w, height: h, content, isEventCapture: 0, ...extra });
const list = (id: number, name: string, x: number, y: number, w: number, h: number, items: string[]) =>
  new ListContainerProperty({
    containerID: id, containerName: name, xPosition: x, yPosition: y, width: w, height: h, isEventCapture: 1,
    itemContainer: new ListItemContainerProperty({ itemCount: items.length, itemName: items }),
  });

// The viewfinder placeholder: squiggle "chat bubbles", 3 frames.
const SQUIGGLE = [
  '~~~~~ ~~~ ~~~~\n        ~~~ ~~~~~\n~~~~ ~~~~~\n      ~~~~~ ~~~',
  '~~~ ~~~~~ ~~\n      ~~~~~ ~~~~\n~~~~~~ ~~~\n        ~~~ ~~~~~',
  '~~~~~~ ~~ ~~~\n          ~~ ~~~~\n~~~ ~~~~~~\n     ~~~~~~ ~~',
];

const SLIDE_MS = 200;   // slide frame period: 5 fps is enough for now

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

async function main() {
  log('waiting for the Even app bridge...');
  const bridge = await waitForEvenAppBridge();
  log('bridge ready');
  const disp = new Display(bridge);
  const chats: ChatSource = new MockChatSource({ liveEveryMs: 40000 });
  const chatList: Chat[] = await chats.listChats();
  let anchors: Anchor[] = await loadAnchors(bridge);
  log('anchors loaded: ' + anchors.length);

  // ---------- head pose ----------
  let raw: ImuSample = { x: 0, y: 0, z: 0 };
  const hist: ImuSample[] = [];
  let yawOffset = 0;
  // Smoothed pose (mean of the last 1 s): a nod does not move the gaze out of a chat zone.
  const gaze = () => {
    const n = hist.length || 1;
    const p = hist.reduce((a, s) => a + s.x, 0) / n, y = hist.reduce((a, s) => a + s.y, 0) / n;
    return { p, y: y - yawOffset };
  };
  const now = () => ({ p: raw.x, y: raw.y - yawOffset });

  // ---------- state ----------
  type Mode = 'viewfinder' | 'pick' | 'after' | 'glance' | 'reply' | 'confirm';
  let mode: Mode = 'glance';
  let pending: { pitch: number; yaw: number } | null = null;
  let focus: Anchor | null = null;
  let replyTo: Anchor | null = null;
  let draft = '';
  let toast = '', toastUntil = 0;
  let frame = 0;

  const pinnedLine = () => anchors.length ? 'Placed: ' + anchors.map((a) => a.name).join(', ') : 'Nothing placed yet';

  const toViewfinder = () => {
    mode = 'viewfinder';
    const g = now();
    return disp.show('viewfinder', {
      containerTotalNum: 3,
      textObject: [
        txt(1, 'vftop', 0, 0, 576, 40, `Look at a spot. Tap = put a chat here (${anchors.length + 1}/${MAX_ANCHORS})`),
        txt(2, 'vf', 148, 42, 280, 150, SQUIGGLE[0], { borderWidth: 2, borderColor: 13, borderRadius: 10, paddingLength: 10, isEventCapture: 1 }),
        txt(3, 'vfbot', 0, 196, 576, 92, `p${Math.round(g.p)} y${Math.round(g.y)}\n${pinnedLine()}` + (anchors.length ? '\nDouble tap = done' : '')),
      ],
    });
  };

  const toPick = () => {
    mode = 'pick';
    const used = new Set(anchors.map((a) => a.chatId));
    const items = chatList.map((c) => (used.has(c.id) ? c.name + ' (move here)' : c.name)).concat('Cancel');
    return disp.show('pick', {
      containerTotalNum: 2,
      textObject: [txt(1, 'title', 0, 0, 576, 40, `Chat for p${Math.round(pending!.pitch)} y${Math.round(pending!.yaw)}? Swipe, tap`)],
      listObject: [list(2, 'chats', 0, 44, 576, 244, items)],
    });
  };

  const toAfter = (placed: string) => {
    mode = 'after';
    const items = anchors.length < MAX_ANCHORS ? ['Place another', 'Done'] : ['Done'];
    return disp.show('after', {
      containerTotalNum: 2,
      textObject: [txt(1, 'title', 0, 0, 576, 80, `${placed} is pinned here.\n${pinnedLine()}`)],
      listObject: [list(2, 'next', 0, 88, 576, 200, items)],
    });
  };

  // Glance: every pinned chat is a framed panel that slides on the display with the head,
  // so it looks fixed in the room. A text container cannot move, so the page is rebuilt
  // when a panel moves (about 5 times a second, only while the head moves).
  // Containers: 1-4 = chat panels, 5-8 = edge hints (5 also takes the touch events).
  let glanceKey = '';
  const toGlance = () => {
    mode = 'glance';
    focus = null;
    glanceKey = '';
    return refreshGlance();
  };
  const toReply = (a: Anchor) => {
    mode = 'reply';
    replyTo = a;
    return disp.show('reply', {
      containerTotalNum: 2,
      textObject: [txt(1, 'title', 0, 0, 576, 40, `Reply to ${a.name}: speak or type`)],
      listObject: [list(2, 'canned', 0, 44, 576, 244, CANNED.concat(VOICE_STUB, 'Cancel'))],
    });
  };

  const toConfirm = (text: string) => {
    mode = 'confirm';
    draft = text;
    return disp.show('confirm', {
      containerTotalNum: 1,
      textObject: [txt(1, 'confirm', 48, 40, 480, 208,
        `Send to ${replyTo!.name}:\n\n"${text}"\n\nNod = send    Shake = cancel`,
        { borderWidth: 2, borderColor: 13, borderRadius: 10, paddingLength: 12, isEventCapture: 1 })],
    });
  };

  // ---------- glance content ----------
  const panelText = new Map<string, string>();   // chatId -> panel text (cached; the slide loop is sync)
  async function loadPanel(a: Anchor) {
    const msgs = await chats.lastMessages(a.chatId, 3);
    const lines = msgs.map((m) => cut(`${m.mine ? 'You' : m.from}: ${m.text}`, 30));
    panelText.set(a.chatId, `${a.name}\n` + lines.join('\n'));
  }
  const loadPanels = () => Promise.all(anchors.map(loadPanel));
  // Head pose for the slide: mean of the last 3 samples (0.3 s), so panels follow the head
  // closely. The chat focus uses the slower 1 s mean (gaze), so a nod does not drop it.
  const view = () => {
    const h = hist.slice(-3), n = h.length || 1;
    return { p: h.reduce((a, s) => a + s.x, 0) / n, y: h.reduce((a, s) => a + s.y, 0) / n - yawOffset };
  };

  function refreshGlance() {
    if (mode !== 'glance') return;
    const g = gaze();
    // Keep the current chat until the gaze is clearly away (hysteresis).
    if (focus && angDist(g.p, g.y, focus.pitch, focus.yaw) > ZONE_EXIT_DEG) focus = null;
    if (!focus) {
      let best: Anchor | null = null, bd = ZONE_DEG;
      for (const a of anchors) { const d = angDist(g.p, g.y, a.pitch, a.yaw); if (d < bd) { bd = d; best = a; } }
      focus = best;
    }
    const v = view();
    const panels: TextContainerProperty[] = [];
    const hints: Record<string, string> = { hl: '', hr: '', ht: '', hb: '' };
    if (Date.now() < toastUntil) {
      // A toast is fixed to the display centre, not to the room.
      panels.push(txt(1, 'p1', 123, 56, PANEL_W, PANEL_H, toast, { borderWidth: 2, borderColor: 15, borderRadius: 12, paddingLength: 12 }));
    } else if (!anchors.length) {
      panels.push(txt(1, 'p1', 123, 56, PANEL_W, PANEL_H, 'No chats placed.\nLong press = setup.'));
    } else {
      let near: { a: Anchor; d: number; cx: number; cy: number } | null = null;
      // The focused chat first, then the others by distance. A panel that overlaps a panel
      // already placed is skipped: text containers have no background, so overlap is unreadable.
      const order = anchors.slice().sort((a, b) =>
        (focus?.chatId === b.chatId ? 1 : 0) - (focus?.chatId === a.chatId ? 1 : 0) ||
        angDist(v.p, v.y, a.pitch, a.yaw) - angDist(v.p, v.y, b.pitch, b.yaw));
      const hit = (r: { x: number; y: number; w: number; h: number }) => panels.some((o) =>
        r.x < o.xPosition! + o.width! && o.xPosition! < r.x + r.w && r.y < o.yPosition! + o.height! && o.yPosition! < r.y + r.h);
      for (const a of order) {
        const isFocus = focus?.chatId === a.chatId;
        const body = (panelText.get(a.chatId) ?? a.name) + (isFocus ? '\nNod = reply' : '');
        const pl = place(a.pitch, a.yaw, v, body);
        if (pl.onScreen && hit(pl)) continue;
        if (pl.onScreen && panels.length < 4) {
          const id = panels.length + 1;
          panels.push(txt(id, 'p' + id, pl.x, pl.y, pl.w, pl.h, pl.content, isFocus
            ? { borderWidth: 2, borderColor: 15, borderRadius: 12, paddingLength: 12 }
            : { borderWidth: 1, borderColor: 7, borderRadius: 12, paddingLength: 12 }));
        } else {
          const d = angDist(v.p, v.y, a.pitch, a.yaw);
          if (!near || d < near.d) near = { a, d, cx: pl.cx, cy: pl.cy };
        }
      }
      // Edge arrow toward the nearest chat, when no chat is in view.
      if (!panels.length && near) {
        const h = edgeHint(near.cx, near.cy, near.a.name);
        hints[h.side] = h.side === 'hl' || h.side === 'hr' ? h.text.replace(near.a.name, cut(near.a.name, 9)) : h.text;
      }
    }
    const page = [
      ...panels,
      txt(5, 'hl', 0, 100, 88, 90, hints.hl, { isEventCapture: 1 }),
      txt(6, 'hr', 488, 100, 88, 90, hints.hr),
      txt(7, 'ht', 88, 0, 400, 34, hints.ht),
      txt(8, 'hb', 88, 254, 400, 34, hints.hb),
    ];
    // Rebuild only when something changed, and never queue a second rebuild behind a slow one.
    const key = JSON.stringify(page);
    if (key === glanceKey || disp.busy) return;
    glanceKey = key;
    disp.show('glance', { containerTotalNum: page.length, textObject: page });
  }

  setInterval(() => {
    if (mode === 'glance') refreshGlance();
  }, SLIDE_MS);
  setInterval(() => {
    if (mode === 'viewfinder') {
      frame = (frame + 1) % SQUIGGLE.length;
      const g = now();
      disp.text(2, 'vf', SQUIGGLE[frame]);
      disp.text(3, 'vfbot', `p${Math.round(g.p)} y${Math.round(g.y)}\n${pinnedLine()}` + (anchors.length ? '\nDouble tap = done' : ''));
    }
  }, 450);
  loadPanels();
  chats.onMessage(async (id) => { const a = anchors.find((x) => x.chatId === id); if (a) await loadPanel(a); renderStatus(); });

  // ---------- actions ----------
  const placeHere = () => {
    const g = now();
    pending = { pitch: Math.round(g.p), yaw: Math.round(g.y) };
    log(`pin at p${pending.pitch} y${pending.yaw}`);
    toPick();
  };
  const assign = async (c: Chat) => {
    anchors = anchors.filter((a) => a.chatId !== c.id);
    if (anchors.length >= MAX_ANCHORS) anchors.shift();
    anchors.push({ chatId: c.id, name: c.name, pitch: pending!.pitch, yaw: pending!.yaw });
    await saveAnchors(bridge, anchors);
    await loadPanel(anchors[anchors.length - 1]);
    renderStatus();
    log(`anchor: ${c.name} at p${pending!.pitch} y${pending!.yaw}`);
    toAfter(c.name);
  };
  const recentre = () => {
    yawOffset = raw.y;
    log(`re-centre: yaw offset ${Math.round(yawOffset)}`);
    toast = 'Re-centred.\nStraight ahead = yaw 0'; toastUntil = Date.now() + 1500;
    renderStatus();
    if (mode === 'glance') refreshGlance();
  };
  const sendDraft = async () => {
    if (!replyTo) return;
    await chats.send(replyTo.chatId, draft);
    log(`sent to ${replyTo.name}: ${draft}`);
    toast = `Sent to ${replyTo.name}.`; toastUntil = Date.now() + 1500;
    toGlance();
  };

  // ---------- gestures (nod / shake) ----------
  const detect = makeGestureDetector((gst) => {
    log('gesture: ' + gst + ' in ' + mode);
    if (mode === 'glance' && gst === 'nod' && focus) toReply(focus);
    else if (mode === 'confirm') { if (gst === 'nod') sendDraft(); else toGlance(); }
    else if (mode === 'reply' && gst === 'shake') toGlance();
  });
  const onImu = (s: ImuSample) => {
    raw = s;
    hist.push(s);
    if (hist.length > 10) hist.shift();
    detect(s);
  };

  // Fake head sensor (simulator): local panel, or remote pose posted to /dev/pose.
  // Real IMU events (glasses, or the browser simulator) win: the fake sensor and the remote
  // pose are ignored while real samples arrive, so no fake zero pose mixes into real data.
  let realImuAt = 0;
  const realImu = () => Date.now() - realImuAt < 1000;
  let remoteUntil = 0, lastPost = 0, lastKey = '', actSeq = -1, remoteAfter = 0;
  const imu = startFakeImu(document.getElementById('fakeimu')!, (s) => {
    if (realImu() || Date.now() <= remoteUntil) return;
    onImu(s);
    const key = `${Math.round(s.x)},${Math.round(s.y)},${Math.round(s.z)}`;
    if (key !== lastKey && Date.now() - lastPost > 90) {
      lastPost = Date.now(); lastKey = key;
      fetch('/dev/pose?src=app', { method: 'POST', body: JSON.stringify(s) }).catch(() => {});
    }
  });
  setInterval(async () => {
    if (realImu()) return;
    try {
      const p = await (await fetch('/dev/pose', { cache: 'no-store' })).json();
      if (actSeq < 0) actSeq = p.actSeq ?? 0;
      else if ((p.actSeq ?? 0) > actSeq) {
        // A posted gesture plays on the local sensor; an older remote pose must not cut it off.
        actSeq = p.actSeq; remoteUntil = 0; remoteAfter = p.t; imu.act(p.act); return;
      }
      if (Date.now() - p.t < 1500 && p.src === 'view' && p.t > remoteAfter) {
        remoteUntil = Date.now() + 1500;
        const s = { x: p.x, y: p.y, z: p.z };
        imu.setBase(s);   // the local panel keeps this pose when the remote stops
        onImu(s);
      }
    } catch { /* no dev server */ }
  }, 100);
  bridge.imuControl(true, ImuReportPace.P100).then(
    (r) => log('real IMU on: ' + r), (e) => log('real IMU: not in this host, fake head sensor on (' + String(e).slice(0, 40) + '...)'));

  // ---------- touch input (ring / temple) ----------
  bridge.onEvenHubEvent(async (event) => {
    const sys = event.sysEvent;
    if (sys?.eventType === OsEventTypeList.IMU_DATA_REPORT) {
      if (sys.imuData) { realImuAt = Date.now(); onImu({ x: sys.imuData.x ?? 0, y: sys.imuData.y ?? 0, z: sys.imuData.z ?? 0 }); }
      return;
    }
    // A missing eventType is CLICK (enum value 0 is not sent on the wire).
    const type = event.listEvent?.eventType ?? event.textEvent?.eventType ?? sys?.eventType ?? OsEventTypeList.CLICK_EVENT;
    log(`event ${OsEventTypeList[type] ?? type} in ${mode}` + (event.listEvent ? ' item ' + event.listEvent.currentSelectItemIndex : ''));

    if (type === OsEventTypeList.LONG_PRESS_EVENT) { toViewfinder(); return; }
    if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) {
      if (mode === 'viewfinder' && anchors.length) toGlance();
      else if (mode === 'glance') recentre();
      else toGlance();
      return;
    }
    if (type !== OsEventTypeList.CLICK_EVENT) return;
    const idx = event.listEvent?.currentSelectItemIndex ?? 0;
    if (mode === 'viewfinder') placeHere();
    else if (mode === 'pick') { if (idx < chatList.length) assign(chatList[idx]); else toViewfinder(); }
    else if (mode === 'after') {
      if (anchors.length < MAX_ANCHORS && idx === 0) toViewfinder(); else toGlance();
    } else if (mode === 'reply') {
      if (idx < CANNED.length) toConfirm(CANNED[idx]);
      else if (idx === CANNED.length) log('voice reply: not built yet (STT stub)');
      else toGlance();
    } else if (mode === 'confirm') sendDraft();
    else if (mode === 'glance' && focus) toReply(focus);
  });

  // ---------- phone page status ----------
  const statusEl = document.getElementById('status')!;
  function renderStatus() {
    const rows = anchors.map((a) => `<li><b>${a.name}</b> → pitch ${a.pitch}°, yaw ${a.yaw}°</li>`).join('');
    statusEl.innerHTML = `<h2>Anchors (${anchors.length}/${MAX_ANCHORS})</h2>` +
      (rows ? `<ul>${rows}</ul>` : '<p class="keys">None. Long press on the glasses = setup.</p>') +
      `<p class="keys">Yaw offset (re-centre): ${Math.round(yawOffset)}°</p>` +
      '<button id="reset">Reset anchors</button><button id="setup">Setup mode</button><button id="recentre">Re-centre</button>';
    statusEl.querySelector('#reset')!.addEventListener('click', async () => {
      anchors = []; await saveAnchors(bridge, anchors); renderStatus(); log('anchors reset'); toViewfinder();
    });
    statusEl.querySelector('#setup')!.addEventListener('click', () => toViewfinder());
    statusEl.querySelector('#recentre')!.addEventListener('click', () => recentre());
  }
  renderStatus();

  if (anchors.length) await toGlance(); else await toViewfinder();
}

main().catch((e) => log('error: ' + e));
