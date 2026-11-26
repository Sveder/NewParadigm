// Chat data layer. The app talks only to ChatSource, so a real Telegram backend
// can replace MockChatSource later without changes in the glasses code.
export type Chat = { id: string; name: string };
export type Message = { from: string; text: string; t: number; mine?: boolean };

export interface ChatSource {
  listChats(): Promise<Chat[]>;
  lastMessages(chatId: string, n?: number): Promise<Message[]>;
  send(chatId: string, text: string): Promise<void>;
  /** Called when any chat gets a new message. Returns an unsubscribe function. */
  onMessage(cb: (chatId: string) => void): () => void;
}

const MOCK: Record<string, { name: string; msgs: [string, string][] ; extra: [string, string][] }> = {
  openclaw: { name: 'OpenClaw', msgs: [
    ['Kurt', 'Backup to B2 done, 581 MB.'],
    ['Kurt', 'Boiler question at 17:00?'],
    ['Kurt', 'New parcel at the post office.'],
  ], extra: [['Kurt', 'Withings: 1 new weight reading.'], ['Kurt', 'Trello: 2 cards due today.']] },
  news: { name: 'News group', msgs: [
    ['Emma', 'Rain from 14:00 in the city.'],
    ['Lucas', 'G2 SDK 0.0.17 is out.'],
    ['Emma', 'The 8:10 train is late 20 min.'],
  ], extra: [['Lucas', 'Hackathon deadline is Sunday.'], ['Emma', 'Main road is closed north.']] },
  family: { name: 'Family', msgs: [
    ['Anna', 'Who takes the kids at 16:00?'],
    ['Mom', 'Dinner on Friday at 19:30.'],
    ['Anna', 'Buy milk on the way.'],
  ], extra: [['Anna', 'Kids are home.'], ['Mom', 'Bring the big pot.']] },
  work: { name: 'Work', msgs: [
    ['Sofia', 'Standup moved to 10:15.'],
    ['Marco', 'PR #42 needs a review.'],
    ['Sofia', 'Demo build is green.'],
  ], extra: [['Marco', 'Deploy at 15:00, ok?'], ['Sofia', 'Client call in 10 min.']] },
};

export class MockChatSource implements ChatSource {
  private msgs = new Map<string, Message[]>();
  private subs = new Set<(id: string) => void>();
  constructor(opts: { liveEveryMs?: number } = {}) {
    const now = Date.now();
    for (const [id, c] of Object.entries(MOCK))
      this.msgs.set(id, c.msgs.map(([from, text], i) => ({ from, text, t: now - (3 - i) * 60000 })));
    // A fake incoming message now and then, so a glance shows live changes.
    if (opts.liveEveryMs) {
      let k = 0;
      setInterval(() => {
        const ids = Object.keys(MOCK), id = ids[k % ids.length];
        const ex = MOCK[id].extra[Math.floor(k / ids.length) % MOCK[id].extra.length];
        k++;
        this.push(id, { from: ex[0], text: ex[1], t: Date.now() });
      }, opts.liveEveryMs);
    }
  }
  async listChats() { return Object.entries(MOCK).map(([id, c]) => ({ id, name: c.name })); }
  async lastMessages(chatId: string, n = 3) { return (this.msgs.get(chatId) ?? []).slice(-n); }
  async send(chatId: string, text: string) { this.push(chatId, { from: 'You', text, t: Date.now(), mine: true }); }
  onMessage(cb: (id: string) => void) { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
  private push(id: string, m: Message) {
    this.msgs.get(id)?.push(m);
    this.subs.forEach((cb) => cb(id));
  }
}
