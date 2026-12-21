import { useEffect, useMemo, useRef, useState } from "react";
import {
  BatteryCharging,
  Bell,
  BellOff,
  Bluetooth,
  LayoutGrid,
  Lock,
  Moon,
  Pause,
  Play,
  Plug,
  Search,
  Settings,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sun,
  Terminal,
  Volume2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import wallpaperUrl from "./assets/images/desktop_wallpaper_1797873095294.jpg";
import type { GlassyConfig, SystemStats } from "./types";

interface Track {
  title: string;
  artist: string;
  durationSec: number;
}

interface DesktopAppEntry {
  name: string;
  category: string;
  command: string;
}

interface ShellNotification {
  id: string;
  title: string;
  body: string;
  time: string;
}

const PLAYLIST: Track[] = [
  { title: "Midnight Terminal", artist: "Kairo · Ambient Session", durationSec: 214 },
  { title: "Mint Over X11", artist: "Nori Takahashi", durationSec: 188 },
  { title: "Glass Shell", artist: "Vespera", durationSec: 242 },
];

const LINUX_MINT_APPS: DesktopAppEntry[] = [
  { name: "Terminal", category: "System", command: "gnome-terminal" },
  { name: "Files (Nemo)", category: "Accessories", command: "nemo" },
  { name: "Firefox", category: "Internet", command: "firefox" },
  { name: "System Monitor", category: "Administration", command: "gnome-system-monitor" },
  { name: "Cinnamon Settings", category: "Preferences", command: "cinnamon-settings" },
  { name: "Software Manager", category: "Administration", command: "mintinstall" },
  { name: "VS Code", category: "Development", command: "code" },
  { name: "Text Editor (Xed)", category: "Accessories", command: "xed" },
  { name: "Spotify", category: "Sound & Video", command: "spotify" },
  { name: "Calculator", category: "Accessories", command: "gnome-calculator" },
];

const INITIAL_NOTIFICATIONS: ShellNotification[] = [
  {
    id: "n1",
    title: "glassy shell active",
    body: "Unified GTK3+Cairo shell running on X11 (~30 MB RAM)",
    time: "Just now",
  },
  {
    id: "n2",
    title: "MPRIS Media Ready",
    body: "Connected to bottom-left playerctl widget",
    time: "2m ago",
  },
];

const WORKSPACE_WINDOWS: Record<number, string> = {
  1: "Terminal — glassy-shell",
  2: "Firefox — quickshell.org",
  3: "Nemo — ~/Projects/glassy",
  4: "System Monitor",
  5: "Desktop",
};

function computeAutoScale(width: number, height: number): number {
  const s = Math.min(height / 768, width / 1366);
  return Math.max(0.75, Math.min(1.8, s));
}

function formatClock(date: Date) {
  const weekday = date.toLocaleDateString("en-US", { weekday: "long" }).toUpperCase();
  const shortDay = date.toLocaleDateString("en-US", { weekday: "short" });
  const dayNum = String(date.getDate()).padStart(2, "0");
  const month = date.toLocaleDateString("en-US", { month: "long" });
  const shortMonth = date.toLocaleDateString("en-US", { month: "short" });
  const year = date.getFullYear();
  const timeStr = date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  return {
    weekday,
    dateLine: `${dayNum} ${month}, ${year}.`,
    timeLine: timeStr,
    barLine: `${shortDay} ${dayNum} ${shortMonth} · ${timeStr}`,
  };
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

interface RingItemProps {
  value: number;
  color: string;
  label: string;
  isPlug?: boolean;
}

function RingItem({ value, color, label, isPlug }: RingItemProps) {
  const radius = 19;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, value));
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <div className="ring-item">
      <div className="ring-wrap">
        <svg className="ring-svg" viewBox="0 0 46 46" aria-hidden="true">
          <circle
            cx="23"
            cy="23"
            r={radius}
            fill="none"
            stroke="rgba(255, 255, 255, 0.14)"
            strokeWidth="4.5"
          />
          <circle
            cx="23"
            cy="23"
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth="4.5"
            strokeLinecap="butt"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{ transition: "stroke-dashoffset 0.45s ease" }}
          />
        </svg>
        <div className="ring-value">
          {isPlug ? <Plug size={13} strokeWidth={2.3} color="#ffffff" /> : `${clamped}%`}
        </div>
      </div>
      <span className="ring-label">{label}</span>
    </div>
  );
}

