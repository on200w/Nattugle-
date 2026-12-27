// Legger motorens lisenser i en egen mappe. Rett ved siden av Nattugle.exe er de lette å åpne ved et uhell,
// og Windows kan peke en snarvei til dem hvis programmet er borte et øyeblikk under en oppdatering.
const fs = require('node:fs');
const path = require('node:path');
exports.default = async ({ appOutDir }) => {
  const to = path.join(appOutDir, 'resources', 'lisenser');
  fs.mkdirSync(to, { recursive: true });
  for (const f of ['LICENSES.chromium.html', 'LICENSE.electron.txt']) fs.renameSync(path.join(appOutDir, f), path.join(to, f));
};
