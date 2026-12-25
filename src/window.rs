//! Vinduet: fanelinje, verktøylinje, adressefelt, meny, hurtigtaster og hvilende faner.
use crate::{
    block::{self, Blocker},
    draw::*,
    keys, pages,
    scam::{self, ScamList},
    store::{self, parse_color, Page, Session, Store, BUTTONS},
    suggest::Suggest,
    tab::{get, origin, Open, Tab},
};
use std::{
    cell::{Cell, RefCell},
    collections::HashSet,
    ffi::c_void,
    mem::size_of,
    path::PathBuf,
    rc::Rc,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use std::result::Result::Ok;
use windows::{
    core::{w, Interface, BOOL, HSTRING, PCSTR, PCWSTR, PWSTR},
    Win32::{
        Foundation::*,
        Graphics::{Dwm::*, Gdi::*, GdiPlus::*},
        System::{
            Com::{CoInitializeEx, Urlmon::URLDownloadToFileW, COINIT_APARTMENTTHREADED},
            DataExchange::COPYDATASTRUCT,
            LibraryLoader::{GetModuleHandleW, GetProcAddress, LoadLibraryW},
            ProcessStatus::*,
            Registry::*,
            Threading::*,
        },
        UI::{Controls::*, HiDpi::*, Input::KeyboardAndMouse::*, Shell::*, WindowsAndMessaging::*},
    },
};

const CLASS: PCWSTR = w!("NattugleBrowserWindow");
const WM_DEFER: u32 = WM_APP + 1;
const WM_FILTERS: u32 = WM_APP + 2;
const TIMER_TICK: usize = 1;
const TIMER_UPDATE: usize = 2;
const TIMER_QUIT: usize = 3;
const TIMER_SPIN: usize = 4;
const TIMER_FORGET: usize = 5;
const CAPTION_W: i32 = 46;

#[derive(Clone, Copy, PartialEq, Debug)]
enum Hit {
    None,
    Tab(usize),
    CloseTab(usize),
    NewTab,
    /// Knapp i verktøylinjen, med navnet fra `BUTTONS`.
    Btn(&'static str),
    Star,
    Mark(usize),
    MoreMarks,
    SideEdge,
    Min,
    Max,
    Close,
}

/// Mål i piksler ut fra innstillingene.
struct Metrics {
    strip: i32,
    bar: i32,
    marks: i32,
    side: i32,
    btn: i32,
}

impl Metrics {
    fn top(&self) -> i32 {
        self.strip + self.bar + self.marks
    }
}

pub struct App {
    pub hwnd: HWND,
    edit: Cell<HWND>,
    pub env: RefCell<Option<ICoreWebView2Environment>>,
    pub blocker: RefCell<Option<Rc<Blocker>>>,
    scam: RefCell<Option<ScamList>>,
    /// Tilfeldig tall for denne økten, brukt av vernet mot gjenkjenning.
    pub seed: u32,
    /// Nettsteder som er lukket og skal glemmes.
    leftover: RefCell<Vec<String>>,
    pub store: RefCell<Store>,
    tabs: RefCell<Vec<Rc<Tab>>>,
    active: Cell<u64>,
    next_id: Cell<u64>,
    closed: RefCell<Vec<Page>>,
    pub http_ok: RefCell<HashSet<String>>,
    pub proceed: RefCell<HashSet<String>>,
    pub theme: Cell<Theme>,
    dpi: Cell<u32>,
    font: Cell<HFONT>,
    small: Cell<HFONT>,
    field_brush: Cell<HBRUSH>,
    hover: Cell<Hit>,
    pressed: Cell<Hit>,
    fullscreen: Cell<Option<(WINDOW_STYLE, WINDOWPLACEMENT)>>,
    filters_ready: Cell<bool>,
    started: Cell<bool>,
    updating: Cell<bool>,
    lost: Cell<Option<Instant>>,
    refilter_again: Cell<bool>,
    pub suggest: Suggest,
    /// Innstillingssiden venter på en ny hurtigtast.
    pub recording: Cell<bool>,
    /// Fanen der brukeren peker ut et element som skal skjules.
    pub picking: Cell<u64>,
    last_rule: RefCell<Option<String>>,
    spinning: Cell<bool>,
    tip: Cell<HWND>,
    tip_text: RefCell<Vec<u16>>,
    arg: RefCell<Option<String>>,
}

thread_local! {
    static APP: Cell<Option<&'static App>> = const { Cell::new(None) };
    static QUEUE: RefCell<Vec<Box<dyn FnOnce()>>> = const { RefCell::new(Vec::new()) };
}

pub fn app() -> &'static App {
    APP.get().expect("app")
}

/// Kjører noe fra meldingsløkken i stedet for midt i et kall fra WebView2.
pub fn defer(f: impl FnOnce() + 'static) {
    QUEUE.with_borrow_mut(|q| q.push(Box::new(f)));
    unsafe {
        let _ = PostMessageW(Some(app().hwnd), WM_DEFER, WPARAM(0), LPARAM(0));
    }
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn data_dir() -> PathBuf {
    local_dir().join("Nattugle")
}

fn local_dir() -> PathBuf {
    std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir)
}

fn engine_file(dir: &std::path::Path) -> PathBuf {
    dir.join(concat!("filters-", env!("CARGO_PKG_VERSION"), ".dat"))
}

fn scam_file(dir: &std::path::Path) -> PathBuf {
    dir.join(concat!("scam-", env!("CARGO_PKG_VERSION"), ".dat"))
}

fn pt(l: LPARAM) -> POINT {
    POINT { x: (l.0 & 0xffff) as i16 as i32, y: ((l.0 >> 16) & 0xffff) as i16 as i32 }
}

fn inside(r: &RECT, p: POINT) -> bool {
    p.x >= r.left && p.x < r.right && p.y >= r.top && p.y < r.bottom
}

fn system_dark() -> bool {
    let mut v = 1u32;
    let mut n = 4u32;
    unsafe {
        let _ = RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
            w!("AppsUseLightTheme"),
            RRF_RT_REG_DWORD,
            None,
            Some(&mut v as *mut u32 as *mut c_void),
            Some(&mut n),
        );
    }
    v == 0
}

/// Kjører filterbyggingen i en egen prosess, så minnet den bruker forsvinner etterpå.
fn rebuild_filters() -> bool {
    use std::os::windows::process::CommandExt;
    std::env::current_exe()
        .and_then(|e| std::process::Command::new(e).arg("--build-filters").creation_flags(CREATE_NO_WINDOW.0).status())
        .is_ok_and(|s| s.success())
}

fn download_lists(dir: &std::path::Path) -> usize {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
    }
    let lists = dir.join("lists");
    let _ = std::fs::create_dir_all(&lists);
    let mut n = 0;
    for l in block::LISTS {
        let tmp = lists.join(format!("{}.tmp", l.file));
        let ok = unsafe { URLDownloadToFileW(None, &HSTRING::from(l.url), &HSTRING::from(tmp.as_os_str()), 0, None) }.is_ok();
        let good = ok
            && std::fs::read(&tmp).is_ok_and(|b| block::looks_valid(&String::from_utf8_lossy(&b), block::bundled_text(l).len()));
        if good && std::fs::rename(&tmp, lists.join(l.file)).is_ok() {
            n += 1;
        } else {
            let _ = std::fs::remove_file(&tmp);
        }
    }
    n
}

pub fn run() {
    let arg = std::env::args().nth(1);
    let dir = data_dir();
    if arg.as_deref() == Some("--build-filters") {
        let _ = std::fs::create_dir_all(&dir);
        let ok = {
            let set = Store::open(dir.clone()).settings;
            block::build(&dir.join("lists"), &engine_file(&dir), &scam_file(&dir), &set.lists_off, &set.my_filters).is_ok()
        };
        std::process::exit(if ok { 0 } else { 1 });
    }
    unsafe {
        let _mutex = CreateMutexW(None, false, w!("NattugleBrowserSingleInstance"));
        if GetLastError() == ERROR_ALREADY_EXISTS {
            if let Ok(h) = FindWindowW(CLASS, None) {
                let text: Vec<u16> = arg.unwrap_or_default().encode_utf16().collect();
                let cds = COPYDATASTRUCT { dwData: 1, cbData: (text.len() * 2) as u32, lpData: text.as_ptr() as *mut c_void };
                let _ = SetForegroundWindow(h);
                SendMessageW(h, WM_COPYDATA, None, Some(LPARAM(&cds as *const _ as isize)));
                return;
            }
        }
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let mut token = 0;
        let input = GdiplusStartupInput { GdiplusVersion: 1, ..Default::default() };
        GdiplusStartup(&mut token, &input, std::ptr::null_mut());

        let inst: HINSTANCE = GetModuleHandleW(None).unwrap().into();
        let icon = LoadIconW(Some(inst), PCWSTR(1 as *const u16)).unwrap_or_default();
        let wc = WNDCLASSEXW {
            cbSize: size_of::<WNDCLASSEXW>() as u32,
            style: CS_DBLCLKS,
            lpfnWndProc: Some(wndproc),
            hInstance: inst,
            hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(),
            hIcon: icon,
            hIconSm: icon,
            lpszClassName: CLASS,
            ..Default::default()
        };
        RegisterClassExW(&wc);

        // De første utgavene het Vern. Ta med innstillinger, bokmerker og innlogginger derfra.
        store::migrate(&local_dir().join("Vern"), &dir);
        let store = Store::open(dir);
        let placed = store.settings.window;
        let (x, y, w, h) = match placed {
            Some((l, t, r, b, _)) if r - l > 300 && b - t > 200 => (l, t, r - l, b - t),
            _ => (CW_USEDEFAULT, CW_USEDEFAULT, 1280, 860),
        };
        let Ok(hwnd) = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            CLASS,
            w!("Nattugle"),
            WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
            x, y, w, h,
            None, None, Some(inst), None,
        ) else { return };

        let app: &'static App = Box::leak(Box::new(App {
            hwnd,
            edit: Cell::new(HWND::default()),
            env: RefCell::default(),
            blocker: RefCell::default(),
            scam: RefCell::default(),
            seed: std::hash::BuildHasher::hash_one(&std::collections::hash_map::RandomState::new(), 0u8) as u32,
            leftover: RefCell::default(),
            store: RefCell::new(store),
            tabs: RefCell::default(),
            active: Cell::new(0),
            next_id: Cell::new(1),
            closed: RefCell::default(),
            http_ok: RefCell::default(),
            proceed: RefCell::default(),
            theme: Cell::new(DARK),
            dpi: Cell::new(GetDpiForWindow(hwnd).max(96)),
            font: Cell::default(),
            small: Cell::default(),
            field_brush: Cell::default(),
            hover: Cell::new(Hit::None),
            pressed: Cell::new(Hit::None),
            fullscreen: Cell::new(None),
            filters_ready: Cell::new(false),
            started: Cell::new(false),
            updating: Cell::new(false),
            lost: Cell::new(None),
            refilter_again: Cell::new(false),
            suggest: Suggest::default(),
            recording: Cell::new(false),
            picking: Cell::new(0),
            last_rule: RefCell::default(),
            spinning: Cell::new(false),
            tip: Cell::default(),
            tip_text: RefCell::default(),
            arg: RefCell::new(arg),
        }));
        APP.set(Some(app));

        if let Ok(edit) = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            w!("EDIT"),
            None,
            WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS | WINDOW_STYLE(ES_AUTOHSCROLL as u32),
            0, 0, 10, 10,
            Some(hwnd), None, Some(inst), None,
        ) {
            app.edit.set(edit);
            let _ = SetWindowSubclass(edit, Some(editproc), 1, 0);
            SendMessageW(edit, EM_SETCUEBANNER, Some(WPARAM(1)), Some(LPARAM(w!("Søk eller skriv en adresse").as_ptr() as isize)));
        }
        app.make_tooltip();
        app.apply_theme();
        app.apply_dpi();
        let margins = MARGINS { cyTopHeight: 1, ..Default::default() };
        let _ = DwmExtendFrameIntoClientArea(hwnd, &margins);
        let _ = SetWindowPos(hwnd, None, 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER);
        let max = placed.is_some_and(|p| p.4);
        let _ = ShowWindow(hwnd, if max { SW_SHOWMAXIMIZED } else { SW_SHOWNORMAL });

        app.load_filters();
        app.create_env();
        SetTimer(Some(hwnd), TIMER_TICK, 15_000, None);
        SetTimer(Some(hwnd), TIMER_UPDATE, 30_000, None);

        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            let key = msg.message == WM_KEYDOWN || msg.message == WM_SYSKEYDOWN;
            if key && (msg.hwnd == hwnd || msg.hwnd == app.edit.get()) && app.shortcut(msg.wParam.0 as u16) {
                continue;
            }
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

