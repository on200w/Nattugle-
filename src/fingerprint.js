// Gjør PC-en vanskeligere å kjenne igjen. Verdiene er stabile per nettsted til nettleseren startes på nytt.
((strict, seed) => {
  const wrap = (obj, name, make) => {
    const d = obj && Object.getOwnPropertyDescriptor(obj, name);
    if (!d) return;
    try {
      // En Proxy ser ut som den opprinnelige funksjonen utenfra.
      if (d.get) Object.defineProperty(obj, name, { ...d, get: new Proxy(d.get, { apply: (f, t, a) => make(() => Reflect.apply(f, t, a), t, a) }) });
      else Object.defineProperty(obj, name, { ...d, value: new Proxy(d.value, { apply: (f, t, a) => make(() => Reflect.apply(f, t, a), t, a) }) });
    } catch {}
  };
  const rnd = (n) => { let x = (seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b) >>> 0; return (x ^ (x >>> 13)) >>> 0; };

  // Lerret: endrer noen få fargeverdier med 1, usynlig for øyet
  const noise = (d) => { for (let i = 0, n = Math.min(24, d.length >> 4); i < n; i++) { const p = (rnd(i) % (d.length >> 2)) * 4 + (rnd(i + 99) % 3); if (d[p + 3 - (p % 4)] !== 0) d[p] ^= 1; } return d; };
  const C2 = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
  const getData = C2 && C2.getImageData, putData = C2 && C2.putImageData, getCtx = window.HTMLCanvasElement && HTMLCanvasElement.prototype.getContext;
  const copy = (c) => {
    try {
      if (!c.width || !c.height || c.width * c.height > 4e6) return c;
      const o = document.createElement('canvas'); o.width = c.width; o.height = c.height;
      const g = getCtx.call(o, '2d'); g.drawImage(c, 0, 0);
      const im = getData.call(g, 0, 0, o.width, o.height); noise(im.data); putData.call(g, im, 0, 0);
      return o;
    } catch { return c; }
  };
  if (C2) {
    wrap(C2, 'getImageData', (run) => { const r = run(); noise(r.data); return r; });
    const toURL = HTMLCanvasElement.prototype.toDataURL, toBlob = HTMLCanvasElement.prototype.toBlob;
    wrap(HTMLCanvasElement.prototype, 'toDataURL', (_, t, a) => toURL.apply(t instanceof HTMLCanvasElement ? copy(t) : t, a));
    wrap(HTMLCanvasElement.prototype, 'toBlob', (_, t, a) => toBlob.apply(t instanceof HTMLCanvasElement ? copy(t) : t, a));
  }
  for (const G of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!G) continue;
    wrap(G.prototype, 'getParameter', (run, _, a) => { const r = run(); return a[0] === 37445 && r ? 'Google Inc. (Intel)' : a[0] === 37446 && r ? 'ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)' : r; });
    wrap(G.prototype, 'readPixels', (run, _, a) => { const r = run(); if (a[6] instanceof Uint8Array) noise(a[6]); return r; });
  }
  // Lyd
  if (window.AudioBuffer) {
    const done = new WeakSet();
    wrap(AudioBuffer.prototype, 'getChannelData', (run) => { const d = run(); if (!done.has(d)) { done.add(d); for (let i = 0; i < d.length; i += 97) if (d[i]) d[i] += (rnd(i) % 200 - 100) * 1e-9; } return d; });
  }
  if (window.AnalyserNode) wrap(AnalyserNode.prototype, 'getFloatFrequencyData', (run, _, a) => { run(); const d = a[0]; for (let i = 0; i < d.length; i += 11) d[i] += (rnd(i) % 100 - 50) * 1e-4; });
  // Maskinvare
  const N = Navigator.prototype;
  wrap(N, 'hardwareConcurrency', () => (strict ? 4 : 8));
  wrap(N, 'deviceMemory', () => 8);
  // Alle ser ut til å ha fullt batteri. Et nei ga feil inne i reCAPTCHA og på andre sider som ikke venter det.
  if (window.BatteryManager) for (const [k, v] of [['charging', true], ['chargingTime', 0], ['dischargingTime', Infinity], ['level', 1]]) wrap(BatteryManager.prototype, k, () => v);
  if (window.NetworkInformation) { wrap(NetworkInformation.prototype, 'rtt', () => 50); wrap(NetworkInformation.prototype, 'downlink', () => 10); wrap(NetworkInformation.prototype, 'effectiveType', () => '4g'); }
  if (strict) {
    // Strengt: skjuler også skjermstørrelse, språkliste, nøyaktig tid og installerte skrifter
    wrap(N, 'languages', (run) => Object.freeze(run().slice(0, 1)));
    for (const [k, v] of [['width', () => innerWidth], ['height', () => innerHeight], ['availWidth', () => innerWidth], ['availHeight', () => innerHeight], ['colorDepth', () => 24], ['pixelDepth', () => 24]]) wrap(Screen.prototype, k, v);
    for (const k of ['screenX', 'screenY', 'screenLeft', 'screenTop']) wrap(window, k, () => 0);
    wrap(window, 'outerWidth', () => innerWidth); wrap(window, 'outerHeight', () => innerHeight);
    if (window.Performance) wrap(Performance.prototype, 'now', (run) => Math.floor(run() * 10) / 10);
    if (window.TextMetrics) wrap(TextMetrics.prototype, 'width', (run) => { const w = run(); return w ? w + (rnd(Math.round(w)) % 100) * 1e-5 : w; });
    if (window.speechSynthesis) wrap(SpeechSynthesis.prototype, 'getVoices', () => []);
    if (window.MediaDevices) wrap(MediaDevices.prototype, 'enumerateDevices', () => Promise.resolve([]));
    if (window.FontFaceSet) wrap(FontFaceSet.prototype, 'check', () => true);
  }
})
