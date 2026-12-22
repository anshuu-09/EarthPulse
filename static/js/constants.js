// Shared constants, dark-calibrated weather icons, AQI scales, and formatters.

export const WEATHER_CODES = {
  0: { label: "Clear sky", icon: "sun" },
  1: { label: "Mainly clear", icon: "sun" },
  2: { label: "Partly cloudy", icon: "partly-cloudy" },
  3: { label: "Overcast", icon: "cloud" },
  45: { label: "Fog", icon: "fog" },
  48: { label: "Rime fog", icon: "fog" },
  51: { label: "Light drizzle", icon: "rain" },
  53: { label: "Moderate drizzle", icon: "rain" },
  55: { label: "Dense drizzle", icon: "rain" },
  56: { label: "Light freezing drizzle", icon: "snow" },
  57: { label: "Dense freezing drizzle", icon: "snow" },
  61: { label: "Slight rain", icon: "rain" },
  63: { label: "Moderate rain", icon: "rain" },
  65: { label: "Heavy rain", icon: "rain-heavy" },
  66: { label: "Light freezing rain", icon: "snow" },
  67: { label: "Heavy freezing rain", icon: "snow" },
  71: { label: "Slight snowfall", icon: "snow" },
  73: { label: "Moderate snowfall", icon: "snow" },
  75: { label: "Heavy snowfall", icon: "snow" },
  77: { label: "Snow grains", icon: "snow" },
  80: { label: "Light showers", icon: "rain" },
  81: { label: "Moderate showers", icon: "rain" },
  82: { label: "Heavy showers", icon: "rain-heavy" },
  85: { label: "Light snow showers", icon: "snow" },
  86: { label: "Heavy snow showers", icon: "snow" },
  95: { label: "Thunderstorm", icon: "storm" },
  96: { label: "Thunderstorm w/ hail", icon: "storm" },
  99: { label: "Severe thunderstorm", icon: "storm" },
};

export const WEATHER_SVGS = {
  sun: `<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4.5" fill="rgba(251,191,36,0.2)" stroke="#fbbf24"/><path stroke="#fbbf24" d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.5 1.5M17.9 17.9l1.5 1.5M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.5-1.5M17.9 6.1l1.5-1.5"/></svg>`,
  "partly-cloudy": `<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9.5" cy="8.5" r="3.2" stroke="#fbbf24" fill="rgba(251,191,36,0.2)"/><path stroke="#fbbf24" d="M9.5 2.5v1.3M3.5 8.5h1.3M5.3 4.3l1 1M13.7 4.3l-1 1"/><path d="M17.2 19H8.8a3.8 3.8 0 0 1-.4-7.6 5 5 0 0 1 9.6 1.6 3 3 0 0 1-.8 6Z" stroke="#93c5fd" fill="rgba(147,197,253,0.14)"/></svg>`,
  cloud: `<svg viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="1.8" stroke-linejoin="round"><path d="M17.5 19H7a4.5 4.5 0 0 1-.6-8.96A5.5 5.5 0 0 1 17 9.5a3.75 3.75 0 0 1 .5 9.5Z" fill="rgba(148,163,184,0.16)"/></svg>`,
  fog: `<svg viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="1.8" stroke-linecap="round"><path d="M4 10h16M3 14h18M6 18h12M6 6h12"/></svg>`,
  rain: `<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 14.5H7a4 4 0 0 1-.5-7.96 5 5 0 0 1 9.6-1 3.5 3.5 0 0 1 1.4 8.96Z" stroke="#93c5fd" fill="rgba(56,189,248,0.14)"/><path stroke="#38bdf8" d="M8.5 17.5l-1 3M12.5 17.5l-1 3M16.5 17.5l-1 3"/></svg>`,
  "rain-heavy": `<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 14H7a4 4 0 0 1-.5-7.96 5 5 0 0 1 9.6-1 3.5 3.5 0 0 1 1.4 8.96Z" stroke="#7dd3fc" fill="rgba(56,189,248,0.18)"/><path stroke="#38bdf8" d="M7.5 16.5l-1.5 4M11.5 16.5l-1.5 4M15.5 16.5l-1.5 4M18.8 16.5l-1 3"/></svg>`,
  snow: `<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 14H7a4 4 0 0 1-.5-7.96 5 5 0 0 1 9.6-1 3.5 3.5 0 0 1 1.4 8.96Z" stroke="#cbd5e1" fill="rgba(203,213,225,0.14)"/><circle cx="8" cy="18" r="1" fill="#7dd3fc"/><circle cx="12" cy="20" r="1" fill="#7dd3fc"/><circle cx="16" cy="18" r="1" fill="#7dd3fc"/></svg>`,
  storm: `<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 14H7a4 4 0 0 1-.5-7.96 5 5 0 0 1 9.6-1 3.5 3.5 0 0 1 1.4 8.96Z" stroke="#94a3b8" fill="rgba(148,163,184,0.16)"/><path d="M13 13.5l-2.5 4.5h3l-2 4.5" stroke="#fbbf24"/></svg>`,
};