impl App {
    pub fn px(&self, v: i32) -> i32 {
        v * self.dpi.get() as i32 / 96
    }

    pub fn scale(&self) -> f32 {
        self.dpi.get() as f32 / 96.0
    }

    pub fn small_font(&self) -> HFONT {
        self.small.get()
    }

    fn metrics(&self) -> Metrics {
        if self.fullscreen.get().is_some() {
            return Metrics { strip: 0, bar: 0, marks: 0, side: 0, btn: 0 };
        }
        let st = self.store.borrow();
        let s = &st.settings;
        let (strip, bar, btn) = [(34, 38, 30), (40, 44, 34), (46, 52, 40)][s.density as usize];
        let marks = match s.marks_bar.as_str() {
            "always" => true,
            "start" => self.current().is_some_and(|t| t.url.borrow().starts_with(pages::START)),
            _ => false,
        } && !st.bookmarks.is_empty();
        Metrics {
            strip: if s.side_tabs { 0 } else { self.px(strip) },
            bar: self.px(bar),
            marks: if marks { self.px(32) } else { 0 },
            side: if s.side_tabs { self.px(s.side_width) } else { 0 },
            btn: self.px(btn),
        }
    }

    pub fn repaint(&self) {
        unsafe {
            let _ = InvalidateRect(Some(self.hwnd), None, false);
        }
    }

    /// Holder lasteindikatoren i gang så lenge en synlig fane laster.
    pub fn spin(&self) {
        if !self.spinning.replace(true) {
            unsafe {
                SetTimer(Some(self.hwnd), TIMER_SPIN, 80, None);
            }
        }
    }

    // ---- oppstart ----

    fn load_filters(&'static self) {
        let dir = self.store.borrow().dir.clone();
        let file = engine_file(&dir);
        self.scam.replace(ScamList::load(&scam_file(&dir)));
        // Rydd bort filterfiler fra eldre utgaver.
        for f in std::fs::read_dir(&dir).into_iter().flatten().flatten().map(|f| f.path()) {
            let name = f.file_name().unwrap_or_default().to_string_lossy().into_owned();
            if (name.starts_with("filters-") || name.starts_with("scam-")) && name.ends_with(".dat") && f != file && f != scam_file(&dir) {
                let _ = std::fs::remove_file(f);
            }
        }
        if let Some(b) = Blocker::load(&file) {
            self.blocker.replace(Some(Rc::new(b)));
            self.filters_ready.set(true);
        } else {
            let hwnd = self.hwnd.0 as isize;
            std::thread::spawn(move || {
                let ok = rebuild_filters();
                unsafe {
                    let _ = PostMessageW(Some(HWND(hwnd as *mut c_void)), WM_FILTERS, WPARAM(ok as usize), LPARAM(0));
                }
            });
        }
    }

    fn filters_changed(&'static self) {
        self.updating.set(false);
        let file = engine_file(&self.store.borrow().dir);
        self.scam.replace(ScamList::load(&scam_file(&self.store.borrow().dir)));
        if let Some(b) = Blocker::load(&file) {
            self.blocker.replace(Some(Rc::new(b)));
        }
        let first = !self.filters_ready.replace(true);
        if first && self.blocker.borrow().is_none() {
            self.warn("Filterlistene kunne ikke lastes, så annonser og sporere blokkeres ikke. Start Nattugle på nytt for å prøve igjen.");
        }
        if self.refilter_again.take() {
            self.refilter();
        }
        self.start();
    }

    fn warn(&self, text: &str) {
        unsafe {
            MessageBoxW(Some(self.hwnd), &HSTRING::from(text), w!("Nattugle"), MB_OK | MB_ICONWARNING);
        }
    }

    /// Et spørsmål der Nei er det trygge og forvalgte svaret.
    pub fn ask(&self, title: &str, text: &str) -> bool {
        unsafe { MessageBoxW(Some(self.hwnd), &HSTRING::from(text), &HSTRING::from(title), MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2) == IDYES }
    }

    pub fn is_scam(&self, host: &str) -> bool {
        self.store.borrow().settings.scam_guard && self.scam.borrow().as_ref().is_some_and(|s| s.contains(host))
    }

    // ---- glemme nettsteder ----

    /// Domenene som er åpne i en fane.
    fn open_sites(&self) -> HashSet<String> {
        self.all()
            .iter()
            .flat_map(|t| {
                let mut v: Vec<String> = t.origins.borrow().iter().map(|o| scam::root(store::host(o)).to_string()).collect();
                v.push(scam::root(store::host(&t.url.borrow())).to_string());
                v
            })
            .collect()
    }

    /// Kalles når en fane er lukket. Selve slettingen skjer litt senere, så lukkingen aldri venter på den.
    fn forget_later(&'static self, origins: Vec<String>) {
        if !self.store.borrow().settings.forget_sites || origins.is_empty() {
            return;
        }
        self.leftover.borrow_mut().extend(origins);
        unsafe {
            SetTimer(Some(self.hwnd), TIMER_FORGET, 1500, None);
        }
    }

    fn forget_now(&'static self) {
        let origins = self.leftover.take();
        let open = self.open_sites();
        let mut gone: Vec<(String, String)> = vec![];
        for o in origins {
            let site = scam::root(store::host(&o)).to_string();
            if !open.contains(&site) && !self.store.borrow().settings.keep.contains(&site) {
                gone.push((site, o));
            }
        }
        let mut sites: Vec<String> = gone.iter().map(|g| g.0.clone()).collect();
        sites.sort();
        sites.dedup();
        for site in &sites {
            let ask = {
                let st = self.store.borrow();
                st.settings.logins.contains(site) && !st.settings.not_keep.contains(site)
            };
            if ask {
                let keep = self.ask("Husk innloggingen?", &format!("Du har logget inn på {site}.\n\nVil du fortsatt være innlogget neste gang? Svarer du nei, glemmer Nattugle nettstedet hver gang du lukker det."));
                self.change(|s| {
                    if keep { s.keep.insert(site.clone()) } else { s.not_keep.insert(site.clone()) };
                });
                self.send_state();
            }
        }
        {
            let st = self.store.borrow();
            gone.retain(|g| !st.settings.keep.contains(&g.0));
        }
        if gone.is_empty() {
            return;
        }
        let Some(v) = self.all().iter().find_map(|t| t.view()) else {
            // Ingen side er åpen akkurat nå. Prøv igjen ved neste runde.
            self.leftover.borrow_mut().extend(gone.into_iter().map(|g| g.1));
            return;
        };
        for (_, o) in &gone {
            let args = serde_json::json!({"origin": o, "storageTypes": "all"}).to_string();
            unsafe {
                let _ = v.CallDevToolsProtocolMethod(w!("Storage.clearDataForOrigin"), &HSTRING::from(args), None::<&ICoreWebView2CallDevToolsProtocolMethodCompletedHandler>);
            }
        }
        // Informasjonskapsler gjelder hele domenet. Ta også dem fra nettsteder brukeren aldri har besøkt, altså sporere.
        let gone: HashSet<String> = gone.into_iter().map(|g| g.0).collect();
        let Some(m) = v.cast::<ICoreWebView2_2>().ok().and_then(|v| unsafe { v.CookieManager() }.ok()) else { return };
        let man = m.clone();
        let handler = GetCookiesCompletedHandler::create(Box::new(move |_, list| {
            let Some(list) = list else { return Ok(()) };
            let (open, visited, keep, logins) = {
                let st = self.store.borrow();
                let visited: HashSet<String> = st.history.iter().map(|p| scam::root(store::host(&p.url)).to_string()).collect();
                let logins: HashSet<String> = st.settings.logins.difference(&st.settings.not_keep).cloned().collect();
                (self.open_sites(), visited, st.settings.keep.clone(), logins)
            };
            let mut n = 0;
            unsafe {
                list.Count(&mut n)?;
                for i in 0..n {
                    let c = list.GetValueAtIndex(i)?;
                    let domain = get(|p| c.Domain(p));
                    let site = scam::root(domain.trim_start_matches('.'));
                    let known = open.contains(site) || keep.contains(site);
                    // Uten historikk vet vi ikke hva som er besøkt. La innlogginger brukeren ikke er spurt om, være i fred.
                    let unknown = !visited.contains(site) && !logins.contains(site);
                    if !known && (gone.contains(site) || unknown) {
                        let _ = man.DeleteCookie(&c);
                    }
                }
            }
            Ok(())
        }));
        unsafe {
            let _ = m.GetCookies(PCWSTR::null(), &handler);
        }
    }

