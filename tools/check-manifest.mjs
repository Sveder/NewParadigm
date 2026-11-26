// Checks app.json: required permissions are present, and evenhub pack accepts it.
import { readFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = JSON.parse(readFileSync('app.json', 'utf8'));
const names = app.permissions.map((p) => p.name);
for (const need of ['network', 'g2-microphone']) {
  if (!names.includes(need)) { console.error(`FAIL: app.json has no ${need} permission`); process.exit(1); }
}
const out = join(mkdtempSync(join(tmpdir(), 'np-pack-')), 'np.ehpk');
const res = JSON.parse(execFileSync('npx', ['evenhub', 'pack', 'app.json', 'dist', '-o', out, '--json'], { encoding: 'utf8' }).trim().split('\n').pop());
if (!res.ok) { console.error('FAIL: evenhub pack', res); process.exit(1); }
console.log(`OK: permissions ${names.join(', ')}; packed ${res.size} bytes`);
