'use strict';
// Kopierer et passord slik at det forsvinner igjen, og uten at utklippsloggen i Windows eller andre utklippsprogrammer tar vare på det.
const { clipboard, ClipboardItem } = require('electron');

const no = () => new Blob([new Uint8Array(4)]); // tallet 0
/** Merker som ber systemet og andre programmer om ikke å lagre det som er kopiert. */
const PRIVATE = process.platform === 'win32'
  ? { ExcludeClipboardContentFromMonitorProcessing: no, CanIncludeInClipboardHistory: no, CanUploadToCloudClipboard: no }
  : process.platform === 'darwin' ? { 'org.nspasteboard.ConcealedType': no } : {};
const raw = (name) => `electron application/osclipboard;format="${name}"`;

let held = '', timer = null;
/** Fjerner passordet, hvis det fortsatt er det som ligger der. */
async function clear() {
  clearTimeout(timer);
  const text = held;
  held = '';
  if (text && await clipboard.readText() === text) clipboard.clear();
}
async function copy(text, ms = 60e3) {
  clearTimeout(timer);
  held = text;
  try {
    await clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), ...Object.fromEntries(Object.entries(PRIVATE).map(([n, v]) => [raw(n), v()])) })]);
    if (await clipboard.readText() !== text) throw new Error('ikke kopiert');
  } catch (e) { console.error('Merket kopi:', e.message); await clipboard.writeText(text); }
  timer = setTimeout(() => clear().catch(console.error), ms);
}

module.exports = { copy, clear };
