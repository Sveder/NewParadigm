import { defineConfig, type Plugin } from 'vite';

// Dev-only bridge between the viewer page (view.html) and the app in the simulator:
// the viewer posts the fake head pose here, and the app polls it.
function devPose(): Plugin {
  let pose = { x: 0, y: 0, z: 0, t: 0, src: '', act: '', actSeq: 0 };
  return {
    name: 'dev-pose',
    configureServer(server) {
      server.middlewares.use('/dev/pose', (req, res) => {
        if (req.method === 'POST') {
          let body = '';
          req.on('data', (c) => (body += c));
          req.on('end', () => {
            try {
              const p = JSON.parse(body);
              // {"act":"nod"|"shake"} plays a gesture on the app's fake sensor; it keeps the pose.
              if (p.act) pose = { ...pose, act: String(p.act), actSeq: pose.actSeq + 1 };
              else pose = { ...pose, x: +p.x || 0, y: +p.y || 0, z: +p.z || 0, t: Date.now(), src: (req.url || '').includes('src=app') ? 'app' : 'view' };
            } catch { /* ignore */ }
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.end('ok');
          });
          return;
        }
        res.setHeader('Access-Control-Allow-Origin', '*');  // the simulator glasses panel reads it
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(pose));
      });
    },
  };
}

export default defineConfig({
  plugins: [devPose()],
  server: {
    host: '0.0.0.0', port: 5174, strictPort: true, allowedHosts: true,
    // The simulator automation API on this server: glasses screenshot and touch input.
    proxy: { '/dev/sim': { target: 'http://127.0.0.1:9898', rewrite: (p) => p.replace(/^\/dev\/sim/, '/api') } },
  },
  build: { rollupOptions: { input: { main: 'index.html', view: 'view.html' } } },
});
