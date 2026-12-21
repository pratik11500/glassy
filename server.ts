import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const HOST = "0.0.0.0";
const isProd = process.env.NODE_ENV === "production";

interface GlassyConfig {
  city: string;
  label: string;
  scale: string;
}

const DEFAULT_CONFIG: GlassyConfig = {
  city: "Delhi",
  label: "Delhi, IN",
  scale: "auto",
};

let currentConfig: GlassyConfig = { ...DEFAULT_CONFIG };

function getCpuTimes(): { idle: number; total: number } {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    const t = cpu.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { idle, total };
}

function getNetBytes(): { rx: number; tx: number } {
  try {
    const text = fs.readFileSync("/proc/net/dev", "utf8");
    const lines = text.split("\n").slice(2);
    let rx = 0;
    let tx = 0;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("lo:")) continue;
      const parts = trimmed.split(":");
      if (parts.length < 2) continue;
      const cols = parts[1].trim().split(/\s+/);
      if (cols.length >= 9) {
        rx += Number(cols[0]) || 0;
        tx += Number(cols[8]) || 0;
      }
    }
    return { rx, tx };
  } catch {
    return { rx: 0, tx: 0 };
  }
}

function getUptimeSeconds(): number {
  try {
    const text = fs.readFileSync("/proc/uptime", "utf8");
    const secs = Number(text.trim().split(/\s+/)[0]);
    if (Number.isFinite(secs) && secs >= 0) return secs;
  } catch {
    // fallback below
  }
  return os.uptime();
}

function getDiskPercent(): number {
  try {
    const stat = fs.statfsSync("/");
    const total = stat.blocks * stat.bsize;
    const avail = stat.bavail * stat.bsize;
    if (total > 0) {
      const used = total - avail;
      return Math.max(0, Math.min(100, Math.round((used / total) * 100)));
    }
  } catch {
    // fallback below
  }
  return 0;
}

function getBattery(): { percent: number; plugged: boolean } | null {
  try {
    const base = "/sys/class/power_supply";
    if (!fs.existsSync(base)) return null;
    const entries = fs.readdirSync(base);
    const batName = entries.find((name) => name.startsWith("BAT"));
    if (!batName) return null;
    const capPath = path.join(base, batName, "capacity");
    const statusPath = path.join(base, batName, "status");
    const percent = Number(fs.readFileSync(capPath, "utf8").trim());
    const status = fs.existsSync(statusPath)
      ? fs.readFileSync(statusPath, "utf8").trim().toLowerCase()
      : "";
    if (!Number.isFinite(percent)) return null;
    return {
      percent: Math.max(0, Math.min(100, Math.round(percent))),
      plugged: status === "charging" || status === "full" || status === "not charging",
    };
  } catch {
    return null;
  }
}

let prevCpu = getCpuTimes();
let prevNet = getNetBytes();
let prevNetTs = Date.now();
let lastCpuPct = 0;
let lastDlSpeed = 0;
let lastUlSpeed = 0;

function sampleStats() {
  const now = Date.now();
  const currCpu = getCpuTimes();
  const totalDelta = currCpu.total - prevCpu.total;
  const idleDelta = currCpu.idle - prevCpu.idle;
  if (totalDelta > 0) {
    lastCpuPct = Math.max(
      0,
      Math.min(100, Math.round(((totalDelta - idleDelta) / totalDelta) * 100)),
    );
    prevCpu = currCpu;
  }

  const currNet = getNetBytes();
  const elapsedSec = (now - prevNetTs) / 1000;
  if (elapsedSec >= 0.5) {
    lastDlSpeed = Math.max(0, (currNet.rx - prevNet.rx) / elapsedSec);
    lastUlSpeed = Math.max(0, (currNet.tx - prevNet.tx) / elapsedSec);
    prevNet = currNet;
    prevNetTs = now;
  }

  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const ramPct =
    totalMem > 0
      ? Math.max(0, Math.min(100, Math.round(((totalMem - freeMem) / totalMem) * 100)))
      : 0;

  return {
    cpu: lastCpuPct,
    ram: ramPct,
    disk: getDiskPercent(),
    battery: getBattery(),
    dlSpeed: lastDlSpeed,
    ulSpeed: lastUlSpeed,
    uptimeSeconds: getUptimeSeconds(),
  };
}

const weatherCache = new Map<
  string,
  { ts: number; data: { temp: string; desc: string; icon: string } }
>();
const WEATHER_TTL_MS = 5 * 60 * 1000;

function weatherCodeToIcon(code: string): string {
  const n = Number(code);
  if (!Number.isFinite(n)) return "🌤";
  if (n === 113) return "☀️";
  if (n === 116) return "🌤";
  if (n === 119 || n === 122) return "☁️";
  if (n === 143 || n === 248 || n === 260) return "🌫";
  if (n >= 176 && n <= 200) return "🌦";
  if (n >= 227 && n <= 230) return "🌨";
  if (n >= 263 && n <= 314) return "🌧";
  if (n >= 317 && n <= 338) return "❄️";
  if (n >= 350 && n <= 377) return "🌧";
  if (n >= 386 && n <= 395) return "⛈";
  return "🌤";
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get("/api/stats", (_req, res) => {
    res.json(sampleStats());
  });

  app.get("/api/config", (_req, res) => {
    res.json(currentConfig);
  });

  app.post("/api/config", (req, res) => {
    const body = req.body ?? {};
    const city =
      typeof body.city === "string" && body.city.trim()
        ? body.city.trim().slice(0, 80)
        : DEFAULT_CONFIG.city;
    const label =
      typeof body.label === "string" && body.label.trim()
        ? body.label.trim().slice(0, 80)
        : city;
    let scale = DEFAULT_CONFIG.scale;
    if (typeof body.scale === "string") {
      const s = body.scale.trim();
      if (s.toLowerCase() === "auto") {
        scale = "auto";
      } else {
        const num = Number(s);
        if (Number.isFinite(num)) {
          scale = String(Math.max(0.5, Math.min(4.0, num)));
        }
      }
    }
    currentConfig = { city, label, scale };
    res.json(currentConfig);
  });

  app.get("/api/weather", async (req, res) => {
    const rawCity =
      typeof req.query.city === "string" && req.query.city.trim()
        ? req.query.city.trim().slice(0, 80)
        : currentConfig.city;
    const cacheKey = rawCity.toLowerCase();
    const cached = weatherCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < WEATHER_TTL_MS) {
      res.json(cached.data);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const url = `https://wttr.in/${encodeURIComponent(rawCity)}?format=j1`;
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { "User-Agent": "glassy-web/1.0" },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const json = (await response.json()) as {
        current_condition?: Array<{
          temp_C?: string;
          weatherCode?: string;
          weatherDesc?: Array<{ value?: string }>;
        }>;
      };
      const cond = json.current_condition?.[0];
      if (!cond || cond.temp_C === undefined) throw new Error("Empty weather payload");
      const rawDesc = cond.weatherDesc?.[0]?.value ?? "Unknown";
      const data = {
        temp: `${cond.temp_C}C`,
        desc: rawDesc.slice(0, 15),
        icon: weatherCodeToIcon(cond.weatherCode ?? ""),
      };
      weatherCache.set(cacheKey, { ts: Date.now(), data });
      res.json(data);
    } catch {
      res.json({ temp: "N/A", desc: "Unavailable", icon: "🌤" });
    } finally {
      clearTimeout(timer);
    }
  });

  if (isProd) {
    const distDir = path.join(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`glassy server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start glassy server:", err);
  process.exit(1);
});
