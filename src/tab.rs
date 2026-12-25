//! Én fane: WebView2-visningen og alt som skal skje med trafikken i den.
use crate::{
    block::{Extras, Verdict},
    pages, scam,
    store::{self, host},
    window::{app, defer, now, App},
};
use std::{
    cell::{Cell, RefCell},
    collections::{BTreeMap, BTreeSet, HashSet},
    rc::Rc,
    time::Instant,
};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use std::result::Result::Ok;
use windows::{
    core::{w, Interface, Result, BOOL, HSTRING, PWSTR},
    Win32::{Foundation::E_ABORT, Graphics::GdiPlus::*, UI::Input::KeyboardAndMouse::*, UI::Shell::SHCreateMemStream},
};

#[derive(Default)]
pub struct Traffic {
    pub total: u32,
    pub hosts: BTreeMap<String, u32>,
}

pub struct Tab {
    pub id: u64,
    /// Adressen som vises, og som en hvilende fane åpner igjen.
    pub url: RefCell<String>,
    pub title: RefCell<String>,
    pub ctl: RefCell<Option<ICoreWebView2Controller>>,
    pub view: RefCell<Option<ICoreWebView2>>,
    pub creating: Cell<bool>,
    pub loading: Cell<bool>,
    pub can_back: Cell<bool>,
    pub can_forward: Cell<bool>,
    pub audio: Cell<bool>,
    pub muted: Cell<bool>,
    pub pinned: Cell<bool>,
    pub suspended: Cell<bool>,
    /// Brukeren har skrevet noe på siden, så den må ikke kastes.
    pub dirty: Cell<bool>,
    /// Nettsteder fanen har vært innom, som https://eksempel.no
    pub origins: RefCell<BTreeSet<String>>,
    pub icon: Cell<*mut GpBitmap>,
    pub last_active: Cell<Instant>,
    pub traffic: RefCell<Traffic>,
    /// Siden som lastes eller vises, brukt som kilde når forespørsler vurderes.
    top: RefCell<String>,
    frames: RefCell<HashSet<String>>,
    scripts: RefCell<Vec<(String, Option<String>)>>,
    upgraded: RefCell<Option<String>>,
}

pub enum Open {
    Current,
    Popup(ICoreWebView2NewWindowRequestedEventArgs, ICoreWebView2Deferral),
}

/// Leser en streng fra WebView2 og frigjør den.
pub fn get(f: impl FnOnce(*mut PWSTR) -> Result<()>) -> String {
    let mut p = PWSTR::null();
    match f(&mut p) {
        Ok(()) if !p.is_null() => take_pwstr(p),
        _ => String::new(),
    }
}

pub fn flag(f: impl FnOnce(*mut BOOL) -> Result<()>) -> bool {
    let mut b = BOOL(0);
    f(&mut b).is_ok() && b.as_bool()
}

fn no_fragment(u: &str) -> &str {
    u.split('#').next().unwrap_or(u)
}

pub fn origin(u: &str) -> Option<String> {
    let (scheme, rest) = u.split_once("://")?;
    is_web(u).then(|| format!("{scheme}://{}", rest.split(['/', '?', '#']).next().unwrap_or("")))
}

fn is_web(u: &str) -> bool {
    u.starts_with("https://") || u.starts_with("http://")
}

impl Tab {
    pub fn new(id: u64, url: &str, title: &str) -> Rc<Tab> {
        Rc::new(Tab {
            id,
            url: RefCell::new(url.into()),
            title: RefCell::new(title.into()),
            ctl: RefCell::default(),
            view: RefCell::default(),
            creating: Cell::new(false),
            loading: Cell::new(false),
            can_back: Cell::new(false),
            can_forward: Cell::new(false),
            audio: Cell::new(false),
            muted: Cell::new(false),
            pinned: Cell::new(false),
            suspended: Cell::new(false),
            dirty: Cell::new(false),
            origins: RefCell::default(),
            icon: Cell::new(std::ptr::null_mut()),
            last_active: Cell::new(Instant::now()),
            traffic: RefCell::default(),
            top: RefCell::default(),
            frames: RefCell::default(),
            scripts: RefCell::default(),
            upgraded: RefCell::default(),
        })
    }

    pub fn view(&self) -> Option<ICoreWebView2> {
        self.view.borrow().clone()
    }

