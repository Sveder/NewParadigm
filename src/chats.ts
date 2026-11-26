// Chat data layer. The app talks only to ChatSource, so the Telegram backend and the demo
// (mock) backend are interchangeable.
export type Chat = { id: string; name: string; unread?: number };
export type Message = {
  from: string; text: string; t: number; mine?: boolean;
  /** Message id in its chat (Telegram), needed for a real forward. */
  id?: number;
  /** Sender id (for the priority filter: "always alert me for this person"). */
  fromId?: string;
  /** The message mentions me (Telegram sets this flag for @username and reply-to-me). */
  mentioned?: boolean;
  /** The sender is on my Telegram "close friends" list. */
  closeFriend?: boolean;
};
/** Key of a cached reply suggestion (demo build): the chat name and the text of its last message. */
export const cacheKey = (chat: string, messages: Message[]) => chat + '|' + (messages[messages.length - 1]?.text ?? '');
export type Me = { firstName: string; username?: string };

export interface ChatSource {
  readonly kind: 'demo' | 'telegram';
  me(): Promise<Me>;
  listChats(): Promise<Chat[]>;
  lastMessages(chatId: string, n?: number): Promise<Message[]>;
  send(chatId: string, text: string): Promise<void>;
  /** Forward one message from one chat to another. */
  forward(fromChatId: string, m: Message, toChatId: string): Promise<void>;
  /** Unread message count of a chat. */
  unread(chatId: string): number;
  /** Mark a chat as read (the user looked at it). */
  markRead(chatId: string): Promise<void>;
  /** Called when any chat gets a new message. Returns an unsubscribe function. */
  onMessage(cb: (chatId: string, m: Message) => void): () => void;
  close?(): Promise<void>;
}

type M = [string, string];
export const MOCK: Record<string, { name: string; msgs: M[]; extra: M[] }> = {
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
  ], extra: [['Marco', 'Deploy at 15:00, ok?'], ['Sofia', 'Client call in 10 min.'], ['Marco', '@alex can you check the logs?']] },
  sam: { name: 'Sam', msgs: [
    ['Sam', 'Coffee later?'],
  ], extra: [['Sam', 'I am outside, at the door.'], ['Sam', 'Alex, call me when you can.']] },
};
export const ME: Me = { firstName: 'Alex', username: 'alex' };

/** Demo mode for judges: fixed chats, a fake new message now and then. */
export class MockChatSource implements ChatSource {
  readonly kind = 'demo' as const;
  private msgs = new Map<string, Message[]>();
  private unreadN = new Map<string, number>();
  private subs = new Set<(id: string, m: Message) => void>();
  constructor(opts: { liveEveryMs?: number } = {}) {
    const now = Date.now();
    for (const [id, c] of Object.entries(MOCK))
      this.msgs.set(id, c.msgs.map(([from, text], i) => ({ from, fromId: from.toLowerCase(), text, t: now - (3 - i) * 60000 })));
    if (opts.liveEveryMs) {
      let k = 0;
      setInterval(() => {
        const ids = Object.keys(MOCK), id = ids[k % ids.length];
        const ex = MOCK[id].extra[Math.floor(k / ids.length) % MOCK[id].extra.length];
        k++;
        this.incoming(id, ex[0], ex[1]);
      }, opts.liveEveryMs);
    }
  }
  /** A fake incoming message (also used by the phone page "Fake message" button). */
  incoming(id: string, from: string, text: string) {
    const low = text.toLowerCase();
    const mentioned = low.includes('@' + ME.username) || new RegExp('\\b' + ME.firstName.toLowerCase() + '\\b').test(low);
    this.unreadN.set(id, (this.unreadN.get(id) ?? 0) + 1);
    this.push(id, { from, fromId: from.toLowerCase(), text, t: Date.now(), mentioned, closeFriend: from === 'Sam' });
  }
  randomIncoming(chatId?: string) {
    const ids = Object.keys(MOCK), id = chatId ?? ids[Math.floor(Math.random() * ids.length)];
    const ex = MOCK[id].extra[Math.floor(Math.random() * MOCK[id].extra.length)];
    this.incoming(id, ex[0], ex[1]);
    return id;
  }
  async me() { return ME; }
  async listChats() { return Object.entries(MOCK).map(([id, c]) => ({ id, name: c.name, unread: this.unread(id) })); }
  async lastMessages(chatId: string, n = 3) { return (this.msgs.get(chatId) ?? []).slice(-n); }
  async send(chatId: string, text: string) { this.push(chatId, { from: 'You', text, t: Date.now(), mine: true }); }
  async forward(_from: string, m: Message, toChatId: string) {
    this.push(toChatId, { from: 'You', text: `Fwd ${m.from}: ${m.text}`, t: Date.now(), mine: true });
  }
  unread(chatId: string) { return this.unreadN.get(chatId) ?? 0; }
  async markRead(chatId: string) { this.unreadN.set(chatId, 0); }
  onMessage(cb: (id: string, m: Message) => void) { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
  private push(id: string, m: Message) {
    this.msgs.get(id)?.push(m);
    this.subs.forEach((cb) => cb(id, m));
  }
}