    fn create_env(&'static self) {
        let opts = CoreWebView2EnvironmentOptions::default();
        unsafe {
            opts.set_language("nb-NO".into());
            opts.set_target_compatible_browser_version("120.0.2210.55".into());
            // Krasjrapporter blir liggende lokalt og sendes ikke til Microsoft.
            opts.set_is_custom_crash_reporting_enabled(true);
            opts.set_additional_browser_arguments(
                "--renderer-process-limit=4 --no-pings --disable-domain-reliability \
                 --force-webrtc-ip-handling-policy=default_public_interface_only"
                    .into(),
            );
        }
        let opts: ICoreWebView2EnvironmentOptions = opts.into();
        let folder = HSTRING::from(self.store.borrow().dir.join("web").as_os_str());
        let handler = CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(move |hr, env| {
            match (hr, env) {
                (Ok(()), Some(env)) => {
                    self.env.replace(Some(env));
                    self.start();
                }
                (e, _) => self.no_engine(&format!("{:?}", e.err())),
            }
            Ok(())
        }));
        if let Err(e) = unsafe { CreateCoreWebView2EnvironmentWithOptions(PCWSTR::null(), &folder, &opts, &handler) } {
            self.no_engine(&e.to_string());
        }
    }

    fn no_engine(&'static self, why: &str) {
        let text = format!("Nattugle trenger Microsoft Edge WebView2, som følger med Windows 11 og de fleste Windows 10-maskiner. Den ble ikke funnet her, eller den lot seg ikke starte.\n\nVil du åpne Microsofts nedlastingsside?\n\n({why})");
        unsafe {
            if MessageBoxW(Some(self.hwnd), &HSTRING::from(text), w!("Nattugle"), MB_YESNO | MB_ICONWARNING) == IDYES {
                ShellExecuteW(None, w!("open"), w!("https://developer.microsoft.com/microsoft-edge/webview2/"), None, None, SW_SHOWNORMAL);
            }
        }
        // Vis fanene likevel, så brukeren ser at de er trygge.
        if !self.started.replace(true) {
            self.open_first_tabs();
        }
    }

    fn start(&'static self) {
        if self.env.borrow().is_none() || !self.filters_ready.get() {
            return;
        }
        if self.started.replace(true) {
            self.activate(self.active.get());
            return;
        }
        self.open_first_tabs();
    }

    fn open_first_tabs(&'static self) {
        let restore = self.store.borrow().settings.restore;
        let mut s = self.store.borrow().load_session();
        self.forget_later(std::mem::take(&mut s.leftover));
        if !restore {
            let closed = s.tabs.iter().filter(|p| !p.pinned).filter_map(|p| origin(&p.url)).filter(|o| !pages::is_internal(&format!("{o}/"))).collect();
            self.forget_later(closed);
            // Festede faner er alltid med.
            s.tabs.retain(|p| p.pinned);
            s.active = 0;
        }
        for p in &s.tabs {
            let t = self.insert_tab(&p.url, None);
            t.pinned.set(p.pinned);
            t.origins.borrow_mut().extend(origin(&p.url).filter(|_| !pages::is_internal(&p.url)));
            *t.title.borrow_mut() = p.title.clone();
        }
        let arg = self.arg.take();
        if arg.is_some() || s.tabs.is_empty() || !restore {
            let url = arg.map_or_else(|| self.home(), |a| self.store.borrow().resolve(&a));
            let t = self.insert_tab(&url, None);
            self.activate(t.id);
        } else {
            let id = self.tabs.borrow()[s.active.min(s.tabs.len() - 1)].id;
            self.activate(id);
        }
    }

    /// Nettlesermotoren krasjet: start den igjen og åpne den aktive fanen på nytt.
    pub fn engine_lost(&'static self) {
        if self.env.take().is_none() {
            return;
        }
        for t in self.all() {
            t.discard();
        }
        // Krasjer den på nytt med en gang, stopper vi opp i stedet for å gå i ring.
        if self.lost.replace(Some(Instant::now())).is_some_and(|t| t.elapsed() < Duration::from_secs(30)) {
            self.warn("Nettlesermotoren stoppet flere ganger på rad. Trykk OK for å prøve igjen.");
        }
        self.create_env();
    }

    // ---- faner ----

    fn all(&self) -> Vec<Rc<Tab>> {
        self.tabs.borrow().clone()
    }

    pub fn tab(&self, id: u64) -> Option<Rc<Tab>> {
        self.tabs.borrow().iter().find(|t| t.id == id).cloned()
    }

    pub fn active_id(&self) -> u64 {
        self.active.get()
    }

    fn current(&self) -> Option<Rc<Tab>> {
        self.tab(self.active.get())
    }

    fn index(&self, id: u64) -> Option<usize> {
        self.tabs.borrow().iter().position(|t| t.id == id)
    }

    pub fn insert_tab(&self, url: &str, after: Option<u64>) -> Rc<Tab> {
        let id = self.next_id.replace(self.next_id.get() + 1);
        let t = Tab::new(id, url, "");
        let pinned = self.tabs.borrow().iter().filter(|t| t.pinned.get()).count();
        let at = after.and_then(|a| self.index(a)).map(|i| (i + 1).max(pinned)).unwrap_or(self.tabs.borrow().len());
        self.tabs.borrow_mut().insert(at, t.clone());
        t
    }

    fn open_tab(&'static self, url: &str) {
        let t = self.insert_tab(url, None);
        self.activate(t.id);
    }

    fn home(&self) -> String {
        let st = self.store.borrow();
        let h = st.settings.home.trim();
        if h.is_empty() { pages::START.into() } else { st.resolve(h) }
    }

    fn new_tab(&'static self) {
        let url = if self.store.borrow().settings.newtab_home { self.home() } else { pages::START.into() };
        self.open_tab(&url);
        self.focus_field();
    }

    /// Åpner en av Nattugles egne sider, eller går til den hvis den alt er åpen.
    fn open_page(&'static self, url: &str) {
        match self.all().iter().find(|t| t.url.borrow().starts_with(url)) {
            Some(t) => self.activate(t.id),
            None => self.open_tab(url),
        }
    }

    pub fn activate(&'static self, id: u64) {
        let Some(t) = self.tab(id) else { return };
        let old = self.active.replace(id);
        if old != id {
            if let Some(o) = self.tab(old) {
                o.last_active.set(Instant::now());
                self.set_level(&o, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW);
            }
        }
        t.last_active.set(Instant::now());
        self.recording.set(false);
        self.suggest.close();
        if t.view().is_none() {
            t.create(Open::Current);
        }
        self.layout();
        self.url_changed(id);
        self.show_active();
        if let Some(c) = t.ctl() {
            unsafe {
                let _ = c.MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
            }
        }
    }

    fn set_level(&self, t: &Tab, level: COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL) {
        if let Some(v) = t.view().and_then(|v| v.cast::<ICoreWebView2_19>().ok()) {
            unsafe {
                let _ = v.SetMemoryUsageTargetLevel(level);
            }
        }
    }

    /// Viser den aktive fanen og skjuler resten.
    pub fn show_active(&self) {
        let minimized = unsafe { IsIconic(self.hwnd).as_bool() };
        let bounds = self.content();
        for t in self.all() {
            let Some(c) = t.ctl() else { continue };
            let on = t.id == self.active.get() && !minimized;
            unsafe {
                if on {
                    if t.suspended.replace(false) {
                        if let Some(v) = t.view().and_then(|v| v.cast::<ICoreWebView2_3>().ok()) {
                            let _ = v.Resume();
                        }
                    }
                    self.set_level(&t, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL);
                    let _ = c.SetBounds(bounds);
                }
                let _ = c.SetIsVisible(on);
            }
        }
        self.repaint();
    }

    pub fn close_tab(&'static self, id: u64) {
        let Some(i) = self.index(id) else { return };
        let t = self.tabs.borrow_mut().remove(i);
        let url = t.url.borrow().clone();
        if !pages::is_internal(&url) {
            self.closed.borrow_mut().push(Page { url, title: t.title.borrow().clone(), time: 0, pinned: false });
        }
        t.discard();
        let origins: Vec<String> = t.origins.borrow().iter().cloned().collect();
        self.forget_later(origins);
        if self.tabs.borrow().is_empty() {
            unsafe {
                let _ = PostMessageW(Some(self.hwnd), WM_CLOSE, WPARAM(0), LPARAM(0));
            }
            return;
        }
        if self.active.get() == id {
            let n = self.tabs.borrow().len();
            let next = self.tabs.borrow()[i.min(n - 1)].id;
            self.activate(next);
        }
        self.repaint();
    }

    fn step_tab(&'static self, d: i32) {
        let n = self.tabs.borrow().len() as i32;
        if let Some(i) = self.index(self.active.get()) {
            let id = self.tabs.borrow()[(i as i32 + d).rem_euclid(n) as usize].id;
            self.activate(id);
        }
    }

    /// Kjøres jevnlig: bakgrunnsfaner fryses etter ett minutt og kastes etter valgt tid.
    fn tick(&self) {
        let limit = self.store.borrow().settings.sleep_minutes as u64 * 60;
        for t in self.all() {
            if t.id == self.active.get() || t.audio.get() || t.view().is_none() || t.creating.get() {
                continue;
            }
            let idle = t.last_active.get().elapsed();
            if limit > 0 && idle >= Duration::from_secs(limit) && !t.dirty.get() {
                t.discard();
                self.repaint();
            } else if idle >= Duration::from_secs(60) && !t.suspended.get() && !t.loading.get() {
                if let Some(v) = t.view().and_then(|v| v.cast::<ICoreWebView2_3>().ok()) {
                    let id = t.id;
                    let h = TrySuspendCompletedHandler::create(Box::new(move |_, ok| {
                        if let Some(t) = app().tab(id) {
                            t.suspended.set(ok && app().active_id() != id);
                        }
                        Ok(())
                    }));
                    unsafe {
                        let _ = v.TrySuspend(&h);
                    }
                }
            }
        }
        self.save_state();
    }

    /// Prøver på nytt hvis noe ikke lot seg glemme sist.
    fn retry_forget(&'static self) {
        if !self.leftover.borrow().is_empty() {
            self.forget_now();
        }
    }

    fn save_state(&self) {
        if !self.started.get() || self.tabs.borrow().is_empty() {
            self.store.borrow_mut().save();
            return;
        }
        let tabs: Vec<Page> = self.tabs.borrow().iter().map(|t| Page { url: t.url.borrow().clone(), title: t.title.borrow().clone(), time: 0, pinned: t.pinned.get() }).collect();
        let active = self.index(self.active.get()).unwrap_or(0);
        let leftover = self.leftover.borrow().clone();
        let mut s = self.store.borrow_mut();
        s.save_session(&Session { tabs, active, leftover });
        s.save();
    }

    // ---- filteroppdatering ----

    fn update_filters(&self, force: bool) {
        let dir = self.store.borrow().dir.clone();
        let stamp = dir.join("filters-updated");
        let fresh = std::fs::metadata(&stamp).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|d| d < Duration::from_secs(2 * 86400));
        if !self.filters_ready.get() || (fresh && !force) || self.updating.replace(true) {
            return;
        }
        let hwnd = self.hwnd.0 as isize;
        std::thread::spawn(move || {
            let n = download_lists(&dir);
            let ok = n > 0 && rebuild_filters();
            if ok && n == block::LISTS.len() {
                let _ = std::fs::write(&stamp, b"");
            }
            // lparam 1: brukeren ba om det selv og skal ha svar
            unsafe {
                let _ = PostMessageW(Some(HWND(hwnd as *mut c_void)), WM_FILTERS, WPARAM(ok as usize), LPARAM(if force { 1 + n as isize } else { 0 }));
            }
        });
    }

    // ---- adressefelt ----

    pub fn url_changed(&self, id: u64) {
        if id == self.active.get() {
            if unsafe { GetFocus() } != self.edit.get() {
                self.show_url();
            }
            self.layout(); // bokmerkelinjen kan komme og gå med startsiden
        }
        self.repaint();
    }

    fn full_url(&self) -> String {
        let url = self.current().map(|t| t.url.borrow().clone()).unwrap_or_default();
        if pages::is_internal(&url) { String::new() } else { url }
    }

    fn show_url(&self) {
        let full = self.full_url();
        let short = match full.strip_prefix("https://") {
            Some(s) if !self.store.borrow().settings.full_url => {
                let s = s.strip_prefix("www.").unwrap_or(s);
                if s.matches('/').count() == 1 { s.trim_end_matches('/') } else { s }
            }
            _ => &full,
        };
        unsafe {
            let _ = SetWindowTextW(self.edit.get(), &HSTRING::from(short));
        }
    }

    fn field_text(&self) -> String {
        unsafe {
            let mut b = vec![0u16; GetWindowTextLengthW(self.edit.get()) as usize + 1];
            let n = GetWindowTextW(self.edit.get(), &mut b) as usize;
            String::from_utf16_lossy(&b[..n])
        }
    }

    fn focus_field(&self) {
        unsafe {
            if GetFocus() != self.edit.get() {
                let _ = SetFocus(Some(self.edit.get()));
                let _ = SetWindowTextW(self.edit.get(), &HSTRING::from(self.full_url()));
            }
            SendMessageW(self.edit.get(), EM_SETSEL, Some(WPARAM(0)), Some(LPARAM(-1)));
        }
    }

    fn focus_page(&self) {
        unsafe {
            let _ = SetFocus(Some(self.hwnd));
            if let Some(c) = self.current().and_then(|t| t.ctl()) {
                let _ = c.MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
            }
        }
    }

    fn submit(&'static self) {
        let text = self.field_text();
        if !text.trim().is_empty() {
            self.go(&text);
        }
    }

    pub fn go(&'static self, text: &str) {
        let url = self.store.borrow().resolve(text);
        self.suggest.close();
        self.focus_page();
        if let Some(t) = self.current() {
            t.navigate(&url);
        }
        self.show_url();
    }

    fn suggest_for(&self, typed: &str) {
        self.suggest.update(self, typed, self.places().field);
    }

    fn autocomplete(&self) {
        let typed = self.field_text();
        let (mut a, mut b) = (0u32, 0u32);
        unsafe {
            SendMessageW(self.edit.get(), EM_GETSEL, Some(WPARAM(&mut a as *mut u32 as usize)), Some(LPARAM(&mut b as *mut u32 as isize)));
            let n = typed.encode_utf16().count();
            if a != b || a as usize != n {
                return;
            }
            if let Some(full) = self.store.borrow().complete(&typed) {
                let _ = SetWindowTextW(self.edit.get(), &HSTRING::from(&full));
                SendMessageW(self.edit.get(), EM_SETSEL, Some(WPARAM(n)), Some(LPARAM(-1)));
                self.suggest.completed(&full);
            }
        }
    }

    // ---- handlinger ----

    fn reload(&'static self) {
        let Some(t) = self.current() else { return };
        match t.view() {
            Some(v) => unsafe {
                let _ = if t.loading.get() { v.Stop() } else { v.Reload() };
            },
            None => t.create(Open::Current),
        }
    }

    fn history_step(&self, back: bool) {
        if let Some(v) = self.current().and_then(|t| t.view()) {
            unsafe {
                let _ = if back { v.GoBack() } else { v.GoForward() };
            }
        }
    }

    fn toggle_bookmark(&self) {
        if let Some(t) = self.current() {
            let url = t.url.borrow().clone();
            if !pages::is_internal(&url) {
                self.store.borrow_mut().toggle_bookmark(&url, &t.label());
                self.layout();
            }
        }
    }

    fn toggle_pin(&'static self, id: u64) {
        let Some(t) = self.tab(id) else { return };
        t.pinned.set(!t.pinned.get());
        // Festede faner står alltid først.
        self.tabs.borrow_mut().sort_by_key(|t| !t.pinned.get());
        self.repaint();
    }

    fn toggle_mute(&self, id: u64) {
        let Some(t) = self.tab(id) else { return };
        t.muted.set(!t.muted.get());
        if let Some(v) = t.view() {
            t.set_muted(&v, t.muted.get());
        }
        self.repaint();
    }

    fn toggle_shield(&'static self) {
        let Some(t) = self.current() else { return };
        let url = t.url.borrow().clone();
        if pages::is_internal(&url) {
            return;
        }
        let site = store::site(&url).to_string();
        self.change(|s| {
            if !s.allow.remove(&site) {
                s.allow.insert(site.clone());
            }
        });
        self.send_state();
        t.navigate(&url);
        self.repaint();
    }

    fn pick(&self) {
        if let Some(t) = self.current().filter(|t| !pages::is_internal(&t.url.borrow())) {
            self.picking.set(t.id);
            t.pick_element();
            self.focus_page();
        }
    }

    pub fn add_rule(&'static self, rule: String) {
        self.change(|s| {
            if !s.my_filters.is_empty() && !s.my_filters.ends_with('\n') {
                s.my_filters.push('\n');
            }
            s.my_filters.push_str(&rule);
            s.my_filters.push('\n');
        });
        self.last_rule.replace(Some(rule));
        self.refilter();
    }

    /// Angrer den siste regelen, men bare for nettstedet den gjelder.
    pub fn undo_rule(&'static self, host: &str) {
        let Some(rule) = self.last_rule.take().filter(|r| r.starts_with(&format!("{host}##"))) else { return };
        self.change(|s| s.my_filters = s.my_filters.lines().filter(|l| *l != rule).map(|l| format!("{l}\n")).collect());
        self.refilter();
    }

    // ---- innstillinger ----

    /// Tar imot én endring fra innstillingssiden og bruker den med en gang.
    pub fn set(&'static self, key: &str, value: serde_json::Value) {
        {
            let mut s = self.store.borrow_mut();
            if !s.settings.set(key, value) {
                drop(s);
                return self.send_state();
            }
            s.touch();
        }
        self.apply_settings(Some(key));
    }

    pub fn reset(&'static self) {
        self.change(|s| {
            let old = std::mem::take(s);
            s.my_filters = old.my_filters;
            s.allow = old.allow;
            s.keep = old.keep;
            s.not_keep = old.not_keep;
            s.logins = old.logins;
            s.fingerprint_off = old.fingerprint_off;
            s.total_blocked = old.total_blocked;
            s.window = old.window;
        });
        self.apply_settings(None);
        self.send_state();
    }

    fn apply_settings(&'static self, key: Option<&str>) {
        let is = |keys: &[&str]| key.is_none_or(|k| keys.contains(&k));
        if is(&["mode", "base", "accent"]) {
            self.apply_theme();
        }
        if is(&["density"]) {
            self.apply_dpi();
        }
        if is(&["mode", "strict", "smartscreen", "save_passwords"]) {
            for t in self.all() {
                if let Some(v) = t.view() {
                    t.apply_prefs(self, &v);
                }
            }
        }
        if is(&["lists_off", "my_filters"]) {
            self.refilter();
        }
        if is(&["full_url"]) {
            self.show_url();
        }
        self.layout();
    }

    /// Sender innstillingene til innstillingssiden når de er endret et annet sted.
    fn send_state(&self) {
        let set = serde_json::json!({"t": "state", "settings": self.store.borrow().settings});
        for t in self.all().iter().filter(|t| t.url.borrow().starts_with(pages::SETTINGS)) {
            t.post(set.clone());
        }
    }

    fn refilter(&'static self) {
        if self.updating.replace(true) {
            self.refilter_again.set(true);
            return;
        }
        let mut s = self.store.borrow_mut();
        s.touch();
        s.save(); // byggeprosessen leser innstillingene fra disk
        drop(s);
        let hwnd = self.hwnd.0 as isize;
        std::thread::spawn(move || {
            let ok = rebuild_filters();
            unsafe {
                let _ = PostMessageW(Some(HWND(hwnd as *mut c_void)), WM_FILTERS, WPARAM(ok as usize), LPARAM(-1));
            }
        });
    }

    fn reopen(&'static self) {
        if let Some(p) = self.closed.borrow_mut().pop() {
            defer(move || self.open_tab(&p.url));
        }
    }

    pub fn set_fullscreen(&self, on: bool) {
        unsafe {
            match (on, self.fullscreen.get()) {
                (true, None) => {
                    let style = WINDOW_STYLE(GetWindowLongPtrW(self.hwnd, GWL_STYLE) as u32);
                    let mut wp = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
                    let _ = GetWindowPlacement(self.hwnd, &mut wp);
                    self.fullscreen.set(Some((style, wp)));
                    let mut mi = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
                    let _ = GetMonitorInfoW(MonitorFromWindow(self.hwnd, MONITOR_DEFAULTTONEAREST), &mut mi);
                    let r = mi.rcMonitor;
                    SetWindowLongPtrW(self.hwnd, GWL_STYLE, (WS_POPUP | WS_VISIBLE | WS_CLIPCHILDREN).0 as isize);
                    let _ = SetWindowPos(self.hwnd, Some(HWND_TOP), r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_FRAMECHANGED);
                }
                (false, Some((style, wp))) => {
                    self.fullscreen.set(None);
                    SetWindowLongPtrW(self.hwnd, GWL_STYLE, (style | WS_VISIBLE).0 as isize);
                    let _ = SetWindowPlacement(self.hwnd, &wp);
                    let _ = SetWindowPos(self.hwnd, None, 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER);
                }
                _ => return,
            }
        }
        self.layout();
    }

    pub fn pressed_combo(&self, key: u16) -> Option<String> {
        let down = |k: VIRTUAL_KEY| unsafe { GetKeyState(k.0 as i32) } < 0;
        keys::combo(key, down(VK_CONTROL), down(VK_SHIFT), down(VK_MENU))
    }

    /// Returnerer true når tasten er brukt. Alt annet (Ctrl+F, Ctrl+P, zoom, F12 …) tar WebView2 seg av.
    pub fn shortcut(&'static self, key: u16) -> bool {
        let Some(combo) = self.pressed_combo(key) else { return false };
        if let Some(id) = keys::action(&combo, &self.store.borrow().settings.keys) {
            defer(move || self.act(id));
            return true;
        }
        if let Some(n) = combo.strip_prefix("Ctrl+").and_then(|k| k.parse::<usize>().ok()).filter(|n| (1..=9).contains(n)) {
            let tabs = self.tabs.borrow();
            if let Some(id) = (if n == 9 { tabs.last() } else { tabs.get(n - 1) }).map(|t| t.id) {
                defer(move || self.activate(id));
            }
            return true;
        }
        false
    }

    /// Alle handlinger som kan ligge på en tast eller en knapp.
    fn act(&'static self, id: &str) {
        match id {
            "newtab" => self.new_tab(),
            "close" => self.close_tab(self.active.get()),
            "reopen" => self.reopen(),
            "next" => self.step_tab(1),
            "prev" => self.step_tab(-1),
            "pin" => self.toggle_pin(self.active.get()),
            "mute" => self.toggle_mute(self.active.get()),
            "address" => self.focus_field(),
            "back" => self.history_step(true),
            "forward" => self.history_step(false),
            "reload" => self.reload(),
            "home" => {
                let url = self.home();
                if let Some(t) = self.current() {
                    t.navigate(&url);
                }
            }
            "bookmark" => self.toggle_bookmark(),
            "marksbar" => {
                let on = self.store.borrow().settings.marks_bar == "always";
                self.set("marks_bar", if on { "never" } else { "always" }.into());
                self.send_state();
            }
            "sidetabs" => {
                let on = self.store.borrow().settings.side_tabs;
                self.set("side_tabs", (!on).into());
                self.send_state();
            }
            "history" => self.open_page(pages::HISTORY),
            "downloads" => self.downloads(),
            "hide" => self.pick(),
            "shield" => self.toggle_shield(),
            "settings" => self.open_page(pages::SETTINGS),
            "fullscreen" => self.set_fullscreen(self.fullscreen.get().is_none()),
            _ => {}
        }
    }

    fn downloads(&self) {
        if let Some(v) = self.current().and_then(|t| t.view()).and_then(|v| v.cast::<ICoreWebView2_9>().ok()) {
            unsafe {
                let _ = v.OpenDefaultDownloadDialog();
            }
        }
    }

    fn profile(&self) -> Option<ICoreWebView2Profile2> {
        let v = self.all().iter().find_map(|t| t.view())?;
        unsafe { v.cast::<ICoreWebView2_13>().ok()?.Profile().ok()?.cast().ok() }
    }

    fn clear_data(&self, done: impl FnOnce(bool) + 'static) {
        let mut s = self.store.borrow_mut();
        s.history.clear();
        s.touch();
        s.save();
        drop(s);
        self.closed.borrow_mut().clear();
        match self.profile() {
            Some(p) => unsafe {
                let h = ClearBrowsingDataCompletedHandler::create(Box::new(move |hr| {
                    let ok = hr.is_ok();
                    defer(move || done(ok));
                    Ok(())
                }));
                let _ = p.ClearBrowsingDataAll(&h);
            },
            None => done(false),
        }
    }

    /// Eget minne for Nattugle og alle WebView2-prosessene, i MB.
    fn memory(&self) -> u64 {
        let mut pids = vec![unsafe { GetCurrentProcessId() }];
        if let Some(e) = self.env.borrow().as_ref().and_then(|e| e.cast::<ICoreWebView2Environment8>().ok()) {
            unsafe {
                if let Ok(list) = e.GetProcessInfos() {
                    let mut n = 0;
                    let _ = list.Count(&mut n);
                    for i in 0..n {
                        let mut pid = 0;
                        if list.GetValueAtIndex(i).and_then(|p| p.ProcessId(&mut pid)).is_ok() {
                            pids.push(pid as u32);
                        }
                    }
                }
            }
        }
        pids.iter()
            .map(|&pid| unsafe {
                let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return 0 };
                // Samme tall som Oppgavebehandling viser. Eldre Windows kjenner ikke feltet.
                let mut c = PROCESS_MEMORY_COUNTERS_EX2::default();
                let get = |c: &mut PROCESS_MEMORY_COUNTERS_EX2, size| GetProcessMemoryInfo(h, c as *mut _ as *mut PROCESS_MEMORY_COUNTERS, size as u32).is_ok();
                let new = get(&mut c, size_of::<PROCESS_MEMORY_COUNTERS_EX2>());
                if !new {
                    get(&mut c, size_of::<PROCESS_MEMORY_COUNTERS_EX>());
                }
                let _ = CloseHandle(h);
                if new { c.PrivateWorkingSetSize as u64 } else { c.PrivateUsage as u64 }
            })
            .sum::<u64>()
            >> 20
    }

    // ---- menyer ----

    unsafe fn popup(&self, menu: HMENU, r: RECT) -> usize {
        self.popup_at(menu, POINT { x: r.right, y: r.bottom + self.px(4) }, TPM_RIGHTALIGN)
    }

    unsafe fn popup_at(&self, menu: HMENU, mut p: POINT, align: TRACK_POPUP_MENU_FLAGS) -> usize {
        let _ = ClientToScreen(self.hwnd, &mut p);
        let _ = SetForegroundWindow(self.hwnd);
        let id = TrackPopupMenu(menu, TPM_RETURNCMD | TPM_TOPALIGN | align, p.x, p.y, None, self.hwnd, None).0 as usize;
        let _ = DestroyMenu(menu);
        id
    }

    /// Menytekst med hurtigtasten brukeren har valgt.
    fn keyed(&self, text: &str, action: &str) -> String {
        let st = self.store.borrow();
        let k = keys::shown(keys::current(action, &st.settings.keys));
        if k.is_empty() { text.into() } else { format!("{text}\t{k}") }
    }

    unsafe fn marks_items(&self, from: usize) -> Option<HMENU> {
        let m = CreatePopupMenu().ok()?;
        let st = self.store.borrow();
        for (i, b) in st.bookmarks.iter().enumerate().skip(from).take(100) {
            let t: String = if b.title.is_empty() { &b.url } else { &b.title }.chars().take(60).collect();
            item(m, 1000 + i, &t, false);
        }
        if st.bookmarks.is_empty() {
            let _ = AppendMenuW(m, MF_STRING | MF_GRAYED, 0, w!("Ingen bokmerker ennå"));
        }
        Some(m)
    }

    fn open_mark(&'static self, i: usize, new_tab: bool) {
        let Some(url) = self.store.borrow().bookmarks.get(i).map(|b| b.url.clone()) else { return };
        match self.current() {
            Some(t) if !new_tab => t.navigate(&url),
            _ => self.open_tab(&url),
        }
    }

    fn marks_menu(&'static self, r: RECT, from: usize) {
        unsafe {
            let Some(m) = self.marks_items(from) else { return };
            let n = self.popup(m, r);
            if n >= 1000 {
                self.open_mark(n - 1000, false);
            }
        }
    }

    fn mark_menu(&'static self, i: usize, p: POINT) {
        unsafe {
            let Ok(m) = CreatePopupMenu() else { return };
            item(m, 1, "Åpne i ny fane", false);
            item(m, 2, "Flytt til venstre", false);
            item(m, 3, "Flytt til høyre", false);
            line(m);
            item(m, 4, "Slett bokmerket", false);
            let n = self.popup_at(m, p, TPM_LEFTALIGN);
            if n == 1 {
                return self.open_mark(i, true);
            }
            let mut s = self.store.borrow_mut();
            let len = s.bookmarks.len();
            match n {
                2 if i > 0 && i < len => s.bookmarks.swap(i, i - 1),
                3 if i + 1 < len => s.bookmarks.swap(i, i + 1),
                4 if i < len => {
                    s.bookmarks.remove(i);
                }
                _ => return,
            }
            s.touch();
        }
        self.layout();
    }

    fn tab_menu(&'static self, i: usize, p: POINT) {
        let Some(t) = self.tabs.borrow().get(i).cloned() else { return };
        unsafe {
            let Ok(m) = CreatePopupMenu() else { return };
            let side = self.store.borrow().settings.side_tabs;
            item(m, 1, &self.keyed("Ny fane", "newtab"), false);
            item(m, 2, "Dupliser", false);
            item(m, 3, &self.keyed(if t.pinned.get() { "Løsne fanen" } else { "Fest fanen" }, "pin"), false);
            item(m, 4, &self.keyed(if t.muted.get() { "Slå på lyden" } else { "Demp lyden" }, "mute"), false);
            line(m);
            item(m, 5, &self.keyed("Lukk", "close"), false);
            item(m, 6, "Lukk alle andre", false);
            item(m, 7, if side { "Lukk alle under" } else { "Lukk alle til høyre" }, false);
            item(m, 8, &self.keyed("Åpne lukket fane igjen", "reopen"), false);
            line(m);
            item(m, 9, &self.keyed("Faner på siden", "sidetabs"), side);
            let close = |f: &dyn Fn(usize, &Rc<Tab>) -> bool| {
                for (_, x) in self.all().iter().enumerate().filter(|(n, x)| !x.pinned.get() && f(*n, x)) {
                    self.close_tab(x.id);
                }
            };
            match self.popup_at(m, p, TPM_LEFTALIGN) {
                1 => self.new_tab(),
                2 => {
                    let url = t.url.borrow().clone();
                    let n = self.insert_tab(&url, Some(t.id));
                    self.activate(n.id);
                }
                3 => self.toggle_pin(t.id),
                4 => self.toggle_mute(t.id),
                5 => self.close_tab(t.id),
                6 => {
                    self.activate(t.id);
                    close(&|_, x| x.id != t.id);
                }
                7 => {
                    let at = self.index(t.id).unwrap_or(usize::MAX);
                    close(&|n, _| n > at);
                }
                8 => self.reopen(),
                9 => self.act("sidetabs"),
                _ => {}
            }
        }
    }

    /// Høyreklikk på verktøylinjen eller den tomme delen av fanelinjen.
    fn bar_menu(&'static self, p: POINT) {
        unsafe {
            let Ok(m) = CreatePopupMenu() else { return };
            let set = self.store.borrow().settings.clone();
            for (i, (id, name)) in BUTTONS.iter().enumerate().filter(|(_, b)| !["field", "menu"].contains(&b.0)) {
                item(m, 100 + i, name, set.toolbar.iter().any(|t| t == id));
            }
            line(m);
            item(m, 1, &self.keyed("Bokmerkelinje", "marksbar"), set.marks_bar == "always");
            item(m, 2, &self.keyed("Faner på siden", "sidetabs"), set.side_tabs);
            line(m);
            item(m, 3, &self.keyed("Tilpass Nattugle …", "settings"), false);
            match self.popup_at(m, p, TPM_LEFTALIGN) {
                1 => self.act("marksbar"),
                2 => self.act("sidetabs"),
                3 => self.act("settings"),
                n if n >= 100 => {
                    let id = BUTTONS[n - 100].0;
                    let mut list = set.toolbar;
                    match list.iter().position(|t| t == id) {
                        Some(at) => {
                            list.remove(at);
                        }
                        None => {
                            // Navigasjonsknapper hører hjemme før adressefeltet, resten foran menyen.
                            let before = if ["back", "forward", "reload", "home"].contains(&id) { "field" } else { "menu" };
                            let at = list.iter().position(|t| t == before).unwrap_or(list.len());
                            list.insert(at, id.into());
                        }
                    }
                    self.set("toolbar", serde_json::json!(list));
                    self.send_state();
                }
                _ => {}
            }
        }
    }

    fn main_menu(&'static self, r: RECT) {
        unsafe {
            let (Ok(m), Some(marks)) = (CreatePopupMenu(), self.marks_items(0)) else { return };
            item(m, 1, &self.keyed("Ny fane", "newtab"), false);
            item(m, 2, &self.keyed("Åpne lukket fane igjen", "reopen"), false);
            line(m);
            let _ = AppendMenuW(m, MF_POPUP, marks.0 as usize, w!("Bokmerker"));
            item(m, 3, &self.keyed("Historikk", "history"), false);
            item(m, 4, &self.keyed("Nedlastinger", "downloads"), false);
            line(m);
            item(m, 5, &self.keyed("Skjul et element på siden", "hide"), false);
            item(m, 7, "Oppdater filterlistene nå", false);
            item(m, 8, "Slett nettleserdata …", false);
            line(m);
            item(m, 6, &self.keyed("Innstillinger", "settings"), false);
            line(m);
            let _ = AppendMenuW(m, MF_STRING | MF_GRAYED, 0, &HSTRING::from(format!("Minnebruk nå: {} MB", self.memory())));
            match self.popup(m, r) {
                1 => self.new_tab(),
                2 => self.reopen(),
                3 => self.act("history"),
                4 => self.downloads(),
                5 => self.pick(),
                6 => self.act("settings"),
                7 => self.update_filters(true),
                8 => {
                    let q = w!("Vil du slette historikk, informasjonskapsler, hurtiglager og lagrede passord? Du blir logget ut av alle nettsteder. Bokmerkene beholdes.");
                    if MessageBoxW(Some(self.hwnd), q, w!("Slett nettleserdata"), MB_OKCANCEL | MB_ICONWARNING) == IDOK {
                        self.clear_data(|ok| {
                            if !ok {
                                app().warn("Nettleserdataene kunne ikke slettes. Åpne en nettside og prøv igjen.");
                            }
                        });
                    }
                }
                n if n >= 1000 => self.open_mark(n - 1000, false),
                _ => {}
            }
        }
    }

    fn change(&self, f: impl FnOnce(&mut store::Settings)) {
        let mut s = self.store.borrow_mut();
        f(&mut s.settings);
        s.touch();
        s.save();
    }

    fn shield_menu(&'static self, r: RECT) {
        let Some(t) = self.current() else { return };
        let url = t.url.borrow().clone();
        if pages::is_internal(&url) {
            return;
        }
        let site = store::site(&url).to_string();
        let off = self.store.borrow().is_allowed(&url);
        unsafe {
            let Ok(m) = CreatePopupMenu() else { return };
            let info = |s: String| {
                let _ = AppendMenuW(m, MF_STRING | MF_GRAYED, 0, &HSTRING::from(s));
            };
            {
                let tr = t.traffic.borrow();
                info(if off { format!("Blokkering er av på {site}") } else { format!("{} blokkert på denne siden", tr.total) });
                let mut hosts: Vec<_> = tr.hosts.iter().collect();
                hosts.sort_by(|a, b| b.1.cmp(a.1));
                for (h, n) in hosts.iter().take(12) {
                    info(format!("    {h}\t{n}"));
                }
            }
            line(m);
            item(m, 1, &self.keyed(&if off { format!("Slå på blokkering på {site}") } else { format!("Slå av blokkering på {site}") }, "shield"), false);
            let root = scam::root(store::host(&url)).to_string();
            let set = self.store.borrow().settings.clone();
            if set.forget_sites {
                item(m, 3, &format!("Husk meg på {root}"), set.keep.contains(&root));
            }
            if set.fingerprint > 0 {
                item(m, 4, "Vern mot gjenkjenning her", !set.fingerprint_off.contains(&root));
            }
            line(m);
            item(m, 2, &self.keyed("Skjul et element på siden", "hide"), false);
            let flip = |set: &mut std::collections::BTreeSet<String>| {
                if !set.remove(&root) {
                    set.insert(root.clone());
                }
            };
            match self.popup(m, r) {
                1 => self.toggle_shield(),
                2 => self.pick(),
                3 => {
                    self.change(|s| flip(&mut s.keep));
                    self.send_state();
                }
                4 => {
                    self.change(|s| flip(&mut s.fingerprint_off));
                    t.navigate(&url);
                }
                _ => {}
            }
        }
    }

    // ---- utseende ----

    fn apply_theme(&self) {
        let (mode, base, accent) = {
            let s = self.store.borrow();
            (s.settings.mode.clone(), parse_color(&s.settings.base), parse_color(&s.settings.accent))
        };
        let dark = match mode.as_str() {
            "light" => false,
            "dark" => true,
            _ => system_dark(),
        };
        let t = theme(dark, base, accent);
        self.theme.set(t);
        unsafe {
            let old = self.field_brush.replace(CreateSolidBrush(cref(t.field)));
            let _ = DeleteObject(old.into());
            let on = BOOL(t.dark as i32);
            let _ = DwmSetWindowAttribute(self.hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, &on as *const _ as *const c_void, 4);
            // Mørke menyer. Funksjonen har bare et nummer i uxtheme, men har vært stabil siden Windows 10 1903.
            if let Some(f) = LoadLibraryW(w!("uxtheme.dll")).ok().and_then(|l| GetProcAddress(l, PCSTR(135 as *const u8))) {
                let f: unsafe extern "system" fn(i32) -> i32 = std::mem::transmute(f);
                f(if t.dark { 2 } else { 3 });
            }
            let _ = InvalidateRect(Some(self.hwnd), None, true);
            let _ = InvalidateRect(Some(self.edit.get()), None, true);
        }
        let msg = serde_json::json!({"t": "theme", "css": t.css()});
        for tab in self.all().iter().filter(|t| pages::is_internal(&t.url.borrow())) {
            tab.post(msg.clone());
        }
    }

    // ---- hjelpetekster ----

    fn make_tooltip(&self) {
        unsafe {
            let Ok(h) = CreateWindowExW(WS_EX_TOPMOST, TOOLTIPS_CLASSW, None, WS_POPUP | WINDOW_STYLE(TTS_ALWAYSTIP | TTS_NOPREFIX), 0, 0, 0, 0, Some(self.hwnd), None, None, None) else { return };
            self.tip.set(h);
            self.tip_text.replace(vec![0]);
            let mut t = self.tool_info(RECT::default());
            t.uFlags = TTF_SUBCLASS;
            SendMessageW(h, TTM_ADDTOOLW, None, Some(LPARAM(&t as *const _ as isize)));
        }
    }

    fn tool_info(&self, rect: RECT) -> TTTOOLINFOW {
        TTTOOLINFOW {
            // Størrelsen uten det siste feltet virker med alle utgaver av comctl32.
            cbSize: std::mem::offset_of!(TTTOOLINFOW, lpReserved) as u32,
            hwnd: self.hwnd,
            uId: 1,
            rect,
            lpszText: PWSTR(self.tip_text.borrow().as_ptr() as *mut u16),
            ..Default::default()
        }
    }

    fn update_tip(&self, h: Hit) {
        let key = |id: &str| {
            let st = self.store.borrow();
            let k = keys::shown(keys::current(id, &st.settings.keys));
            if k.is_empty() { k } else { format!(" ({k})") }
        };
        let text = match h {
            Hit::Tab(i) => self.tabs.borrow().get(i).map(|t| t.label()).unwrap_or_default(),
            Hit::CloseTab(_) => format!("Lukk fanen{}", key("close")),
            Hit::NewTab => format!("Ny fane{}", key("newtab")),
            Hit::Star => format!("Bokmerke{}", key("bookmark")),
            Hit::Mark(i) => self.store.borrow().bookmarks.get(i).map(|b| b.url.clone()).unwrap_or_default(),
            Hit::MoreMarks => "Flere bokmerker".into(),
            Hit::Btn("field") => String::new(),
            Hit::Btn("shield") => "Se hva som er blokkert".into(),
            Hit::Btn(id) => {
                let name = BUTTONS.iter().find(|b| b.0 == id).map_or("", |b| b.1);
                format!("{name}{}", key(id))
            }
            _ => String::new(),
        };
        self.tip_text.replace(text.encode_utf16().take(200).chain([0]).collect());
        let t = self.tool_info(self.client());
        unsafe {
            SendMessageW(self.tip.get(), TTM_POP, None, None);
            SendMessageW(self.tip.get(), TTM_NEWTOOLRECTW, None, Some(LPARAM(&t as *const _ as isize)));
            SendMessageW(self.tip.get(), TTM_UPDATETIPTEXTW, None, Some(LPARAM(&t as *const _ as isize)));
        }
    }

    fn apply_dpi(&self) {
        unsafe {
            let make = |size: i32| {
                CreateFontW(
                    -self.px(size), 0, 0, 0, 400, 0, 0, 0,
                    DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, 0, w!("Segoe UI"),
                )
            };
            let d = self.store.borrow().settings.density as i32;
            let _ = DeleteObject(self.font.replace(make(13 + d)).into());
            let _ = DeleteObject(self.small.replace(make(if d == 2 { 13 } else { 12 })).into());
            SendMessageW(self.edit.get(), WM_SETFONT, Some(WPARAM(self.font.get().0 as usize)), Some(LPARAM(1)));
        }
        self.layout();
    }

    fn client(&self) -> RECT {
        let mut r = RECT::default();
        unsafe {
            let _ = GetClientRect(self.hwnd, &mut r);
        }
        r
    }

    fn content(&self) -> RECT {
        let mut r = self.client();
        let m = self.metrics();
        r.top = m.top().min(r.bottom);
        r.left = m.side.min(r.right);
        r
    }

    /// Området som flytter vinduet når man drar i det.
    fn caption_height(&self) -> i32 {
        let m = self.metrics();
        if m.strip > 0 { m.strip } else { m.bar }
    }

    fn places(&self) -> Places {
        let c = self.client();
        let m = self.metrics();
        let b = m.btn;
        let y = m.strip + (m.bar - b) / 2;
        let g = self.px(4);
        let edge = self.px(8);
        let cw = self.px(CAPTION_W);
        let ch = if m.strip > 0 { m.strip - self.px(6) } else { m.bar - self.px(8) };
        let cap = |n: i32| RECT { left: c.right - cw * n, top: 0, right: c.right - cw * (n - 1), bottom: ch };
        // Med faner på siden deler verktøylinjen rad med vindusknappene, med litt luft til å dra i.
        let right = if m.strip > 0 { c.right - edge } else { cap(3).left - self.px(40) };
        let ids: Vec<&'static str> = self.store.borrow().settings.toolbar.iter().filter_map(|t| BUTTONS.iter().find(|b| b.0 == t).map(|b| b.0)).collect();
        let width = |id: &str| match id {
            "shield" => self.px(62),
            _ => b,
        };
        let used: i32 = ids.iter().filter(|i| **i != "field").map(|i| width(i) + g).sum();
        let field_w = (right - edge - used).max(self.px(90));
        let mut x = edge;
        let mut field = RECT::default();
        let items = ids
            .into_iter()
            .map(|id| {
                let w = if id == "field" { field_w } else { width(id) };
                let r = RECT { left: x, top: y, right: x + w, bottom: y + b };
                x += w + g;
                if id == "field" {
                    field = RECT { left: r.left + g, right: r.right - g, ..r };
                    return (id, field);
                }
                (id, r)
            })
            .collect();
        let star = RECT { left: field.right - b, ..field };
        Places { items, field, star, min: cap(3), max: cap(2), close: cap(1) }
    }

    fn place(&self, id: &str) -> RECT {
        self.places().items.iter().find(|i| i.0 == id).map_or(RECT::default(), |i| i.1)
    }

    /// Plassering av fanene, og knappen for ny fane. Tomt rektangel = ikke synlig.
    fn tab_rects(&self) -> (Vec<RECT>, RECT) {
        let m = self.metrics();
        let i = self.index(self.active.get()).unwrap_or(0);
        let pinned: Vec<bool> = self.tabs.borrow().iter().map(|t| t.pinned.get()).collect();
        // Rull så lite som mulig, men hold den aktive fanen synlig.
        let scroll = |sizes: &[i32], avail: i32| {
            let total: i32 = sizes.iter().sum();
            let end: i32 = sizes.iter().take(i + 1).sum();
            if total > avail { (end - avail).clamp(0, total - avail) } else { 0 }
        };
        if m.side > 0 {
            let (l, r) = (self.px(6), m.side - self.px(6));
            let top = m.top() + self.px(6);
            let h = m.btn + self.px(2);
            let avail = self.client().bottom - top - h - self.px(8);
            let sizes = vec![h; pinned.len()];
            let shift = scroll(&sizes, avail);
            let mut y = top - shift;
            let rects = sizes
                .iter()
                .map(|s| {
                    let t = y;
                    y += s;
                    if t < top || y > top + avail { RECT::default() } else { RECT { left: l, top: t, right: r, bottom: y - self.px(2) } }
                })
                .collect();
            let y = y.min(top + avail) + self.px(2);
            return (rects, RECT { left: l, top: y, right: r, bottom: y + h });
        }
        let left = self.px(8);
        let end = self.places().min.left - self.px(48);
        let avail = (end - left - self.px(32)).max(self.px(60));
        let pin_w = self.px(42);
        let pins = pinned.iter().filter(|p| **p).count() as i32;
        let n = pinned.len() as i32 - pins;
        let max = self.px(self.store.borrow().settings.tab_width);
        let w = ((avail - pins * pin_w) / n.max(1)).clamp(self.px(40), max);
        let sizes: Vec<i32> = pinned.iter().map(|p| if *p { pin_w } else { w }).collect();
        let shift = scroll(&sizes, avail);
        let (t, b) = (self.px(6), m.strip);
        let mut x = left - shift;
        let rects = sizes
            .iter()
            .map(|s| {
                let l = x;
                x += s;
                if l < left || x > left + avail { RECT::default() } else { RECT { left: l, top: t, right: x, bottom: b } }
            })
            .collect();
        let x = x.min(left + avail) + self.px(4);
        let s = self.px(28);
        let y = t + (b - t - s) / 2;
        (rects, RECT { left: x, top: y, right: x + s, bottom: y + s })
    }

    /// Bokmerkene som får plass på linjen, og knappen for resten.
    fn mark_rects(&self) -> (Vec<RECT>, Option<RECT>) {
        let m = self.metrics();
        if m.marks == 0 {
            return (vec![], None);
        }
        let st = self.store.borrow();
        let (t, h) = (m.strip + m.bar, m.marks - self.px(4));
        let more = self.px(30);
        let end = self.client().right - self.px(8);
        let mut x = self.px(8);
        let mut out = vec![];
        unsafe {
            let dc = GetDC(Some(self.hwnd));
            let old = SelectObject(dc, self.small.get().into());
            for (i, b) in st.bookmarks.iter().enumerate() {
                let w: Vec<u16> = mark_name(b).encode_utf16().collect();
                let mut s = SIZE::default();
                let _ = GetTextExtentPoint32W(dc, &w, &mut s);
                let w = s.cx.min(self.px(150)) + self.px(20);
                let last = i + 1 == st.bookmarks.len();
                if x + w > end - if last { 0 } else { more } {
                    break;
                }
                out.push(RECT { left: x, top: t, right: x + w, bottom: t + h });
                x += w + self.px(2);
            }
            SelectObject(dc, old);
            ReleaseDC(Some(self.hwnd), dc);
        }
        let rest = (out.len() < st.bookmarks.len()).then(|| RECT { left: end - more, top: t, right: end, bottom: t + h });
        (out, rest)
    }

    fn close_rect(&self, r: &RECT) -> RECT {
        let s = self.px(20);
        let y = (r.top + r.bottom - s) / 2;
        RECT { left: r.right - s - self.px(7), top: y, right: r.right - self.px(7), bottom: y + s }
    }

    fn has_close(&self, tab: &Tab, r: &RECT) -> bool {
        let w = r.right - r.left;
        let side = self.metrics().side > 0;
        !tab.pinned.get() && (w > self.px(90) || !side && tab.id == self.active.get() && w > self.px(56))
    }

    fn hit(&self, p: POINT) -> Hit {
        if self.fullscreen.get().is_some() {
            return Hit::None;
        }
        let m = self.metrics();
        let q = self.places();
        for (r, h) in [(q.min, Hit::Min), (q.max, Hit::Max), (q.close, Hit::Close), (q.star, Hit::Star)] {
            if inside(&r, p) {
                return h;
            }
        }
        if let Some((id, _)) = q.items.iter().find(|i| inside(&i.1, p)) {
            return Hit::Btn(id);
        }
        let (marks, more) = self.mark_rects();
        if let Some(i) = marks.iter().position(|r| inside(r, p)) {
            return Hit::Mark(i);
        }
        if more.is_some_and(|r| inside(&r, p)) {
            return Hit::MoreMarks;
        }
        if m.side > 0 && p.y >= m.top() && (m.side - self.px(5)..m.side).contains(&p.x) {
            return Hit::SideEdge;
        }
        let (tabs, plus) = self.tab_rects();
        if inside(&plus, p) {
            return Hit::NewTab;
        }
        for (i, r) in tabs.iter().enumerate() {
            if inside(r, p) {
                let t = self.tabs.borrow()[i].clone();
                return if self.has_close(&t, r) && inside(&self.close_rect(r), p) { Hit::CloseTab(i) } else { Hit::Tab(i) };
            }
        }
        Hit::None
    }

    fn layout(&self) {
        let q = self.places();
        let h = self.px(20);
        let f = q.field;
        unsafe {
            let y = (f.top + f.bottom - h) / 2;
            let left = f.left + self.px(12);
            let _ = SetWindowPos(self.edit.get(), None, left, y, (q.star.left - left - self.px(4)).max(0), h, SWP_NOZORDER | SWP_NOACTIVATE);
            let _ = ShowWindow(self.edit.get(), if self.fullscreen.get().is_some() { SW_HIDE } else { SW_SHOWNA });
        }
        self.repaint();
        if let Some(c) = self.current().and_then(|t| t.ctl()) {
            unsafe {
                let _ = c.SetBounds(self.content());
            }
        }
    }

    unsafe fn paint(&self) {
        let mut ps = PAINTSTRUCT::default();
        let dc = BeginPaint(self.hwnd, &mut ps);
        let c = self.client();
        let t = self.theme.get();
        let body = self.content();
        let brush = CreateSolidBrush(cref(t.bar));
        FillRect(dc, &body, brush);
        let _ = DeleteObject(brush.into());
        // Topplinjen og sidefeltet tegnes hver for seg, så bildene i minnet holdes små.
        for (w, h, from) in [(c.right, body.top, 0), (body.left, c.bottom, body.top)] {
            if w <= 0 || h <= from {
                continue;
            }
            let mem = CreateCompatibleDC(Some(dc));
            let bmp = CreateCompatibleBitmap(dc, w, h);
            let old = SelectObject(mem, bmp.into());
            self.draw(&Canvas::new(mem, self.scale()), c, t);
            let _ = BitBlt(dc, 0, from, w, h - from, Some(mem), 0, from, SRCCOPY);
            SelectObject(mem, old);
            let _ = DeleteObject(bmp.into());
            let _ = DeleteDC(mem);
        }
        let _ = EndPaint(self.hwnd, &ps);
    }

    fn draw_tab(&self, g: &Canvas, tab: &Tab, r: RECT, i: usize, side: bool) {
        let t = self.theme.get();
        let hover = self.hover.get();
        let active = tab.id == self.active.get();
        let hot = matches!(hover, Hit::Tab(n) | Hit::CloseTab(n) if n == i);
        if side {
            if active || hot {
                g.round(r, 7.0, if active { t.bar } else { mix(t.strip, t.hover, 0.6) }, false);
            }
        } else if active {
            g.round(r, 9.0, t.bar, true);
        } else if hot {
            g.round(RECT { left: r.left + self.px(2), right: r.right - self.px(2), bottom: r.bottom - self.px(4), ..r }, 7.0, mix(t.strip, t.hover, 0.6), false);
        }
        let asleep = tab.view().is_none() && !tab.creating.get();
        let color = if active { t.text } else { t.dim };
        let s = self.px(16);
        let y = (r.top + r.bottom - s) / 2;
        let narrow = r.right - r.left <= self.px(56);
        let x = if narrow { (r.left + r.right - s) / 2 } else { r.left + self.px(11) };
        let ic = RECT { left: x, top: y, right: x + s, bottom: y + s };
        let has_close = self.has_close(tab, &r);
        if narrow && has_close && hot {
            // Lite plass: ikonet viker for lukkeknappen.
        } else if tab.loading.get() {
            let ms = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis());
            g.icon(Icon::Spin((ms / 3 % 360) as i32), ic, t.accent);
        } else if tab.muted.get() {
            g.icon(Icon::Muted, ic, t.dim);
        } else if tab.audio.get() {
            g.icon(Icon::Sound, ic, t.accent);
        } else if !tab.icon.get().is_null() && !asleep {
            g.image(tab.icon.get(), ic);
        } else {
            let internal = pages::is_internal(&tab.url.borrow());
            let gear = tab.url.borrow().starts_with(pages::SETTINGS);
            g.icon(if gear { Icon::Gear } else if internal { Icon::Shield } else { Icon::Page }, ic, if internal && !gear { t.accent } else { t.dim });
        }
        let cl = self.close_rect(&r);
        if !narrow {
            let end = if has_close && (active || hot) { cl.left - self.px(4) } else { r.right - self.px(10) };
            if end - ic.right > self.px(20) {
                g.text(&tab.label(), RECT { left: ic.right + self.px(8), top: r.top, right: end, bottom: r.bottom }, self.small.get(), color, false);
            }
        }
        if has_close && (active || hot) {
            if hover == Hit::CloseTab(i) {
                g.round(cl, 5.0, t.hover, false);
            }
            g.icon(Icon::Close, cl, color);
        }
    }

    fn draw(&self, g: &Canvas, c: RECT, t: Theme) {
        let hover = self.hover.get();
        let q = self.places();
        let m = self.metrics();
        let side = m.side > 0;
        g.rect(c, t.strip);
        g.rect(RECT { left: 0, top: m.strip, right: c.right, bottom: m.top() }, t.bar);

        let (rects, plus) = self.tab_rects();
        let tabs = self.all();
        for (i, (tab, r)) in tabs.iter().zip(&rects).enumerate() {
            if r.right > 0 {
                self.draw_tab(g, tab, *r, i, side);
            }
        }
        // Tynne skiller mellom faner som ligger inntil hverandre
        if !side {
            let quiet = |i: usize| tabs[i].id != self.active.get() && !matches!(hover, Hit::Tab(n) | Hit::CloseTab(n) if n == i);
            for i in 1..rects.len() {
                let r = rects[i];
                if r.right > 0 && rects[i - 1].right > 0 && quiet(i) && quiet(i - 1) {
                    let y = (r.top + r.bottom) / 2;
                    g.rect(RECT { left: r.left, top: y - self.px(8), right: r.left + self.px(1), bottom: y + self.px(7) }, t.hover);
                }
            }
        }
        let button = |h: Hit, r: RECT, icon: Icon, on: bool, back: u32| {
            if hover == h && on {
                g.round(r, 7.0, back, false);
            }
            g.icon(icon, r, if on { t.text } else { mix(t.bar, t.dim, 0.4) });
        };
        let soft = mix(t.strip, t.hover, 0.6);
        button(Hit::NewTab, plus, Icon::Plus, true, soft);

        let maximized = unsafe { IsZoomed(self.hwnd).as_bool() };
        for (h, r, icon) in [(Hit::Min, q.min, Icon::Minimize), (Hit::Max, q.max, if maximized { Icon::Restore } else { Icon::Maximize }), (Hit::Close, q.close, Icon::Close)] {
            let hot = hover == h;
            if hot {
                g.rect(r, if h == Hit::Close { 0xc42b1c } else { t.hover });
            }
            g.icon(icon, r, if hot && h == Hit::Close { 0xffffff } else { t.text });
        }

        let cur = self.current();
        let url = cur.as_ref().map(|t| t.url.borrow().clone()).unwrap_or_default();
        let internal = pages::is_internal(&url) || url.is_empty();
        for &(id, r) in &q.items {
            let h = Hit::Btn(id);
            let plain = |icon, on| button(h, r, icon, on, t.hover);
            match id {
                "back" => plain(Icon::Back, cur.as_ref().is_some_and(|t| t.can_back.get())),
                "forward" => plain(Icon::Forward, cur.as_ref().is_some_and(|t| t.can_forward.get())),
                "reload" => plain(if cur.as_ref().is_some_and(|t| t.loading.get()) { Icon::Stop } else { Icon::Reload }, true),
                "home" => plain(Icon::Home, true),
                "hide" => plain(Icon::Hide, !internal),
                "marks" => plain(Icon::Bookmarks, true),
                "history" => plain(Icon::Clock, true),
                "downloads" => plain(Icon::Download, true),
                "newtab" => plain(Icon::Plus, true),
                "settings" => plain(Icon::Gear, true),
                "menu" => plain(Icon::Menu, true),
                "shield" => {
                    let off = !internal && self.store.borrow().is_allowed(&url) || self.blocker.borrow().is_none();
                    if hover == h && !internal {
                        g.round(r, 7.0, t.hover, false);
                    }
                    let mid = r.left + self.px(30);
                    g.icon(if off { Icon::ShieldOff } else { Icon::Shield }, RECT { right: mid, ..r }, if off { t.dim } else { t.accent });
                    if !off && !internal {
                        let n = cur.as_ref().map_or(0, |t| t.traffic.borrow().total);
                        g.text(&if n > 999 { "999+".into() } else { n.to_string() }, RECT { left: mid, ..r }, self.small.get(), t.text, false);
                    }
                }
                _ => {
                    if unsafe { GetFocus() } == self.edit.get() {
                        let o = self.px(2);
                        g.round(RECT { left: r.left - o, top: r.top - o, right: r.right + o, bottom: r.bottom + o }, 10.0, t.accent, false);
                    }
                    g.round(r, 8.0, t.field, false);
                    if !internal {
                        let on = self.store.borrow().is_bookmarked(&url);
                        let col = if on { t.accent } else if hover == Hit::Star { t.text } else { t.dim };
                        g.icon(if on { Icon::StarFilled } else { Icon::Star }, q.star, col);
                    }
                }
            }
        }
        let (marks, more) = self.mark_rects();
        let st = self.store.borrow();
        for (i, r) in marks.iter().enumerate() {
            if hover == Hit::Mark(i) {
                g.round(*r, 6.0, t.hover, false);
            }
            g.text(mark_name(&st.bookmarks[i]), RECT { left: r.left + self.px(9), right: r.right - self.px(5), ..*r }, self.small.get(), t.text, false);
        }
        if let Some(r) = more {
            button(Hit::MoreMarks, r, Icon::Menu, true, t.hover);
        }
    }

    fn set_hover(&self, h: Hit) {
        if self.hover.replace(h) != h {
            self.repaint();
            self.update_tip(h);
        }
    }

    fn click(&'static self, h: Hit) {
        match h {
            Hit::CloseTab(i) => {
                let id = self.tabs.borrow().get(i).map(|t| t.id);
                if let Some(id) = id {
                    self.close_tab(id);
                }
            }
            Hit::NewTab => self.new_tab(),
            Hit::Btn(id) => match id {
                "field" => self.focus_field(),
                "shield" => self.shield_menu(self.place(id)),
                "marks" => self.marks_menu(self.place(id), 0),
                "menu" => self.main_menu(self.place(id)),
                _ => self.act(id),
            },
            Hit::Star => self.toggle_bookmark(),
            Hit::Mark(i) => self.open_mark(i, unsafe { GetKeyState(VK_CONTROL.0 as i32) } < 0),
            Hit::MoreMarks => {
                let (shown, more) = self.mark_rects();
                self.marks_menu(more.unwrap_or_default(), shown.len());
            }
            Hit::Min => unsafe {
                let _ = ShowWindow(self.hwnd, SW_MINIMIZE);
            },
            Hit::Max => unsafe {
                let max = IsZoomed(self.hwnd).as_bool();
                let _ = ShowWindow(self.hwnd, if max { SW_RESTORE } else { SW_MAXIMIZE });
            },
            Hit::Close => unsafe {
                let _ = PostMessageW(Some(self.hwnd), WM_CLOSE, WPARAM(0), LPARAM(0));
            },
            Hit::Tab(_) | Hit::SideEdge | Hit::None => {}
        }
    }

    fn close_window(&self) {
        unsafe {
            let mut wp = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
            if let Some((_, saved)) = self.fullscreen.get() {
                wp = saved;
            } else {
                let _ = GetWindowPlacement(self.hwnd, &mut wp);
            }
            let r = wp.rcNormalPosition;
            let max = wp.showCmd == SW_SHOWMAXIMIZED.0 as u32;
            self.change(|s| s.window = Some((r.left, r.top, r.right, r.bottom, max)));
            self.save_state();
            if self.tabs.borrow().is_empty() {
                let leftover = self.leftover.borrow().clone();
                self.store.borrow().save_session(&Session { leftover, ..Default::default() });
            }
            if self.store.borrow().settings.clear_on_exit {
                self.store.borrow().save_session(&Session::default());
                self.started.set(false); // økten skal ikke lagres igjen
                let _ = ShowWindow(self.hwnd, SW_HIDE);
                SetTimer(Some(self.hwnd), TIMER_QUIT, 5000, None);
                let hwnd = self.hwnd;
                self.clear_data(move |_| {
                    let _ = DestroyWindow(hwnd);
                });
            } else {
                let _ = DestroyWindow(self.hwnd);
            }
        }
    }
}

