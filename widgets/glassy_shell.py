#!/usr/bin/env python3
"""
glassy_shell.py — Single-process, low-RAM (~30 MB) Quickshell-inspired desktop shell
for Linux Mint (X11 / Cinnamon / XFCE / MATE).

Includes in one GTK3+Cairo process:
  1. Top Shell Bar: App Launcher button, interactive X11 Workspaces (wmctrl),
     active window title, compact clock + media status, Wi-Fi / Volume / Battery,
     and Control Center toggle.
  2. Right Edge Box: Pure #000 translucent telemetry rings (CPU, RAM, DISK, BAT/AC)
     docked flush to the right screen edge with slight inner corner radius.
  3. Bottom-Left Stack: Pure #000 translucent Music Widget (MPRIS playerctl + animated
     equalizer bars) above a compact Anurati + Ubuntu Sans Day/Date/Time widget.
  4. On-Demand Overlays: Instant App Launcher (SIGUSR1 or click) and Control Center
     (SIGUSR2 or click) with Wi-Fi, Bluetooth, Volume, Brightness, and Power actions.
"""
import configparser
import datetime
import glob
import math
import os
import signal
import subprocess
import sys

import gi
gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gtk, Gdk, GLib
import cairo
import psutil

from common import (
    draw_rounded_box,
    draw_side_box,
    get_scale,
    get_workarea,
    load_config,
    place,
)

S = get_scale()
CFG = load_config()

CYAN = (0.0, 0.8, 1.0)
GREEN = (0.0, 1.0, 0.6)
VIOLET = (0.66, 0.47, 1.0)
AMBER = (1.0, 0.6, 0.0)
RED = (1.0, 0.27, 0.4)


def px(n):
    return max(1, int(round(n * S)))


def fs(n):
    return f"{n * S:.1f}"


def run_cmd(cmd):
    try:
        return subprocess.check_output(cmd, stderr=subprocess.DEVNULL, text=True, timeout=0.8).strip()
    except Exception:
        return ""


def spawn(cmd):
    try:
        subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    except Exception:
        pass


def get_battery():
    try:
        b = psutil.sensors_battery()
    except Exception:
        return None
    if b is None:
        return None
    return int(b.percent), bool(b.power_plugged)


def get_workspaces():
    """Returns (current_idx, total_count) using wmctrl -d."""
    out = run_cmd(["wmctrl", "-d"])
    if not out:
        return 0, 4
    lines = [l for l in out.splitlines() if l.strip()]
    cur = 0
    for i, line in enumerate(lines):
        parts = line.split()
        if len(parts) > 1 and parts[1] == "*":
            cur = i
            break
    return cur, max(1, len(lines))


def get_active_window_title():
    wid = run_cmd(["xprop", "-root", "_NET_ACTIVE_WINDOW"])
    if not wid or "0x0" in wid:
        return "Desktop"
    hex_id = wid.split()[-1]
    name = run_cmd(["xprop", "-id", hex_id, "_NET_WM_NAME"])
    if "=" in name:
        title = name.split("=", 1)[1].strip().strip('"')
        return title[:38] if title else "Desktop"
    return "Desktop"


def get_volume():
    out = run_cmd(["pactl", "get-sink-volume", "@DEFAULT_SINK@"])
    for token in out.split():
        if token.endswith("%"):
            try:
                return max(0, min(100, int(token.rstrip("%"))))
            except ValueError:
                pass
    return 70


def get_wifi_enabled():
    out = run_cmd(["nmcli", "radio", "wifi"])
    return out.lower() == "enabled"


def get_desktop_apps():
    """Reads Freedesktop .desktop files once for instant zero-lag launching."""
    apps = []
    seen = set()
    dirs = [
        os.path.expanduser("~/.local/share/applications"),
        "/usr/share/applications",
        "/usr/local/share/applications",
    ]
    for d in dirs:
        for path in sorted(glob.glob(os.path.join(d, "*.desktop"))):
            cp = configparser.ConfigParser(interpolation=None)
            try:
                cp.read(path, encoding="utf-8")
                if not cp.has_section("Desktop Entry"):
                    continue
                sec = cp["Desktop Entry"]
                if sec.get("NoDisplay", "").lower() == "true":
                    continue
                if sec.get("Type", "") != "Application":
                    continue
                name = sec.get("Name", "").strip()
                exec_cmd = sec.get("Exec", "").strip()
                if not name or not exec_cmd or name in seen:
                    continue
                # Strip %u, %F, etc. desktop field codes
                clean_exec = " ".join(
                    p for p in exec_cmd.split() if not p.startswith("%")
                )
                seen.add(name)
                apps.append((name, clean_exec))
            except Exception:
                continue
    apps.sort(key=lambda x: x[0].lower())
    return apps


