# glassy

Lightweight Quickshell-style desktop shell for Linux Mint (X11): a single low-RAM (~30 MB) Python GTK3 process providing a top status bar (app launcher, workspaces, active window, volume/Wi-Fi/control center), a bottom-left music widget with animated bars above a compact clock, and a compact right-docked telemetry box (CPU, RAM, disk, battery/AC rings).

## Install (one command)

Open a terminal and paste:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/pratik11500/glassy/main/install.sh)
```

That's it. The shell appears right away and starts automatically every time you log in.

The installer asks before using `sudo` (only if some packages are missing). To skip the question, add `-y` at the end of the command.

### Install with git instead

```bash
git clone https://github.com/pratik11500/glassy
cd glassy
./install.sh
```

## What the installer does

1. Installs minimal runtime packages (`python3-gi`, `python3-gi-cairo`, `python3-psutil`, `gir1.2-gtk-3.0`, `wmctrl`, `x11-utils`, `playerctl`), only if missing
2. Copies the unified shell to `~/.local/share/glassy`
3. Installs Anurati and Ubuntu Sans fonts
4. Creates `~/.config/glassy/config.ini`
5. Adds an autostart entry so everything loads after every login
6. Starts `glassy`

## Commands

```bash
glassy start      # start the desktop shell
glassy stop       # stop the desktop shell
glassy restart    # restart after changing settings
glassy status     # check running PID and RAM usage
glassy launcher   # toggle instant app launcher (bind to Super/Alt+Space)
glassy control    # toggle quick settings control center
```

## Settings

Edit `~/.config/glassy/config.ini`, then run `glassy restart`:

```ini
[glassy]
city = Delhi          # city for the weather
label = Delhi, IN     # text shown under the temperature
scale = auto          # "auto" fits your screen, or use a number like 1.25
```

## Something looks wrong?

| Problem | Fix |
|---|---|
| Panels are in the wrong place or on top of windows | You are probably on Wayland. See Limits above. |
| Two clocks | You already had a Conky clock starting at login. Remove the old one (for example `~/.conkyrc` and its autostart entry). |
| Weather shows `N/A` | No internet, or the city name is wrong. Check `config.ini`. |
| Weather icon is a box | Install an emoji font, for example `sudo apt install fonts-noto-color-emoji`. |
| Panels too small or too big | Set `scale` in `config.ini`, then `glassy restart`. |
| A widget does not start | Read `~/.cache/glassy/glassy.log`. |

## Uninstall

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/pratik11500/glassy/main/uninstall.sh)
```

This stops the widgets and removes everything glassy added. Your config is kept; add `--purge` at the end to delete it too. Packages like Conky and wmctrl are left installed.

## Credits

- **Anurati** font by Emmeran Richard (used for the clock's day name)
- **Ubuntu Sans** font by Canonical, under the Ubuntu Font Licence (see `fonts/UbuntuSans-LICENCE.txt`)
