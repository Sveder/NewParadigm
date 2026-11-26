// The static demo build (vite.demo.config.ts sets VITE_DEMO=1): no dev server, no Telegram.
// Mock chats, Claude suggestions recorded at build time, a fixed voice transcript, no /dev/* calls.
export const DEMO = import.meta.env.VITE_DEMO === '1';
