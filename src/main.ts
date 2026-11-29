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
  ImageContainerProperty,
  ImageRawDataUpdate,
  waitForEvenAppBridge,
  ImuReportPace,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import { StablePose } from './stable';
import { makeGestureDetector, startFakeImu, type ImuSample } from './fakeImu';
import { MockChatSource, type Chat, type ChatSource, type Message } from './chats';
import { setStoreBridge, getItem, setItem } from './store';
import { tgConfig, TelegramLogin, TelegramChatSource } from './telegram';
import { CANNED, CachedSuggestions, DevServerSuggestions, type SuggestionSource } from './suggest';
import { DEMO } from './demo';
import { Recorder, DemoStt, DevServerStt, type SttSource } from './voice';
import { loadLayouts, loadLayoutPlaces, saveLayout, deleteLayout, type Layouts, type LayoutPlaces } from './layouts';
import { startLocation, nearest, type LatLon } from './location';
import { QuotesPanel, CalendarPanel, type PanelSource } from './panels';
import { DeskCat, CAT_ID, newCatYaw } from './cat';
import { qrTiles, qrCanvas, QR_TILE_W, QR_TILE_H } from './qr';
import { place, edgeHint, PANEL_W, PANEL_H } from './slide';
import { angDist, loadAnchors, saveAnchors, MAX_ANCHORS, ZONE_DEG, ZONE_EXIT_DEG, type Anchor } from './anchors';

const logEl = document.getElementById('log')!;
const log = (m: string) => {
  logEl.textContent = (m + '\n' + logEl.textContent).slice(0, 4000);
  console.log(m);
};

const VOICE_ITEM = 'Voice (speak a reply)';

// ---------- glasses display: one queue, so a rebuild and an update never overlap ----------
type Page = { containerTotalNum: number; textObject?: TextContainerProperty[]; listObject?: ListContainerProperty[]; imageObject?: ImageContainerProperty[] };

class Display {
  private q: Promise<unknown> = Promise.resolve();
  private pending = 0;
  /** True while a page change or text update still waits in the queue. */
  get busy() { return this.pending > 0; }
  private first = true;
  private gen = 0;
  private shown = new Map<string, string>();
  page = '';
  private lists: string[][] = [];
  constructor(private bridge: EvenAppBridge) {}
  /** Test hook: a copy of what the app last sent to the glasses, as window.__npGlasses.
   *  The official simulator draws the glasses in a native view, so tools/official-walk.mjs
   *  reads this copy through the WebKit inspector instead. */
  private mirror() {
    (window as unknown as { __npGlasses: unknown }).__npGlasses = {
      page: this.page, texts: Object.fromEntries(this.shown), lists: this.lists,
      all: [...this.shown.values(), ...this.lists.flat()].join('\n'),
    };
  }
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
    this.lists = (page.listObject ?? []).map((l) => l.itemContainer?.itemName ?? []);
    this.mirror();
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

  /** Send image data (PNG bytes) to an image container of the current page. */
  image(id: number, name: string, bytes: number[]) {
    const gen = this.gen;
    return this.run(async () => {
      if (gen !== this.gen) return;
      const r = await this.bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: id, containerName: name, imageData: bytes }));
      if (r !== 'success' && (r as unknown) !== 0) log('image ' + name + ': ' + r);
    });
  }

  /** Change one text container of the current page. Skips the call when nothing changed. */
  text(id: number, name: string, content: string) {
    if (this.shown.get(name) === content) return;
    this.shown.set(name, content);
    this.mirror();
    const gen = this.gen;
    return this.run(async () => {
      if (gen !== this.gen) return;   // the page changed meanwhile
      await this.bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: id, containerName: name, content }));
    });
  }
}

// The G2 font has no Hebrew, Arabic or Thai glyphs and no U+2600-27BF symbols (tested in the
// official simulator 0.9.5: "glyph dsc. not found"). Hebrew is written in Latin letters, the
// other missing characters are dropped. Latin, Cyrillic, Greek, CJK and most emoji draw fine.
const HEB: Record<string, string> = { 'א': 'a', 'ב': 'b', 'ג': 'g', 'ד': 'd', 'ה': 'h', 'ו': 'o', 'ז': 'z', 'ח': 'ch', 'ט': 't',
  'י': 'i', 'כ': 'k', 'ך': 'ch', 'ל': 'l', 'מ': 'm', 'ם': 'm', 'נ': 'n', 'ן': 'n', 'ס': 's', 'ע': 'a', 'פ': 'p', 'ף': 'f',
  'צ': 'ts', 'ץ': 'ts', 'ק': 'k', 'ר': 'r', 'ש': 'sh', 'ת': 't', '״': '"', '׳': "'" };