    pub fn ctl(&self) -> Option<ICoreWebView2Controller> {
        self.ctl.borrow().clone()
    }

    pub fn label(&self) -> String {
        let t = self.title.borrow();
        if !t.is_empty() {
            return t.clone();
        }
        let u = self.url.borrow();
        if pages::is_internal(&u) { if u.starts_with(pages::SETTINGS) { "Innstillinger" } else { "Ny fane" }.into() } else { store::site(&u).to_string() }
    }

    pub fn navigate(self: &Rc<Self>, url: &str) {
        *self.url.borrow_mut() = url.into();
        match self.view() {
            Some(v) => unsafe {
                let _ = v.Navigate(&HSTRING::from(url));
            },
            None => self.create(Open::Current),
        }
    }

    fn set_icon(&self, bmp: *mut GpBitmap) {
        let old = self.icon.replace(bmp);
        if !old.is_null() {
            unsafe {
                GdipDisposeImage(old as *mut GpImage);
            }
        }
    }

    /// Lukker visningen og gir minnet tilbake. Fanen blir stående og åpnes på nytt når den velges.
    pub fn discard(&self) {
        self.view.borrow_mut().take();
        // Close() kan flytte fokus og kalle oss igjen, så lånet må være sluppet først.
        let ctl = self.ctl.borrow_mut().take();
        if let Some(c) = ctl {
            unsafe {
                let _ = c.Close();
            }
        }
        self.scripts.borrow_mut().clear();
        self.suspended.set(false);
        self.audio.set(false);
        self.loading.set(false);
        self.can_back.set(false);
        self.can_forward.set(false);
    }

    pub fn create(self: &Rc<Self>, open: Open) {
        let a = app();
        let Some(env) = a.env.borrow().clone() else { return };
        if self.creating.replace(true) {
            return;
        }
        let tab = self.clone();
        let handler = CreateCoreWebView2ControllerCompletedHandler::create(Box::new(move |hr, ctl| {
            tab.creating.set(false);
            let alive = a.tab(tab.id).is_some();
            let done = (|| -> Result<()> {
                hr?;
                let ctl = ctl.ok_or_else(|| windows::core::Error::from(E_ABORT))?;
                if !alive {
                    return unsafe { ctl.Close() };
                }
                unsafe { tab.attach(a, &ctl)? };
                Ok(())
            })();
            match open {
                Open::Current => {
                    let url = tab.url.borrow().clone();
                    if let Some(v) = tab.view() {
                        unsafe { v.Navigate(&HSTRING::from(url))? };
                    }
                }
                Open::Popup(args, deferral) => unsafe {
                    if let Some(v) = tab.view() {
                        let _ = args.SetNewWindow(&v);
                    }
                    let _ = args.SetHandled(true);
                    let _ = deferral.Complete();
                },
            }
            a.show_active();
            done
        }));
        unsafe {
            if env.CreateCoreWebView2Controller(a.hwnd, &handler).is_err() {
                self.creating.set(false);
            }
        }
    }

