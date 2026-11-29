// Vite plugin for the G2 browser simulator (dev server only).
//  - injects sim/shim.js into every HTML page (the shim is inert outside the simulator iframe)
//  - /dev/pose: a tiny "fake head pose" bus; simulator views POST the pose, apps and views GET it
//  - /dev/loc: a fake phone position (the simulators have no GPS); POST {lat, lon} or {off: 1}
//  - /sim.html redirects to /sim/
import type { Plugin } from 'vite';

export function g2Sim(opts: { shimPath?: string } = {}): Plugin {
  const shim = opts.shimPath ?? '/sim/shim.js';
  let pose = { x: 0, y: 0, z: 0, t: 0, src: '', act: '', actSeq: 0 };
  let loc: { lat?: number; lon?: number; off?: number; t: number } = { t: 0 };
  return {
    name: 'g2-sim',
    apply: 'serve',
    transformIndexHtml: () => [{ tag: 'script', attrs: { src: shim }, injectTo: 'head-prepend' }],
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/sim.html' || req.url?.startsWith('/sim.html?')) {
          res.statusCode = 302;
          res.setHeader('Location', '/sim/' + (req.url.split('?')[1] ? '?' + req.url.split('?')[1] : ''));
          res.end();
          return;
        }
        next();
      });
      server.middlewares.use('/dev/loc', (req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        if (req.method === 'POST') {
          let body = '';
          req.on('data', (c) => (body += c));
          req.on('end', () => {
            try {
              const p = JSON.parse(body);
              loc = p.off ? { off: 1, t: Date.now() } : { lat: +p.lat, lon: +p.lon, t: Date.now() };
            } catch { /* ignore */ }
            res.end('ok');
          });
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(loc));
      });
      server.middlewares.use('/dev/pose', (req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        if (req.method === 'POST') {
          let body = '';
          req.on('data', (c) => (body += c));
          req.on('end', () => {
            try {
              const p = JSON.parse(body);
              // {"act":"nod"|"shake"} asks the app to play a gesture; it keeps the pose.
              if (p.act) pose = { ...pose, act: String(p.act), actSeq: pose.actSeq + 1 };
              else pose = { ...pose, x: +p.x || 0, y: +p.y || 0, z: +p.z || 0, t: Date.now(), src: (req.url || '').includes('src=app') ? 'app' : 'view' };
            } catch { /* ignore */ }
            res.end('ok');
          });
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ ...pose, now: Date.now() }));   // now = server clock, so a client with another clock can judge the age
      });
    },
  };
}
