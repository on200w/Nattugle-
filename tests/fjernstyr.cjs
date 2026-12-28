// Lastes inn i Nattugle av bokser.mjs. Playwright svarer selv på meldinger fra nettsider, så der styres Nattugle herfra i stedet.
const electron = require('electron');
process.on('message', async ({ n, src, arg }) => {
  try { process.send({ n, v: await (0, eval)(`(${src})`)(globalThis.nattugle, arg, electron) }); } catch (e) { process.send({ n, e: String(e?.stack || e) }); }
});