    unsafe fn attach(self: &Rc<Self>, a: &'static App, ctl: &ICoreWebView2Controller) -> Result<()> {
        let v = ctl.CoreWebView2()?;
        ctl.SetIsVisible(false)?;
        if let Ok(c2) = ctl.cast::<ICoreWebView2Controller2>() {
            let bg = a.theme.get().bar;
            let _ = c2.SetDefaultBackgroundColor(COREWEBVIEW2_COLOR { A: 255, R: (bg >> 16) as u8, G: (bg >> 8) as u8, B: bg as u8 });
        }
        let s = v.Settings()?;
        s.SetAreHostObjectsAllowed(false)?;
        self.apply_prefs(a, &v);
        if self.muted.get() {
            self.set_muted(&v, true);
        }
        // Også trafikk fra rammer og service workers skal innom filteret.
        match v.cast::<ICoreWebView2_22>() {
            Ok(v) => v.AddWebResourceRequestedFilterWithRequestSourceKinds(
                w!("*"),
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            )?,
            Err(_) => v.AddWebResourceRequestedFilter(w!("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?,
        }

        let mut t = 0i64;
        macro_rules! on {
            ($obj:expr, $add:ident, $handler:ident, |$tab:ident, $args:ident| $body:expr) => {{
                let $tab = self.clone();
                $obj.$add(
                    &$handler::create(Box::new(move |_, $args| {
                        let _ = &$args;
                        $body;
                        Ok(())
                    })),
                    &mut t,
                )?;
            }};
        }
        on!(v, add_WebResourceRequested, WebResourceRequestedEventHandler, |tab, args| if let Some(x) = args {
            tab.request(a, &x)?
        });
        on!(v, add_NavigationStarting, NavigationStartingEventHandler, |tab, args| if let Some(x) = args {
            tab.starting(a, &x)?
        });
        on!(v, add_FrameNavigationStarting, NavigationStartingEventHandler, |tab, args| if let Some(x) = args {
            tab.frame_starting(a, &get(|p| x.Uri(p)))
        });
        on!(v, add_SourceChanged, SourceChangedEventHandler, |tab, args| tab.committed(a));
        on!(v, add_NavigationCompleted, NavigationCompletedEventHandler, |tab, args| if let Some(x) = args {
            tab.completed(a, &x)?
        });
        on!(v, add_HistoryChanged, HistoryChangedEventHandler, |tab, args| {
            if let Some(v) = tab.view() {
                tab.can_back.set(flag(|b| v.CanGoBack(b)));
                tab.can_forward.set(flag(|b| v.CanGoForward(b)));
                a.repaint();
            }
        });
        on!(v, add_DocumentTitleChanged, DocumentTitleChangedEventHandler, |tab, args| if let Some(v) = tab.view() {
            let title = get(|p| v.DocumentTitle(p));
            a.store.borrow_mut().retitle(&tab.url.borrow(), &title);
            *tab.title.borrow_mut() = title;
            a.repaint();
        });
        on!(v, add_NewWindowRequested, NewWindowRequestedEventHandler, |tab, args| if let Some(x) = args {
            tab.new_window(a, x)?
        });
        on!(v, add_WindowCloseRequested, WindowCloseRequestedEventHandler, |tab, args| {
            let id = tab.id;
            defer(move || a.close_tab(id))
        });
        on!(v, add_ContainsFullScreenElementChanged, ContainsFullScreenElementChangedEventHandler, |tab, args| {
            if let Some(v) = tab.view() {
                let on = flag(|b| v.ContainsFullScreenElement(b));
                defer(move || a.set_fullscreen(on));
            }
        });
        on!(v, add_WebMessageReceived, WebMessageReceivedEventHandler, |tab, args| if let Some(x) = args {
            let source = get(|p| x.Source(p));
            if let Ok(m) = serde_json::from_str(&get(|p| x.WebMessageAsJson(p))) {
                tab.message(a, &source, m);
            }
        });
        on!(v, add_ProcessFailed, ProcessFailedEventHandler, |tab, args| if let Some(x) = args {
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            x.ProcessFailedKind(&mut kind)?;
            if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED {
                defer(move || a.engine_lost());
            } else if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED {
                // Visningen åpnes igjen når brukeren går til fanen, eller ved Last på nytt.
                let tab = tab.clone();
                defer(move || {
                    tab.discard();
                    *tab.title.borrow_mut() = format!("{} (krasjet)", tab.label());
                    a.repaint();
                });
            }
        });
        on!(v, add_PermissionRequested, PermissionRequestedEventHandler, |tab, args| if let Some(x) = args {
            let _ = &tab;
            let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
            x.PermissionKind(&mut kind)?;
            if kind == COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS && !a.store.borrow().settings.notifications {
                // Ikke lagre svaret i motoren, ellers virker ikke innstillingen når den slås på.
                if let Ok(x) = x.cast::<ICoreWebView2PermissionRequestedEventArgs3>() {
                    let _ = x.SetSavesInProfile(false);
                }
                x.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
            }
        });
        if let Ok(v4) = v.cast::<ICoreWebView2_4>() {
            on!(v4, add_DownloadStarting, DownloadStartingEventHandler, |tab, args| if let Some(x) = args {
                tab.download(a, x)?
            });
        }
        if let Ok(v8) = v.cast::<ICoreWebView2_8>() {
            on!(v8, add_IsDocumentPlayingAudioChanged, IsDocumentPlayingAudioChangedEventHandler, |tab, args| {
                if let Some(v) = tab.view().and_then(|v| v.cast::<ICoreWebView2_8>().ok()) {
                    tab.audio.set(flag(|b| v.IsDocumentPlayingAudio(b)));
                    a.repaint();
                }
            });
        }
        if let Ok(v15) = v.cast::<ICoreWebView2_15>() {
            on!(v15, add_FaviconChanged, FaviconChangedEventHandler, |tab, args| tab.load_icon(a));
        }
        let tab = self.clone();
        ctl.add_AcceleratorKeyPressed(
            &AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
                let Some(x) = args else { return Ok(()) };
                let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
                let mut key = 0;
                x.KeyEventKind(&mut kind)?;
                x.VirtualKey(&mut key)?;
                let down = kind == COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN || kind == COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN;
                if down && a.recording.get() && a.active_id() == tab.id {
                    // Innstillingssiden venter på en ny hurtigtast.
                    if let Some(k) = a.pressed_combo(key as u16) {
                        tab.post(serde_json::json!({"t": "key", "key": k}));
                        return x.SetHandled(true);
                    }
                    return Ok(());
                }
                if down && a.active_id() == tab.id && a.shortcut(key as u16) {
                    x.SetHandled(true)?;
                }
                Ok(())
            })),
            &mut t,
        )?;
        *self.ctl.borrow_mut() = Some(ctl.clone());
        *self.view.borrow_mut() = Some(v);
        Ok(())
    }

    /// Innstillinger som ligger i selve motoren.
    pub fn apply_prefs(&self, a: &App, v: &ICoreWebView2) {
        let set = a.store.borrow().settings.clone();
        unsafe {
            if let Ok(s) = v.Settings() {
                if let Ok(s) = s.cast::<ICoreWebView2Settings4>() {
                    let _ = s.SetIsPasswordAutosaveEnabled(set.save_passwords);
                }
                if let Ok(s) = s.cast::<ICoreWebView2Settings8>() {
                    let _ = s.SetIsReputationCheckingRequired(set.smartscreen);
                }
            }
            if let Ok(p) = v.cast::<ICoreWebView2_13>().and_then(|v| v.Profile()) {
                let _ = p.SetPreferredColorScheme(match set.mode.as_str() {
                    "light" => COREWEBVIEW2_PREFERRED_COLOR_SCHEME_LIGHT,
                    "dark" => COREWEBVIEW2_PREFERRED_COLOR_SCHEME_DARK,
                    _ => COREWEBVIEW2_PREFERRED_COLOR_SCHEME_AUTO,
                });
                if let Ok(p) = p.cast::<ICoreWebView2Profile3>() {
                    let _ = p.SetPreferredTrackingPreventionLevel(if set.strict { COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_STRICT } else { COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_BALANCED });
                }
            }
        }
    }

    pub fn set_muted(&self, v: &ICoreWebView2, on: bool) {
        if let Ok(v) = v.cast::<ICoreWebView2_8>() {
            unsafe {
                let _ = v.SetIsMuted(on);
            }
        }
    }

    /// Lar brukeren peke på noe på siden som skal skjules.
    pub fn pick_element(&self) {
        if let Some(v) = self.view() {
            unsafe {
                let _ = v.ExecuteScript(&HSTRING::from(include_str!("picker.js")), None::<&ICoreWebView2ExecuteScriptCompletedHandler>);
            }
        }
    }

    fn request(self: &Rc<Self>, a: &App, args: &ICoreWebView2WebResourceRequestedEventArgs) -> Result<()> {
        unsafe {
            let req = args.Request()?;
            let uri = get(|p| req.Uri(p));
            let mut ctx = COREWEBVIEW2_WEB_RESOURCE_CONTEXT::default();
            args.ResourceContext(&mut ctx)?;
            let top = self.top.borrow().clone();
            let main = ctx == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT && no_fragment(&uri) == no_fragment(&top);

            if pages::is_internal(&uri) {
                if uri == pages::BACKGROUND && pages::is_internal(&top) {
                    let img = std::fs::read(a.store.borrow().dir.join("background.jpg")).unwrap_or_default();
                    return a.respond(args, 200, "Content-Type: image/jpeg\nCache-Control: no-store", &img);
                }
                let html = if main { pages::render(&uri, &a.store.borrow(), &a.theme.get().css()) } else { None };
                let code = if html.is_some() { 200 } else { 404 };
                let headers = "Content-Type: text/html; charset=utf-8\nCache-Control: no-store\nX-Frame-Options: DENY\n\
                               Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self'; form-action 'none'";
                return a.respond(args, code, headers, html.unwrap_or_default().as_bytes());
            }
            if !is_web(&uri) {
                return Ok(());
            }
            let headers = req.Headers()?;
            if a.store.borrow().settings.gpc {
                let _ = headers.SetHeader(w!("Sec-GPC"), w!("1"));
                let _ = headers.SetHeader(w!("DNT"), w!("1"));
            }
            if main {
                return Ok(());
            }
            if a.is_scam(host(&uri)) && !a.proceed.borrow().contains(host(&top)) {
                self.count(a, &uri);
                return a.respond(args, 403, "Content-Type: text/plain\nCache-Control: no-store", b"");
            }
            if a.store.borrow().is_allowed(&top) {
                return Ok(());
            }
            let kind = match ctx {
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT => "subdocument",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_STYLESHEET => "stylesheet",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE => "image",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_MEDIA => "media",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FONT => "font",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT => "script",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_XML_HTTP_REQUEST | COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FETCH => "xmlhttprequest",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_WEBSOCKET => "websocket",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_PING => "ping",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_CSP_VIOLATION_REPORT => "csp_report",
                _ => "other",
            };
            // Forespørsler fra en ramme skal vurderes mot rammens nettsted, ikke siden rundt.
            let referer = get(|p| headers.GetHeader(w!("Referer"), p));
            let source = if self.frames.borrow().contains(host(&referer)) { &referer } else { &top };
            let method = get(|p| req.Method(p));
            let verdict = match a.blocker.borrow().as_ref() {
                Some(b) => b.check(&uri, source, kind, &method),
                None => Verdict::Allow,
            };
            match verdict {
                Verdict::Allow => Ok(()),
                Verdict::Replace(mime, body) => {
                    self.count(a, &uri);
                    a.respond(args, 200, &format!("Content-Type: {mime}\nAccess-Control-Allow-Origin: *\nCache-Control: no-store"), &body)
                }
                Verdict::Block => {
                    self.count(a, &uri);
                    if kind == "subdocument" || kind == "image" {
                        self.post(serde_json::json!({"t": "gone", "url": uri}));
                    }
                    a.respond(args, 403, "Content-Type: text/plain\nCache-Control: no-store", b"")
                }
            }
        }
    }

    fn count(&self, a: &App, uri: &str) {
        let mut t = self.traffic.borrow_mut();
        t.total += 1;
        *t.hosts.entry(host(uri).to_string()).or_default() += 1;
        let mut s = a.store.borrow_mut();
        s.settings.total_blocked += 1;
        s.touch();
        drop(s);
        if a.active_id() == self.id {
            a.repaint();
        }
    }

    pub fn post(&self, m: serde_json::Value) {
        if let Some(v) = self.view() {
            unsafe {
                let _ = v.PostWebMessageAsJson(&HSTRING::from(m.to_string()));
            }
        }
    }

    fn starting(self: &Rc<Self>, a: &'static App, args: &ICoreWebView2NavigationStartingEventArgs) -> Result<()> {
        let url = get(|p| unsafe { args.Uri(p) });
        let redirected = flag(|b| unsafe { args.IsRedirected(b) });
        let go = |to: String| {
            let tab = self.clone();
            defer(move || {
                if let Some(v) = tab.view() {
                    unsafe {
                        let _ = v.Navigate(&HSTRING::from(to));
                    }
                }
            });
            unsafe { args.SetCancel(true) }
        };
        if is_web(&url) && !pages::is_internal(&url) {
            // Skjemaer som sendes må ikke avbrytes, for da går innholdet tapt.
            let form = unsafe { args.RequestHeaders() }
                .map(|h| flag(|b| unsafe { h.Contains(w!("Content-Type"), b) }))
                .unwrap_or(false);
            let h = host(&url).to_string();
            let (https_first, clean_links) = {
                let s = a.store.borrow();
                (s.settings.https_first, s.settings.clean_links)
            };
            if a.store.borrow().settings.scam_guard && !a.proceed.borrow().contains(&h) && (a.is_scam(&h) || scam::impersonates(&h).is_some()) {
                return go(pages::warning_url(&url));
            }
            if url.starts_with("http://") && redirected && self.upgraded.borrow().as_deref() == Some(&h) {
                a.http_ok.borrow_mut().insert(h.clone()); // nettstedet insisterer på http
            }
            if !form && https_first && store::upgradeable(&url) && !a.http_ok.borrow().contains(&h) {
                *self.upgraded.borrow_mut() = Some(h);
                return go(url.replacen("http://", "https://", 1));
            }
            if !form && !a.store.borrow().is_allowed(&url) {
                if let Some(b) = a.blocker.borrow().as_ref() {
                    if let Some(clean) = b.clean_url(&url, &url).filter(|_| clean_links) {
                        return go(clean);
                    }
                    if !a.proceed.borrow().contains(&h) && !matches!(b.check(&url, &url, "document", "GET"), Verdict::Allow) {
                        return go(pages::blocked_url(&url));
                    }
                }
            }
        }
        *self.top.borrow_mut() = url.clone();
        *self.traffic.borrow_mut() = Traffic::default();
        self.frames.borrow_mut().clear();
        self.dirty.set(false);
        self.loading.set(true);
        a.recording.set(false);
        a.spin();
        self.set_script(a, &url, true);
        a.repaint();
        Ok(())
    }

    fn frame_starting(self: &Rc<Self>, a: &'static App, url: &str) {
        if is_web(url) {
            self.frames.borrow_mut().insert(host(url).to_string());
            self.set_script(a, url, false);
        }
    }

    /// Registrerer skjuleregler og skript for vertsnavnet før dokumentet lastes.
    fn set_script(self: &Rc<Self>, a: &'static App, url: &str, main: bool) {
        let Some(v) = self.view() else { return };
        let h = host(url).to_string();
        if main {
            let old = std::mem::take(&mut *self.scripts.borrow_mut());
            for (_, id) in old {
                if let Some(id) = id {
                    unsafe {
                        let _ = v.RemoveScriptToExecuteOnDocumentCreated(&HSTRING::from(id));
                    }
                }
            }
        } else if self.scripts.borrow().iter().any(|(x, _)| *x == h) {
            return;
        }
        if !is_web(url) || pages::is_internal(url) || a.store.borrow().is_allowed(&self.top.borrow()) {
            return;
        }
        let x = {
            let st = a.store.borrow();
            let s = &st.settings;
            let known = s.fingerprint_off.contains(scam::root(host(&self.top.borrow())));
            Extras { gpc: s.gpc, reject_cookies: s.reject_cookies, fingerprint: if known { 0 } else { s.fingerprint }, sponsor: s.sponsorblock, seed: a.seed }
        };
        let Some(js) = a.blocker.borrow().as_ref().map(|b| b.page_script(url, &h, x)) else { return };
        self.scripts.borrow_mut().push((h.clone(), None));
        let tab = self.clone();
        unsafe {
            let _ = v.AddScriptToExecuteOnDocumentCreated(
                &HSTRING::from(js),
                &AddScriptToExecuteOnDocumentCreatedCompletedHandler::create(Box::new(move |_, id| {
                    if let Some(s) = tab.scripts.borrow_mut().iter_mut().find(|(x, id)| *x == h && id.is_none()) {
                        s.1 = Some(id);
                    } else if let Some(v) = tab.view() {
                        // Siden er alt forlatt.
                        let _ = v.RemoveScriptToExecuteOnDocumentCreated(&HSTRING::from(id));
                    }
                    Ok(())
                })),
            );
        }
    }

    fn committed(self: &Rc<Self>, a: &App) {
        let Some(v) = self.view() else { return };
        let url = get(|p| unsafe { v.Source(p) });
        if host(&self.url.borrow()) != host(&url) {
            self.set_icon(std::ptr::null_mut());
        }
        *self.url.borrow_mut() = url.clone();
        *self.top.borrow_mut() = url.clone();
        if is_web(&url) && !pages::is_internal(&url) {
            a.store.borrow_mut().visit(&url, "", now());
            if let Some(o) = origin(&url) {
                self.origins.borrow_mut().insert(o);
            }
        }
        a.url_changed(self.id);
    }

    fn completed(self: &Rc<Self>, a: &'static App, args: &ICoreWebView2NavigationCompletedEventArgs) -> Result<()> {
        self.loading.set(false);
        let Some(v) = self.view() else { return Ok(()) };
        let ok = flag(|b| unsafe { args.IsSuccess(b) });
        let mut status = COREWEBVIEW2_WEB_ERROR_STATUS::default();
        unsafe { args.WebErrorStatus(&mut status)? };
        let cancelled = status == COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED || status == COREWEBVIEW2_WEB_ERROR_STATUS_CONNECTION_ABORTED;
        let mut http = 0;
        if let Ok(x) = args.cast::<ICoreWebView2NavigationCompletedEventArgs2>() {
            unsafe { x.HttpStatusCode(&mut http)? };
        }
        if ok || !cancelled {
            let up = self.upgraded.borrow_mut().take();
            let top = self.top.borrow().clone();
            // Ikke noe svar over https: prøv den opprinnelige http-adressen.
            if let Some(h) = up.filter(|h| !ok && http == 0 && h == host(&top)) {
                a.http_ok.borrow_mut().insert(h);
                let tab = self.clone();
                defer(move || tab.navigate(&top.replacen("https://", "http://", 1)));
            }
        }
        if ok {
            let title = self.title.borrow().clone();
            a.store.borrow_mut().retitle(&self.url.borrow(), &title);
        }
        if cancelled {
            *self.top.borrow_mut() = get(|p| unsafe { v.Source(p) });
        }
        a.repaint();
        Ok(())
    }

    fn download(self: &Rc<Self>, a: &'static App, args: ICoreWebView2DownloadStartingEventArgs) -> Result<()> {
        unsafe {
            let uri = get(|p| args.DownloadOperation().and_then(|d| d.Uri(p)));
            let path = get(|p| args.ResultFilePath(p));
            let name = path.rsplit(['\\', '/']).next().unwrap_or("").to_string();
            let page = self.top.borrow().clone();
            let from = if host(&uri).is_empty() { host(&page) } else { host(&uri) }.to_string();
            let scam = a.is_scam(&from);
            let risk = scam::file_risk(&name);
            if !scam && (risk == scam::FileRisk::None || !a.store.borrow().settings.check_downloads) {
                return Ok(());
            }
            let deferral = args.GetDeferral()?;
            defer(move || {
                let why = if scam {
                    "Siden den kommer fra, står på en liste over svindel og skadelig programvare."
                } else if risk == scam::FileRisk::Disguised {
                    "Navnet får filen til å se ut som noe annet enn et program. Det er et vanlig triks for å lure folk."
                } else {
                    "Dette er en programfil. Den kan gjøre endringer på PC-en når du åpner den. Last den bare ned hvis du kjenner avsenderen."
                };
                // Vis navnet uten tegn som kan snu leseretningen.
                let shown: String = name.chars().filter(|c| !c.is_control() && !matches!(c, '\u{200e}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')).collect();
                if !a.ask("Vil du laste ned filen?", &format!("{shown}\nfra {from}\n\n{why}\n\nVil du laste den ned likevel?")) {
                    let _ = args.SetCancel(true);
                    let _ = args.SetHandled(true);
                }
                let _ = deferral.Complete();
            });
            Ok(())
        }
    }

    fn new_window(self: &Rc<Self>, a: &'static App, args: ICoreWebView2NewWindowRequestedEventArgs) -> Result<()> {
        unsafe {
            let url = get(|p| args.Uri(p));
            let top = self.top.borrow().clone();
            let bad = !a.store.borrow().is_allowed(&top)
                && (a.store.borrow().settings.block_popups && !flag(|b| args.IsUserInitiated(b))
                    || is_web(&url) && a.blocker.borrow().as_ref().is_some_and(|b| !matches!(b.check(&url, &top, "document", "GET"), Verdict::Allow)));
            if bad {
                self.count(a, &url);
                return args.SetHandled(true);
            }
            let background = GetKeyState(VK_CONTROL.0 as i32) < 0 || GetKeyState(VK_MBUTTON.0 as i32) < 0;
            let deferral = args.GetDeferral()?;
            let from = self.id;
            defer(move || {
                let tab = a.insert_tab(&url, Some(from));
                tab.create(Open::Popup(args, deferral));
                if !background {
                    a.activate(tab.id);
                }
                a.repaint();
            });
            Ok(())
        }
    }

    fn message(self: &Rc<Self>, a: &'static App, source: &str, m: serde_json::Value) {
        let strings = |k: &str| -> Vec<String> {
            m[k].as_array().map(|v| v.iter().take(3000).filter_map(|s| s.as_str().map(String::from)).collect()).unwrap_or_default()
        };
        match m["t"].as_str().unwrap_or("") {
            "css" => {
                let css = a.blocker.borrow().as_ref().map(|b| b.generic_css(source, &strings("classes"), &strings("ids"))).unwrap_or_default();
                if !css.is_empty() {
                    self.post(serde_json::json!({"t": "css", "css": css}));
                }
            }
            "dirty" => self.dirty.set(true),
            "login" => {
                let site = scam::root(host(source)).to_string();
                let mut s = a.store.borrow_mut();
                s.settings.logins.insert(site);
                s.touch();
            }
            "pick" => {
                let sel = m["sel"].as_str().unwrap_or("");
                if a.picking.replace(0) == self.id && !sel.is_empty() && sel.len() < 500 && !sel.contains(['\n', '\r']) && !sel.starts_with(['+', '^']) {
                    a.add_rule(format!("{}##{sel}", host(source)));
                }
            }
            "unpick" => a.undo_rule(host(source)),
            t if source.starts_with(pages::SETTINGS) && ["set", "reset", "image", "record"].contains(&t) => match t {
                "set" => {
                    let (key, value) = (m["key"].as_str().unwrap_or("").to_string(), m["value"].clone());
                    defer(move || a.set(&key, value));
                }
                "reset" => defer(move || a.reset()),
                "record" => a.recording.set(m["on"].as_bool().unwrap_or(false)),
                _ => {
                    use base64::Engine as _;
                    let data = m["data"].as_str().and_then(|d| d.strip_prefix("data:image/jpeg;base64,"));
                    if let Some(b) = data.and_then(|d| base64::engine::general_purpose::STANDARD.decode(d).ok()) {
                        let ok = std::fs::write(a.store.borrow().dir.join("background.jpg"), b).is_ok();
                        defer(move || a.set("start_image", ok.into()));
                    }
                }
            },
            t if pages::is_internal(source) => {
                let tab = self.clone();
                match t {
                    "go" => {
                        let url = a.store.borrow().resolve(m["q"].as_str().unwrap_or(""));
                        defer(move || tab.navigate(&url));
                    }
                    "home" => defer(move || tab.navigate(pages::START)),
                    "proceed" => {
                        let url = store::decode(source.split_once('?').map_or("", |x| x.1));
                        a.proceed.borrow_mut().insert(host(&url).to_string());
                        defer(move || tab.navigate(&url));
                    }
                    "clear-history" => {
                        let mut s = a.store.borrow_mut();
                        s.history.clear();
                        s.touch();
                        s.save();
                        drop(s);
                        defer(move || tab.navigate(pages::HISTORY));
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    }

    fn load_icon(self: &Rc<Self>, a: &'static App) {
        let Some(v) = self.view().and_then(|v| v.cast::<ICoreWebView2_15>().ok()) else { return };
        let tab = self.clone();
        unsafe {
            let _ = v.GetFavicon(
                COREWEBVIEW2_FAVICON_IMAGE_FORMAT_PNG,
                &GetFaviconCompletedHandler::create(Box::new(move |_, stream| {
                    let mut bmp = std::ptr::null_mut();
                    if let Some(s) = stream {
                        if GdipCreateBitmapFromStream(&s, &mut bmp) != Status(0) {
                            bmp = std::ptr::null_mut();
                        }
                    }
                    tab.set_icon(bmp);
                    a.repaint();
                    Ok(())
                })),
            );
        }
    }
}

impl Drop for Tab {
    fn drop(&mut self) {
        self.set_icon(std::ptr::null_mut());
    }
}

impl App {
    fn respond(&self, args: &ICoreWebView2WebResourceRequestedEventArgs, code: i32, headers: &str, body: &[u8]) -> Result<()> {
        let Some(env) = self.env.borrow().clone() else { return Ok(()) };
        unsafe {
            let stream = if body.is_empty() { None } else { SHCreateMemStream(Some(body)) };
            let r = env.CreateWebResourceResponse(stream.as_ref(), code, if code == 200 { w!("OK") } else { w!("Blocked") }, &HSTRING::from(headers))?;
            args.SetResponse(&r)
        }
    }
}
