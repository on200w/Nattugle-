//! Tegning av fanelinje og verktøylinje. Alt er vektorer i GDI+, så vi trenger ingen egen prosess for grensesnittet.
use windows::Win32::{
    Foundation::{COLORREF, RECT},
    Graphics::{Gdi::*, GdiPlus::*},
};

pub use crate::theme::*;

pub fn cref(rgb: u32) -> COLORREF {
    COLORREF(((rgb & 0xff) << 16) | (rgb & 0xff00) | (rgb >> 16))
}

#[derive(Clone, Copy, PartialEq)]
pub enum Icon {
    Back,
    Forward,
    Reload,
    Stop,
    Plus,
    Close,
    Menu,
    Star,
    StarFilled,
    Shield,
    ShieldOff,
    Minimize,
    Maximize,
    Restore,
    Page,
    Sound,
    Muted,
    Home,
    Gear,
    Clock,
    Download,
    Hide,
    Search,
    Bookmarks,
    /// Lasteindikator, med vinkel i grader
    Spin(i32),
}

pub struct Canvas {
    g: *mut GpGraphics,
    pub dc: HDC,
    /// Piksler per logisk enhet.
    pub k: f32,
}

impl Canvas {
    pub fn new(dc: HDC, k: f32) -> Canvas {
        let mut g = std::ptr::null_mut();
        unsafe {
            GdipCreateFromHDC(dc, &mut g);
            GdipSetSmoothingMode(g, SmoothingModeAntiAlias);
            GdipSetInterpolationMode(g, InterpolationModeHighQualityBicubic);
        }
        Canvas { g, dc, k }
    }

    fn brush<T>(&self, rgb: u32, f: impl FnOnce(*mut GpBrush) -> T) -> T {
        unsafe {
            let mut b: *mut GpSolidFill = std::ptr::null_mut();
            GdipCreateSolidFill(0xff000000 | rgb, &mut b);
            let r = f(b as *mut GpBrush);
            GdipDeleteBrush(b as *mut GpBrush);
            r
        }
    }

    pub fn rect(&self, r: RECT, rgb: u32) {
        self.brush(rgb, |b| unsafe {
            GdipFillRectangleI(self.g, b, r.left, r.top, r.right - r.left, r.bottom - r.top);
        })
    }

    /// Avrundet rektangel. Med `flat` er de nederste hjørnene rette.
    pub fn round(&self, r: RECT, radius: f32, rgb: u32, flat: bool) {
        unsafe {
            let mut p = std::ptr::null_mut();
            GdipCreatePath(FillModeAlternate, &mut p);
            let d = radius * self.k * 2.0;
            let (x, y, x2, y2) = (r.left as f32, r.top as f32, r.right as f32, r.bottom as f32);
            GdipAddPathArc(p, x, y, d, d, 180.0, 90.0);
            GdipAddPathArc(p, x2 - d, y, d, d, 270.0, 90.0);
            if flat {
                GdipAddPathLine(p, x2, y2, x, y2);
            } else {
                GdipAddPathArc(p, x2 - d, y2 - d, d, d, 0.0, 90.0);
                GdipAddPathArc(p, x, y2 - d, d, d, 90.0, 90.0);
            }
            GdipClosePathFigure(p);
            self.brush(rgb, |b| GdipFillPath(self.g, b, p));
            GdipDeletePath(p);
        }
    }

    pub fn text(&self, s: &str, mut r: RECT, font: HFONT, rgb: u32, center: bool) {
        let mut w: Vec<u16> = s.encode_utf16().collect();
        if w.is_empty() {
            return;
        }
        unsafe {
            GdipFlush(self.g, FlushIntentionSync);
            let old = SelectObject(self.dc, font.into());
            SetBkMode(self.dc, TRANSPARENT);
            SetTextColor(self.dc, cref(rgb));
            let align = if center { DT_CENTER } else { DT_LEFT };
            DrawTextW(self.dc, &mut w, &mut r, align | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS);
            SelectObject(self.dc, old);
        }
    }

    pub fn image(&self, img: *mut GpBitmap, r: RECT) {
        unsafe {
            GdipDrawImageRectI(self.g, img as *mut GpImage, r.left, r.top, r.right - r.left, r.bottom - r.top);
        }
    }

