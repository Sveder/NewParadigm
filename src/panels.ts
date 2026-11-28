// Panels that are not chats: stock quotes and a calendar. The glasses code asks a PanelSource for
// a title and a few short lines. Each source has a mock fallback (demo mode, no network).
export interface PanelSource {
  readonly id: string;     // anchor id, 'panel:<kind>'
  readonly name: string;
  lines(): Promise<{ lines: string[]; note?: string }>;
}

const pct = (x: number) => (x >= 0 ? '+' : '') + x.toFixed(1) + '%';

// ---------- stock quotes ----------
// Yahoo's chart endpoint is free and needs no key, but sends no CORS header, so a WebView cannot
// call it directly. The dev server fetches it (/dev/api/quotes). Stooq's CSV route is gone (404).
export class QuotesPanel implements PanelSource {
  readonly id = 'panel:stocks';
  readonly name = 'Stocks';
  /** motion: live prices with the sample chats get a small step every 6 s (closed market = no change to see). */
  constructor(public symbols: string[], public demo = false, public motion = false) {}
  async lines() {
    const syms = this.symbols.slice(0, 4);
    if (!this.demo) {
      try {
        const r = await fetch('/dev/api/quotes?s=' + encodeURIComponent(syms.join(',')), { signal: AbortSignal.timeout(8000) });
        const j = (await r.json()) as { quotes: { s: string; price: number; chg: number }[] };
        const tick = Math.floor(Date.now() / 6000);
        const step = (i: number) => (this.motion ? Math.round(Math.sin(tick * 1.7 + i * 2.1) * 3) / 10 : 0);   // -0.3 .. +0.3 %
        if (j.quotes?.length) return { lines: j.quotes.map((q, i) => `${q.s.padEnd(6)} ${(q.price * (1 + step(i) / 100)).toFixed(2).padStart(8)} ${pct(q.chg + step(i))}`) };
      } catch { /* fall back */ }
    }
    // Mock prices: a small step every 6 s, so the panel shows a change while you watch it.
    const tick = Math.floor(Date.now() / 6000);
    return { lines: syms.map((s, i) => {
      const chg = Math.round((Math.sin(tick * 1.7 + i * 2.1) * 2.4) * 10) / 10, base = 100 + i * 37.5;
      return `${s.padEnd(6)} ${(base * (1 + chg / 100)).toFixed(2).padStart(8)} ${pct(chg)}`;
    }), note: 'sample prices' };
  }
}

// ---------- calendar (ICS URL, parsed on the phone) ----------
export type CalEvent = { start: Date; allDay: boolean; title: string };

/** Minimal ICS parser: VEVENT DTSTART + SUMMARY. RRULE (repeating events) is not expanded. */
export function parseIcs(text: string): CalEvent[] {
  const raw = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);   // unfold lines
  const out: CalEvent[] = [];
  let cur: { start?: Date; allDay?: boolean; title?: string } | null = null;
  for (const l of raw) {
    if (l === 'BEGIN:VEVENT') cur = {};
    else if (l === 'END:VEVENT') { if (cur?.start) out.push({ start: cur.start, allDay: !!cur.allDay, title: cur.title ?? '(no title)' }); cur = null; }
    else if (cur) {
      const i = l.indexOf(':'); if (i < 0) continue;
      const k = l.slice(0, i), v = l.slice(i + 1);
      if (k.startsWith('DTSTART')) {
        const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/);
        if (!m) continue;
        cur.allDay = !m[4];
        cur.start = m[7] ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]))
          : new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));   // TZID: read as local time
      } else if (k === 'SUMMARY') cur.title = v.replace(/\\([,;\\])/g, '$1').replace(/\\n/gi, ' ');
    }
  }
  return out.sort((a, b) => +a.start - +b.start);
}

export function nextEvents(evs: CalEvent[], now = new Date(), n = 3) {
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  return evs.filter((e) => (e.allDay ? +e.start >= +day0 : +e.start >= +now - 30 * 60000)).slice(0, n);
}

const hhmm = (d: Date) => d.toTimeString().slice(0, 5);
function fmt(e: CalEvent, now = new Date()) {
  const d = new Date(e.start); d.setHours(0, 0, 0, 0);
  const t = new Date(now); t.setHours(0, 0, 0, 0);
  const days = Math.round((+d - +t) / 86400000);
  const day = days === 0 ? '' : days === 1 ? 'Tmrw ' : days < 7 ? e.start.toDateString().slice(0, 3) + ' ' : e.start.toDateString().slice(4, 10) + ' ';
  return `${day}${e.allDay ? 'all day' : hhmm(e.start)} ${e.title}`;
}

export class CalendarPanel implements PanelSource {
  readonly id = 'panel:calendar';
  readonly name = 'Calendar';
  private cache: { at: number; evs: CalEvent[] } | null = null;
  constructor(public url: string) {}
  setUrl(u: string) { this.url = u; this.cache = null; }
  async lines() {
    if (this.url) {
      try {
        if (!this.cache || Date.now() - this.cache.at > 10 * 60000) {
          // The ICS file is fetched through the dev server (calendar hosts send no CORS header)
          // and parsed here, on the phone.
          const r = await fetch('/dev/api/ics?url=' + encodeURIComponent(this.url), { signal: AbortSignal.timeout(10000) });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          this.cache = { at: Date.now(), evs: parseIcs(await r.text()) };
        }
        const ev = nextEvents(this.cache.evs);
        return { lines: ev.length ? ev.map((e) => fmt(e)) : ['No events soon.'] };
      } catch (e) { return { lines: mockCal(), note: 'calendar error: ' + String((e as Error).message).slice(0, 40) }; }
    }
    return { lines: mockCal(), note: 'sample calendar' };
  }
}

function mockCal() {
  const now = new Date(), h = now.getHours();
  const at = (dh: number, m: number) => { const d = new Date(now); d.setHours(h + dh, m, 0, 0); return d; };
  return [
    fmt({ start: at(1, 0), allDay: false, title: 'Standup' }),
    fmt({ start: at(2, 30), allDay: false, title: 'Dentist' }),
    fmt({ start: at(26, 0), allDay: false, title: 'Train to the city' }),
  ];
}
