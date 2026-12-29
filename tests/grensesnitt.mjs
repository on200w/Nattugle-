// Ser at faner, meny, adressefelt og vindusknapper faktisk er tegnet i en ferdig pakket Nattugle som kjører med --remote-debugging-port=9333.
// 0.17.0 besto alle de andre prøvene, men viste en tom linje, for den ferdige utgaven leser filene sine på en annen måte enn koden i utvikling.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOOK = `JSON.stringify([typeof Menus + typeof Box === 'objectobject' ? 1 : 0, ...['#tabs [role=tab]', '#new', '#bar button', '#bar input'].map((q) => [...document.querySelectorAll(q)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 8 && r.height > 8 && r.top >= 0 && r.left >= 0 && r.right <= innerWidth && getComputedStyle(e).visibility === 'visible'; }).length)])`;

async function look() {
  const list = await (await fetch('http://127.0.0.1:9333/json/list')).json(), ui = list.find((x) => x.url.endsWith('/ui.html'));
  if (!ui) return [];
  const ws = new WebSocket(ui.webSocketDebuggerUrl);
  try {
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    const answer = new Promise((ok) => { ws.onmessage = (m) => ok(JSON.parse(m.data)); });
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: LOOK } }));
    return JSON.parse((await Promise.race([answer, sleep(5000)]))?.result?.result?.value || '[]');
  } finally { ws.close(); }
}

export async function seesUi(must) {
  let seen = [];
  for (let i = 0; i < 60; i++) {
    { const now = await look().catch(() => []); if (now.length) seen = now; }
    if (seen.length && seen.every(Boolean)) break;
    await sleep(500);
  }
  must(`faner, meny og adressefelt vises (${seen.join(', ') || 'ingenting'})`, seen.length === 5 && seen.every(Boolean));
}
if (process.argv[1]?.endsWith('grensesnitt.mjs')) await seesUi((what, ok) => { console.log(ok ? 'ok  ' : 'FEIL', what); if (!ok) process.exitCode = 1; });