    /// Tegner et ikon midt i rektangelet. Koordinatene er i et rutenett på 16 × 16.
    pub fn icon(&self, i: Icon, r: RECT, rgb: u32) {
        let k = self.k;
        let ox = (r.left + r.right) as f32 / 2.0 - 8.0 * k;
        let oy = (r.top + r.bottom) as f32 / 2.0 - 8.0 * k;
        let p = |x: f32, y: f32| PointF { X: ox + x * k, Y: oy + y * k };
        unsafe {
            let mut pen = std::ptr::null_mut();
            let thin = matches!(i, Icon::Minimize | Icon::Maximize | Icon::Restore);
            GdipCreatePen1(0xff000000 | rgb, if thin { 1.0 } else { 1.5 } * k, UnitPixel, &mut pen);
            if !thin {
                GdipSetPenLineCap197819(pen, LineCapRound, LineCapRound, DashCapRound);
                GdipSetPenLineJoin(pen, LineJoinRound);
            }
            let lines = |pts: &[(f32, f32)]| {
                let v: Vec<PointF> = pts.iter().map(|&(x, y)| p(x, y)).collect();
                GdipDrawLines(self.g, pen, v.as_ptr(), v.len() as i32);
            };
            let shape = |pts: &[(f32, f32)], fill: bool| {
                let v: Vec<PointF> = pts.iter().map(|&(x, y)| p(x, y)).collect();
                if fill {
                    self.brush(rgb, |b| GdipFillPolygon2(self.g, b, v.as_ptr(), v.len() as i32));
                }
                GdipDrawPolygon(self.g, pen, v.as_ptr(), v.len() as i32);
            };
            let shield = [(8.0, 1.5), (13.5, 3.5), (13.5, 7.5), (12.4, 10.8), (10.4, 13.1), (8.0, 14.5), (5.6, 13.1), (3.6, 10.8), (2.5, 7.5), (2.5, 3.5)];
            let arc = |x: f32, y: f32, d: f32, from: f32, sweep: f32| {
                let a = p(x, y);
                GdipDrawArc(self.g, pen, a.X, a.Y, d * k, d * k, from, sweep);
            };
            match i {
                Icon::Home => shape(&[(8.0, 2.5), (14.0, 8.0), (12.5, 8.0), (12.5, 13.5), (3.5, 13.5), (3.5, 8.0), (2.0, 8.0)], false),
                Icon::Gear => {
                    arc(5.7, 5.7, 4.6, 0.0, 360.0);
                    let v: Vec<(f32, f32)> = (0..32)
                        .map(|n| {
                            let a = std::f32::consts::TAU * (n as f32 + 0.5) / 32.0;
                            let r = if n % 4 < 2 { 6.6 } else { 5.0 };
                            (8.0 + r * a.cos(), 8.0 + r * a.sin())
                        })
                        .collect();
                    shape(&v, false);
                }
                Icon::Clock => {
                    arc(2.0, 2.0, 12.0, 0.0, 360.0);
                    lines(&[(8.0, 4.8), (8.0, 8.0), (10.4, 9.6)]);
                }
                Icon::Download => {
                    lines(&[(8.0, 2.5), (8.0, 10.0)]);
                    lines(&[(4.8, 7.0), (8.0, 10.2), (11.2, 7.0)]);
                    lines(&[(3.0, 13.2), (13.0, 13.2)]);
                }
                Icon::Hide => {
                    for (a, b) in [((2.5, 5.0), (2.5, 2.5)), ((13.5, 5.0), (13.5, 2.5)), ((2.5, 11.0), (2.5, 13.5)), ((13.5, 11.0), (13.5, 13.5))] {
                        let c = (if b.0 < 8.0 { 5.0 } else { 11.0 }, b.1);
                        lines(&[a, b, c]);
                    }
                    lines(&[(5.8, 5.8), (10.2, 10.2)]);
                    lines(&[(10.2, 5.8), (5.8, 10.2)]);
                }
                Icon::Search => {
                    arc(2.5, 2.5, 8.5, 0.0, 360.0);
                    lines(&[(10.0, 10.0), (13.5, 13.5)]);
                }
                Icon::Bookmarks => shape(&[(4.0, 2.5), (12.0, 2.5), (12.0, 13.5), (8.0, 10.5), (4.0, 13.5)], false),
                Icon::Spin(a) => arc(2.5, 2.5, 11.0, a as f32, 250.0),
                Icon::Muted => {
                    shape(&[(2.5, 6.2), (5.0, 6.2), (8.5, 3.2), (8.5, 12.8), (5.0, 9.8), (2.5, 9.8)], true);
                    lines(&[(10.8, 6.2), (14.2, 9.8)]);
                    lines(&[(14.2, 6.2), (10.8, 9.8)]);
                }
                Icon::Back => {
                    lines(&[(13.0, 8.0), (3.0, 8.0)]);
                    lines(&[(7.5, 3.5), (3.0, 8.0), (7.5, 12.5)]);
                }
                Icon::Forward => {
                    lines(&[(3.0, 8.0), (13.0, 8.0)]);
                    lines(&[(8.5, 3.5), (13.0, 8.0), (8.5, 12.5)]);
                }
                Icon::Reload => {
                    let a = p(2.8, 2.8);
                    GdipDrawArc(self.g, pen, a.X, a.Y, 10.4 * k, 10.4 * k, -20.0, -300.0);
                    lines(&[(13.2, 2.6), (13.0, 6.3), (9.4, 6.0)]);
                }
                Icon::Stop | Icon::Close => {
                    let m = if i == Icon::Close { 4.5 } else { 3.5 };
                    lines(&[(m, m), (16.0 - m, 16.0 - m)]);
                    lines(&[(16.0 - m, m), (m, 16.0 - m)]);
                }
                Icon::Plus => {
                    lines(&[(8.0, 3.0), (8.0, 13.0)]);
                    lines(&[(3.0, 8.0), (13.0, 8.0)]);
                }
                Icon::Menu => {
                    for y in [4.0, 8.0, 12.0] {
                        lines(&[(3.0, y), (13.0, y)]);
                    }
                }
                Icon::Star | Icon::StarFilled => {
                    let v: Vec<(f32, f32)> = (0..10)
                        .map(|n| {
                            let a = std::f32::consts::PI * (n as f32 / 5.0 - 0.5);
                            let r = if n % 2 == 0 { 6.6 } else { 2.9 };
                            (8.0 + r * a.cos(), 8.4 + r * a.sin())
                        })
                        .collect();
                    shape(&v, i == Icon::StarFilled);
                }
                Icon::Shield => shape(&shield, true),
                Icon::ShieldOff => {
                    shape(&shield, false);
                    lines(&[(2.0, 14.0), (14.0, 2.0)]);
                }
                Icon::Minimize => lines(&[(3.0, 8.0), (13.0, 8.0)]),
                Icon::Maximize => shape(&[(3.5, 3.5), (12.5, 3.5), (12.5, 12.5), (3.5, 12.5)], false),
                Icon::Restore => {
                    shape(&[(3.5, 5.5), (10.5, 5.5), (10.5, 12.5), (3.5, 12.5)], false);
                    lines(&[(5.5, 5.5), (5.5, 3.5), (12.5, 3.5), (12.5, 10.5), (10.5, 10.5)]);
                }
                Icon::Page => {
                    shape(&[(4.0, 2.5), (9.5, 2.5), (12.0, 5.0), (12.0, 13.5), (4.0, 13.5)], false);
                }
                Icon::Sound => {
                    shape(&[(2.5, 6.2), (5.0, 6.2), (8.5, 3.2), (8.5, 12.8), (5.0, 9.8), (2.5, 9.8)], true);
                    let a = p(7.5, 4.5);
                    GdipDrawArc(self.g, pen, a.X, a.Y, 6.0 * k, 7.0 * k, -50.0, 100.0);
                }
            }
            GdipDeletePen(pen);
        }
    }
}

impl Drop for Canvas {
    fn drop(&mut self) {
        unsafe {
            GdipDeleteGraphics(self.g);
        }
    }
}