struct Places {
    items: Vec<(&'static str, RECT)>,
    field: RECT,
    star: RECT,
    min: RECT,
    max: RECT,
    close: RECT,
}

unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    let Some(a) = APP.get() else { return DefWindowProcW(hwnd, msg, wp, lp) };
    match msg {
        WM_DEFER => {
            for f in QUEUE.take() {
                f();
            }
        }
        WM_FILTERS => {
            a.filters_changed();
            if lp.0 < 0 {
                for t in a.all().iter().filter(|t| t.url.borrow().starts_with(pages::SETTINGS)) {
                    t.post(serde_json::json!({"t": "filters", "ok": wp.0 == 1}));
                }
            }
            if lp.0 > 0 {
                let n = lp.0 - 1;
                let text = if wp.0 == 1 { format!("{n} av {} filterlister er oppdatert.", block::LISTS.len()) } else { "Filterlistene kunne ikke oppdateres. De gamle brukes fortsatt.".into() };
                MessageBoxW(Some(hwnd), &HSTRING::from(text), w!("Nattugle"), MB_OK);
            }
        }
        WM_TIMER => match wp.0 {
            TIMER_TICK => {
                a.tick();
                a.retry_forget();
            }
            TIMER_FORGET => {
                let _ = KillTimer(Some(hwnd), TIMER_FORGET);
                a.forget_now();
            }
            TIMER_SPIN => {
                if !a.all().iter().any(|t| t.loading.get()) {
                    let _ = KillTimer(Some(hwnd), TIMER_SPIN);
                    a.spinning.set(false);
                }
                a.repaint();
            }
            TIMER_UPDATE => {
                // Første sjekk etter et halvt minutt, deretter hver sjette time.
                SetTimer(Some(hwnd), TIMER_UPDATE, 6 * 3600 * 1000, None);
                a.update_filters(false);
            }
            _ => {
                let _ = DestroyWindow(hwnd);
            }
        },
        WM_COPYDATA => {
            let c = &*(lp.0 as *const COPYDATASTRUCT);
            let text = if c.cbData > 0 && c.cbData < 65536 { String::from_utf16_lossy(std::slice::from_raw_parts(c.lpData as *const u16, c.cbData as usize / 2)) } else { String::new() };
            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            }
            if a.started.get() {
                defer(move || {
                    if text.is_empty() {
                        return a.new_tab();
                    }
                    let url = a.store.borrow().resolve(&text);
                    a.open_tab(&url);
                });
            }
            return LRESULT(1);
        }
        WM_NCCALCSIZE if wp.0 != 0 && a.fullscreen.get().is_none() => {
            // Behold rammen på sidene, men la fanelinjen ta plassen til tittellinjen.
            let p = &mut *(lp.0 as *mut NCCALCSIZE_PARAMS);
            let top = p.rgrc[0].top;
            DefWindowProcW(hwnd, msg, wp, lp);
            p.rgrc[0].top = top;
            if IsZoomed(hwnd).as_bool() {
                let d = a.dpi.get();
                p.rgrc[0].top += GetSystemMetricsForDpi(SM_CYSIZEFRAME, d) + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, d);
            }
        }
        WM_NCCALCSIZE if wp.0 != 0 => {}
        WM_NCHITTEST => {
            let d = DefWindowProcW(hwnd, msg, wp, lp);
            if d.0 != HTCLIENT as isize || a.fullscreen.get().is_some() {
                return d;
            }
            let mut p = pt(lp);
            let _ = ScreenToClient(hwnd, &mut p);
            let h = a.hit(p);
            let edge = a.px(5);
            let r = match h {
                _ if p.y < edge && !IsZoomed(hwnd).as_bool() => {
                    let w = a.client().right;
                    if p.x < edge * 2 { HTTOPLEFT } else if p.x > w - edge * 2 { HTTOPRIGHT } else { HTTOP }
                }
                Hit::Min => HTMINBUTTON,
                Hit::Max => HTMAXBUTTON,
                Hit::Close => HTCLOSE,
                Hit::None if p.y < a.caption_height() => HTCAPTION,
                _ => HTCLIENT,
            };
            return LRESULT(r as isize);
        }
        WM_NCMOUSEMOVE => {
            let h = match wp.0 as u32 {
                HTMINBUTTON => Hit::Min,
                HTMAXBUTTON => Hit::Max,
                HTCLOSE => Hit::Close,
                _ => Hit::None,
            };
            a.set_hover(h);
            let mut t = TRACKMOUSEEVENT { cbSize: size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: TME_LEAVE | TME_NONCLIENT, hwndTrack: hwnd, dwHoverTime: 0 };
            let _ = TrackMouseEvent(&mut t);
            return DefWindowProcW(hwnd, msg, wp, lp);
        }
        WM_NCMOUSELEAVE | WM_MOUSELEAVE => a.set_hover(Hit::None),
        WM_NCLBUTTONDOWN | WM_NCLBUTTONDBLCLK if [HTMINBUTTON, HTMAXBUTTON, HTCLOSE].contains(&(wp.0 as u32)) => a.pressed.set(a.hover.get()),
        WM_NCLBUTTONUP if [HTMINBUTTON, HTMAXBUTTON, HTCLOSE].contains(&(wp.0 as u32)) => {
            let h = a.hover.get();
            if a.pressed.replace(Hit::None) == h {
                a.click(h);
            }
        }
        WM_SETCURSOR if (lp.0 & 0xffff) as u32 == HTCLIENT && (a.hover.get() == Hit::SideEdge || a.pressed.get() == Hit::SideEdge) => {
            SetCursor(LoadCursorW(None, IDC_SIZEWE).ok());
            return LRESULT(1);
        }
        WM_MOUSEMOVE => {
            let h = a.hit(pt(lp));
            if a.pressed.get() == Hit::SideEdge && wp.0 & 1 != 0 {
                let w = pt(lp).x * 96 / a.dpi.get() as i32;
                // Smett inn til bare ikoner når det er for smalt til tekst.
                let w = if w < 100 { 56 } else { w.min(400) };
                a.set("side_width", w.into());
                a.send_state();
                return LRESULT(0);
            }
            if let (Hit::Tab(from), Hit::Tab(to)) = (a.pressed.get(), h) {
                // Dra en fane til ny plass.
                if from != to && wp.0 & 1 != 0 {
                    let mut v = a.tabs.borrow_mut();
                    if from < v.len() && to < v.len() && v[from].pinned.get() == v[to].pinned.get() {
                        let t = v.remove(from);
                        v.insert(to, t);
                        a.pressed.set(Hit::Tab(to));
                        a.repaint();
                    }
                }
            }
            a.set_hover(h);
            let mut t = TRACKMOUSEEVENT { cbSize: size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: TME_LEAVE, hwndTrack: hwnd, dwHoverTime: 0 };
            let _ = TrackMouseEvent(&mut t);
        }
        WM_LBUTTONDOWN | WM_LBUTTONDBLCLK => {
            let h = a.hit(pt(lp));
            a.pressed.set(h);
            SetCapture(hwnd);
            if let Hit::Tab(i) = h {
                let id = a.tabs.borrow().get(i).map(|t| t.id);
                if let Some(id) = id.filter(|&id| id != a.active.get()) {
                    a.activate(id);
                }
            }
        }
        WM_LBUTTONUP => {
            let _ = ReleaseCapture();
            let h = a.hit(pt(lp));
            if a.pressed.replace(Hit::None) == h {
                a.click(h);
            }
        }
        WM_MBUTTONUP => {
            if let Hit::Tab(i) | Hit::CloseTab(i) = a.hit(pt(lp)) {
                a.click(Hit::CloseTab(i));
            }
        }
        WM_RBUTTONUP => match a.hit(pt(lp)) {
            Hit::Tab(i) | Hit::CloseTab(i) => a.tab_menu(i, pt(lp)),
            Hit::Mark(i) => a.mark_menu(i, pt(lp)),
            _ => a.bar_menu(pt(lp)),
        },
        // Høyreklikk i den tomme delen av fanelinjen teller som tittellinje.
        WM_NCRBUTTONUP if wp.0 as u32 == HTCAPTION => {
            let mut p = pt(lp);
            let _ = ScreenToClient(hwnd, &mut p);
            a.bar_menu(p);
        }
        WM_ACTIVATE if wp.0 & 0xffff == 0 => {
            a.suggest.close();
            return DefWindowProcW(hwnd, msg, wp, lp);
        }
        WM_CTLCOLOREDIT => {
            let t = a.theme.get();
            let dc = HDC(wp.0 as *mut c_void);
            SetTextColor(dc, cref(t.text));
            SetBkColor(dc, cref(t.field));
            return LRESULT(a.field_brush.get().0 as isize);
        }
        WM_PAINT => a.paint(),
        WM_ERASEBKGND => return LRESULT(1),
        WM_SIZE => {
            a.layout();
            a.show_active();
        }
        WM_MOVE => {
            a.suggest.close();
            if let Some(c) = a.current().and_then(|t| t.ctl()) {
                let _ = c.NotifyParentWindowPositionChanged();
            }
        }
        WM_SETFOCUS => {
            if let Some(c) = a.current().and_then(|t| t.ctl()) {
                let _ = c.MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
            }
        }
        WM_GETMINMAXINFO => {
            let m = &mut *(lp.0 as *mut MINMAXINFO);
            m.ptMinTrackSize = POINT { x: a.px(640), y: a.px(360) };
        }
        WM_DPICHANGED => {
            a.dpi.set((wp.0 & 0xffff) as u32);
            let r = *(lp.0 as *const RECT);
            let _ = SetWindowPos(hwnd, None, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOACTIVATE);
            a.apply_dpi();
        }
        WM_SETTINGCHANGE => a.apply_theme(),
        WM_CLOSE => a.close_window(),
        WM_ENDSESSION if wp.0 != 0 => a.save_state(),
        WM_DESTROY => {
            for t in a.all() {
                t.discard();
            }
            PostQuitMessage(0);
        }
        _ => return DefWindowProcW(hwnd, msg, wp, lp),
    }
    LRESULT(0)
}