def query_playerctl():
    status = run_cmd(["playerctl", "status"]).lower()
    if not status:
        return False, "No media playing", "Linux MPRIS", 0.0
    playing = status == "playing"
    meta = run_cmd([
        "playerctl",
        "metadata",
        "--format",
        "{{title}}\t{{artist}}\t{{mpris:length}}",
    ])
    parts = meta.split("\t") if meta else []
    title = (parts[0] if len(parts) > 0 and parts[0] else "Active Media")[:24]
    artist = (parts[1] if len(parts) > 1 and parts[1] else "MPRIS Player")[:24]
    length_us = int(parts[2]) if len(parts) > 2 and parts[2].isdigit() else 0
    progress = 0.0
    if length_us > 0:
        pos = run_cmd(["playerctl", "position"])
        try:
            progress = max(0.0, min(1.0, (float(pos) * 1_000_000) / length_us))
        except ValueError:
            pass
    return playing, title, artist, progress


def draw_plug(cr, x, y, u):
    cr.set_source_rgba(1, 1, 1, 1)
    for dx in (-3.2, 3.2):
        cr.rectangle(x + dx * u - 1.2 * u, y - 9 * u, 2.4 * u, 6.2 * u)
    cr.fill()
    left, right, top, bottom, r = x - 6.5 * u, x + 6.5 * u, y - 3.2 * u, y + 4 * u, 2 * u
    cr.new_sub_path()
    cr.arc(right - r, top + r, r, -math.pi / 2, 0)
    cr.arc(right - r, bottom - r, r, 0, math.pi / 2)
    cr.arc(left + r, bottom - r, r, math.pi / 2, math.pi)
    cr.arc(left + r, top + r, r, math.pi, 3 * math.pi / 2)
    cr.close_path()
    cr.fill()
    cr.set_line_width(2.4 * u)
    cr.set_line_cap(cairo.LINE_CAP_ROUND)
    cr.move_to(x, y + 4 * u)
    cr.line_to(x, y + 9 * u)
    cr.stroke()
    cr.set_line_cap(cairo.LINE_CAP_BUTT)


def apply_transparent_css():
    css = Gtk.CssProvider()
    css.load_from_data(b"""
        window, button, entry, scale, progressbar {
            background: transparent;
            box-shadow: none;
            text-shadow: none;
        }
        button {
            border: none;
            color: #e6eef4;
            padding: 2px 6px;
            border-radius: 6px;
            transition: background-color 140ms ease;
        }
        button:hover {
            background: rgba(255, 255, 255, 0.12);
        }
        button.active-ws {
            background: rgba(0, 204, 255, 0.22);
            color: #00ccff;
            font-weight: bold;
        }
        button.toggle-on {
            background: rgba(0, 204, 255, 0.22);
            color: #00ccff;
            border: 1px solid rgba(0, 204, 255, 0.45);
        }
        button.toggle-off {
            background: rgba(255, 255, 255, 0.07);
            color: #cfd8df;
            border: 1px solid rgba(255, 255, 255, 0.1);
        }
        entry {
            background: rgba(255, 255, 255, 0.08);
            color: #ffffff;
            border: 1px solid rgba(255, 255, 255, 0.16);
            border-radius: 8px;
            padding: 6px 10px;
        }
        progressbar trough {
            min-height: 3px;
            background: rgba(255, 255, 255, 0.15);
            border-radius: 99px;
        }
        progressbar progress {
            min-height: 3px;
            background: #00ccff;
            border-radius: 99px;
        }
    """)
    Gtk.StyleContext.add_provider_for_screen(
        Gdk.Screen.get_default(), css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
    )