export function App() {
  const [now, setNow] = useState(() => new Date());
  const [viewport, setViewport] = useState(() => ({
    w: window.innerWidth,
    h: window.innerHeight,
  }));
  const [stats, setStats] = useState<SystemStats>({
    cpu: 14,
    ram: 38,
    disk: 36,
    battery: null,
    dlSpeed: 0,
    ulSpeed: 0,
    uptimeSeconds: 0,
  });
  const [config, setConfig] = useState<GlassyConfig>({
    city: "Delhi",
    label: "Delhi, IN",
    scale: "auto",
  });

  // Shell state
  const [activeWs, setActiveWs] = useState(1);
  const [activeWinTitle, setActiveWinTitle] = useState(WORKSPACE_WINDOWS[1]);
  const [overlay, setOverlay] = useState<"none" | "launcher" | "control" | "notifications">("none");
  const [locked, setLocked] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Quick Settings state
  const [wifiOn, setWifiOn] = useState(true);
  const [bluetoothOn, setBluetoothOn] = useState(true);
  const [nightLight, setNightLight] = useState(false);
  const [dnd, setDnd] = useState(false);
  const [volume, setVolume] = useState(72);
  const [brightness, setBrightness] = useState(96);
  const [powerProfile, setPowerProfile] = useState<"Saver" | "Balanced" | "Perf">("Balanced");

  // Launcher state
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedAppIdx, setSelectedAppIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Notifications
  const [notifications, setNotifications] = useState<ShellNotification[]>(INITIAL_NOTIFICATIONS);

  // Music Player state
  const [trackIndex, setTrackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(46);
  const progressTrackRef = useRef<HTMLButtonElement | null>(null);

  const track = PLAYLIST[trackIndex];

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => {
        if (prev + 1 >= track.durationSec) {
          setTrackIndex((idx) => (idx + 1) % PLAYLIST.length);
          return 0;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [isPlaying, track.durationSec]);

  useEffect(() => {
    let active = true;
    fetch("/api/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: GlassyConfig | null) => {
        if (active && data) setConfig(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const fetchStats = () => {
      fetch("/api/stats")
        .then((r) => (r.ok ? r.json() : null))
        .then((data: SystemStats | null) => {
          if (active && data) setStats(data);
        })
        .catch(() => {});
    };
    fetchStats();
    const id = window.setInterval(fetchStats, 2000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  // Global keyboard shortcuts (Ctrl+K / Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOverlay((cur) => (cur === "launcher" ? "none" : "launcher"));
        setSearchQuery("");
        setSelectedAppIdx(0);
      } else if (e.key === "Escape") {
        setOverlay("none");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (overlay === "launcher") {
      window.setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  }, [overlay]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2400);
  };

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return LINUX_MINT_APPS;
    return LINUX_MINT_APPS.filter(
      (a) => a.name.toLowerCase().includes(q) || a.category.toLowerCase().includes(q),
    );
  }, [searchQuery]);

  const launchApp = (app: DesktopAppEntry) => {
    setOverlay("none");
    setActiveWinTitle(`${app.name} (${app.command})`);
    showToast(`Launched ${app.name}`);
  };

  const switchWorkspace = (ws: number) => {
    setActiveWs(ws);
    setActiveWinTitle(WORKSPACE_WINDOWS[ws] ?? "Desktop");
  };

  const scale = useMemo(() => {
    if (config.scale.toLowerCase() !== "auto") {
      const parsed = Number(config.scale);
      if (Number.isFinite(parsed)) return Math.max(0.5, Math.min(2.0, parsed));
    }
    return computeAutoScale(viewport.w, viewport.h);
  }, [config.scale, viewport.w, viewport.h]);

  const clock = useMemo(() => formatClock(now), [now]);
  const progressPct = Math.min(100, Math.max(0, (elapsedSec / track.durationSec) * 100));

  const handleSeek = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = progressTrackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setElapsedSec(Math.round(ratio * track.durationSec));
  };

  const batteryRing = stats.battery
    ? {
        value: stats.battery.percent,
        color: stats.battery.plugged ? "#00ff99" : "#ff4566",
        label: stats.battery.plugged && stats.battery.percent < 100 ? "CHG" : "BAT",
        isPlug: false,
      }
    : {
        value: 100,
        color: "#00ff99",
        label: "AC",
        isPlug: true,
      };

  return (
    <main
      className="desktop-stage"
      style={{
        backgroundImage: `url(${wallpaperUrl})`,
        filter: `brightness(${Math.max(0.45, brightness / 100)})`,
      }}
    >
      <div className="desktop-scrim" />
      {nightLight && <div className="night-light-layer" />}

      {/* Quickshell-style Top Status Bar */}
      <header className="qs-topbar" aria-label="Desktop Shell Bar">
        <div className="qs-bar-left">
          <button
            type="button"
            className={`qs-bar-btn ${overlay === "launcher" ? "is-active" : ""}`}
            onClick={() => {
              setSearchQuery("");
              setSelectedAppIdx(0);
              setOverlay((cur) => (cur === "launcher" ? "none" : "launcher"));
            }}
          >
            <LayoutGrid size={13} />
            <span>Apps</span>
          </button>

          <div className="qs-workspaces" role="tablist" aria-label="Workspaces">
            {[1, 2, 3, 4, 5].map((ws) => (
              <button
                key={ws}
                type="button"
                role="tab"
                aria-selected={activeWs === ws}
                className={`qs-ws-btn ${activeWs === ws ? "is-active" : ""}`}
                onClick={() => switchWorkspace(ws)}
              >
                {ws}
              </button>
            ))}
          </div>

          <span className="qs-active-win" title={activeWinTitle}>
            {activeWinTitle}
          </span>
        </div>

        <div className="qs-bar-center">
          <span>{clock.barLine}</span>
          {isPlaying && (
            <>
              <span className="qs-bar-sep" aria-hidden="true">
                ·
              </span>
              <span>{track.title}</span>
            </>
          )}
        </div>

        <div className="qs-bar-right">
          <div className="qs-status-text">
            <span className="qs-status-item">
              {wifiOn ? <Wifi size={13} /> : <WifiOff size={13} />}
              <span>{wifiOn ? "Wi-Fi" : "Off"}</span>
            </span>
            <span className="qs-bar-sep" aria-hidden="true">
              ·
            </span>
            <span className="qs-status-item">
              <Volume2 size={13} />
              <span>{volume}%</span>
            </span>
            <span className="qs-bar-sep" aria-hidden="true">
              ·
            </span>
            <span className="qs-status-item">
              <BatteryCharging size={13} />
              <span>{stats.battery ? `${stats.battery.percent}%` : "AC"}</span>
            </span>
          </div>

          <button
            type="button"
            className={`qs-bar-btn ${overlay === "notifications" ? "is-active" : ""}`}
            onClick={() =>
              setOverlay((cur) => (cur === "notifications" ? "none" : "notifications"))
            }
            aria-label="Notifications"
          >
            {dnd ? <BellOff size={13} /> : <Bell size={13} />}
            {notifications.length > 0 && <span>{notifications.length}</span>}
          </button>

          <button
            type="button"
            className={`qs-bar-btn ${overlay === "control" ? "is-active" : ""}`}
            onClick={() =>
              setOverlay((cur) => (cur === "control" ? "none" : "control"))
            }
          >
            <SlidersHorizontal size={13} />
            <span>Control</span>
          </button>
        </div>
      </header>

      {/* Bottom-left stack: Music Widget above compact Day/Date/Time Widget */}
      <section
        className="bottom-left-stack"
        style={{ transform: `scale(${scale})` }}
        aria-label="Music and Clock Widgets"
      >
        <div className="music-widget" role="region" aria-label="Now Playing">
          <div className="music-top-row">
            <div
              className={`music-eq ${isPlaying ? "is-playing" : ""}`}
              aria-hidden="true"
            >
              <span className="eq-bar" />
              <span className="eq-bar" />
              <span className="eq-bar" />
              <span className="eq-bar" />
              <span className="eq-bar" />
            </div>

            <div className="music-meta">
              <div className="music-title" title={track.title}>
                {track.title}
              </div>
              <div className="music-artist" title={track.artist}>
                {track.artist}
              </div>
            </div>

            <div className="music-controls">
              <button
                type="button"
                className="music-btn"
                onClick={() => {
                  setTrackIndex((idx) => (idx - 1 + PLAYLIST.length) % PLAYLIST.length);
                  setElapsedSec(0);
                }}
                aria-label="Previous track"
              >
                <SkipBack size={12} />
              </button>
              <button
                type="button"
                className="music-btn music-btn-play"
                onClick={() => setIsPlaying((p) => !p)}
                aria-label={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? <Pause size={12} /> : <Play size={12} />}
              </button>
              <button
                type="button"
                className="music-btn"
                onClick={() => {
                  setTrackIndex((idx) => (idx + 1) % PLAYLIST.length);
                  setElapsedSec(0);
                }}
                aria-label="Next track"
              >
                <SkipForward size={12} />
              </button>
            </div>
          </div>

          <div className="music-progress-row">
            <button
              ref={progressTrackRef}
              type="button"
              className="music-progress-track"
              onClick={handleSeek}
              aria-label="Seek playback position"
            >
              <div
                className="music-progress-fill"
                style={{ width: `${progressPct}%` }}
              />
            </button>
            <span className="music-time">
              {formatSeconds(elapsedSec)} / {formatSeconds(track.durationSec)}
            </span>
          </div>
        </div>

        <div className="clock-widget" aria-label="Date and Time">
          <div className="clock-day">{clock.weekday}</div>
          <div className="clock-date">{clock.dateLine}</div>
          <div className="clock-time">{clock.timeLine}</div>
        </div>
      </section>

      {/* Right-docked box widget: pure #000 with slight transparency and subtle curved corners */}
      <aside
        className="right-box-panel"
        style={{ transform: `translateY(-50%) scale(${scale})` }}
        aria-label="System Telemetry"
      >
        <RingItem value={stats.cpu} color="#00ccff" label="CPU" />
        <RingItem value={stats.ram} color="#a878ff" label="RAM" />
        <RingItem value={stats.disk} color="#ff9900" label="DISK" />
        <RingItem
          value={batteryRing.value}
          color={batteryRing.color}
          label={batteryRing.label}
          isPlug={batteryRing.isPlug}
        />
      </aside>

      {/* Backdrop for active overlay */}
      {overlay !== "none" && (
        <div className="overlay-backdrop" onClick={() => setOverlay("none")} />
      )}

      {/* Instant App Launcher */}
      {overlay === "launcher" && (
        <div className="qs-launcher" role="dialog" aria-label="App Launcher">
          <div className="qs-search-wrap">
            <Search size={15} color="rgba(255,255,255,0.55)" />
            <input
              ref={searchInputRef}
              type="text"
              className="qs-search-input"
              placeholder="Search Linux Mint apps..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSelectedAppIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setSelectedAppIdx((i) => Math.min(filteredApps.length - 1, i + 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setSelectedAppIdx((i) => Math.max(0, i - 1));
                } else if (e.key === "Enter" && filteredApps[selectedAppIdx]) {
                  e.preventDefault();
                  launchApp(filteredApps[selectedAppIdx]);
                }
              }}
            />
            <button
              type="button"
              className="qs-icon-btn"
              onClick={() => setOverlay("none")}
              aria-label="Close launcher"
            >
              <X size={14} />
            </button>
          </div>

          <div className="qs-app-list">
            {filteredApps.length === 0 ? (
              <div className="qs-notif-body" style={{ padding: "8px 4px" }}>
                No matching applications.
              </div>
            ) : (
              filteredApps.map((app, idx) => (
                <button
                  key={app.command}
                  type="button"
                  className={`qs-app-item ${idx === selectedAppIdx ? "is-selected" : ""}`}
                  onClick={() => launchApp(app)}
                >
                  <span className="qs-app-name">{app.name}</span>
                  <span className="qs-app-cat">{app.category}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Control Center Popover */}
      {overlay === "control" && (
        <div className="qs-popover" role="dialog" aria-label="Control Center">
          <div className="qs-popover-header">
            <span className="qs-popover-title">Control Center</span>
            <button
              type="button"
              className="qs-icon-btn"
              onClick={() => setOverlay("none")}
              aria-label="Close control center"
            >
              <X size={14} />
            </button>
          </div>

          <div className="qs-toggle-grid">
            <button
              type="button"
              className={`qs-tile ${wifiOn ? "is-on" : ""}`}
              onClick={() => setWifiOn((v) => !v)}
            >
              {wifiOn ? <Wifi size={14} /> : <WifiOff size={14} />}
              <span>Wi-Fi</span>
            </button>
            <button
              type="button"
              className={`qs-tile ${bluetoothOn ? "is-on" : ""}`}
              onClick={() => setBluetoothOn((v) => !v)}
            >
              <Bluetooth size={14} />
              <span>Bluetooth</span>
            </button>
            <button
              type="button"
              className={`qs-tile ${nightLight ? "is-on" : ""}`}
              onClick={() => setNightLight((v) => !v)}
            >
              <Moon size={14} />
              <span>Night Light</span>
            </button>
            <button
              type="button"
              className={`qs-tile ${dnd ? "is-on" : ""}`}
              onClick={() => setDnd((v) => !v)}
            >
              <BellOff size={14} />
              <span>Do Not Disturb</span>
            </button>
          </div>

          <div className="qs-slider-group">
            <div className="qs-slider-row">
              <div className="qs-slider-head">
                <span className="qs-status-item">
                  <Volume2 size={12} /> Volume
                </span>
                <span>{volume}%</span>
              </div>
              <input
                type="range"
                className="qs-range"
                min={0}
                max={100}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
              />
            </div>

            <div className="qs-slider-row">
              <div className="qs-slider-head">
                <span className="qs-status-item">
                  <Sun size={12} /> Brightness
                </span>
                <span>{brightness}%</span>
              </div>
              <input
                type="range"
                className="qs-range"
                min={45}
                max={100}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="qs-power-row" style={{ marginBottom: 8 }}>
            {(["Saver", "Balanced", "Perf"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`qs-power-btn ${powerProfile === mode ? "is-active" : ""}`}
                style={
                  powerProfile === mode
                    ? {
                        borderColor: "rgba(0, 204, 255, 0.45)",
                        color: "#00ccff",
                        background: "rgba(0, 204, 255, 0.14)",
                      }
                    : undefined
                }
                onClick={() => setPowerProfile(mode)}
              >
                {mode}
              </button>
            ))}
          </div>

          <div className="qs-power-row">
            <button
              type="button"
              className="qs-power-btn"
              onClick={() => {
                setOverlay("none");
                setLocked(true);
              }}
            >
              <Lock size={12} />
              <span>Lock</span>
            </button>
            <button
              type="button"
              className="qs-power-btn"
              onClick={() => {
                setOverlay("none");
                showToast("Opened Terminal");
                setActiveWinTitle("Terminal — glassy status");
              }}
            >
              <Terminal size={12} />
              <span>Terminal</span>
            </button>
            <button
              type="button"
              className="qs-power-btn"
              onClick={() => {
                setOverlay("none");
                showToast("Opened Cinnamon Settings");
                setActiveWinTitle("Cinnamon Settings");
              }}
            >
              <Settings size={12} />
              <span>Settings</span>
            </button>
          </div>
        </div>
      )}

      {/* Notification Center Popover */}
      {overlay === "notifications" && (
        <div className="qs-popover" role="dialog" aria-label="Notifications">
          <div className="qs-popover-header">
            <span className="qs-popover-title">Notifications</span>
            <div style={{ display: "flex", gap: 4 }}>
              {notifications.length > 0 && (
                <button
                  type="button"
                  className="qs-bar-btn"
                  onClick={() => setNotifications([])}
                >
                  Clear all
                </button>
              )}
              <button
                type="button"
                className="qs-icon-btn"
                onClick={() => setOverlay("none")}
                aria-label="Close notifications"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="qs-notif-list">
            {notifications.length === 0 ? (
              <div className="qs-notif-body" style={{ padding: "12px 2px" }}>
                No new notifications.
              </div>
            ) : (
              notifications.map((n) => (
                <div key={n.id} className="qs-notif-card">
                  <div>
                    <div className="qs-notif-title">{n.title}</div>
                    <div className="qs-notif-body">
                      {n.body} · {n.time}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="qs-icon-btn"
                    onClick={() =>
                      setNotifications((list) => list.filter((item) => item.id !== n.id))
                    }
                    aria-label="Dismiss notification"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {toast && <div className="qs-toast">{toast}</div>}

      {/* Lock Screen */}
      {locked && (
        <div className="qs-lockscreen" role="dialog" aria-label="Lock Screen">
          <div className="qs-lock-day">{clock.weekday}</div>
          <div className="qs-lock-time">
            {clock.dateLine} · {clock.timeLine}
          </div>
          <button
            type="button"
            className="qs-unlock-btn"
            onClick={() => setLocked(false)}
          >
            Unlock Session
          </button>
        </div>
      )}
    </main>
  );
}

export default App;
