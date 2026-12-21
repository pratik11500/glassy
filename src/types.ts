export interface GlassyConfig {
  city: string;
  label: string;
  scale: string;
}

export interface BatteryInfo {
  percent: number;
  plugged: boolean;
}

export interface SystemStats {
  cpu: number;
  ram: number;
  disk: number;
  battery: BatteryInfo | null;
  dlSpeed: number;
  ulSpeed: number;
  uptimeSeconds: number;
}

export interface WeatherData {
  temp: string;
  desc: string;
  icon: string;
}