class TransparentWindow(Gtk.Window):
    def __init__(self, title, keep_below=True):
        super().__init__()
        self.win_title = title
        self.set_title(title)
        self.set_decorated(False)
        self.set_skip_taskbar_hint(True)
        self.set_skip_pager_hint(True)
        if keep_below:
            self.set_keep_below(True)
        else:
            self.set_keep_above(True)
        self.stick()
        screen = self.get_screen()
        visual = screen.get_rgba_visual()
        if visual:
            self.set_visual(visual)
        self.set_app_paintable(True)
        self.connect("draw", self._clear_bg)

    def _clear_bg(self, _widget, cr):
        cr.set_source_rgba(0, 0, 0, 0)
        cr.set_operator(cairo.OPERATOR_SOURCE)
        cr.paint()
        cr.set_operator(cairo.OPERATOR_OVER)


class TopBar(TransparentWindow):
    def __init__(self, shell):
        super().__init__("GlassyBar", keep_below=False)
        self.shell = shell
        self.set_type_hint(Gdk.WindowTypeHint.DOCK)
        wa_x, wa_y, wa_w, _wa_h = get_workarea()
        self.win_w = wa_w - px(24)
        self.win_h = px(34)
        self.pos_x = wa_x + px(12)
        self.pos_y = wa_y + px(8)
        self.set_default_size(self.win_w, self.win_h)
        self.move(self.pos_x, self.pos_y)

        overlay = Gtk.Overlay()
        bg = Gtk.DrawingArea()
        bg.connect("draw", lambda w, cr: draw_rounded_box(cr, w.get_allocated_width(), w.get_allocated_height(), 10 * S))
        overlay.add(bg)

        row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=px(8))
        row.set_margin_start(px(10))
        row.set_margin_end(px(10))

        # Left: Launcher + Workspaces + Active Window
        left = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=px(4))
        app_btn = Gtk.Button(label="Apps")
        app_btn.connect("clicked", lambda _b: self.shell.toggle_launcher())
        left.pack_start(app_btn, False, False, 0)

        self.ws_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=px(2))
        self.ws_buttons = []
        for idx in range(5):
            b = Gtk.Button(label=str(idx + 1))
            b.connect("clicked", lambda _b, i=idx: (spawn(["wmctrl", "-s", str(i)]), self.refresh()))
            self.ws_box.pack_start(b, False, False, 0)
            self.ws_buttons.append(b)
        left.pack_start(self.ws_box, False, False, px(4))

        self.win_label = Gtk.Label(xalign=0)
        self.win_label.set_ellipsize(3)
        left.pack_start(self.win_label, False, False, px(4))
        row.pack_start(left, True, True, 0)

        # Center: Compact Date & Time
        self.center_label = Gtk.Label()
        row.set_center_widget(self.center_label)

        # Right: System status + Control Center trigger
        right = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=px(8))
        self.status_label = Gtk.Label()
        right.pack_start(self.status_label, False, False, 0)

        ctrl_btn = Gtk.Button(label="Control")
        ctrl_btn.connect("clicked", lambda _b: self.shell.toggle_control())
        right.pack_end(ctrl_btn, False, False, 0)
        row.pack_end(right, False, False, 0)

        overlay.add_overlay(row)
        self.add(overlay)
        self.refresh()
        self.show_all()
        GLib.timeout_add(700, lambda: (place(self.win_title, self.pos_x, self.pos_y, self.win_w, self.win_h), False)[1])

    def refresh(self):
        cur_ws, total_ws = get_workspaces()
        for i, btn in enumerate(self.ws_buttons):
            btn.set_visible(i < total_ws)
            ctx = btn.get_style_context()
            if i == cur_ws:
                ctx.add_class("active-ws")
            else:
                ctx.remove_class("active-ws")
        title = GLib.markup_escape_text(get_active_window_title())
        self.win_label.set_markup(f'<span foreground="#9ba7b0" font="{fs(8.5)}">{title}</span>')

        now = datetime.datetime.now().strftime("%a %d %b · %I:%M %p")
        self.center_label.set_markup(f'<span foreground="#ffffff" font="{fs(9)}" weight="bold">{now}</span>')

        vol = get_volume()
        wifi = "Wi-Fi" if get_wifi_enabled() else "Offline"
        batt = get_battery()
        batt_str = "AC" if batt is None else f"{batt[0]}%"
        self.status_label.set_markup(
            f'<span foreground="#b7c2ca" font="{fs(8.5)}">{wifi} · Vol {vol}% · {batt_str}</span>'
        )
        return True


