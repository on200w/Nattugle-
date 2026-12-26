'use strict';
// Chrome Nettmarked viser bare knappen «Legg til» når nettleseren har disse funksjonene. Nattugle svarer på dem selv:
// den henter pakken, sjekker signaturen og spør brukeren. Siden får aldri installere noe på egen hånd.
const { contextBridge, ipcRenderer } = require('electron');

if (location.origin === 'https://chromewebstore.google.com' && window === window.top) {
  contextBridge.executeInMainWorld({
    func: (ask, version) => {
      const set = (o, k, v) => { try { Object.defineProperty(o, k, { value: v, configurable: true, writable: true, enumerable: true }); } catch {} };
      const chrome = globalThis.chrome || (globalThis.chrome = {});
      /** Kallene kan brukes både med svarfunksjon og med await. */
      const reply = (work) => (...a) => { const f = a.findLast((x) => typeof x === 'function'), p = work(...a); return f ? void p.then((v) => f(v)) : p; };
      const same = (v) => reply(async () => v);
      const listeners = { onInstalled: new Set(), onUninstalled: new Set(), onEnabled: new Set(), onDisabled: new Set() };
      const event = (n) => ({ addListener: (f) => listeners[n].add(f), removeListener: (f) => listeners[n].delete(f), hasListener: (f) => listeners[n].has(f) });
      const tell = (n, v) => { for (const f of listeners[n]) f(v); };
      const info = (x) => ({ ...x, description: '', hostPermissions: [], permissions: [], icons: [], installType: 'normal', isApp: false, mayDisable: true, offlineEnabled: false, optionsUrl: '', shortName: x.name, type: 'extension' });
      const all = async () => ((await ask('list')) || []).map(info);
      const values = (...n) => Object.fromEntries(n.map((x) => [x.toUpperCase(), x]));

      // Et tomt svar betyr at det gikk bra, slik nettmarkedet venter.
      const Result = { ...values('already_installed', 'blacklisted', 'blocked_by_policy', 'blocked_for_child_account', 'feature_disabled', 'icon_error', 'install_error', 'install_in_progress', 'invalid_icon_url', 'invalid_id', 'launch_in_progress', 'manifest_error', 'missing_dependencies', 'unknown_error', 'unsupported_extension_type', 'user_cancelled', 'user_gesture_required', 'success'), EMPTY_STRING: '' };
      set(chrome, 'webstorePrivate', {
        Result, ExtensionInstallStatus: values('blacklisted', 'blocked_by_policy', 'can_request', 'corrupted', 'custodian_approval_required', 'custodian_approval_required_for_installation', 'deprecated_manifest_version', 'disabled', 'enabled', 'force_installed', 'installable', 'request_pending', 'terminated'),
        MV2DeprecationStatus: values('inactive', 'soft_disable', 'warning', 'hard_disable'), WebGlStatus: values('webgl_allowed', 'webgl_blocked'),
        beginInstallWithManifest3: (d, done) => {
          const p = ask('install', d.id).then((r) => {
            const out = r === 'ok' ? '' : r === 'nei' ? 'user_cancelled' : 'install_error';
            if (r === 'ok') all().then((l) => { const x = l.find((y) => y.id === d.id); if (x) tell('onInstalled', x); });
            if (!done) { if (out) throw new Error(out); return out; }
            if (out) set(chrome.runtime, 'lastError', { message: out });
            try { done(out); } finally { if (out) set(chrome.runtime, 'lastError', undefined); }
          });
          return done ? undefined : p;
        },
        completeInstall: same(), enableAppLauncher: same(), install: same(''), setStoreLogin: same(), getStoreLogin: same(''), getBrowserLogin: same({ login: '' }), getIsLauncherEnabled: same(false), getReferrerChain: same(''),
        isInIncognitoMode: same(false), isPendingCustodianApproval: same(false), getWebGLStatus: same('webgl_allowed'), getFullChromeVersion: same({ version_number: version }), getMV2DeprecationStatus: same('hard_disable'),
        getExtensionStatus: reply(async (id) => { const x = (await all()).find((y) => y.id === id); return x ? (x.enabled ? 'enabled' : 'disabled') : 'installable'; }),
      });
      set(chrome, 'management', {
        getAll: reply(all), get: reply(async (id) => (await all()).find((x) => x.id === id)),
        setEnabled: reply(async (id, on) => { if (on) { await ask('enable', id); const x = (await all()).find((y) => y.id === id); if (x) tell('onEnabled', x); } }),
        uninstall: reply(async (id) => { if (await ask('remove', id)) tell('onUninstalled', id); }),
        ...Object.fromEntries(Object.keys(listeners).map((n) => [n, event(n)])),
      });
      if (!chrome.runtime) set(chrome, 'runtime', {});
    },
    args: [(what, id) => ipcRenderer.invoke('nettmarked', what, id), process.versions.chrome],
  });
}