const glyphSafe = (t: string) => t
  .replace(/(^|[^\u05d0-\u05ea])([וי])(?=[\u05d0-\u05ea])/g, (_m, pre, c) => pre + (c === 'ו' ? 'v' : 'y'))   // word start: consonant
  .replace(/[\u05d0-\u05ea\u05f3\u05f4]/g, (c) => HEB[c] ?? '')
  .replace(/[\u0590-\u05ff\u0600-\u06ff\u0750-\u077f\u0e00-\u0e7f\u2600-\u27bf\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
// It also refuses a text container over 999 bytes of UTF-8 (tested in the official simulator).
const TEXT_MAX_BYTES = 999;
const txt = (id: number, name: string, x: number, y: number, w: number, h: number, content: string, extra: Partial<TextContainerProperty> = {}) =>
  new TextContainerProperty({ containerID: id, containerName: name, xPosition: x, yPosition: y, width: w, height: h,
    content: cutBytes(glyphSafe(content), TEXT_MAX_BYTES), isEventCapture: 0, ...extra });
const LIST_ROW_H = 40;   // one list row on the G2 display, measured in the simulator
// The G2 firmware refuses a page with a list of more than 20 items. Every list is cut here as
// a last guard (the last item, often Cancel, stays); callers cut their own items first.
const LIST_MAX = 20;
// It also refuses a list item longer than 63 BYTES of UTF-8 (a Hebrew letter or an emoji is 2-4
// bytes, so a 40-character cut is not enough). Items are cut by bytes, on a code point boundary.
const ITEM_MAX_BYTES = 63;
const utf8 = new TextEncoder();
const cutBytes = (t: string, max = ITEM_MAX_BYTES) => {
  if (utf8.encode(t).length <= max) return t;
  let out = '', n = 0;
  for (const ch of t) { const b = utf8.encode(ch).length; if (n + b > max - 3) break; out += ch; n += b; }
  return out + '...';
};
const fitList = (items: string[]) =>
  (items.length <= LIST_MAX ? items : items.slice(0, LIST_MAX - 1).concat(items[items.length - 1])).map((t) => cutBytes(glyphSafe(t)));
const list = (id: number, name: string, x: number, y: number, w: number, h: number, all: string[], items = fitList(all)) =>
  new ListContainerProperty({
    containerID: id, containerName: name, xPosition: x, yPosition: y, width: w,
    // A short list is drawn centred in its box: fit the box to the items, so they start under the title.
    height: Math.min(h, items.length * LIST_ROW_H + 8), isEventCapture: 1,
    itemContainer: new ListItemContainerProperty({ itemCount: items.length, itemName: items }),
  });

// The viewfinder placeholder: squiggle "chat bubbles", 3 frames.
const SQUIGGLE = [
  '~~~~~ ~~~ ~~~~\n        ~~~ ~~~~~\n~~~~ ~~~~~\n      ~~~~~ ~~~',
  '~~~ ~~~~~ ~~\n      ~~~~~ ~~~~\n~~~~~~ ~~~\n        ~~~ ~~~~~',
  '~~~~~~ ~~ ~~~\n          ~~ ~~~~\n~~~ ~~~~~~\n     ~~~~~~ ~~',
];

const SLIDE_MS = 200;   // slide frame period: 5 fps is enough for now

/** HTML escape: chat names and messages come from Telegram and are untrusted. */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
/** A head direction in words: "straight ahead", "30° left", "30° right, 25° up". Yaw < 0 = left, pitch > 0 = up. */
const where = (p: number, y: number) => {
  const P = Math.round(p), Y = Math.round(y);
  const parts = [Y ? `${Math.abs(Y)}° ${Y < 0 ? 'left' : 'right'}` : '', P ? `${Math.abs(P)}° ${P > 0 ? 'up' : 'down'}` : ''].filter(Boolean);
  return parts.length ? parts.join(', ') : 'straight ahead';
};
// Screen layout for the list screens: a title row with a margin, then the list.
const TITLE = { x: 16, y: 6, w: 544, h: 36 } as const;
const LIST = { x: 8, y: 48, w: 560, h: 236 } as const;
const title = (content: string, h: number = TITLE.h) => txt(1, 'title', TITLE.x, TITLE.y, TITLE.w, h, content);

async function main() {
  log('waiting for the Even app bridge...');
  const bridge = await waitForEvenAppBridge();
  log('bridge ready');
  setStoreBridge(bridge);
  const disp = new Display(bridge);
  // The chat source: Telegram after login, or the demo (mock) chats. Chosen below, after the
  // page and the state are ready.
  let chats: ChatSource = new MockChatSource();
  let chatList: Chat[] = [];
  let anchors: Anchor[] = [];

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
  type Mode = 'login' | 'viewfinder' | 'pick' | 'after' | 'glance' | 'reply' | 'voice' | 'confirm' | 'layouts' | 'fwdconfirm';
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
        txt(1, 'vftop', TITLE.x, TITLE.y, TITLE.w, TITLE.h, `Look at a spot. Tap = put a chat here (${anchors.length + 1}/${MAX_ANCHORS})`),
        txt(2, 'vf', 148, 42, 280, 150, SQUIGGLE[0], { borderWidth: 2, borderColor: 13, borderRadius: 10, paddingLength: 10, isEventCapture: 1 }),
        txt(3, 'vfbot', TITLE.x, 200, TITLE.w, 88, `You look: ${where(g.p, g.y)}\n${pinnedLine()}` + (anchors.length ? '\nDouble tap = done' : '')),
      ],
    });
  };

  // Pick list: up to 17 chats, then the other panel types (stocks, calendar), then Cancel.
  let pickList: Chat[] = [];
  const toPick = () => {
    mode = 'pick';
    const used = new Set(anchors.map((a) => a.chatId));
    // The G2 list holds at most 20 items: chats + other panels + Cancel must fit.
    const others = otherPanels().map((p) => ({ id: p.id, name: p.name + ' (panel)' }));
    pickList = chatList.slice(0, LIST_MAX - 1 - others.length).concat(others);
    const items = pickList.map((c) => cut(used.has(c.id) ? c.name + ' (move here)' : c.name, 40)).concat('Cancel');
    return disp.show('pick', {
      containerTotalNum: 2,
      textObject: [title(`Pick a chat for ${where(pending!.pitch, pending!.yaw)}. Swipe, tap`)],
      listObject: [list(2, 'chats', LIST.x, LIST.y, LIST.w, LIST.h, items)],
    });
  };

  const toAfter = (placed: string) => {
    mode = 'after';
    const items = anchors.length < MAX_ANCHORS ? ['Place another', 'Done'] : ['Done'];
    return disp.show('after', {
      containerTotalNum: 2,
      textObject: [title(`${cut(placed, 24)} is pinned here.\n${cut(pinnedLine(), 60)}`, 76)],
      listObject: [list(2, 'next', LIST.x, 92, LIST.w, 192, items)],
    });
  };

  // Glance: every pinned chat is a framed panel that slides on the display with the head,
  // so it looks fixed in the room. A text container cannot move, so the page is rebuilt
  // when a panel moves (about 5 times a second, only while the head moves).
  // Containers: 1-4 = chat panels, 5-8 = edge hints (5 also takes the touch events).
  let glanceKey = '';
  let shiverUntil = 0, shiverChat = '', shiverSide = '';
  let shiverOn = (await getItem('newparadigm.shiver')) !== '0';   // setting, on by default
  let focusSince = 0, focusId = '';
  const toGlance = () => {
    mode = 'glance';
    focus = null;
    glanceKey = '';
    return refreshGlance();
  };
  // ---------- reply suggestions (Claude through the dev server, else canned) ----------
  const suggester: SuggestionSource = DEMO ? new CachedSuggestions() : new DevServerSuggestions();
  const sugg = new Map<string, { key: string; replies: string[]; source: string; p?: Promise<void> }>();
  /** Fetch suggestions for a chat (cached until its last message changes). */
  async function prefetch(a: Anchor) {
    const msgs = await chats.lastMessages(a.chatId, 8);
    const key = msgs.length ? `${msgs[msgs.length - 1].t}|${msgs.length}` : 'none';
    const old = sugg.get(a.chatId);
    if (old && old.key === key) return old.p;
    const e = { key, replies: CANNED.slice(), source: 'loading' as string, p: undefined as Promise<void> | undefined };
    sugg.set(a.chatId, e);
    e.p = (async () => {
      const me = await chats.me();
      const r = await suggester.suggest({ chat: a.name, me: me.firstName || 'me', messages: msgs });
      e.replies = r.replies; e.source = r.source;
      log(`suggestions for ${a.name}: ${r.source}` + (r.note ? ` (${r.note})` : ''));
    })();
    return e.p;
  }
  let replyItems: string[] = [];
  const replyPage = (a: Anchor) => {
    const s = sugg.get(a.chatId);
    replyItems = (s?.replies ?? CANNED).slice(0, LIST_MAX - 2).map((r) => cut(r, 44));   // + voice + Cancel
    const tag = !s || s.source === 'loading' ? ' (thinking...)' : s.source === 'canned' ? '' : ' (AI)';
    return disp.show('reply', {
      containerTotalNum: 2,
      textObject: [title(`Reply to ${cut(a.name, 28)}${tag}`)],
      listObject: [list(2, 'replies', LIST.x, LIST.y, LIST.w, LIST.h, replyItems.concat(VOICE_ITEM, 'Cancel'))],
    });
  };
  const toReply = (a: Anchor) => {
    mode = 'reply';
    replyTo = a;
    const p = replyPage(a);
    const s = sugg.get(a.chatId);
    // Still loading: show the canned replies now, swap in the AI replies when they arrive.
    if (!s || s.source === 'loading') prefetch(a).then(() => { if (mode === 'reply' && replyTo === a) replyPage(a); });
    return p;
  };

  // ---------- voice reply: G2 microphone -> speech to text -> confirm ----------
  const rec = new Recorder(bridge);
  const stt: SttSource = DEMO ? new DemoStt() : new DevServerStt();
  let voiceTimer = 0;
  const voiceText = (note: string) => `Voice reply to ${replyTo!.name}\n\n${note}\n\nTap = stop    Double tap = cancel`;
  async function toVoice() {
    mode = 'voice';
    await disp.show('voice', {
      containerTotalNum: 1,
      textObject: [txt(1, 'voice', 48, 40, 480, 208, voiceText('Listening... speak now.'),
        { borderWidth: 2, borderColor: 13, borderRadius: 10, paddingLength: 12, isEventCapture: 1 })],
    });
    const ok = await rec.start();
    log('microphone on: ' + ok);
    clearInterval(voiceTimer);
    voiceTimer = window.setInterval(() => {
      if (mode !== 'voice' || !rec.on) { clearInterval(voiceTimer); return; }
      const bar = '|'.repeat(Math.round(rec.level() * 20)).padEnd(20, '.');
      disp.text(1, 'voice', voiceText(`Listening ${rec.seconds.toFixed(1)} s\n${bar}`));
      if (Date.now() - rec.startedAt > 20000) stopVoice(true);   // 20 s max
    }, 300);
  }
  async function stopVoice(use: boolean) {
    clearInterval(voiceTimer);
    const pcm = await rec.stop();
    if (!use) { toReply(replyTo!); return; }
    disp.text(1, 'voice', voiceText(`Writing it down (${(pcm.length / 32000).toFixed(1)} s)...`));
    const r = await stt.transcribe(pcm);
    log(`speech to text: ${r.engine}, ${r.secs ?? '?'} s` + (r.error ? ', error ' + r.error : ''));
    if (mode !== 'voice') return;
    if (r.text) toConfirm(r.text);
    else {
      toast = r.error ? 'Voice: no speech service.\n' + cut(r.error, 40) : 'Voice: I heard nothing.';
      toastUntil = Date.now() + 2500;
      toReply(replyTo!);
    }
  }

  let confirmAt = 0;
  const toConfirm = (text: string) => {
    mode = 'confirm';
    confirmAt = Date.now();
    draft = text;
    return disp.show('confirm', {
      containerTotalNum: 1,
      textObject: [txt(1, 'confirm', 48, 40, 480, 208,
        `Send to ${replyTo!.name}:\n\n"${text}"\n\nTap = send    Double tap = cancel`,
        { borderWidth: 2, borderColor: 13, borderRadius: 10, paddingLength: 12, isEventCapture: 1 })],
    });
  };

  // ---------- forward by look (D4) ----------
  // Long press on a chat in the glance view picks up its newest message ("carrying").
  // The user turns the head to another placed chat (it gets a thick frame) and releases.
  // A confirm page follows; only a tap forwards. Shake or double tap cancels at any step.
  // A tap while carrying also drops (for a host that sends no release event).
  const CARRY_MAX_MS = 20000;
  let carry: { from: Anchor; msg: Message; until: number } | null = null;
  let fwdTo: Anchor | null = null;
  // The official simulator's "Long Press" button sends the press and the release together.
  // A release this soon after the press is not a drop: the user then drops with a tap.
  const QUICK_RELEASE_MS = 400;
  let pressAt = 0;
  async function startCarry(a: Anchor) {
    const msgs = await chats.lastMessages(a.chatId, 8);
    const msg = msgs.filter((m) => !m.mine).pop() ?? msgs[msgs.length - 1];
    if (!msg) { toast = `${a.name}: no message to forward.`; toastUntil = Date.now() + 1500; return; }
    carry = { from: a, msg, until: Date.now() + CARRY_MAX_MS };
    log(`carry: ${a.name} / ${msg.from}: ${msg.text}`);
    glanceKey = '';
    refreshGlance();
  }
  const cancelCarry = (why = 'Not forwarded.') => {
    if (!carry && mode !== 'fwdconfirm') return;
    carry = null; fwdTo = null;
    log('forward cancelled');
    toast = why; toastUntil = Date.now() + 1500;
    toGlance();
  };
  const dropCarry = () => {
    if (!carry) return;
    const to = focus;
    if (!to || !isChat(to) || to.chatId === carry.from.chatId) {
      cancelCarry('Not forwarded.\nLook at another chat,\nthen release.');
      return;
    }
    toFwdConfirm(to);
  };
  const toFwdConfirm = (to: Anchor) => {
    mode = 'fwdconfirm';
    fwdTo = to;
    confirmAt = Date.now();
    const m = carry!.msg;
    return disp.show('fwdconfirm', {
      containerTotalNum: 1,
      textObject: [txt(1, 'fwd', 48, 40, 480, 208,
        `Forward to ${cut(to.name, 24)}:\n\n${cut(m.from, 14)}: "${cut(m.text, 60)}"\nfrom ${cut(carry!.from.name, 20)}\n\nTap = forward    Double tap = cancel`,
        { borderWidth: 2, borderColor: 13, borderRadius: 10, paddingLength: 12, isEventCapture: 1 })],
    });
  };
  const doForward = async () => {
    if (!carry || !fwdTo) return;
    const { from, msg } = carry, to = fwdTo;
    carry = null; fwdTo = null;
    try {
      await chats.forward(from.chatId, msg, to.chatId);
      log(`forwarded ${from.name} -> ${to.name}: ${msg.text}`);
      toast = `Forwarded to ${to.name}.`;
    } catch (e) {
      log('forward failed: ' + String(e).slice(0, 80));
      toast = 'Forward failed.';
    }
    toastUntil = Date.now() + 1500;
    toGlance();
  };

  // ---------- other panel types (behind PanelSource) ----------
  let stockSyms = ((await getItem('newparadigm.stocks')) || 'AAPL,MSFT,NVDA').split(',').filter(Boolean);
  let icsUrl = await getItem('newparadigm.ics');
  let stockLive = !DEMO && (await getItem('newparadigm.stocklive')) === '1';
  const quotesP = new QuotesPanel(stockSyms), calP = new CalendarPanel(icsUrl);
  const otherPanels = (): PanelSource[] => {
    quotesP.symbols = stockSyms; quotesP.demo = chats.kind === 'demo' && !stockLive; quotesP.motion = chats.kind === 'demo' && stockLive;
    if (calP.url !== icsUrl) calP.setUrl(icsUrl);
    return [quotesP, calP];
  };
  const isChat = (a: Anchor) => !a.chatId.startsWith('panel:') && a.chatId !== CAT_ID;

  // ---------- desk cat (an extra anchor near the floor, not one of the 4 panels) ----------
  let catOn = (await getItem('newparadigm.cat')) !== '0';   // setting, on by default
  const cat = new DeskCat(Number(await getItem('newparadigm.catyaw')) || 15, undefined,
    (await getItem('newparadigm.pet')) === 'cat' ? 'cat' : 'dog');   // desk pet: dog by default (27/11)
  const catAnchor = (): Anchor => ({ chatId: CAT_ID, name: cat.species === 'dog' ? 'Dog' : 'Cat', pitch: cat.pitch, yaw: cat.yaw });
  let catHintUntil = 0;   // after the cat moves, the edge arrow points to it for a few seconds
  const CAT_W = 300;
  const catH = () => (cat.species === 'dog' ? 248 : 204);   // the dog has 7 art rows + 1 hint row
  const withCat = () => (catOn && anchors.length ? anchors.concat(catAnchor()) : anchors.slice());
  // Quotes and calendar change slowly: refresh them once a minute (sample prices: every 3 s).
  let panelTick = 0;
  setInterval(() => { if (chats.kind === 'demo' || ++panelTick % 20 === 0) for (const a of anchors) if (!isChat(a)) loadPanel(a); }, 3000);

  // ---------- priority filter ----------
  // A message from a chat with no anchor still alerts when: it mentions me (Telegram's own
  // "mentioned" flag, or my first name / @username in the text), the sender is on my Telegram
  // close-friends list, or the sender is on my priority list (names, set on the phone page).
  let prio = { mentions: (await getItem('newparadigm.prio.mentions')) !== '0', close: (await getItem('newparadigm.prio.close')) !== '0',
    people: ((await getItem('newparadigm.prio.people')) || (chats.kind === 'demo' ? 'Sam' : '')).split(',').map((x) => x.trim()).filter(Boolean) };
  let alert: { chatId: string; name: string; text: string; until: number } | null = null;
  async function priorityReason(m: Message): Promise<string> {
    if (prio.people.some((p) => p.toLowerCase() === m.from.toLowerCase() || p === m.fromId)) return 'priority person';
    if (prio.close && m.closeFriend) return 'close friend';
    if (!prio.mentions) return '';
    if (m.mentioned) return 'mention';
    const me = await chats.me(), low = m.text.toLowerCase();
    if (me.username && low.includes('@' + me.username.toLowerCase())) return 'mention';
    if (me.firstName && new RegExp('(^|[^\\p{L}])' + me.firstName.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}])', 'u').test(low)) return 'first name';
    return '';
  }

  // ---------- glance content ----------
  const panelText = new Map<string, string>();   // chatId -> panel text (cached; the slide loop is sync)
  async function loadPanel(a: Anchor) {
    const ps = otherPanels().find((p) => p.id === a.chatId);
    if (ps) {
      const r = await ps.lines();
      // With the sample chats, all data is sample data: no "(sample ...)" note in the title.
      const note = r.note && !(chats.kind === 'demo' && r.note.startsWith('sample')) ? r.note : '';
      panelText.set(a.chatId, `${a.name}${note ? ' (' + note + ')' : ''}\n` + r.lines.map((l) => cut(l, 30)).join('\n'));
      return;
    }
    const msgs = await chats.lastMessages(a.chatId, 3);
    const lines = msgs.map((m) => cut(`${m.mine ? 'You' : m.from}: ${m.text}`, 30));
    panelText.set(a.chatId, `${a.name}\n` + lines.join('\n'));
  }
  const loadPanels = () => Promise.all(anchors.map(loadPanel));
  // Head pose for the slide: the stable draw pose (src/stable.ts). A nod or shake freezes it,
  // a focused chat is locked against small head motions, and a low-pass removes jitter.
  // The nod / shake detector still reads the raw pose. The chat focus uses the 1 s mean (gaze).
  const stable = new StablePose();
  const view = () => { stable.focus(focus?.chatId ?? ''); return stable.update(Date.now()); };

  function refreshGlance() {
    if (mode !== 'glance') return;
    const g = gaze();
    // Keep the current chat until the gaze is clearly away (hysteresis).
    if (focus && angDist(g.p, g.y, focus.pitch, focus.yaw) > ZONE_EXIT_DEG) focus = null;
    if (!focus) {
      let best: Anchor | null = null, bd = ZONE_DEG;
      for (const a of withCat()) { const d = angDist(g.p, g.y, a.pitch, a.yaw); if (d < bd) { bd = d; best = a; } }
      focus = best;
      if (focus && isChat(focus)) prefetch(focus);
    }
    if (carry && Date.now() > carry.until) { cancelCarry('Not forwarded (time out).'); return; }
    // Looking at a chat for 1.5 s marks it read.
    if (focus?.chatId !== focusId) {
      focusId = focus?.chatId ?? ''; focusSince = Date.now();
      if (focusId === CAT_ID && cat.look(Date.now())) log('cat: woken by 3 looks');
    }
    if (catOn && cat.tick(Date.now(), focusId === CAT_ID) === 'moved') {
      cat.yaw = newCatYaw(cat.yaw, anchors.map((a) => a.yaw));
      setItem('newparadigm.catyaw', String(cat.yaw));
      catHintUntil = Date.now() + 6000;
      if (focus?.chatId === CAT_ID) focus = null;
      log(`cat: moved to yaw ${cat.yaw}`);
    }
    else if (focus && chats.unread(focus.chatId) && Date.now() - focusSince > 1500) { chats.markRead(focus.chatId); renderStatus(); }
    const v = view();
    const panels: TextContainerProperty[] = [];
    const hints: Record<string, string> = { hl: '', hr: '', ht: '', hb: '' };
    if (Date.now() < toastUntil) {
      // A toast is fixed to the display centre, not to the room.
      panels.push(txt(1, 'p1', 123, 56, PANEL_W, PANEL_H, toast, { borderWidth: 2, borderColor: 15, borderRadius: 12, paddingLength: 12 }));
    } else if (!anchors.length) {
      panels.push(txt(1, 'p1', 123, 56, PANEL_W, PANEL_H, 'No panels placed yet.\n\nLong press = setup.', { borderWidth: 1, borderColor: 7, borderRadius: 12, paddingLength: 12 }));
    } else {
      let near: { a: Anchor; d: number; cx: number; cy: number } | null = null;
      let unreadNear: { a: Anchor; d: number; cx: number; cy: number; n: number } | null = null;
      // The focused chat first, then the others by distance. A panel that overlaps a panel
      // already placed is skipped: text containers have no background, so overlap is unreadable.
      let catOff: { cx: number; cy: number } | null = null;
      const order = withCat().sort((a, b) =>
        (focus?.chatId === b.chatId ? 1 : 0) - (focus?.chatId === a.chatId ? 1 : 0) ||
        angDist(v.p, v.y, a.pitch, a.yaw) - angDist(v.p, v.y, b.pitch, b.yaw));
      const hit = (r: { x: number; y: number; w: number; h: number }) => panels.some((o) =>
        r.x < o.xPosition! + o.width! && o.xPosition! < r.x + r.w && r.y < o.yPosition! + o.height! && o.yPosition! < r.y + r.h);
      for (const a of order) {
        const isFocus = focus?.chatId === a.chatId;
        const alertOn = !!alert && Date.now() < alert.until;
        const isTarget = !!carry && isFocus && isChat(a) && a.chatId !== carry.from.chatId;
        if (a.chatId === CAT_ID) {
          const pc = place(a.pitch, a.yaw, v, cat.frame(Date.now(), isFocus), CAT_W, catH());
          if (pc.onScreen && !hit(pc) && panels.length < 4) {
            const id = panels.length + 1;
            panels.push(txt(id, 'p' + id, pc.x, pc.y, pc.w, pc.h, pc.content, { borderWidth: 0, paddingLength: 12 }));
          } else if (!pc.onScreen) catOff = { cx: pc.cx, cy: pc.cy };
          continue;
        }
        const body = (panelText.get(a.chatId) ?? a.name) + (carry
          ? (isTarget ? '\n>> Release = forward here' : isFocus ? '\nTurn to another chat' : '')
          : isFocus && alertOn ? '\nNod = reply to ' + cut(alert!.name, 14) : isFocus && isChat(a) ? '\nNod = reply' : '');
        const pl = place(a.pitch, a.yaw, v, body);
        if (pl.onScreen && hit(pl)) continue;
        if (pl.onScreen && panels.length < 4) {
          const id = panels.length + 1;
          panels.push(txt(id, 'p' + id, pl.x, pl.y, pl.w, pl.h, pl.content, isTarget
            ? { borderWidth: 5, borderColor: 15, borderRadius: 4, paddingLength: 9 }
            : isFocus
            ? { borderWidth: 2, borderColor: 15, borderRadius: 12, paddingLength: 12 }
            : { borderWidth: 1, borderColor: 7, borderRadius: 12, paddingLength: 12 }));
        } else {
          const d = angDist(v.p, v.y, a.pitch, a.yaw);
          if (!near || d < near.d) near = { a, d, cx: pl.cx, cy: pl.cy };
          const n = chats.unread(a.chatId);
          if (n > 0 && (!unreadNear || d < unreadNear.d)) unreadNear = { a, d, cx: pl.cx, cy: pl.cy, n };
        }
      }
      // Edge arrow: toward the nearest chat with unread messages, with the count ("<< Family (2)"),
      // even when other chats are in view. Else toward the nearest chat, when no chat is in view.
      const catTgt = catOff && Date.now() < catHintUntil ? { a: catAnchor(), d: 0, ...catOff } : null;
      const tgt = catTgt ?? unreadNear ?? (!panels.length ? near : null);
      if (tgt) {
        const label = 'n' in tgt ? `${tgt.a.name} (${tgt.n})` : tgt.a.name;
        const h = edgeHint(tgt.cx, tgt.cy, label);
        hints[h.side] = h.side === 'hl' || h.side === 'hr' ? h.text.replace(label, cut(tgt.a.name, 8) + ('n' in tgt ? `\n(${tgt.n})` : '')) : h.text;
        if (Date.now() < shiverUntil && shiverChat === tgt.a.chatId) shiverSide = h.side;
      }
    }
    // Priority alert (a chat with no anchor): one line at the top, for 8 s. Nod = reply to it.
    if (alert && Date.now() < alert.until && Date.now() >= toastUntil) {
      hints.ht = cut(alert.text, 36);
      if (shiverChat === alert.chatId && Date.now() < shiverUntil) shiverSide = 'ht';
    }
    // Carrying a message: the top line shows it, the bottom line shows how to cancel.
    if (carry && Date.now() >= toastUntil) {
      hints.ht = cut(`Carrying ${carry.msg.from}: ${carry.msg.text}`, 36);
      if (!hints.hb) hints.hb = 'Release/tap = drop, shake = cancel';
    }
    // Shiver: the arrow toward a chat with a new message jumps 8 px back and forth for 1.2 s.
    const sh = (side: string) => (side === shiverSide && Date.now() < shiverUntil ? (Math.floor(Date.now() / SLIDE_MS) % 2 ? 8 : -8) : 0);
    const page = [
      ...panels,
      txt(5, 'hl', 8 + sh('hl'), 92, 92, 108, hints.hl, { isEventCapture: 1 }),
      txt(6, 'hr', 476 + sh('hr'), 92, 92, 108, hints.hr),
      txt(7, 'ht', 88 + sh('ht'), 0, 400, 34, hints.ht),
      txt(8, 'hb', 88 + sh('hb'), 254, 400, 34, hints.hb),
    ];
    shiverSide = '';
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
      disp.text(3, 'vfbot', `You look: ${where(g.p, g.y)}\n${pinnedLine()}` + (anchors.length ? '\nDouble tap = done' : ''));
    }
  }, 450);
  const onChatMessage = async (id: string, m?: Message) => {
    const a = anchors.find((x) => x.chatId === id);
    if (!a && m && !m.mine) {
      const why = await priorityReason(m);
      if (why) {
        const c = chatList.find((x) => x.id === id);
        alert = { chatId: id, name: c?.name ?? m.from, text: `! ${m.from}: ${m.text}`, until: Date.now() + 8000 };
        if (shiverOn) { shiverChat = id; shiverUntil = Date.now() + 1200; }
        log(`priority message (${why}) in ${alert.name}`);
      }
    }
    if (a) {
      await loadPanel(a);
      if (shiverOn && !m?.mine && focus?.chatId !== id) { shiverChat = id; shiverUntil = Date.now() + 1200; }
    }
    renderStatus();
  };
  let unsub = () => {};
  /** Switch the chat source (demo <-> Telegram). Anchors are kept per source. */
  async function useSource(src: ChatSource) {
    unsub();
    if (chats !== src) await chats.close?.();
    chats = src;
    chatList = await chats.listChats();
    anchors = await loadAnchors(chats.kind);
    layouts = await loadLayouts(chats.kind);
    layoutPlaces = await loadLayoutPlaces(chats.kind);
    autoAt = ''; autoMarkOnly = true;   // a reload or login is not an arrival: do not replace the panels
    log(`source: ${chats.kind}, ${chatList.length} chats, ${anchors.length} anchors`);
    unsub = chats.onMessage(onChatMessage);
    panelText.clear();
    await loadPanels();
    renderStatus();
  }

  // ---------- Telegram login ----------
  // Michael's design: the GLASSES show the login QR. The user opens Telegram > Settings >
  // Devices > Link Desktop Device on the phone and points the phone camera at the lens.
  const cfg = tgConfig();
  let tg: TelegramLogin | null = null;
  let loginAbort: AbortController | null = null;
  let loginMsg = cfg ? '' : 'No Telegram api_id in this build. Sample chats only.';
  let qrUrl = '';
  let waitPw: ((pw: string) => void) | null = null;
  let qrStyle = (await getItem('newparadigm.qrstyle')) || 'light';   // 'light' = light modules on dark
  let waitCode: ((code: string) => void) | null = null;
  // Preview of the login QR on the glasses: a dummy code, no call to Telegram.
  // It works in a build with no api_id, so the simulators and the demo video can show the screen.
  let demoQr = false;
  // A dummy payload: random letters on example.org. It is not a Telegram token and logs nothing in.
  const demoQrUrl = () => 'https://example.org/' + Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
  const showDemoQr = () => { demoQr = true; loginMsg = 'Login QR preview: a dummy code, not a real login. Double tap on the glasses = back.'; qrUrl = demoQrUrl(); toLogin(); };
  const endDemoQr = () => { demoQr = false; qrUrl = ''; loginMsg = cfg ? '' : 'No Telegram api_id in this build. Sample chats only.'; renderLogin(); return anchors.length ? toGlance() : toViewfinder(); };
  const QR_MAX_MS = 4 * 60000;   // stop asking Telegram for new tokens after 4 minutes
  const errText = (e: unknown) => String((e as { errorMessage?: string })?.errorMessage ?? (e as Error)?.message ?? e).slice(0, 80);

  const toLogin = (note = '') => {
    mode = 'login';
    const right = note || 'Telegram login' + '\n\nPhone: Telegram >\nSettings > Devices >\nLink Desktop Device.\nPoint it at this lens.\n\n' + (demoQr ? 'Double tap = back' : 'Double tap = sample chats');
    const p = disp.show('login', {
      containerTotalNum: 3,
      imageObject: [0, 1].map((i) => new ImageContainerProperty({
        containerID: 20 + i, containerName: 'qr' + i, xPosition: 0, yPosition: i * QR_TILE_H, width: QR_TILE_W, height: QR_TILE_H })),
      textObject: [txt(1, 'loginTxt', 296, 0, 280, 288, right, { isEventCapture: 1 })],
    });
    if (qrUrl && !note) showQr(qrUrl);
    return p;
  };
  async function showQr(url: string) {
    qrUrl = url;
    renderLogin();
    if (mode !== 'login') return;
    const { tiles, modules, px } = await qrTiles(url, qrStyle === 'dark');
    disp.image(20, 'qr0', tiles[0]);
    disp.image(21, 'qr1', tiles[1]);
    log(`login QR: ${modules} modules, ${px} px each`);
  }
  const askPassword = (hint: string) => new Promise<string>((res) => {
    waitPw = res;
    loginMsg = 'Two-step password needed' + (hint ? ` (hint: ${hint})` : '') + '. Type it on this page.';
    renderLogin();
    if (mode === 'login') toLogin('Telegram login\n\nPassword needed.\nType it on the\nphone page.\n\nDouble tap = sample chats');
  });
  async function loggedIn() {
    qrUrl = ''; loginMsg = 'Logged in.'; waitPw = waitCode = null;
    await setItem('newparadigm.source', 'telegram');
    await useSource(new TelegramChatSource(tg!.client));
    toast = 'Telegram: logged in.'; toastUntil = Date.now() + 2500;
    if (anchors.length) toGlance(); else toViewfinder();
  }
  async function startQrLogin() {
    if (!cfg) return;
    loginAbort?.abort();
    const ab = (loginAbort = new AbortController());
    const stop = setTimeout(() => ab.abort(), QR_MAX_MS);
    tg ??= await TelegramLogin.create(cfg);
    loginMsg = 'Scan the QR code on the glasses (or the one below).';
    toLogin();
    try {
      await tg.qrLogin({
        onQr: (url) => showQr(url), password: askPassword, signal: ab.signal,
        onPasswordError: (e) => { loginMsg = 'Password: ' + errText(e); renderLogin(); },
      });
      await loggedIn();
    } catch (e) {
      qrUrl = '';
      if (ab.signal.aborted && mode === 'login') {
        loginMsg = 'QR stopped. Press "QR on glasses" for a new code.';
        toLogin('Telegram login\n\nThe QR code expired.\nTap = new code\nDouble tap = sample chats');
      } else if (!ab.signal.aborted) {
        loginMsg = 'Login error: ' + errText(e);
        log(loginMsg);
        if (mode === 'login') toLogin('Telegram login\n\nError:\n' + cut(errText(e), 60) + '\n\nTap = try again\nDouble tap = sample chats');
      }
      renderLogin();
    } finally { clearTimeout(stop); }
  }
  async function startPhoneLogin(phone: string) {
    if (!cfg) return;
    loginAbort?.abort();
    tg ??= await TelegramLogin.create(cfg);
    qrUrl = '';
    loginMsg = 'Telegram sends a code to your Telegram app (or SMS). Type it below.';
    renderLogin();
    try {
      await tg.phoneLogin(phone, () => new Promise<string>((res) => { waitCode = res; renderLogin(); }), {
        password: askPassword,
        onPasswordError: (e) => { loginMsg = 'Password: ' + errText(e); renderLogin(); },
        onError: (e) => { loginMsg = 'Login error: ' + errText(e); renderLogin(); },
      });
      await loggedIn();
    } catch (e) { loginMsg = 'Login error: ' + errText(e); renderLogin(); }
  }
  async function useDemo() {
    loginAbort?.abort();
    qrUrl = ''; loginMsg = 'Sample chats, no Telegram.';
    await setItem('newparadigm.source', 'demo');
    await useSource(new MockChatSource({ liveEveryMs: 40000 }));
    if (anchors.length) toGlance(); else toViewfinder();
  }
  async function logout() {
    await tg?.logout();
    tg = null;
    await useDemo();
    await setItem('newparadigm.source', '');
    loginMsg = 'Logged out. The session is deleted from this phone.';
    renderLogin();
  }

  // Phone page: login panel (second-device QR, phone number + code, 2FA password, demo mode).
  const loginEl = document.getElementById('login')!;
  function renderLogin() {
    const on = chats.kind === 'telegram';
    loginEl.innerHTML = `<h2>Telegram</h2>` +
      `<p>Source: <b>${on ? 'Telegram (logged in)' : 'Sample chats'}</b></p>` +
      (loginMsg ? `<p class="keys" id="loginmsg"></p>` : '') +
      (qrUrl ? '<div id="qrbox"></div><p class="keys">Second device: Telegram > Settings > Devices > Link Desktop Device, then scan.</p>' : '') +
      (waitPw ? '<div class="row"><input id="pw" type="password" placeholder="Two-step password" autocomplete="off"><button id="pwgo" class="primary">Send password</button></div>' : '') +
      (waitCode ? '<div class="row"><input id="code" inputmode="numeric" placeholder="Login code" autocomplete="one-time-code"><button id="codego" class="primary">Sign in</button></div>' : '') +
      (cfg && !on ? '<div class="btns"><button id="qrgo" class="primary">QR on glasses</button><button id="phonego">Use phone number</button></div><div id="phonebox" class="row" hidden><input id="phone" type="tel" placeholder="+1 555 0100"><button id="sendcode">Send code</button></div>' : '') +
      (cfg && !on ? `<label class="field">QR style on the glasses <select id="qrstyle"><option value="light">light on dark (default)</option><option value="dark">dark on light (if the iPhone cannot read it)</option></select></label>` : '') +
      '<div class="btns">' +
      (on ? '<button id="logout">Log out</button>' : '') +
      (!on ? '<button id="qrdemo">Preview login QR</button>' : '') +
      (chats.kind !== 'demo' || cfg ? '<button id="demo">Sample chats</button>' : '') + '</div>';
    if (loginMsg) loginEl.querySelector('#loginmsg')!.textContent = loginMsg;
    if (qrUrl) {
      const { canvas } = qrCanvas(qrUrl, 220, { light: '#fff', dark: '#000', quiet: 3 });
      // The phone screen shows the usual dark-on-light code; the glasses show light-on-dark.
      const c2 = document.createElement('canvas'); c2.width = c2.height = 220;
      const g = c2.getContext('2d')!; g.filter = 'invert(1)'; g.drawImage(canvas, 0, 0);
      loginEl.querySelector('#qrbox')!.appendChild(c2);
    }
    const on_ = (id: string, f: () => void) => loginEl.querySelector('#' + id)?.addEventListener('click', f);
    on_('qrgo', () => startQrLogin());
    const qs = loginEl.querySelector('#qrstyle') as HTMLSelectElement | null;
    if (qs) { qs.value = qrStyle; qs.onchange = () => { qrStyle = qs.value; setItem('newparadigm.qrstyle', qrStyle); if (qrUrl) showQr(qrUrl); }; }
    on_('phonego', () => { (loginEl.querySelector('#phonebox') as HTMLElement).hidden = false; });
    on_('sendcode', () => { const v = (loginEl.querySelector('#phone') as HTMLInputElement).value.trim(); if (v) startPhoneLogin(v); });
    on_('codego', () => { const v = (loginEl.querySelector('#code') as HTMLInputElement).value.trim(); if (v && waitCode) { const f = waitCode; waitCode = null; f(v); renderLogin(); } });
    on_('pwgo', () => { const v = (loginEl.querySelector('#pw') as HTMLInputElement).value; if (v && waitPw) { const f = waitPw; waitPw = null; loginMsg = 'Checking the password...'; f(v); renderLogin(); } });
    on_('logout', () => logout());
    on_('qrdemo', () => { if (!demoQr) showDemoQr(); });
    on_('demo', () => useDemo());
  }

  // ---------- saved layouts ----------
  let layouts: Layouts = {};
  let layoutPlaces: LayoutPlaces = {};
  let layoutItems: string[] = [];
  // Auto-load by location: within ENTER_M of a saved layout's place, the nearest one loads once.
  // It loads again only after the phone moves more than LEAVE_M away and comes back.
  const ENTER_M = 150, LEAVE_M = 200;
  let autoLoc = (await getItem('newparadigm.autoloc')) !== '0';   // setting, on by default
  let autoAt = '';   // the layout place we are at now ('' = none)
  // True after start, login or a manual placement: the next check only records the place we are at,
  // so auto-load never replaces panels the user just placed. Only a real arrival loads a layout.
  let autoMarkOnly = true;
  const toLayouts = () => {
    mode = 'layouts';
    layoutItems = Object.keys(layouts).slice(0, LIST_MAX - 2);   // + Setup + Cancel
    return disp.show('layouts', {
      containerTotalNum: 2,
      textObject: [title(layoutItems.length ? 'Layouts: swipe, tap = load' : 'No saved layouts. Save one on the phone.')],
      listObject: [list(2, 'layouts', LIST.x, LIST.y, LIST.w, LIST.h, layoutItems.concat('Setup (place chats)', 'Cancel'))],
    });
  };
  async function useLayout(name: string) {
    const l = layouts[name];
    if (!l) return;
    anchors = l.map((a) => ({ ...a }));
    await saveAnchors(chats.kind, anchors);
    panelText.clear(); await loadPanels();
    log(`layout "${name}": ${anchors.length} chats`);
    toast = `Layout: ${name}`; toastUntil = Date.now() + 1500;
    renderStatus();
    toGlance();
  }

  const checkAutoLayout = () => {
    const here = loc.current();
    if (!here) return;
    if (autoAt && layoutPlaces[autoAt]) {
      if (nearest(here, { [autoAt]: layoutPlaces[autoAt] }, LEAVE_M)) return;   // still there
      log(`left layout place "${autoAt}"`); autoAt = '';
    }
    const n = nearest(here, layoutPlaces, ENTER_M);
    if (!n || !layouts[n.name]) { autoMarkOnly = false; return; }
    if (!autoLoc || autoMarkOnly) { autoAt = n.name; autoMarkOnly = false; return; }   // remember the place, load nothing
    // Only from the chat view (or the layout menu): never in the middle of a setup or a reply.
    if (mode !== 'glance' && mode !== 'layouts') return;
    autoAt = n.name;
    log(`auto-load: at "${n.name}" (${Math.round(n.d)} m)`);
    useLayout(n.name);
  };
  const loc = startLocation(bridge, document.getElementById('fakeloc'), () => checkAutoLayout(), log);
  setInterval(checkAutoLayout, 2000);   // retry a load that waited for the chat view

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
    autoMarkOnly = true; autoAt = '';   // a manual placement wins over auto-load at this place
    await saveAnchors(chats.kind, anchors);
    await loadPanel(anchors[anchors.length - 1]);
    renderStatus();
    log(`anchor: ${c.name} at p${pending!.pitch} y${pending!.yaw}`);
    toAfter(c.name);
  };
  const recentre = () => {
    yawOffset = raw.y;
    stable.reset({ p: raw.x, y: 0 });
    log(`re-centre: yaw offset ${Math.round(yawOffset)}`);
    toast = 'Re-centred.\nYou look straight ahead now.'; toastUntil = Date.now() + 1500;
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
    // While a priority alert shows, a nod answers the alert (it is the newest, most urgent message).
    if (mode === 'glance' && carry) { if (gst === 'shake') cancelCarry(); }
    else if (mode === 'fwdconfirm') { if (gst === 'shake') cancelCarry(); else log('nod on forward confirm: ignored (tap = forward)'); }
    else if (mode === 'glance' && gst === 'nod' && alert && Date.now() < alert.until) {
      const a = alert; alert = null;
      chatList.find((c) => c.id === a.chatId) ?? chatList.push({ id: a.chatId, name: a.name });
      toReply({ chatId: a.chatId, name: a.name, pitch: 0, yaw: 0 });
    } else if (mode === 'glance' && focus?.chatId === CAT_ID) {
      const ok = gst === 'nod' ? cat.nod(Date.now()) : cat.shake(Date.now());
      log(`cat: ${gst} -> ${cat.state}${ok ? '' : ' (no change)'}`);
    } else if (mode === 'glance' && gst === 'nod' && focus) { if (isChat(focus)) toReply(focus); }
    // SEND SAFETY: a nod never sends. Only a ring / temple tap on the confirm screen sends.
    else if (mode === 'confirm') { if (gst === 'shake') toGlance(); else log('nod on confirm: ignored (tap = send)'); }
    else if (mode === 'reply' && gst === 'shake') toGlance();
  });
  const onImu = (s: ImuSample) => {
    raw = s;
    stable.sample({ p: s.x, y: s.y - yawOffset }, Date.now());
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
    if (!DEMO && key !== lastKey && Date.now() - lastPost > 90) {
      lastPost = Date.now(); lastKey = key;
      fetch('/dev/pose?src=app', { method: 'POST', body: JSON.stringify(s) }).catch(() => {});
    }
  });
  // A fresh pose from a simulator view (the 3D room click look) wins over IMU events too: some
  // simulator builds send IMU events with no real head motion, and then the panels never slid.
  if (!DEMO) setInterval(async () => {
    try {
      const p = await (await fetch('/dev/pose', { cache: 'no-store' })).json();
      if (actSeq < 0) actSeq = p.actSeq ?? 0;
      else if ((p.actSeq ?? 0) > actSeq) {
        // A posted gesture plays on the local sensor; an older remote pose must not cut it off.
        actSeq = p.actSeq; remoteUntil = 0; remoteAfter = p.t; imu.act(p.act); return;
      }
      if ((p.now ?? Date.now()) - p.t < 1500 && p.src === 'view' && p.t > remoteAfter) {   // age by the server clock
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
    if (event.audioEvent) { rec.push(event.audioEvent.audioPcm); return; }
    const sys = event.sysEvent;
    if (sys?.eventType === OsEventTypeList.IMU_DATA_REPORT) {
      if (sys.imuData && Date.now() > remoteUntil) { realImuAt = Date.now(); onImu({ x: sys.imuData.x ?? 0, y: sys.imuData.y ?? 0, z: sys.imuData.z ?? 0 }); }
      return;
    }
    // A missing eventType is CLICK (enum value 0 is not sent on the wire).
    const type = event.listEvent?.eventType ?? event.textEvent?.eventType ?? sys?.eventType ?? OsEventTypeList.CLICK_EVENT;
    log(`event ${OsEventTypeList[type] ?? type} in ${mode}` + (event.listEvent ? ' item ' + event.listEvent.currentSelectItemIndex : ''));

    if (mode === 'login') {
      if (demoQr) { if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) endDemoQr(); return; }
      if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) useDemo();
      else if (type === OsEventTypeList.CLICK_EVENT && !qrUrl && !waitPw) startQrLogin();
      return;
    }
    if (mode === 'voice') {
      if (type === OsEventTypeList.CLICK_EVENT) stopVoice(true);
      else if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) stopVoice(false);
      return;
    }
    // Long press on a chat in the glance view = pick up its newest message (forward by look).
    // Long press anywhere else = setup.
    if (type === OsEventTypeList.LONG_PRESS_EVENT) {
      if (mode === 'glance' && !carry && focus && isChat(focus)) { pressAt = Date.now(); startCarry(focus); }
      else if (!carry && mode !== 'fwdconfirm') toViewfinder();
      return;
    }
    if (type === OsEventTypeList.LONG_PRESS_RELEASE_EVENT) {
      if (mode === 'glance' && carry) { if (Date.now() - pressAt < QUICK_RELEASE_MS) log('quick release: keep carrying, tap = drop'); else dropCarry(); }
      return;
    }
    if (carry || mode === 'fwdconfirm') {
      if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) cancelCarry();
      else if (type === OsEventTypeList.CLICK_EVENT && mode === 'glance') dropCarry();
      else if (type === OsEventTypeList.CLICK_EVENT && Date.now() - confirmAt > 600) doForward();
      return;
    }
    if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) {
      if (mode === 'viewfinder' && anchors.length) toGlance();
      else if (mode === 'glance') recentre();
      else toGlance();
      return;
    }
    // Swipe in the chat view: the layout menu.
    if (mode === 'glance' && (type === OsEventTypeList.SCROLL_TOP_EVENT || type === OsEventTypeList.SCROLL_BOTTOM_EVENT)) { toLayouts(); return; }
    if (type !== OsEventTypeList.CLICK_EVENT) return;
    if (mode === 'layouts') {
      const idx = event.listEvent?.currentSelectItemIndex ?? 0;
      if (idx < layoutItems.length) useLayout(layoutItems[idx]);
      else if (idx === layoutItems.length) toViewfinder();
      else toGlance();
      return;
    }
    const idx = event.listEvent?.currentSelectItemIndex ?? 0;
    if (mode === 'viewfinder') placeHere();
    else if (mode === 'pick') { if (idx < pickList.length) assign({ ...pickList[idx], name: pickList[idx].name.replace(/ \(panel\)$/, '') }); else toViewfinder(); }
    else if (mode === 'after') {
      if (anchors.length < MAX_ANCHORS && idx === 0) toViewfinder(); else toGlance();
    } else if (mode === 'reply') {
      if (idx < replyItems.length) toConfirm(sugg.get(replyTo!.chatId)?.replies[idx] ?? replyItems[idx]);
      else if (idx === replyItems.length) toVoice();
      else toGlance();
    } else if (mode === 'confirm') {
      // A tap only counts after the confirm page is up for 600 ms, so the tap that picked the
      // reply (or a double tap that arrives as two taps) cannot send it.
      if (Date.now() - confirmAt > 600) sendDraft();
    }
    else if (mode === 'glance' && focus && isChat(focus)) toReply(focus);
  });

  // ---------- phone page status ----------
  const statusEl = document.getElementById('status')!;
  function renderStatus() {
    const rows = anchors.map((a) => { const n = chats.unread(a.chatId); return `<li><span class="grow"><b>${esc(a.name)}</b>${n ? ` (${n} new)` : ''}</span><span class="keys">pitch ${a.pitch}°, yaw ${a.yaw}°</span></li>`; }).join('');
    statusEl.innerHTML = `<h2>Anchors (${anchors.length}/${MAX_ANCHORS})</h2>` +
      (rows ? `<ul class="items">${rows}</ul>` : '<p class="keys">None. Long press on the glasses = setup.</p>') +
      `<p class="keys">Yaw offset (re-centre): ${Math.round(yawOffset)}°</p>` +
      '<div class="btns"><button id="setup" class="primary">Setup mode</button><button id="recentre">Re-centre</button><button id="reset">Reset anchors</button></div>' +
      `<h2>Layouts</h2><label class="check"><input type="checkbox" id="autoloc"${autoLoc ? ' checked' : ''}> Auto-load layout by location</label>` +
      `<p class="keys">On: a layout loads when the phone is within ${ENTER_M} m of the place where you saved it.</p>` +
      (Object.keys(layouts).length ? '<ul class="items">' + Object.entries(layouts).map(([n, l]) =>
        `<li><span class="grow"><b>${esc(n)}</b> (${l.map((a) => esc(a.name)).join(', ') || 'empty'})${layoutPlaces[n] ? ` <span class="keys">at ${layoutPlaces[n].lat.toFixed(4)}, ${layoutPlaces[n].lon.toFixed(4)}</span>` : ' <span class="keys">no place</span>'}</span><button data-load="${esc(n)}">Load</button><button data-del="${esc(n)}">Delete</button></li>`).join('') + '</ul>'
        : '<p class="keys">No saved layouts. On the glasses: swipe in the chat view = layout menu.</p>') +
      '<div class="row"><input id="lname" placeholder="Name: Bus, Desk, TV" maxlength="24"><button id="lsave" class="primary">Save current</button></div>' +
      `<h2>Panels</h2><label class="field">Stocks (up to 4 symbols)${DEMO ? ', sample prices in this build' : ''} <input id="syms" value="${esc(stockSyms.join(','))}"></label>` +
      (DEMO ? '' : `<label class="check"><input type="checkbox" id="stocklive"${stockLive ? ' checked' : ''}> Live prices with the sample chats</label>`) +
      (DEMO ? '' : `<label class="field">Calendar ICS URL (secret address; read on this phone) <input id="ics" type="url" value="${esc(icsUrl)}" placeholder="https://calendar.google.com/.../basic.ics"></label>`) +
      '<div class="btns"><button id="psave" class="primary">Save panels</button></div>' +
      `<h2>Priority</h2><p class="keys">Alert me for a chat with no anchor when:</p>` +
      `<label class="check"><input type="checkbox" id="pmen"${prio.mentions ? ' checked' : ''}> A message mentions me (@username, my first name, or a reply to me)</label>` +
      `<label class="check"><input type="checkbox" id="pclose"${prio.close ? ' checked' : ''}> The sender is on my Telegram close friends list</label>` +
      `<label class="field">These people (names, comma separated)</label><div class="row"><input id="ppl" value="${esc(prio.people.join(', '))}"><button id="prsave" class="primary">Save</button></div>` +
      `<h2>Settings</h2><label class="check"><input type="checkbox" id="shiver"${shiverOn ? ' checked' : ''}> Arrow shivers on a new message</label>` +
      `<label class="check"><input type="checkbox" id="catOn"${catOn ? ' checked' : ''}> Desk pet (near the floor; look 3 times to wake it)</label>` +
      `<label class="field">Desk pet</label><div class="row"><select id="petKind"><option value="dog"${cat.species === 'dog' ? ' selected' : ''}>Dog</option><option value="cat"${cat.species === 'cat' ? ' selected' : ''}>Cat</option></select></div>` +
      (chats instanceof MockChatSource ? '<h2>Test events</h2><div class="btns"><button id="fakemsg">New message</button><button id="fakeprio">Sam writes (no anchor)</button><button id="fakemention">Work mentions @alex</button></div>' : '');
    statusEl.querySelector('#fakeprio')?.addEventListener('click', () => (chats as MockChatSource).incoming('sam', 'Sam', 'I am outside, at the door.'));
    statusEl.querySelector('#fakemention')?.addEventListener('click', () => (chats as MockChatSource).incoming('work', 'Marco', '@alex can you check the logs?'));
    (statusEl.querySelector('#catOn') as HTMLInputElement).onchange = (e) => {
      catOn = (e.target as HTMLInputElement).checked; setItem('newparadigm.cat', catOn ? '1' : '0');
      if (!catOn && focus?.chatId === CAT_ID) focus = null;
      log('desk cat ' + (catOn ? 'on' : 'off'));
    };
    (statusEl.querySelector('#petKind') as HTMLSelectElement).onchange = (e) => {
      cat.species = (e.target as HTMLSelectElement).value === 'cat' ? 'cat' : 'dog';
      setItem('newparadigm.pet', cat.species);
      log('desk pet: ' + cat.species);
    };
    (statusEl.querySelector('#autoloc') as HTMLInputElement).onchange = (e) => {
      autoLoc = (e.target as HTMLInputElement).checked; setItem('newparadigm.autoloc', autoLoc ? '1' : '0');
      log('auto-load layout by location ' + (autoLoc ? 'on' : 'off'));
    };
    (statusEl.querySelector('#shiver') as HTMLInputElement).onchange = (e) => {
      shiverOn = (e.target as HTMLInputElement).checked; setItem('newparadigm.shiver', shiverOn ? '1' : '0');
    };
    statusEl.querySelector('#prsave')!.addEventListener('click', async () => {
      prio = { mentions: (statusEl.querySelector('#pmen') as HTMLInputElement).checked, close: (statusEl.querySelector('#pclose') as HTMLInputElement).checked,
        people: (statusEl.querySelector('#ppl') as HTMLInputElement).value.split(',').map((x) => x.trim()).filter(Boolean) };
      await setItem('newparadigm.prio.mentions', prio.mentions ? '1' : '0'); await setItem('newparadigm.prio.close', prio.close ? '1' : '0');
      await setItem('newparadigm.prio.people', prio.people.join(','));
      log('priority saved'); renderStatus();
    });
    statusEl.querySelector('#psave')!.addEventListener('click', async () => {
      stockSyms = (statusEl.querySelector('#syms') as HTMLInputElement).value.toUpperCase().split(/[ ,]+/).filter(Boolean).slice(0, 4);
      icsUrl = (statusEl.querySelector('#ics') as HTMLInputElement | null)?.value.trim() ?? icsUrl;
      stockLive = !!(statusEl.querySelector('#stocklive') as HTMLInputElement | null)?.checked;
      await setItem('newparadigm.stocks', stockSyms.join(',')); await setItem('newparadigm.ics', icsUrl); await setItem('newparadigm.stocklive', stockLive ? '1' : '0');
      for (const a of anchors) if (!isChat(a)) await loadPanel(a);
      log('panels saved'); renderStatus();
    });
    statusEl.querySelector('#lsave')!.addEventListener('click', async () => {
      const n = (statusEl.querySelector('#lname') as HTMLInputElement).value.trim();
      if (!n || !anchors.length) return;
      const at: LatLon | null = loc.current();
      layouts = await saveLayout(chats.kind, n, anchors, at); layoutPlaces = await loadLayoutPlaces(chats.kind);
      if (at) autoAt = n.slice(0, 24);   // we are at this place now: do not load it again here
      log(`layout saved: ${n}` + (at ? ` at ${at.lat.toFixed(4)}, ${at.lon.toFixed(4)}` : ', no place')); renderStatus();
    });
    statusEl.querySelectorAll<HTMLButtonElement>('button[data-load]').forEach((b) => b.addEventListener('click', () => useLayout(b.dataset.load!)));
    statusEl.querySelectorAll<HTMLButtonElement>('button[data-del]').forEach((b) => b.addEventListener('click', async () => {
      layouts = await deleteLayout(chats.kind, b.dataset.del!); layoutPlaces = await loadLayoutPlaces(chats.kind); renderStatus();
    }));
    statusEl.querySelector('#fakemsg')?.addEventListener('click', () => {
      // A new message in a placed chat that is not in view (else any chat).
      const off = anchors.filter((a) => isChat(a) && a.chatId !== focus?.chatId);   // a panel (stocks, calendar) has no messages
      (chats as MockChatSource).randomIncoming(off.length ? off[Math.floor(Math.random() * off.length)].chatId : undefined);
    });
    statusEl.querySelector('#reset')!.addEventListener('click', async () => {
      anchors = []; await saveAnchors(chats.kind, anchors); renderStatus(); log('anchors reset'); toViewfinder();
    });
    statusEl.querySelector('#setup')!.addEventListener('click', () => toViewfinder());
    statusEl.querySelector('#recentre')!.addEventListener('click', () => recentre());
  }
  renderStatus();

  // ---------- start: stored Telegram session, else the login QR, else demo mode ----------
  const pref = await getItem('newparadigm.source');
  let started = false;
  if (cfg && pref !== 'demo') {
    try {
      tg = await TelegramLogin.create(cfg);
      if (await tg.resume()) { await useSource(new TelegramChatSource(tg.client)); started = true; loginMsg = 'Logged in.'; }
    } catch (e) { log('telegram resume: ' + errText(e)); }
    if (!started) {
      await useSource(new MockChatSource({ liveEveryMs: 40000 }));
      renderLogin();
      startQrLogin();
      return;
    }
  } else await useSource(new MockChatSource({ liveEveryMs: 40000 }));
  renderLogin();
  if (anchors.length) await toGlance(); else await toViewfinder();
}

main().catch((e) => log('error: ' + e));