class RightTelemetryBox(TransparentWindow):
    def __init__(self):
        super().__init__("GlassyRight", keep_below=True)
        self.win_w = px(68)
        self.win_h = px(282)
        self.set_default_size(self.win_w, self.win_h)
        wa_x, wa_y, wa_w, wa_h = get_workarea()
        self.pos_x = wa_x + wa_w - self.win_w
        self.pos_y = wa_y + (wa_h - self.win_h) // 2
        self.move(self.pos_x, self.pos_y)

        overlay = Gtk.Overlay()
        bg = Gtk.DrawingArea()
        bg.connect("draw", lambda w, cr: draw_side_box(cr, w.get_allocated_width(), w.get_allocated_height(), 12 * S, "right"))
        overlay.add(bg)

        self.ring_area = Gtk.DrawingArea()
        self.ring_area.set_size_request(px(56), px(262))
        self.ring_area.connect("draw", self.draw_rings)

        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        box.set_margin_top(px(10))
        box.set_margin_bottom(px(10))
        box.set_margin_start(px(6))
        box.set_margin_end(px(6))
        box.pack_start(self.ring_area, True, True, 0)
        overlay.add_overlay(box)
        self.add(overlay)
        self.show_all()
        GLib.timeout_add(700, lambda: (place(self.win_title, self.pos_x, self.pos_y, self.win_w, self.win_h), False)[1])

    def draw_rings(self, widget, cr):
        w = widget.get_allocated_width()
        cr.set_source_rgba(0, 0, 0, 0)
        cr.paint()
        cpu = int(psutil.cpu_percent())
        ram = int(psutil.virtual_memory().percent)
        disk = int(psutil.disk_usage("/").percent)
        batt = get_battery()
        cx = w // 2
        if batt is None:
            last = (cx, px(228), 100, GREEN, "AC", True)
        else:
            pct, plugged = batt
            label = "CHG" if (plugged and pct < 100) else "BAT"
            last = (cx, px(228), pct, GREEN if plugged else RED, label, False)

        items = [
            (cx, px(30), cpu, CYAN, "CPU", False),
            (cx, px(96), ram, VIOLET, "RAM", False),
            (cx, px(162), disk, AMBER, "DISK", False),
            last,
        ]
        for x, y, val, color, label, is_plug in items:
            r = 20 * S
            cr.set_source_rgba(1, 1, 1, 0.14)
            cr.set_line_width(5 * S)
            cr.new_path()
            cr.arc(x, y, r, 0, 2 * math.pi)
            cr.stroke()
            cr.set_source_rgba(*color, 1.0)
            cr.set_line_width(5 * S)
            if val > 0:
                cr.new_path()
                if val >= 100:
                    cr.arc(x, y, r, 0, 2 * math.pi)
                else:
                    cr.arc(x, y, r, -math.pi / 2, -math.pi / 2 + (2 * math.pi * val / 100))
                cr.stroke()
            if is_plug:
                draw_plug(cr, x, y, 0.85 * S)
            else:
                cr.set_source_rgba(1, 1, 1, 1)
                cr.select_font_face("Ubuntu Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
                cr.set_font_size(7.5 * S)
                text = f"{val}%"
                ext = cr.text_extents(text)
                cr.move_to(x - ext[2] / 2 - ext[0], y - ext[3] / 2 - ext[1])
                cr.show_text(text)
            cr.set_source_rgba(0.85, 0.85, 0.85, 1)
            cr.select_font_face("Ubuntu Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
            cr.set_font_size(6.5 * S)
            ext = cr.text_extents(label)
            cr.move_to(x - ext[2] / 2 - ext[0], y + r + 10 * S)
            cr.show_text(label)

    def refresh(self):
        self.ring_area.queue_draw()
        return True


class BottomLeftStack(TransparentWindow):
    """Single lightweight window rendering the Music Widget above the compact Day/Date/Time."""
    def __init__(self):
        super().__init__("GlassyBottomLeft", keep_below=True)
        self.win_w = px(256)
        self.win_h = px(182)
        self.set_default_size(self.win_w, self.win_h)
        wa_x, wa_y, _wa_w, wa_h = get_workarea()
        self.pos_x = wa_x + px(24)
        self.pos_y = wa_y + wa_h - self.win_h - px(18)
        self.move(self.pos_x, self.pos_y)

        self.playing = False
        self.phase = 0.0

        root = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=px(10))

        # Music card (#000 translucent rounded box)
        music_overlay = Gtk.Overlay()
        music_bg = Gtk.DrawingArea()
        music_bg.connect("draw", lambda w, cr: draw_rounded_box(cr, w.get_allocated_width(), w.get_allocated_height(), 12 * S))
        music_overlay.add(music_bg)

        m_inner = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=px(6))
        m_inner.set_margin_top(px(10))
        m_inner.set_margin_bottom(px(9))
        m_inner.set_margin_start(px(12))
        m_inner.set_margin_end(px(12))

        top_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=px(10))
        self.eq_area = Gtk.DrawingArea()
        self.eq_area.set_size_request(px(32), px(26))
        self.eq_area.connect("draw", self.draw_eq)
        top_row.pack_start(self.eq_area, False, False, 0)

        meta = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=px(1))
        meta.set_valign(Gtk.Align.CENTER)
        self.title_lbl = Gtk.Label(xalign=0)
        self.title_lbl.set_ellipsize(3)
        self.artist_lbl = Gtk.Label(xalign=0)
        self.artist_lbl.set_ellipsize(3)
        meta.pack_start(self.title_lbl, False, False, 0)
        meta.pack_start(self.artist_lbl, False, False, 0)
        top_row.pack_start(meta, True, True, 0)

        ctrls = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=px(2))
        for glyph, cmd in [("⏮", "previous"), ("⏯", "play-pause"), ("⏭", "next")]:
            b = Gtk.Button(label=glyph)
            b.connect("clicked", lambda _b, c=cmd: (spawn(["playerctl", c]), GLib.timeout_add(160, lambda: (self.refresh_media(), False)[1])))
            ctrls.pack_start(b, False, False, 0)
        top_row.pack_end(ctrls, False, False, 0)
        m_inner.pack_start(top_row, True, True, 0)

        self.progress = Gtk.ProgressBar()
        m_inner.pack_end(self.progress, False, False, 0)
        music_overlay.add_overlay(m_inner)
        root.pack_start(music_overlay, False, False, 0)

        # Compact Clock below Music widget (Anurati day + Ubuntu Sans date & time)
        self.clock_area = Gtk.DrawingArea()
        self.clock_area.set_size_request(px(256), px(88))
        self.clock_area.connect("draw", self.draw_clock)
        root.pack_start(self.clock_area, False, False, 0)

        self.add(root)
        self.refresh_media()
        self.show_all()
        GLib.timeout_add(700, lambda: (place(self.win_title, self.pos_x, self.pos_y, self.win_w, self.win_h), False)[1])

    def draw_eq(self, widget, cr):
        w = widget.get_allocated_width()
        h = widget.get_allocated_height()
        cr.set_source_rgba(0, 0, 0, 0)
        cr.paint()
        bars = 5
        bw = max(2, px(3))
        gap = max(2, px(3))
        start_x = (w - (bars * bw + (bars - 1) * gap)) / 2
        max_h = h - px(6)
        min_h = px(4)
        for i in range(bars):
            if self.playing:
                wave = 0.5 + 0.5 * math.sin(self.phase * (1.1 + i * 0.25) + i * 1.15)
                bh = min_h + wave * (max_h - min_h)
            else:
                bh = min_h + (i % 2) * px(2)
            bx = start_x + i * (bw + gap)
            by = h - px(3) - bh
            r = bw / 2
            cr.set_source_rgba(*CYAN, 0.95 if self.playing else 0.45)
            cr.new_sub_path()
            cr.arc(bx + r, by + r, r, math.pi, 0)
            cr.line_to(bx + bw, by + bh - r)
            cr.arc(bx + r, by + bh - r, r, 0, math.pi)
            cr.close_path()
            cr.fill()

    def draw_clock(self, _widget, cr):
        cr.set_source_rgba(0, 0, 0, 0)
        cr.paint()
        now = datetime.datetime.now()
        day_str = now.strftime("%A").upper()
        date_str = now.strftime("%d %B, %Y.")
        time_str = now.strftime("%I:%M %p")

        cr.set_source_rgba(1, 1, 1, 1)
        cr.select_font_face("Anurati", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL)
        cr.set_font_size(27 * S)
        cr.move_to(2, 28 * S)
        cr.show_text(day_str)

        cr.set_source_rgba(1, 1, 1, 0.88)
        cr.select_font_face("Ubuntu Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL)
        cr.set_font_size(10.5 * S)
        cr.move_to(2, 46 * S)
        cr.show_text(date_str)

        cr.set_source_rgba(1, 1, 1, 1)
        cr.select_font_face("Ubuntu Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
        cr.set_font_size(13 * S)
        cr.move_to(2, 64 * S)
        cr.show_text(time_str)

    def animate(self):
        if self.playing:
            self.phase += 0.38
        self.eq_area.queue_draw()
        return True

    def refresh_media(self):
        playing, title, artist, prog = query_playerctl()
        self.playing = playing
        self.title_lbl.set_markup(f'<span foreground="#ffffff" font="{fs(9)}" weight="bold">{GLib.markup_escape_text(title)}</span>')
        self.artist_lbl.set_markup(f'<span foreground="#9ca8b2" font="{fs(7.5)}">{GLib.markup_escape_text(artist)}</span>')
        self.progress.set_fraction(prog)
        self.clock_area.queue_draw()
        return True


class ControlCenter(TransparentWindow):
    def __init__(self):
        super().__init__("GlassyControl", keep_below=False)
        self.win_w = px(280)
        self.win_h = px(260)
        self.set_default_size(self.win_w, self.win_h)
        wa_x, wa_y, wa_w, _wa_h = get_workarea()
        self.pos_x = wa_x + wa_w - self.win_w - px(12)
        self.pos_y = wa_y + px(48)
        self.move(self.pos_x, self.pos_y)

        overlay = Gtk.Overlay()
        bg = Gtk.DrawingArea()
        bg.connect("draw", lambda w, cr: draw_rounded_box(cr, w.get_allocated_width(), w.get_allocated_height(), 12 * S, opacity=0.92))
        overlay.add(bg)

        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=px(10))
        box.set_margin_top(px(14))
        box.set_margin_bottom(px(14))
        box.set_margin_start(px(14))
        box.set_margin_end(px(14))

        hdr = Gtk.Label(xalign=0)
        hdr.set_markup(f'<span foreground="#00ccff" font="{fs(9.5)}" weight="bold">CONTROL CENTER</span>')
        box.pack_start(hdr, False, False, 0)

        toggles = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=px(8))
        self.wifi_btn = Gtk.Button(label="Wi-Fi")
        self.wifi_btn.connect("clicked", self._toggle_wifi)
        self.bt_btn = Gtk.Button(label="Bluetooth")
        self.bt_btn.connect("clicked", lambda _b: spawn(["blueman-manager"]))
        toggles.pack_start(self.wifi_btn, True, True, 0)
        toggles.pack_start(self.bt_btn, True, True, 0)
        box.pack_start(toggles, False, False, 0)

        vol_lbl = Gtk.Label(xalign=0)
        vol_lbl.set_markup(f'<span foreground="#cfd8df" font="{fs(8.5)}">Volume</span>')
        box.pack_start(vol_lbl, False, False, 0)
        self.vol_scale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 100, 2)
        self.vol_scale.set_draw_value(False)
        self.vol_scale.set_value(get_volume())
        self.vol_scale.connect("value-changed", lambda s: spawn(["pactl", "set-sink-volume", "@DEFAULT_SINK@", f"{int(s.get_value())}%"]))
        box.pack_start(self.vol_scale, False, False, 0)

        pwr_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=px(6))
        for label, cmd in [
            ("Lock", ["loginctl", "lock-session"]),
            ("Sleep", ["systemctl", "suspend"]),
            ("Settings", ["cinnamon-settings"]),
        ]:
            b = Gtk.Button(label=label)
            b.get_style_context().add_class("toggle-off")
            b.connect("clicked", lambda _b, c=cmd: (self.hide(), spawn(c)))
            pwr_row.pack_start(b, True, True, 0)
        box.pack_end(pwr_row, False, False, 0)

        overlay.add_overlay(box)
        self.add(overlay)
        self.connect("key-press-event", lambda _w, e: self.hide() if e.keyval == Gdk.KEY_Escape else None)

    def _toggle_wifi(self, _btn):
        state = "off" if get_wifi_enabled() else "on"
        spawn(["nmcli", "radio", "wifi", state])
        GLib.timeout_add(300, lambda: (self.sync_state(), False)[1])

    def sync_state(self):
        ctx = self.wifi_btn.get_style_context()
        if get_wifi_enabled():
            ctx.remove_class("toggle-off")
            ctx.add_class("toggle-on")
        else:
            ctx.remove_class("toggle-on")
            ctx.add_class("toggle-off")
        self.bt_btn.get_style_context().add_class("toggle-off")

    def toggle(self):
        if self.get_visible():
            self.hide()
        else:
            self.sync_state()
            self.vol_scale.set_value(get_volume())
            self.show_all()
            place(self.win_title, self.pos_x, self.pos_y, self.win_w, self.win_h)
            self.present()


