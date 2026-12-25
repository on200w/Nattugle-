//! Forslagslisten under adressefeltet: et lite vindu som aldri tar fokus.
use crate::{
    draw::*,
    store::{site, to_url},
    window::{app, defer, App},
};
use std::cell::{Cell, RefCell};
use windows::{
    core::w,
    Win32::{
        Foundation::*,
        Graphics::Gdi::*,
        System::LibraryLoader::GetModuleHandleW,
        UI::WindowsAndMessaging::*,
    },
};

struct Row {
    icon: Icon,
    text: String,
    side: String,
    go: String,
}

#[derive(Default)]
pub struct Suggest {
    hwnd: Cell<HWND>,
    rows: RefCell<Vec<Row>>,
    sel: Cell<usize>,
}

impl Suggest {
    fn row_height(a: &App) -> i32 {
        a.px(36)
    }

    pub fn is_open(&self) -> bool {
        !self.rows.borrow().is_empty()
    }

    pub fn close(&self) {
        self.rows.borrow_mut().clear();
        unsafe {
            let _ = ShowWindow(self.hwnd.get(), SW_HIDE);
        }
    }

    pub fn update(&self, a: &App, typed: &str, field: RECT) {
        let typed = typed.trim();
        let rows = {
            let st = a.store.borrow();
            if typed.is_empty() || !st.settings.suggest {
                vec![]
            } else {
                let mut v = vec![match to_url(typed) {
                    Some(_) => Row { icon: Icon::Page, text: typed.into(), side: "Gå til siden".into(), go: typed.into() },
                    None => Row { icon: Icon::Search, text: typed.into(), side: format!("Søk med {}", st.settings.search_engine().0), go: typed.into() },
                }];
                v.extend(st.suggest(typed, 6).into_iter().map(|(p, mark)| Row {
                    icon: if mark { Icon::StarFilled } else { Icon::Clock },
                    text: if p.title.is_empty() { p.url.clone() } else { p.title.clone() },
                    side: site(&p.url).into(),
                    go: p.url,
                }));
                v
            }
        };
        if rows.is_empty() {
            return self.close();
        }
        let h = rows.len() as i32 * Self::row_height(a) + a.px(8);
        *self.rows.borrow_mut() = rows;
        self.sel.set(0);
        unsafe {
            if self.hwnd.get().is_invalid() {
                let inst: HINSTANCE = GetModuleHandleW(None).unwrap_or_default().into();
                let wc = WNDCLASSW { lpfnWndProc: Some(proc), hInstance: inst, lpszClassName: w!("NattugleSuggest"), hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(), ..Default::default() };
                RegisterClassW(&wc);
                if let Ok(x) = CreateWindowExW(WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW, w!("NattugleSuggest"), None, WS_POPUP, 0, 0, 1, 1, Some(a.hwnd), None, Some(inst), None) {
                    self.hwnd.set(x);
                }
            }
            let mut p = POINT { x: field.left, y: field.bottom + a.px(4) };
            let _ = ClientToScreen(a.hwnd, &mut p);
            let _ = SetWindowPos(self.hwnd.get(), Some(HWND_TOP), p.x, p.y, field.right - field.left, h, SWP_NOACTIVATE | SWP_SHOWWINDOW);
            let _ = InvalidateRect(Some(self.hwnd.get()), None, false);
        }
    }

    /// Adressefeltet er fylt ut til en kjent adresse, så Enter går dit og ikke til et søk.
    pub fn completed(&self, full: &str) {
        if let Some(r) = self.rows.borrow_mut().first_mut() {
            *r = Row { icon: Icon::Page, text: full.into(), side: "Gå til siden".into(), go: full.into() };
        }
        unsafe {
            let _ = InvalidateRect(Some(self.hwnd.get()), None, false);
        }
    }

    /// Flytter markeringen og gir teksten som skal stå i adressefeltet.
    pub fn step(&self, d: i32) -> Option<String> {
        let rows = self.rows.borrow();
        if rows.is_empty() {
            return None;
        }
        self.sel.set((self.sel.get() as i32 + d).rem_euclid(rows.len() as i32) as usize);
        unsafe {
            let _ = InvalidateRect(Some(self.hwnd.get()), None, false);
        }
        Some(rows[self.sel.get()].go.clone())
    }

    unsafe fn paint(&self, h: HWND) {
        let a = app();
        let mut ps = PAINTSTRUCT::default();
        let dc = BeginPaint(h, &mut ps);
        let mut c = RECT::default();
        let _ = GetClientRect(h, &mut c);
        let t = a.theme.get();
        let mem = CreateCompatibleDC(Some(dc));
        let bmp = CreateCompatibleBitmap(dc, c.right.max(1), c.bottom.max(1));
        let old = SelectObject(mem, bmp.into());
        {
            let g = Canvas::new(mem, a.scale());
            g.rect(c, t.hover);
            let one = a.px(1);
            g.rect(RECT { left: one, top: one, right: c.right - one, bottom: c.bottom - one }, t.bar);
            let rh = Self::row_height(a);
            for (i, r) in self.rows.borrow().iter().enumerate() {
                let top = a.px(4) + i as i32 * rh;
                let line = RECT { left: a.px(4), top, right: c.right - a.px(4), bottom: top + rh };
                if i == self.sel.get() {
                    g.round(line, 6.0, t.hover, false);
                }
                g.icon(r.icon, RECT { right: line.left + a.px(34), ..line }, if r.icon == Icon::StarFilled { t.accent } else { t.dim });
                let split = line.right - (c.right / 3).min(a.px(240));
                g.text(&r.text, RECT { left: line.left + a.px(38), right: split - a.px(8), ..line }, a.small_font(), t.text, false);
                g.text(&r.side, RECT { left: split, right: line.right - a.px(8), ..line }, a.small_font(), t.dim, false);
            }
        }
        let _ = BitBlt(dc, 0, 0, c.right, c.bottom, Some(mem), 0, 0, SRCCOPY);
        SelectObject(mem, old);
        let _ = DeleteObject(bmp.into());
        let _ = DeleteDC(mem);
        let _ = EndPaint(h, &ps);
    }
}

unsafe extern "system" fn proc(h: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    let row = || {
        let a = app();
        let y = (lp.0 >> 16) as i16 as i32 - a.px(4);
        (y.max(0) / Suggest::row_height(a)) as usize
    };
    match msg {
        WM_PAINT => app().suggest.paint(h),
        WM_ERASEBKGND => return LRESULT(1),
        WM_MOUSEACTIVATE => return LRESULT(MA_NOACTIVATE as isize),
        WM_MOUSEMOVE => {
            let s = &app().suggest;
            let n = row().min(s.rows.borrow().len().saturating_sub(1));
            if s.sel.replace(n) != n {
                let _ = InvalidateRect(Some(h), None, false);
            }
        }
        WM_LBUTTONUP => {
            let go = app().suggest.rows.borrow().get(row()).map(|r| r.go.clone());
            if let Some(go) = go {
                defer(move || app().go(&go));
            }
        }
        _ => return DefWindowProcW(h, msg, wp, lp),
    }
    LRESULT(0)
}