export const POLLUTANT_SPECS = [
  { key: "pm2_5", label: "PM2.5", valueId: "pm25Value", barId: "pm25Bar", noteId: "pm25Note", limit: 15, desc: "Fine particulate matter" },
  { key: "pm10", label: "PM10", valueId: "pm10Value", barId: "pm10Bar", noteId: "pm10Note", limit: 45, desc: "Coarse particulate matter" },
  { key: "nitrogen_dioxide", label: "NO₂", valueId: "no2Value", barId: "no2Bar", noteId: "no2Note", limit: 25, desc: "Nitrogen dioxide" },
  { key: "sulphur_dioxide", label: "SO₂", valueId: "so2Value", barId: "so2Bar", noteId: "so2Note", limit: 40, desc: "Sulphur dioxide" },
  { key: "carbon_monoxide", label: "CO", valueId: "coValue", barId: "coBar", noteId: "coNote", limit: 4000, desc: "Carbon monoxide" },
  { key: "ozone", label: "O₃", valueId: "o3Value", barId: "o3Bar", noteId: "o3Note", limit: 100, desc: "Ground-level ozone" },
];

export function getWeatherMeta(code) {
  return WEATHER_CODES[code] || { label: "Unavailable", icon: "cloud" };
}

export function getWeatherSvg(code) {
  const meta = getWeatherMeta(code);
  return WEATHER_SVGS[meta.icon] || WEATHER_SVGS.cloud;
}

export function getAqiStyle(aqi, scale = "eu") {
  if (aqi == null || !Number.isFinite(Number(aqi))) {
    return { level: "unavailable", label: "Unavailable", color: "#64748b", ink: "#f8fafc", cssClass: "" };
  }
  const v = Number(aqi);
  if (scale === "us") {
    if (v <= 50) return { level: "good", label: "Good", color: "#10b981", ink: "#04130f", cssClass: "is-good" };
    if (v <= 100) return { level: "moderate", label: "Moderate", color: "#fbbf24", ink: "#1c1202", cssClass: "is-moderate" };
    if (v <= 150) return { level: "poor", label: "Sensitive", color: "#fb923c", ink: "#1f0c02", cssClass: "is-poor" };
    if (v <= 200) return { level: "very-poor", label: "Unhealthy", color: "#f87171", ink: "#1f0505", cssClass: "is-very-poor" };
    return { level: "extreme", label: "Very Unhealthy", color: "#ef4444", ink: "#ffffff", cssClass: "is-extreme" };
  }
  if (v <= 20) return { level: "good", label: "Good", color: "#10b981", ink: "#04130f", cssClass: "is-good" };
  if (v <= 40) return { level: "fair", label: "Fair", color: "#4ade80", ink: "#052110", cssClass: "is-fair" };
  if (v <= 60) return { level: "moderate", label: "Moderate", color: "#fbbf24", ink: "#1c1202", cssClass: "is-moderate" };
  if (v <= 80) return { level: "poor", label: "Poor", color: "#fb923c", ink: "#1f0c02", cssClass: "is-poor" };
  if (v <= 100) return { level: "very-poor", label: "Very Poor", color: "#f87171", ink: "#1f0505", cssClass: "is-very-poor" };
  return { level: "extreme", label: "Extreme", color: "#ef4444", ink: "#ffffff", cssClass: "is-extreme" };
}

export function formatCoords(lat, lon, decimals = 2) {
  const nLat = Number(lat);
  const nLon = Number(lon);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLon)) return "--";
  return `${Math.abs(nLat).toFixed(decimals)}° ${nLat >= 0 ? "N" : "S"}, ${Math.abs(nLon).toFixed(decimals)}° ${nLon >= 0 ? "E" : "W"}`;
}

export function formatLocalTime(isoString, tzAbbr = "") {
  if (!isoString) return "Live";
  const clean = isoString.replace("T", " ").slice(0, 16);
  return tzAbbr ? `${clean} ${tzAbbr}` : clean;
}

export function compassDirection(deg) {
  if (deg == null || !Number.isFinite(Number(deg))) return "";
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(((Number(deg) % 360) / 45)) % 8];
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function fmtNum(val, digits = 1, fallback = "--") {
  if (val == null || !Number.isFinite(Number(val))) return fallback;
  return Number(val).toFixed(digits);
}
