// Måler minnet per prosess med ulike valg for motoren, om hverandre i samme jobb.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launch } from './styr.mjs';
const sites = ['https://www.nrk.no/', 'https://www.vg.no/', 'https://www.theguardian.com/international', 'https://en.wikipedia.org/wiki/Owl', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PC = [['uten', 16384], ['4gb', 4096], ['8gb', 8192]], first = Number(process.argv[2]), sum = {};
for (let k = 0; k < 3; k++) {
  const [n, total] = PC[(k + first) % 3], app = launch([], { NATTUGLE_DATA: mkdtempSync(path.join(tmpdir(), 'ram-')) });
  try {
    await sleep(9000);
    await app.main((x, t) => { x.machine.total = t; }, total);
    const get = () => app.main((x, _, e) => [Math.round(e.app.getAppMetrics().reduce((a, p) => a + (p.memory.privateBytes ?? 0), 0) / 1024), x.state().tabs.filter((t) => t.wc).length]);
    const out = [await get()];
    for (const u of sites) { await app.main((x, u) => { x.open(u); }, u); await sleep(8000); }
    await sleep(20000); out.push(await get());
    await sleep(210000); out.push(await get());
    console.log('SUM', n, out.map(([mb, t]) => `${mb} MB/${t} våkne`).join(' | '));
  } catch (e) { console.log('FEIL', n, e.message); }
  app.kill(); await Promise.race([app.gone, sleep(5000)]); await sleep(1500);
}
process.exit(0);
