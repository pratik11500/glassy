"""Shared helpers for the glassy widgets: config, screen scale, positioning."""
import configparser
import math
import os
import subprocess

import gi
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk

BASE_W = 1366
BASE_H = 768
TAB_OPACITY = 0.86  # pure black (#000) with subtle background transparency
CONFIG_PATH = os.path.expanduser("~/.config/glassy/config.ini")

DEFAULTS = {"city": "Delhi", "label": "Delhi, IN", "scale": "auto"}


def load_config():
    cfg = dict(DEFAULTS)
    cp = configparser.ConfigParser()
    try:
        cp.read(CONFIG_PATH)
        if cp.has_section("glassy"):
            for key in DEFAULTS:
                val = cp.get("glassy", key, fallback="").strip()
                if val:
                    cfg[key] = val
    except Exception:
        pass
    return cfg


def get_monitor():
    display = Gdk.Display.get_default()
    return display.get_primary_monitor() or display.get_monitor(0)


def get_scale():
    """Scale factor relative to a 1366x768 screen. Config 'scale' overrides it."""
    cfg = load_config()
    if cfg["scale"].lower() != "auto":
        try:
            return max(0.5, min(4.0, float(cfg["scale"])))
        except ValueError:
            pass
    try:
        geo = get_monitor().get_geometry()
        s = min(geo.height / BASE_H, geo.width / BASE_W)
    except Exception:
        s = 1.0
    return max(0.7, min(2.5, s))


def get_workarea():
    """Usable screen area (x, y, w, h), excluding panels/taskbars."""
    try:
        wa = get_monitor().get_workarea()
        return wa.x, wa.y, wa.width, wa.height
    except Exception:
        return 0, 0, BASE_W, BASE_H - 34


def place(title, x, y, w, h):
    """Move/resize the window with wmctrl (X11 only). Coordinates are logical;
    they are multiplied by the monitor scale factor for HiDPI screens."""
    try:
        sf = get_monitor().get_scale_factor()
    except Exception:
        sf = 1
    geom = "0,%d,%d,%d,%d" % (x * sf, y * sf, w * sf, h * sf)
    try:
        subprocess.run(["wmctrl", "-r", title, "-e", geom],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except FileNotFoundError:
        pass


def draw_side_box(cr, w, h, radius, side):
    """Box-type glass panel stuck to a screen edge ('left' or 'right') with
    curved inner corners and pure #000 translucent background."""

    def outline():
        # drawn for the left side; the right side is its mirror image
        cr.new_path()
        cr.move_to(0, 0.5)
        cr.line_to(w - radius, 0.5)
        cr.arc(w - radius, radius + 0.5, radius, -math.pi / 2, 0)
        cr.line_to(w - 0.5, h - radius - 0.5)
        cr.arc(w - radius, h - radius - 0.5, radius, 0, math.pi / 2)
        cr.line_to(0, h - 0.5)

    cr.save()
    if side == "right":
        cr.translate(w, 0)
        cr.scale(-1, 1)
    outline()
    cr.close_path()
    cr.set_source_rgba(0, 0, 0, TAB_OPACITY)
    cr.fill()
    outline()          # left open on the screen edge
    cr.set_source_rgba(1, 1, 1, 0.12)
    cr.set_line_width(1)
    cr.stroke()
    cr.restore()


def draw_rounded_box(cr, w, h, radius):
    """Floating box-type glass panel with curved corners and pure #000 translucent background."""
    r = max(2, min(radius, min(w, h) / 2))
    cr.save()
    cr.new_sub_path()
    cr.arc(w - r - 0.5, r + 0.5, r, -math.pi / 2, 0)
    cr.arc(w - r - 0.5, h - r - 0.5, r, 0, math.pi / 2)
    cr.arc(r + 0.5, h - r - 0.5, r, math.pi / 2, math.pi)
    cr.arc(r + 0.5, r + 0.5, r, math.pi, 3 * math.pi / 2)
    cr.close_path()
    cr.set_source_rgba(0, 0, 0, TAB_OPACITY)
    cr.fill_preserve()
    cr.set_source_rgba(1, 1, 1, 0.12)
    cr.set_line_width(1)
    cr.stroke()
    cr.restore()