unsafe extern "system" fn editproc(h: HWND, msg: u32, wp: WPARAM, lp: LPARAM, _: usize, _: usize) -> LRESULT {
    let a = app();
    match msg {
        WM_KEYDOWN if wp.0 == VK_RETURN.0 as usize => {
            a.submit();
            return LRESULT(0);
        }
        WM_KEYDOWN if wp.0 == VK_ESCAPE.0 as usize => {
            a.suggest.close();
            a.focus_page();
            a.show_url();
            return LRESULT(0);
        }
        WM_KEYDOWN if (wp.0 == VK_DOWN.0 as usize || wp.0 == VK_UP.0 as usize) && a.suggest.is_open() => {
            if let Some(t) = a.suggest.step(if wp.0 == VK_DOWN.0 as usize { 1 } else { -1 }) {
                let _ = SetWindowTextW(h, &HSTRING::from(&t));
                SendMessageW(h, EM_SETSEL, Some(WPARAM(t.encode_utf16().count())), Some(LPARAM(-1)));
            }
            return LRESULT(0);
        }
        WM_KEYDOWN if wp.0 == VK_A.0 as usize && GetKeyState(VK_CONTROL.0 as i32) < 0 => {
            SendMessageW(h, EM_SETSEL, Some(WPARAM(0)), Some(LPARAM(-1)));
            return LRESULT(0);
        }
        // Enter, Esc og Ctrl-kombinasjoner skal verken pipe eller skrive tegn. Ctrl+C/V/X/Z må slippe gjennom.
        WM_CHAR if [1, 10, 13, 27, 127].contains(&wp.0) => return LRESULT(0),
        WM_CHAR if wp.0 >= 32 => {
            let r = DefSubclassProc(h, msg, wp, lp);
            a.suggest_for(&a.field_text());
            a.autocomplete();
            return r;
        }
        WM_CHAR | WM_PASTE | WM_CUT => {
            let r = DefSubclassProc(h, msg, wp, lp);
            a.suggest_for(&a.field_text());
            return r;
        }
        WM_LBUTTONDOWN if GetFocus() != h => {
            a.focus_field();
            return LRESULT(0);
        }
        WM_SETFOCUS | WM_KILLFOCUS => {
            let r = DefSubclassProc(h, msg, wp, lp);
            if msg == WM_KILLFOCUS {
                a.suggest.close();
            }
            a.repaint();
            return r;
        }
        _ => {}
    }
    DefSubclassProc(h, msg, wp, lp)
}

fn mark_name(b: &Page) -> &str {
    if b.title.is_empty() { store::site(&b.url) } else { &b.title }
}

unsafe fn item(m: HMENU, id: usize, text: &str, on: bool) {
    let _ = AppendMenuW(m, if on { MF_STRING | MF_CHECKED } else { MF_STRING }, id, &HSTRING::from(text.replace('&', "&&")));
}

unsafe fn line(m: HMENU) {
    let _ = AppendMenuW(m, MF_SEPARATOR, 0, None);
}