class AppLauncher(TransparentWindow):
    def __init__(self):
        super().__init__("GlassyLauncher", keep_below=False)
        self.win_w = px(380)
        self.win_h = px(340)
        self.set_default_size(self.win_w, self.win_h)
        wa_x, wa_y, wa_w, wa_h = get_workarea()
        self.pos_x = wa_x + (wa_w - self.win_w) // 2
        self.pos_y = wa_y + (wa_h - self.win_h) // 3
        self.move(self.pos_x, self.pos_y)
        self.apps = get_desktop_apps()

        overlay = Gtk.Overlay()
        bg = Gtk.DrawingArea()
        bg.connect("draw", lambda w, cr: draw_rounded_box(cr, w.get_allocated_width(), w.get_allocated_height(), 12 * S, opacity=0.92))
        overlay.add(bg)

        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=px(8))
        box.set_margin_top(px(14))
        box.set_margin_bottom(px(14))
        box.set_margin_start(px(14))
        box.set_margin_end(px(14))

        self.entry = Gtk.Entry()
        self.entry.set_placeholder_text("Search applications...")
        self.entry.connect("changed", self._on_search)
        self.entry.connect("activate", self._launch_first)
        box.pack_start(self.entry, False, False, 0)

        scroll = Gtk.ScrolledWindow()
        scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        self.list_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=px(3))
        scroll.add(self.list_box)
        box.pack_start(scroll, True, True, 0)

        overlay.add_overlay(box)
        self.add(overlay)
        self.connect("key-press-event", lambda _w, e: self.hide() if e.keyval == Gdk.KEY_Escape else None)
        self._populate("")

    def _populate(self, query):
        for child in self.list_box.get_children():
            self.list_box.remove(child)
        q = query.strip().lower()
        matches = [a for a in self.apps if q in a[0].lower()][:14]
        self.first_exec = matches[0][1] if matches else None
        for name, cmd in matches:
            btn = Gtk.Button(label=name)
            btn.set_alignment(0.0, 0.5)
            btn.connect("clicked", lambda _b, c=cmd: self._launch(c))
            self.list_box.pack_start(btn, False, False, 0)
        self.list_box.show_all()

    def _on_search(self, entry):
        self._populate(entry.get_text())

    def _launch_first(self, _entry):
        if self.first_exec:
            self._launch(self.first_exec)

    def _launch(self, cmd):
        self.hide()
        spawn(["sh", "-c", cmd])

    def toggle(self):
        if self.get_visible():
            self.hide()
        else:
            self.entry.set_text("")
            self._populate("")
            self.show_all()
            place(self.win_title, self.pos_x, self.pos_y, self.win_w, self.win_h)
            self.present()
            self.entry.grab_focus()


class GlassyShell:
    def __init__(self):
        apply_transparent_css()
        self.bar = TopBar(self)
        self.right = RightTelemetryBox()
        self.bottom_left = BottomLeftStack()
        self.control = ControlCenter()
        self.launcher = AppLauncher()

        GLib.timeout_add(120, self.bottom_left.animate)
        GLib.timeout_add(1200, self.bottom_left.refresh_media)
        GLib.timeout_add(2000, self.right.refresh)
        GLib.timeout_add(1500, self.bar.refresh)

        GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, signal.SIGUSR1, self._sig_launcher)
        GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, signal.SIGUSR2, self._sig_control)

    def _sig_launcher(self):
        self.toggle_launcher()
        return True

    def _sig_control(self):
        self.toggle_control()
        return True

    def toggle_launcher(self):
        if self.control.get_visible():
            self.control.hide()
        self.launcher.toggle()

    def toggle_control(self):
        if self.launcher.get_visible():
            self.launcher.hide()
        self.control.toggle()


if __name__ == "__main__":
    GlassyShell()
    Gtk.main()
