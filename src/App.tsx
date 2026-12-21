import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, Plug, SlidersHorizontal, SkipBack, SkipForward, X } from "lucide-react";
import wallpaperUrl from "./assets/images/desktop_wallpaper_1797873095294.jpg";
import type { GlassyConfig, SystemStats } from "./types";

interface Track {
  title: string;
  artist: string;
  durationSec: number;
}

const PLAYLIST: Track[] = [
  { title: "Midnight Terminal", artist: "Kairo · Ambient Session", durationSec: 214 },
  { title: "Arch Rain", artist: "Nori Takahashi", durationSec: 188 },
  { title: "Glass Over X11", artist: "Vespera", durationSec: 242 },
];

function computeAutoScale(width: number, height: number): number {
  const s = Math.min(height / 768, width / 1366);
  return Math.max(0.75, Math.min(2.0, s));
}

function formatClock(date: Date) {
  const weekday = date.toLocaleDateString("en-US", { weekday: "long" }).toUpperCase();
  const dayNum = String(date.getDate()).padStart(2, "0");
  const month = date.toLocaleDateString("en-US", { month: "long" });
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
    cpu: 18,
    ram: 44,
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
  const [draftScale, setDraftScale] = useState("auto");
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [trackIndex, setTrackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(46);
  const progressTrackRef = useRef<HTMLButtonElement | null>(null);

  const track = PLAYLIST[trackIndex];

  // Viewport resize tracking
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Clock tick (1s)
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Music playback progress tick (1s)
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

  // Load initial config
  useEffect(() => {
    let active = true;
    fetch("/api/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: GlassyConfig | null) => {
        if (!active || !data) return;
        setConfig(data);
        setDraftScale(data.scale);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Poll live container stats (2s)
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

  const scale = useMemo(() => {
    if (config.scale.toLowerCase() !== "auto") {
      const parsed = Number(config.scale);
      if (Number.isFinite(parsed)) return Math.max(0.5, Math.min(2.5, parsed));
    }
    return computeAutoScale(viewport.w, viewport.h);
  }, [config.scale, viewport.w, viewport.h]);

  const clock = useMemo(() => formatClock(now), [now]);
  const progressPct = Math.min(100, Math.max(0, (elapsedSec / track.durationSec) * 100));

  const handlePrev = () => {
    setTrackIndex((idx) => (idx - 1 + PLAYLIST.length) % PLAYLIST.length);
    setElapsedSec(0);
  };

  const handleNext = () => {
    setTrackIndex((idx) => (idx + 1) % PLAYLIST.length);
    setElapsedSec(0);
  };

  const handleSeek = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = progressTrackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setElapsedSec(Math.round(ratio * track.durationSec));
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextConfig = { ...config, scale: draftScale.trim() || "auto" };
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextConfig),
      });
      if (res.ok) {
        const saved = (await res.json()) as GlassyConfig;
        setConfig(saved);
        setDraftScale(saved.scale);
      } else {
        setConfig(nextConfig);
      }
    } catch {
      setConfig(nextConfig);
    }
    setSettingsOpen(false);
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
      style={{ backgroundImage: `url(${wallpaperUrl})` }}
    >
      <div className="desktop-scrim" />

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
                onClick={handlePrev}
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
                onClick={handleNext}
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

      {/* Subtle scale config trigger */}
      <button
        type="button"
        className="config-trigger"
        onClick={() => setSettingsOpen((o) => !o)}
        aria-label="Widget scale settings"
      >
        <SlidersHorizontal size={15} />
      </button>

      {settingsOpen && (
        <>
          <div
            className="settings-backdrop"
            onClick={() => setSettingsOpen(false)}
          />
          <form
            className="settings-popover"
            onSubmit={handleSaveSettings}
            aria-label="Glassy Config"
          >
            <div className="settings-header">
              <span className="settings-title">Glassy Settings</span>
              <button
                type="button"
                className="settings-close"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
              >
                <X size={15} />
              </button>
            </div>
            <div className="settings-field">
              <label htmlFor="glassy-scale">Widget Scale</label>
              <input
                id="glassy-scale"
                type="text"
                value={draftScale}
                onChange={(e) => setDraftScale(e.target.value)}
                placeholder="auto"
              />
              <span className="settings-hint">
                Use "auto" or a number like 0.85, 1.0, 1.25
              </span>
            </div>
            <div className="settings-actions">
              <button
                type="button"
                className="settings-btn settings-btn-secondary"
                onClick={() => setSettingsOpen(false)}
              >
                Cancel
              </button>
              <button type="submit" className="settings-btn settings-btn-primary">
                Apply
              </button>
            </div>
          </form>
        </>
      )}
    </main>
  );
}

export default App;
