import math
import os
import subprocess
import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gtk, Gdk, GLib
import cairo

from common import draw_rounded_box, get_scale, get_workarea, place

S = get_scale()
TITLE = "GlassyMusic"


def px(n):
    return max(1, int(round(n * S)))


def fs(n):
    return f"{n * S:.1f}"


def query_playerctl():
    """Returns (playing: bool, title: str, artist: str, progress: float)."""
    try:
        status = subprocess.check_output(
            ["playerctl", "status"], stderr=subprocess.DEVNULL, text=True, timeout=1
        ).strip().lower()
    except Exception:
        return False, "No media playing", "Linux MPRIS", 0.0

    playing = status == "playing"
    try:
        meta = subprocess.check_output(
            ["playerctl", "metadata", "--format", "{{title}}\t{{artist}}\t{{mpris:length}}"],
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=1,
        ).strip()
        parts = meta.split("\t")
        title = (parts[0] if len(parts) > 0 and parts[0] else "Unknown Track")[:26]
        artist = (parts[1] if len(parts) > 1 and parts[1] else "Unknown Artist")[:26]
        length_us = int(parts[2]) if len(parts) > 2 and parts[2].isdigit() else 0
    except Exception:
        title, artist, length_us = "Active Media", "MPRIS Player", 0

    progress = 0.0
    if length_us > 0:
        try:
            pos_s = float(
                subprocess.check_output(
                    ["playerctl", "position"], stderr=subprocess.DEVNULL, text=True, timeout=1
                ).strip()
            )
            progress = max(0.0, min(1.0, (pos_s * 1_000_000) / length_us))
        except Exception:
            pass

    return playing, title, artist, progress


def run_playerctl(cmd):
    try:
        subprocess.Popen(
            ["playerctl", cmd],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except FileNotFoundError:
        pass


class MusicWidget(Gtk.Window):
    def __init__(self):
        super().__init__()
        self.set_title(TITLE)
        self.set_decorated(False)
        self.set_skip_taskbar_hint(True)
        self.set_skip_pager_hint(True)
        self.set_keep_below(True)
        self.stick()
        screen = self.get_screen()
        visual = screen.get_rgba_visual()
        if visual:
            self.set_visual(visual)
        self.set_app_paintable(True)
        self.connect("draw", self.on_draw)

        self.win_w = px(236)
        self.win_h = px(74)
        self.set_default_size(self.win_w, self.win_h)

        wa_x, wa_y, wa_w, wa_h = get_workarea()
        # Sit cleanly above the bottom-left Conky clock
        clock_block_h = px(102)
        self.pos_x = wa_x + px(26)
        self.pos_y = wa_y + wa_h - clock_block_h - self.win_h
        self.move(self.pos_x, self.pos_y)

        self.playing = False
        self.track_title = "No media playing"
        self.track_artist = "Linux MPRIS"
        self.progress = 0.0
        self.phase = 0.0

        self.build_ui()
        self.refresh_player()
        GLib.timeout_add(110, self.animate_bars)
        GLib.timeout_add(1200, self.refresh_player)
        self.show_all()
        GLib.timeout_add(800, self.force_position)

    def force_position(self):
        place(TITLE, self.pos_x, self.pos_y, self.win_w, self.win_h)
        return False

    def on_draw(self, widget, cr):
        cr.set_source_rgba(0, 0, 0, 0)
        cr.set_operator(cairo.OPERATOR_SOURCE)
        cr.paint()
        cr.set_operator(cairo.OPERATOR_OVER)

    def draw_glass_bg(self, widget, cr):
        draw_rounded_box(cr, widget.get_allocated_width(), widget.get_allocated_height(), 12 * S)

    def draw_eq_bars(self, widget, cr):
        w = widget.get_allocated_width()
        h = widget.get_allocated_height()
        cr.set_source_rgba(0, 0, 0, 0)
        cr.paint()

        bar_count = 5
        bar_w = max(2, px(3.2))
        gap = max(2, px(3))
        total_w = bar_count * bar_w + (bar_count - 1) * gap
        start_x = (w - total_w) / 2
        max_h = h - px(8)
        min_h = px(4)

        for i in range(bar_count):
            if self.playing:
                wave = 0.5 + 0.5 * math.sin(self.phase * (1.1 + i * 0.25) + i * 1.15)
                bh = min_h + wave * (max_h - min_h)
            else:
                bh = min_h + (i % 2) * px(2)
            bx = start_x + i * (bar_w + gap)
            by = h - px(4) - bh
            r = bar_w / 2
            cr.set_source_rgba(0.0, 0.8, 1.0, 0.95 if self.playing else 0.45)
            cr.new_sub_path()
            cr.arc(bx + r, by + r, r, math.pi, 0)
            cr.line_to(bx + bar_w, by + bh - r)
            cr.arc(bx + r, by + bh - r, r, 0, math.pi)
            cr.close_path()
            cr.fill()

    def build_ui(self):
        overlay = Gtk.Overlay()
        bg = Gtk.DrawingArea()
        bg.connect("draw", self.draw_glass_bg)
        overlay.add(bg)

        root = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=px(5))
        root.set_margin_top(px(10))
        root.set_margin_bottom(px(9))
        root.set_margin_start(px(12))
        root.set_margin_end(px(12))

        top_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=px(10))

        self.eq_area = Gtk.DrawingArea()
        self.eq_area.set_size_request(px(34), px(28))
        self.eq_area.connect("draw", self.draw_eq_bars)
        top_row.pack_start(self.eq_area, False, False, 0)

        meta_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=px(1))
        meta_box.set_valign(Gtk.Align.CENTER)
        self.title_label = Gtk.Label(xalign=0)
        self.title_label.set_ellipsize(3)
        self.artist_label = Gtk.Label(xalign=0)
        self.artist_label.set_ellipsize(3)
        meta_box.pack_start(self.title_label, False, False, 0)
        meta_box.pack_start(self.artist_label, False, False, 0)
        top_row.pack_start(meta_box, True, True, 0)

        controls = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=px(2))
        controls.set_valign(Gtk.Align.CENTER)
        for glyph, cmd in [("⏮", "previous"), ("⏯", "play-pause"), ("⏭", "next")]:
            btn = Gtk.Button(label=glyph)
            btn.set_relief(Gtk.ReliefStyle.NONE)
            btn.connect("clicked", lambda _b, c=cmd: (run_playerctl(c), GLib.timeout_add(150, self.refresh_player)))
            controls.pack_start(btn, False, False, 0)
        top_row.pack_end(controls, False, False, 0)

        root.pack_start(top_row, True, True, 0)

        self.progress_bar = Gtk.ProgressBar()
        self.progress_bar.set_fraction(0.0)
        root.pack_end(self.progress_bar, False, False, 0)

        overlay.add_overlay(root)
        self.add(overlay)

    def animate_bars(self):
        if self.playing:
            self.phase += 0.38
        self.eq_area.queue_draw()
        return True

    def refresh_player(self):
        playing, title, artist, progress = query_playerctl()
        self.playing = playing
        self.track_title = title
        self.track_artist = artist
        self.progress = progress
        self.title_label.set_markup(
            f'<span foreground="#ffffff" font="{fs(9)}" weight="bold">{GLib.markup_escape_text(title)}</span>'
        )
        self.artist_label.set_markup(
            f'<span foreground="#999999" font="{fs(7.5)}">{GLib.markup_escape_text(artist)}</span>'
        )
        self.progress_bar.set_fraction(progress)
        return True


if __name__ == "__main__":
    w = MusicWidget()
    Gtk.main()
