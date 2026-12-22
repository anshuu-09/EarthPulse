// EarthPulse v2 — Main Application Orchestrator

import {
  fetchCompare,
  fetchEnvironment,
  fetchFeatured,
  fetchHealth,
  fetchHistory,
  fetchRadar,
  fetchReverse,
  fetchSearch,
  getReportUrl,
} from "./api.js";
import {
  renderAirTrendChart,
  renderCompareChart,
  renderHistoryChart,
  renderPollutionChart,
  renderWeatherTrendChart,
} from "./charts.js";
import {
  compassDirection,
  escapeHtml,
  fmtNum,
  formatCoords,
  formatLocalTime,
  getAqiStyle,
  getWeatherMeta,
  getWeatherSvg,
  POLLUTANT_SPECS,
} from "./constants.js";
import { createEarthController } from "./globe.js";

const STORAGE_SAVED_KEY = "earthpulse_saved_v2";
const STORAGE_LAST_KEY = "earthpulse_last_v2";

const DEFAULT_LOCATION = {
  name: "London, United Kingdom",
  lat: 51.5072,
  lon: -0.1276,
};

const state = {
  location: { ...DEFAULT_LOCATION },
  envData: null,
  historyData: null,
  stations: [],
  aqiScale: "eu",
  weatherChartMode: "temp",
  airChartMetric: "european_aqi",
  historyMode: "weather",
  compareMetric: "air",
  compareList: [
    { name: "London, United Kingdom", lat: 51.5072, lon: -0.1276 },
    { name: "New Delhi, India", lat: 28.6139, lon: 77.2090 },
    { name: "Tokyo, Japan", lat: 35.6762, lon: 139.6503 },
  ],
  comparePayload: [],
  savedLocations: [],
  radarEnabled: false,
  radarData: null,
  isLoading: false,
  requestSeq: 0,
};

let earth = null;

// ==========================================
// STORAGE HELPERS
// ==========================================

function loadStorage() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_SAVED_KEY) || "[]");
    if (Array.isArray(saved)) state.savedLocations = saved.slice(0, 10);
  } catch {
    state.savedLocations = [];
  }
  try {
    const last = JSON.parse(localStorage.getItem(STORAGE_LAST_KEY) || "null");
    if (last && Number.isFinite(last.lat) && Number.isFinite(last.lon)) {
      state.location = last;
    }
  } catch {
    // keep default
  }
}

function persistSaved() {
  try {
    localStorage.setItem(STORAGE_SAVED_KEY, JSON.stringify(state.savedLocations));
  } catch {
    // ignore quota errors
  }
}

function persistLast(loc) {
  try {
    localStorage.setItem(STORAGE_LAST_KEY, JSON.stringify(loc));
  } catch {
    // ignore
  }
}

// ==========================================
// NOTIFICATIONS & LOADING STATES
// ==========================================

function showNotice(message, type = "error") {
  const banner = document.getElementById("statusBanner");
  const text = document.getElementById("statusBannerText");
  if (!banner || !text) return;
  text.textContent = message;
  banner.className = "notice-banner";
  if (type === "info") banner.classList.add("is-info");
  else if (type === "warning") banner.classList.add("is-warning");
  banner.hidden = false;
}

function hideNotice() {
  const banner = document.getElementById("statusBanner");
  if (banner) banner.hidden = true;
}

function setLoadingState(loading) {
  state.isLoading = loading;
  const searchBtn = document.getElementById("searchBtn");
  const searchLabel = document.getElementById("searchBtnLabel");
  if (searchBtn) searchBtn.disabled = loading;
  if (searchLabel) searchLabel.textContent = loading ? "Loading…" : "Explore";

  const tempEl = document.getElementById("temperature");
  const descEl = document.getElementById("weatherDescription");
  if (loading && tempEl && descEl) {
    descEl.textContent = "Retrieving live telemetry…";
  }
}

// ==========================================
// RENDER OVERVIEW (LEFT COLUMN + POPOVER)
// ==========================================

function renderOverview(data, locName) {
  const w = data.weather || {};
  const a = data.air_quality || {};
  const fc = data.forecast || {};
  const meta = data.metadata || {};
  const hi = data.health_indicator;
  const wMeta = getWeatherMeta(w.weather_code);

  setText("cityName", locName);
  setText("locationCoords", formatCoords(data.latitude, data.longitude));
  setText("observationTime", formatLocalTime(w.time || a.time, meta.timezone_abbreviation || ""));
  const subParts = [];
  if (meta.timezone) subParts.push(meta.timezone);
  if (meta.elevation_m != null) subParts.push(`${Math.round(meta.elevation_m)} m elev.`);
  subParts.push("Open-Meteo Live");
  setText("locationSub", subParts.join(" · "));

  setText("analyticsLocationTag", locName);
  setText("forecastMetaNote", meta.timezone ? `Local time (${meta.timezone})` : "Local timezone");

  setText("temperature", w.temperature_2m != null ? Math.round(w.temperature_2m) : "--");
  setText("weatherDescription", wMeta.label);
  const hiTemp = fc.temperature_2m_max?.[0] != null ? `${Math.round(fc.temperature_2m_max[0])}°` : "--°";
  const loTemp = fc.temperature_2m_min?.[0] != null ? `${Math.round(fc.temperature_2m_min[0])}°` : "--°";
  const feels = w.apparent_temperature != null ? `${Math.round(w.apparent_temperature)}°` : "--°";
  setText("weatherFeelsHighLow", `Feels like ${feels} · H ${hiTemp} / L ${loTemp}`);

  const iconBox = document.getElementById("weatherIconBox");
  if (iconBox) iconBox.innerHTML = getWeatherSvg(w.weather_code);

  setText("humidity", w.relative_humidity_2m != null ? `${Math.round(w.relative_humidity_2m)}%` : "--%");
  const dir = compassDirection(w.wind_direction_10m);
  setText("windSpeed", w.wind_speed_10m != null ? `${fmtNum(w.wind_speed_10m, 1)} km/h${dir ? " " + dir : ""}` : "-- km/h");
  setText("pressure", w.pressure_msl != null ? `${Math.round(w.pressure_msl)} hPa` : "-- hPa");
  setText("cloudCover", w.cloud_cover != null ? `${Math.round(w.cloud_cover)}%` : "--%");
  setText("uvIndex", a.uv_index != null ? fmtNum(a.uv_index, 1) : "--");
  setText("windGusts", w.wind_gusts_10m != null ? `${fmtNum(w.wind_gusts_10m, 1)} km/h` : "-- km/h");

  // AQI Card
  renderAqiCard(data);

  // Health Index Card
  if (hi) {
    setText("healthScore", hi.score);
    setText("healthLabel", `${hi.label} overall environment`);
  } else {
    setText("healthScore", "--");
    setText("healthLabel", "Insufficient data");
  }

  // Summary
  const summaryEl = document.getElementById("envSummaryText");
  if (summaryEl) {
    const firstInsight = data.insights?.[0]?.body;
    const secondInsight = data.insights?.[1]?.body;
    if (firstInsight) {
      summaryEl.textContent = secondInsight ? `${firstInsight} ${secondInsight}` : firstInsight;
    } else {
      summaryEl.textContent = `Current conditions in ${locName} show ${wMeta.label.toLowerCase()} at ${fmtNum(w.temperature_2m, 1)}°C with humidity at ${w.relative_humidity_2m ?? "--"}%.`;
    }
  }

  // Globe Popover
  const pop = document.getElementById("globePopover");
  if (pop) {
    const euStyle = getAqiStyle(a.european_aqi, "eu");
    pop.hidden = false;
    setText("popoverLocationName", locName);
    setText("popoverAqiValue", a.european_aqi != null ? Math.round(a.european_aqi) : "--");
    setText("popoverAqiLabel", euStyle.label);
    setText("popoverAqiHint", data.dominant_pollutant ? `Main: ${data.dominant_pollutant.label} (${data.dominant_pollutant.value} µg/m³)` : "Air quality status");
    setText("popoverTemp", w.temperature_2m != null ? `${Math.round(w.temperature_2m)}°` : "--°");
    setText("popoverHum", w.relative_humidity_2m != null ? `${Math.round(w.relative_humidity_2m)}%` : "--%");
    setText("popoverWind", w.wind_speed_10m != null ? fmtNum(w.wind_speed_10m, 1) : "--");

    const box = document.getElementById("popoverAqiBox");
    const dot = document.getElementById("popoverStatusDot");
    if (box) box.style.background = euStyle.color;
    if (dot) dot.style.background = euStyle.color;
  }

  // Coords HUD
  setText("stageCoordsHud", `LAT ${Number(data.latitude).toFixed(4)}° · LON ${Number(data.longitude).toFixed(4)}°`);

  // Save button state
  updateSaveButtonState();

  // Footer timestamp
  if (meta.fetched_at) {
    setText("footerUpdated", `Last sync: ${meta.fetched_at.replace("T", " ").slice(0, 19)} UTC`);
  }

  // Partial errors warning
  if (data.errors && Object.keys(data.errors).length > 0) {
    showNotice(`Partial data retrieved: ${Object.values(data.errors).join(" ")}`, "warning");
  }
}

function renderAqiCard(data) {
  if (!data) return;
  const a = data.air_quality || {};
  const isUs = state.aqiScale === "us";
  const value = isUs ? a.us_aqi : a.european_aqi;
  const style = getAqiStyle(value, state.aqiScale);

  setText("aqiValue", value != null ? Math.round(value) : "--");
  const badge = document.getElementById("aqiBadge");
  if (badge) {
    badge.textContent = style.label;
    badge.className = `aqi-badge ${style.cssClass}`;
  }
  const dom = data.dominant_pollutant;
  setText("aqiDominant", dom ? `Dominant: ${dom.label} (${dom.value} ${dom.unit})` : "Dominant pollutant unavailable");

  const fill = document.getElementById("aqiMeterFill");
  if (fill) {
    const maxScale = isUs ? 200 : 120;
    const pct = value != null ? Math.min((Number(value) / maxScale) * 100, 100) : 0;
    fill.style.width = `${pct}%`;
    fill.style.background = style.color;
  }
}

// ==========================================
// RENDER ALERTS, FORECAST, POLLUTANTS, INSIGHTS
// ==========================================

function renderAlerts(alerts) {
  const list = document.getElementById("alertsList");
  const summary = document.getElementById("alertsSummary");
  if (!list || !summary) return;

  const arr = alerts || [];
  const liveCount = arr.filter((a) => a.source === "live").length;
  const fcCount = arr.filter((a) => a.source === "forecast").length;

  if (!arr.length) {
    summary.innerHTML = `<span class="badge badge--good">All Clear</span>`;
    list.innerHTML = `
      <div class="alerts-clear">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
          <polyline points="22 4 12 14.01 9 11.01"/>
        </svg>
        <span>No live or 7-day forecast measurements currently cross EarthPulse health, air quality, or severe-weather alert thresholds.</span>
      </div>`;
    return;
  }

  summary.innerHTML = [
    liveCount ? `<span class="badge badge--live">${liveCount} Live</span>` : "",
    fcCount ? `<span class="badge badge--forecast">${fcCount} Forecast</span>` : "",
  ].join("");

  list.innerHTML = arr
    .map((al) => {
      const sourceBadge = al.source === "live"
        ? `<span class="badge badge--live">LIVE</span>`
        : `<span class="badge badge--forecast">FORECAST</span>`;
      const sevClass = al.severity === "critical" ? "badge--critical" : al.severity === "warning" ? "badge--warning" : al.severity === "advisory" ? "badge--advisory" : "badge--neutral";
      return `
        <article class="alert-card sev-${escapeHtml(al.severity)}">
          <div class="alert-head">
            <div class="alert-tags">
              ${sourceBadge}
              <span class="badge ${sevClass}">${escapeHtml(al.severity)}</span>
            </div>
            <span class="alert-ts">${escapeHtml((al.timestamp || "").replace("T", " ").slice(0, 16))}</span>
          </div>
          <h4>${escapeHtml(al.title)}</h4>
          <p>${escapeHtml(al.message)}</p>
          <div class="alert-meta">${escapeHtml(al.metric)}: ${escapeHtml(al.value)} · Threshold: ${escapeHtml(al.threshold)}</div>
        </article>`;
    })
    .join("");
}

function renderForecast(daily) {
  const grid = document.getElementById("forecastGrid");
  if (!grid) return;
  const times = daily?.time || [];
  if (!times.length) {
    grid.innerHTML = `<div class="chart-empty" style="position:static;grid-column:1/-1;">7-day forecast unavailable for this location.</div>`;
    return;
  }

  grid.innerHTML = times
    .map((dateStr, i) => {
      const d = new Date(`${dateStr}T12:00:00`);
      const dayLabel = i === 0 ? "Today" : d.toLocaleDateString("en-US", { weekday: "short" });
      const shortDate = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const code = daily.weather_code?.[i];
      const meta = getWeatherMeta(code);
      const tMax = daily.temperature_2m_max?.[i];
      const tMin = daily.temperature_2m_min?.[i];
      const rain = daily.precipitation_probability_max?.[i];
      const uv = daily.uv_index_max?.[i];
      return `
        <div class="forecast-card ${i === 0 ? "is-today" : ""}">
          <span class="forecast-day">${escapeHtml(dayLabel)}</span>
          <span class="forecast-date">${escapeHtml(shortDate)}</span>
          <div class="forecast-icon" aria-hidden="true">${getWeatherSvg(code)}</div>
          <div class="forecast-cond">${escapeHtml(meta.label)}</div>
          <div class="forecast-temps">
            <span class="forecast-max">${tMax != null ? Math.round(tMax) + "°" : "--"}</span>
            <span class="forecast-min">${tMin != null ? Math.round(tMin) + "°" : "--"}</span>
          </div>
          <div class="forecast-meta">
            <span title="Precipitation probability">${rain != null ? `${Math.round(rain)}% rain` : "-- rain"}</span>
            ${uv != null ? `<span title="Peak UV index">UV ${Math.round(uv)}</span>` : ""}
          </div>
        </div>`;
    })
    .join("");
}

function renderPollutants(air) {
  POLLUTANT_SPECS.forEach((spec) => {
    const raw = air?.[spec.key];
    const num = raw != null && Number.isFinite(Number(raw)) ? Number(raw) : null;
    setText(spec.valueId, num != null ? (spec.key === "carbon_monoxide" ? Math.round(num).toLocaleString() : num.toFixed(1)) : "--");

    const pct = num != null ? Math.round((num / spec.limit) * 100) : 0;
    const bar = document.getElementById(spec.barId);
    if (bar) {
      bar.style.width = `${Math.min(pct, 100)}%`;
      bar.style.background = pct > 150 ? "#dc2626" : pct > 100 ? "#ea580c" : pct > 75 ? "#d97706" : "#0f9f78";
    }
    setText(spec.noteId, num != null ? `${pct}% of WHO limit · ${spec.desc}` : spec.desc);
  });
}

function renderInsights(insights) {
  const grid = document.getElementById("insightsGrid");
  if (!grid) return;
  if (!insights?.length) {
    grid.innerHTML = `<div class="chart-empty" style="position:static;grid-column:1/-1;">Insights will appear once environmental readings are loaded.</div>`;
    return;
  }
  grid.innerHTML = insights
    .map((ins) => {
      const badgeClass = ins.source === "forecast" ? "badge--forecast" : "badge--good";
      return `
        <article class="card insight-card sev-${escapeHtml(ins.severity)}">
          <div class="insight-head">
            <span class="insight-cat">${escapeHtml(ins.category)}</span>
            <span class="badge ${badgeClass}">${escapeHtml(ins.source)}</span>
          </div>
          <h4>${escapeHtml(ins.title)}</h4>
          <p>${escapeHtml(ins.body)}</p>
        </article>`;
    })
    .join("");
}

// ==========================================
// LOAD LOCATION (CORE ORCHESTRATOR)
// ==========================================

async function loadLocation(lat, lon, explicitName = null, { fly = true } = {}) {
  const seq = ++state.requestSeq;
  hideNotice();
  setLoadingState(true);

  try {
    const [envData, resolvedName] = await Promise.all([
      fetchEnvironment(lat, lon),
      explicitName
        ? Promise.resolve(explicitName)
        : fetchReverse(lat, lon).then((r) => r.display_name).catch(() => formatCoords(lat, lon, 2)),
    ]);

    if (seq !== state.requestSeq) return; // stale request

    const loc = { name: resolvedName, lat: envData.latitude, lon: envData.longitude };
    state.location = loc;
    state.envData = envData;
    persistLast(loc);

    renderOverview(envData, resolvedName);
    renderAlerts(envData.alerts);
    renderForecast(envData.forecast);
    renderPollutants(envData.air_quality);
    renderInsights(envData.insights);

    renderWeatherTrendChart(envData.hourly, state.weatherChartMode);
    renderAirTrendChart(envData.air_quality_hourly, state.airChartMetric);
    renderPollutionChart(envData.air_quality);

    if (earth) {
      earth.focusLocation(loc.lat, loc.lon, resolvedName, envData.air_quality?.european_aqi, { fly });
    }
    highlightStationCard(loc.lat, loc.lon);

    // Fetch real historical data asynchronously without blocking primary paint
    state.historyData = null;
    fetchHistory(loc.lat, loc.lon, 14)
      .then((hist) => {
        if (seq !== state.requestSeq) return;
        state.historyData = hist;
        renderHistoryChart(hist, state.historyMode);
      })
      .catch(() => {
        if (seq !== state.requestSeq) return;
        renderHistoryChart(null, state.historyMode);
      });
  } catch (err) {
    if (seq !== state.requestSeq) return;
    showNotice(err.message || "Unable to load environmental data for this location.");
    setText("weatherDescription", "Data unavailable");
  } finally {
    if (seq === state.requestSeq) setLoadingState(false);
  }
}

// ==========================================
// AUTOCOMPLETE SEARCH (MAIN + COMPARE)
// ==========================================

function bindAutocomplete(inputId, listId, onPick, onEnterSubmit = null) {
  const input = document.getElementById(inputId);
  const list = document.getElementById(listId);
  if (!input || !list) return;

  let timer = null;
  let items = [];
  let activeIdx = -1;

  function closeList() {
    list.hidden = true;
    list.innerHTML = "";
    input.setAttribute("aria-expanded", "false");
    items = [];
    activeIdx = -1;
  }

  function renderList(results) {
    items = results || [];
    activeIdx = -1;
    if (!items.length) {
      list.innerHTML = `<li class="suggestion-item"><span class="suggestion-meta">No matching cities found.</span></li>`;
      list.hidden = false;
      return;
    }
    list.innerHTML = items
      .map((r, i) => `
        <li class="suggestion-item" role="option" data-idx="${i}">
          <div>
            <div class="suggestion-name">${escapeHtml(r.name)}</div>
            <div class="suggestion-meta">${escapeHtml([r.admin1, r.country].filter(Boolean).join(", "))}</div>
          </div>
          <span class="suggestion-coords">${Number(r.latitude).toFixed(2)}°, ${Number(r.longitude).toFixed(2)}°</span>
        </li>`)
      .join("");
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }

  input.addEventListener("input", () => {
    const q = input.value.trim();
    const clearBtn = document.getElementById("searchClearBtn");
    if (inputId === "cityInput" && clearBtn) clearBtn.hidden = !q;

    clearTimeout(timer);
    if (q.length < 2) {
      closeList();
      return;
    }
    timer = setTimeout(async () => {
      try {
        const res = await fetchSearch(q, 6);
        renderList(res.results || []);
      } catch {
        closeList();
      }
    }, 260);
  });

  list.addEventListener("mousedown", (evt) => {
    const li = evt.target.closest(".suggestion-item[data-idx]");
    if (!li) return;
    evt.preventDefault();
    const item = items[Number(li.dataset.idx)];
    if (item) {
      closeList();
      onPick(item);
    }
  });

  input.addEventListener("keydown", (evt) => {
    if (evt.key === "ArrowDown" && items.length) {
      evt.preventDefault();
      activeIdx = (activeIdx + 1) % items.length;
      updateActive();
    } else if (evt.key === "ArrowUp" && items.length) {
      evt.preventDefault();
      activeIdx = (activeIdx - 1 + items.length) % items.length;
      updateActive();
    } else if (evt.key === "Escape") {
      closeList();
    } else if (evt.key === "Enter") {
      if (activeIdx >= 0 && items[activeIdx]) {
        evt.preventDefault();
        const item = items[activeIdx];
        closeList();
        onPick(item);
      } else if (onEnterSubmit) {
        evt.preventDefault();
        closeList();
        onEnterSubmit(input.value.trim());
      }
    }
  });

  input.addEventListener("blur", () => {
    setTimeout(closeList, 160);
  });

  function updateActive() {
    list.querySelectorAll(".suggestion-item").forEach((el, i) => {
      el.classList.toggle("is-focused", i === activeIdx);
    });
  }
}

async function handleTextSearch(query) {
  if (!query || query.length < 2) {
    showNotice("Please enter at least 2 characters to search for a location.", "info");
    return;
  }
  try {
    setLoadingState(true);
    const data = await fetchSearch(query, 1);
    if (!data.results?.length) {
      showNotice(`No location found matching "${query}". Try another city name.`, "warning");
      return;
    }
    const r = data.results[0];
    await loadLocation(r.latitude, r.longitude, r.display_name);
  } catch (err) {
    showNotice(err.message || "Search failed. Please try again.");
  } finally {
    setLoadingState(false);
  }
}

// ==========================================
// COMPARISON FEATURE
// ==========================================

function renderCompareChips() {
  const wrap = document.getElementById("compareChips");
  if (!wrap) return;
  wrap.innerHTML = state.compareList
    .map(
      (loc, idx) => `
      <span class="compare-chip">
        ${escapeHtml(loc.name.split(",")[0])}
        <button type="button" data-remove-compare="${idx}" aria-label="Remove ${escapeHtml(loc.name)}">&times;</button>
      </span>`
    )
    .join("");
}

function addToCompare(loc) {
  if (state.compareList.length >= 4) {
    showNotice("You can compare up to 4 locations at once. Remove one to add another.", "info");
    return;
  }
  const dup = state.compareList.some(
    (c) => Math.abs(c.lat - loc.lat) < 0.05 && Math.abs(c.lon - loc.lon) < 0.05
  );
  if (dup) {
    showNotice(`${loc.name.split(",")[0]} is already in the comparison list.`, "info");
    return;
  }
  state.compareList.push(loc);
  renderCompareChips();
  runComparison();
}

async function runComparison() {
  const thead = document.querySelector("#compareTable thead tr");
  const tbody = document.getElementById("compareTableBody");
  if (!thead || !tbody) return;

  if (state.compareList.length < 2) {
    thead.innerHTML = `<th>Metric</th>`;
    tbody.innerHTML = `<tr><td colspan="2" style="color:var(--ink-muted);">Select at least 2 cities to compare side by side.</td></tr>`;
    renderCompareChart([], state.compareMetric);
    return;
  }

  tbody.innerHTML = `<tr><td colspan="${state.compareList.length + 1}" style="color:var(--ink-muted);">Loading live comparison data…</td></tr>`;

  try {
    const res = await fetchCompare(state.compareList);
    const enriched = (res.locations || []).map((item, idx) => ({
      ...item,
      name: state.compareList[idx]?.name || `${item.latitude}, ${item.longitude}`,
    }));
    state.comparePayload = enriched;

    thead.innerHTML = `<th>Metric</th>` + enriched.map((l) => `<th>${escapeHtml(l.name.split(",")[0])}</th>`).join("");

    const rows = [
      {
        label: "Temperature",
        getter: (l) => l.weather?.temperature_2m,
        format: (v) => (v != null ? `${fmtNum(v, 1)} °C` : "--"),
        best: null,
      },
      {
        label: "Condition",
        getter: (l) => l.weather_meta?.label,
        format: (v) => v || "--",
        best: null,
      },
      {
        label: "European AQI",
        getter: (l) => l.air_quality?.european_aqi,
        format: (v, l) => (v != null ? `${Math.round(v)} (${l.aqi_classification?.label || ""})` : "--"),
        best: "min",
      },
      {
        label: "PM2.5 (µg/m³)",
        getter: (l) => l.air_quality?.pm2_5,
        format: (v) => (v != null ? fmtNum(v, 1) : "--"),
        best: "min",
      },
      {
        label: "PM10 (µg/m³)",
        getter: (l) => l.air_quality?.pm10,
        format: (v) => (v != null ? fmtNum(v, 1) : "--"),
        best: "min",
      },
      {
        label: "Humidity",
        getter: (l) => l.weather?.relative_humidity_2m,
        format: (v) => (v != null ? `${Math.round(v)}%` : "--"),
        best: null,
      },
      {
        label: "Wind Speed",
        getter: (l) => l.weather?.wind_speed_10m,
        format: (v) => (v != null ? `${fmtNum(v, 1)} km/h` : "--"),
        best: null,
      },
      {
        label: "Health Index",
        getter: (l) => l.health_indicator?.score,
        format: (v) => (v != null ? `${v} / 100` : "--"),
        best: "max",
      },
      {
        label: "Active Alerts",
        getter: (l) => l.alerts_count,
        format: (v) => (v != null ? String(v) : "--"),
        best: "min",
      },
    ];

    tbody.innerHTML = rows
      .map((row) => {
        const vals = enriched.map((l) => (l.error ? null : row.getter(l)));
        const numericVals = vals.filter((v) => typeof v === "number" && Number.isFinite(v));
        const targetBest =
          row.best && numericVals.length >= 2
            ? row.best === "min"
              ? Math.min(...numericVals)
              : Math.max(...numericVals)
            : null;
        return `
          <tr>
            <td>${escapeHtml(row.label)}</td>
            ${enriched
              .map((l, idx) => {
                if (l.error) return `<td style="color:var(--very-poor);">Error</td>`;
                const v = vals[idx];
                const isBest = targetBest !== null && v === targetBest;
                return `<td class="${isBest ? "compare-best" : ""}">${escapeHtml(row.format(v, l))}</td>`;
              })
              .join("")}
          </tr>`;
      })
      .join("");

    renderCompareChart(enriched, state.compareMetric);
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="${state.compareList.length + 1}" style="color:var(--very-poor);">${escapeHtml(err.message)}</td></tr>`;
  }
}

// ==========================================
// GLOBAL EXPLORER & SAVED LOCATIONS
// ==========================================

function renderStations() {
  const grid = document.getElementById("stationGrid");
  if (!grid) return;

  const filterVal = document.getElementById("explorerFilter")?.value || "all";
  const sortVal = document.getElementById("explorerSort")?.value || "name";

  let items = [...state.stations];
  if (filterVal === "good") items = items.filter((s) => s.european_aqi != null && s.european_aqi <= 20);
  else if (filterVal === "fair") items = items.filter((s) => s.european_aqi > 20 && s.european_aqi <= 40);
  else if (filterVal === "moderate") items = items.filter((s) => s.european_aqi > 40 && s.european_aqi <= 60);
  else if (filterVal === "poor") items = items.filter((s) => s.european_aqi > 60);

  if (sortVal === "aqi-asc") items.sort((a, b) => (a.european_aqi ?? 999) - (b.european_aqi ?? 999));
  else if (sortVal === "aqi-desc") items.sort((a, b) => (b.european_aqi ?? -1) - (a.european_aqi ?? -1));
  else if (sortVal === "temp-desc") items.sort((a, b) => (b.temperature_2m ?? -999) - (a.temperature_2m ?? -999));
  else if (sortVal === "temp-asc") items.sort((a, b) => (a.temperature_2m ?? 999) - (b.temperature_2m ?? 999));
  else items.sort((a, b) => a.short.localeCompare(b.short));

  if (!items.length) {
    grid.innerHTML = `<div class="chart-empty" style="position:static;grid-column:1/-1;">No global stations match the selected AQI filter.</div>`;
    return;
  }

  grid.innerHTML = items
    .map((s) => {
      const st = getAqiStyle(s.european_aqi, "eu");
      const country = s.name.split(",").slice(1).join(",").trim() || s.name;
      const isSelected = Math.abs(s.lat - state.location.lat) < 0.1 && Math.abs(s.lon - state.location.lon) < 0.1;
      return `
        <button type="button" class="station-card ${isSelected ? "is-selected" : ""}" data-lat="${s.lat}" data-lon="${s.lon}" data-name="${escapeHtml(s.name)}">
          <div class="station-top">
            <div>
              <h4>${escapeHtml(s.short)}</h4>
              <span class="station-country">${escapeHtml(country)}</span>
            </div>
            <span class="aqi-badge ${st.cssClass}">${s.european_aqi != null ? `AQI ${Math.round(s.european_aqi)}` : "--"}</span>
          </div>
          <div class="station-metrics">
            <span class="station-temp">${s.temperature_2m != null ? `${Math.round(s.temperature_2m)}°C` : "--°C"}</span>
            <span class="subtle-note">${escapeHtml(s.weather_label || "")}</span>
          </div>
          <div class="station-foot">
            <span>PM2.5: ${s.pm2_5 != null ? fmtNum(s.pm2_5, 1) : "--"} µg/m³</span>
            <span>Hum: ${s.relative_humidity_2m != null ? Math.round(s.relative_humidity_2m) + "%" : "--"}</span>
          </div>
        </button>`;
    })
    .join("");
}

function highlightStationCard(lat, lon) {
  document.querySelectorAll(".station-card").forEach((btn) => {
    const bLat = Number(btn.dataset.lat);
    const bLon = Number(btn.dataset.lon);
    btn.classList.toggle("is-selected", Math.abs(bLat - lat) < 0.1 && Math.abs(bLon - lon) < 0.1);
  });
}

function renderSavedLocations() {
  const wrap = document.getElementById("savedLocationsWrap");
  const list = document.getElementById("savedLocationsList");
  if (!wrap || !list) return;
  if (!state.savedLocations.length) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  list.innerHTML = state.savedLocations
    .map(
      (loc, idx) => `
      <span class="chip">
        <button type="button" style="border:none;background:none;font-weight:600;" data-jump-saved="${idx}">${escapeHtml(loc.name.split(",")[0])}</button>
        <button type="button" style="border:none;background:none;color:var(--ink-faint);" data-del-saved="${idx}" aria-label="Remove saved location">&times;</button>
      </span>`
    )
    .join("");
}

function updateSaveButtonState() {
  const btn = document.getElementById("saveLocationBtn");
  if (!btn) return;
  const saved = state.savedLocations.some(
    (s) => Math.abs(s.lat - state.location.lat) < 0.05 && Math.abs(s.lon - state.location.lon) < 0.05
  );
  btn.classList.toggle("is-saved", saved);
  btn.title = saved ? "Remove from saved locations" : "Save location to favorites";
}

function toggleSaveCurrent() {
  const idx = state.savedLocations.findIndex(
    (s) => Math.abs(s.lat - state.location.lat) < 0.05 && Math.abs(s.lon - state.location.lon) < 0.05
  );
  if (idx >= 0) state.savedLocations.splice(idx, 1);
  else state.savedLocations.unshift({ ...state.location });
  persistSaved();
  renderSavedLocations();
  updateSaveButtonState();
}

// ==========================================
// MODALS: HEALTH BREAKDOWN & REPORT
// ==========================================

function openHealthModal() {
  const modal = document.getElementById("healthModal");
  const body = document.getElementById("healthModalBody");
  if (!modal || !body) return;
  const hi = state.envData?.health_indicator;
  if (!hi) {
    body.innerHTML = `<p class="subtle-note">Health score breakdown is unavailable until location readings load.</p>`;
  } else {
    const labels = {
      air_quality: "Air Quality (55% weight)",
      thermal_comfort: "Thermal Comfort (25% weight)",
      atmospheric_balance: "Humidity / Wind / UV Balance (20% weight)",
    };
    body.innerHTML = `
      <div style="display:flex;align-items:baseline;justify-content:space-between;">
        <div>
          <span class="card-label">Overall Score · ${escapeHtml(state.location.name)}</span>
          <div style="font-family:var(--font-display);font-size:38px;font-weight:800;color:var(--ink);">${hi.score} <span style="font-size:18px;color:var(--ink-muted);">/ 100</span></div>
        </div>
        <span class="badge badge--good">${escapeHtml(hi.label)}</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${Object.entries(hi.components)
          .map(
            ([k, v]) => `
            <div class="breakdown-row">
              <div class="breakdown-label"><span>${escapeHtml(labels[k] || k)}</span><span>${v}/100</span></div>
              <div class="breakdown-bar"><span style="width:${v}%"></span></div>
            </div>`
          )
          .join("")}
      </div>
      <p class="subtle-note">${escapeHtml(hi.methodology)}</p>`;
  }
  modal.hidden = false;
}

function openReportModal() {
  const modal = document.getElementById("reportModal");
  const body = document.getElementById("reportModalBody");
  const title = document.getElementById("reportModalTitle");
  if (!modal || !body) return;
  const d = state.envData;
  if (!d) {
    body.innerHTML = `<p class="subtle-note">Load a location first to generate an environmental report.</p>`;
  } else {
    const w = d.weather || {};
    const a = d.air_quality || {};
    const hi = d.health_indicator;
    if (title) title.textContent = state.location.name;
    body.innerHTML = `
      <p class="subtle-note mono">
        ${escapeHtml(formatCoords(d.latitude, d.longitude))} · ${escapeHtml(d.metadata?.timezone || "UTC")} · Generated ${escapeHtml((d.metadata?.fetched_at || "").replace("T", " ").slice(0, 19))} UTC
      </p>
      <div class="report-grid">
        <div class="report-stat"><span>Health Index</span><strong>${hi ? `${hi.score}/100 (${hi.label})` : "--"}</strong></div>
        <div class="report-stat"><span>Temperature</span><strong>${w.temperature_2m != null ? `${fmtNum(w.temperature_2m, 1)} °C` : "--"}</strong></div>
        <div class="report-stat"><span>European AQI</span><strong>${a.european_aqi != null ? `${Math.round(a.european_aqi)} (${d.aqi_classification?.label || ""})` : "--"}</strong></div>
        <div class="report-stat"><span>PM2.5 / PM10</span><strong>${fmtNum(a.pm2_5, 1)} / ${fmtNum(a.pm10, 1)} µg/m³</strong></div>
        <div class="report-stat"><span>Humidity / Wind</span><strong>${w.relative_humidity_2m ?? "--"}% · ${fmtNum(w.wind_speed_10m, 1)} km/h</strong></div>
        <div class="report-stat"><span>UV / Pressure</span><strong>${fmtNum(a.uv_index, 1)} · ${w.pressure_msl != null ? Math.round(w.pressure_msl) : "--"} hPa</strong></div>
      </div>
      <div class="report-section">
        <h4>Environmental Insights</h4>
        <ul class="report-list">
          ${(d.insights || []).map((i) => `<li><strong>[${escapeHtml(i.source.toUpperCase())}] ${escapeHtml(i.title)}:</strong> ${escapeHtml(i.body)}</li>`).join("") || "<li>No insights available.</li>"}
        </ul>
      </div>
      <div class="report-section">
        <h4>Active Alerts</h4>
        <ul class="report-list">
          ${(d.alerts || []).map((al) => `<li><strong>[${escapeHtml(al.source.toUpperCase())} · ${escapeHtml(al.severity.toUpperCase())}] ${escapeHtml(al.title)}:</strong> ${escapeHtml(al.message)}</li>`).join("") || "<li>No live or forecast threshold alerts currently active.</li>"}
        </ul>
      </div>
      <p class="subtle-note">Sources: Open-Meteo Weather &amp; Forecast API, Open-Meteo Air Quality API (CAMS). WHO 2021 short-term guideline benchmarks.</p>`;
  }
  modal.hidden = false;
}

function downloadReport(format) {
  if (!state.envData) return;
  const url = getReportUrl(state.location.lat, state.location.lon, state.location.name, format);
  const a = document.createElement("a");
  a.href = url;
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// ==========================================
// UTILITY
// ==========================================

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

function bindTabGroup(selector, dataAttr, onChange) {
  document.querySelectorAll(selector).forEach((btn) => {
    btn.addEventListener("click", () => {
      const parent = btn.parentElement;
      parent?.querySelectorAll(selector).forEach((b) => b.classList.remove("is-active"));
      btn.classList.add("is-active");
      onChange(btn.dataset[dataAttr]);
    });
  });
}

// ==========================================
// BOOTSTRAP EVENTS & APP
// ==========================================

function bindEvents() {
  // Search form
  const form = document.getElementById("searchForm");
  const cityInput = document.getElementById("cityInput");
  form?.addEventListener("submit", (evt) => {
    evt.preventDefault();
    handleTextSearch(cityInput?.value.trim() || "");
  });

  document.getElementById("searchClearBtn")?.addEventListener("click", () => {
    if (cityInput) {
      cityInput.value = "";
      cityInput.focus();
    }
    document.getElementById("searchClearBtn").hidden = true;
  });

  bindAutocomplete(
    "cityInput",
    "searchSuggestions",
    (item) => {
      if (cityInput) cityInput.value = item.display_name;
      loadLocation(item.latitude, item.longitude, item.display_name);
    },
    handleTextSearch
  );

  bindAutocomplete("compareSearchInput", "compareSuggestions", (item) => {
    const inp = document.getElementById("compareSearchInput");
    if (inp) inp.value = "";
    addToCompare({ name: item.display_name, lat: item.latitude, lon: item.longitude });
  });

  // Quick cities
  document.querySelectorAll(".quick-cities .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      loadLocation(Number(chip.dataset.lat), Number(chip.dataset.lon), chip.dataset.name);
    });
  });

  // Notice dismiss
  document.getElementById("statusBannerDismiss")?.addEventListener("click", hideNotice);

  // Locate me
  document.getElementById("locateMeBtn")?.addEventListener("click", () => {
    if (!navigator.geolocation) {
      showNotice("Geolocation is not supported by your browser.", "info");
      return;
    }
    showNotice("Requesting your current location…", "info");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        hideNotice();
        loadLocation(pos.coords.latitude, pos.coords.longitude, null);
      },
      () => {
        showNotice("Location permission was denied or unavailable. Use the search box instead.", "warning");
      },
      { timeout: 10000 }
    );
  });

  // Save location
  document.getElementById("saveLocationBtn")?.addEventListener("click", toggleSaveCurrent);

  // Saved list clicks
  document.getElementById("savedLocationsList")?.addEventListener("click", (evt) => {
    const jump = evt.target.closest("[data-jump-saved]");
    const del = evt.target.closest("[data-del-saved]");
    if (del) {
      state.savedLocations.splice(Number(del.dataset.delSaved), 1);
      persistSaved();
      renderSavedLocations();
      updateSaveButtonState();
    } else if (jump) {
      const loc = state.savedLocations[Number(jump.dataset.jumpSaved)];
      if (loc) loadLocation(loc.lat, loc.lon, loc.name);
    }
  });

  // AQI scale mini toggle
  bindTabGroup("[data-aqi-scale]", "aqiScale", (scale) => {
    state.aqiScale = scale;
    renderAqiCard(state.envData);
  });

  // Chart tabs
  bindTabGroup("[data-weather-chart]", "weatherChart", (mode) => {
    state.weatherChartMode = mode;
    renderWeatherTrendChart(state.envData?.hourly, mode);
  });
  bindTabGroup("[data-air-chart]", "airChart", (metric) => {
    state.airChartMetric = metric;
    renderAirTrendChart(state.envData?.air_quality_hourly, metric);
  });
  bindTabGroup("[data-history-mode]", "historyMode", (mode) => {
    state.historyMode = mode;
    renderHistoryChart(state.historyData, mode);
  });
  bindTabGroup("[data-compare-metric]", "compareMetric", (metric) => {
    state.compareMetric = metric;
    renderCompareChart(state.comparePayload, metric);
  });

  // Globe / Map controls
  document.getElementById("modeGlobeBtn")?.addEventListener("click", () => {
    earth.setMode("globe");
    setText("stageStatusText", `3D Earth${state.radarEnabled ? " · Live Radar" : " · Live AQI Pins"}`);
  });
  document.getElementById("modeMapBtn")?.addEventListener("click", () => {
    earth.setMode("map");
    setText("stageStatusText", `2D Map${state.radarEnabled ? " · Live Radar" : " · Live AQI Pins"}`);
  });
  document.getElementById("zoomInBtn")?.addEventListener("click", () => earth.zoomIn());
  document.getElementById("zoomOutBtn")?.addEventListener("click", () => earth.zoomOut());
  document.getElementById("resetViewBtn")?.addEventListener("click", () => earth.resetView());

  document.getElementById("toggleMarkersBtn")?.addEventListener("click", (evt) => {
    const on = earth.toggleMarkers();
    evt.currentTarget.classList.toggle("is-active", on);
  });

  document.getElementById("toggleBaseLayerBtn")?.addEventListener("click", (evt) => {
    const style = earth.toggleBaseStyle();
    evt.currentTarget.textContent = style === "satellite" ? "Satellite" : "Light Map";
    evt.currentTarget.classList.toggle("is-active", style === "light");
  });

  document.getElementById("toggleLightingBtn")?.addEventListener("click", (evt) => {
    const on = earth.toggleLighting();
    evt.currentTarget.classList.toggle("is-active", on);
  });

  document.getElementById("toggleRadarBtn")?.addEventListener("click", async (evt) => {
    const btn = evt.currentTarget;
    if (!state.radarEnabled) {
      if (!state.radarData) {
        try {
          const r = await fetchRadar();
          if (!r.available || !r.tile_url) {
            showNotice(r.error || "Live precipitation radar is temporarily unavailable.", "info");
            return;
          }
          state.radarData = r;
        } catch {
          showNotice("Unable to reach RainViewer radar service.", "info");
          return;
        }
      }
      state.radarEnabled = earth.setRadarOverlay(state.radarData.tile_url, true);
      btn.classList.toggle("is-active", state.radarEnabled);
      const pill = document.getElementById("radarTimestampPill");
      if (pill && state.radarData.time_iso) {
        pill.hidden = false;
        setText("radarTimestampText", `Radar: ${state.radarData.time_iso.slice(11, 16)} UTC`);
      }
    } else {
      state.radarEnabled = earth.setRadarOverlay(null, false);
      btn.classList.remove("is-active");
      const pill = document.getElementById("radarTimestampPill");
      if (pill) pill.hidden = true;
    }
    setText("stageStatusText", `${earth.getMode() === "map" ? "2D Map" : "3D Earth"}${state.radarEnabled ? " · Live Radar" : " · Live AQI Pins"}`);
  });

  // Comparison actions
  document.getElementById("addToCompareBtn")?.addEventListener("click", () => {
    addToCompare({ ...state.location });
    document.getElementById("compare")?.scrollIntoView({ behavior: "smooth" });
  });
  document.getElementById("compareAddCurrentBtn")?.addEventListener("click", () => {
    addToCompare({ ...state.location });
  });
  document.getElementById("runCompareBtn")?.addEventListener("click", runComparison);
  document.getElementById("presetCompareBtn")?.addEventListener("click", () => {
    state.compareList = [
      { name: "London, United Kingdom", lat: 51.5072, lon: -0.1276 },
      { name: "New Delhi, India", lat: 28.6139, lon: 77.2090 },
      { name: "Tokyo, Japan", lat: 35.6762, lon: 139.6503 },
    ];
    renderCompareChips();
    runComparison();
  });
  document.getElementById("compareChips")?.addEventListener("click", (evt) => {
    const btn = evt.target.closest("[data-remove-compare]");
    if (!btn) return;
    state.compareList.splice(Number(btn.dataset.removeCompare), 1);
    renderCompareChips();
    runComparison();
  });

  // Explorer controls
  document.getElementById("explorerFilter")?.addEventListener("change", renderStations);
  document.getElementById("explorerSort")?.addEventListener("change", renderStations);
  document.getElementById("stationGrid")?.addEventListener("click", (evt) => {
    const card = evt.target.closest(".station-card");
    if (!card) return;
    loadLocation(Number(card.dataset.lat), Number(card.dataset.lon), card.dataset.name);
    document.getElementById("overview")?.scrollIntoView({ behavior: "smooth" });
  });

  // Modals
  document.getElementById("healthDetailsBtn")?.addEventListener("click", openHealthModal);
  document.getElementById("openReportBtn")?.addEventListener("click", openReportModal);
  document.getElementById("quickReportBtn")?.addEventListener("click", openReportModal);
  document.getElementById("downloadCsvBtn")?.addEventListener("click", () => downloadReport("csv"));
  document.getElementById("downloadJsonBtn")?.addEventListener("click", () => downloadReport("json"));
  document.getElementById("downloadMdBtn")?.addEventListener("click", () => downloadReport("markdown"));
  document.getElementById("printReportBtn")?.addEventListener("click", () => window.print());

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = document.getElementById(btn.dataset.closeModal);
      if (m) m.hidden = true;
    });
  });
  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (evt) => {
      if (evt.target === backdrop) backdrop.hidden = true;
    });
  });

  // Mobile nav
  const mobileBtn = document.getElementById("mobileMenuBtn");
  const mobileNav = document.getElementById("mobileNav");
  mobileBtn?.addEventListener("click", () => {
    const open = mobileNav.hidden;
    mobileNav.hidden = !open;
    mobileBtn.setAttribute("aria-expanded", String(open));
  });
  mobileNav?.querySelectorAll("a").forEach((a) => {
    a.addEventListener("click", () => {
      mobileNav.hidden = true;
      mobileBtn?.setAttribute("aria-expanded", "false");
    });
  });

  // Active nav link highlight on scroll
  const navLinks = Array.from(document.querySelectorAll(".nav-link"));
  window.addEventListener("scroll", () => {
    const y = window.scrollY + 130;
    let current = "overview";
    ["overview", "analytics", "insights", "compare", "explorer"].forEach((id) => {
      const sec = document.getElementById(id);
      if (sec && sec.offsetTop <= y) current = id;
    });
    navLinks.forEach((l) => l.classList.toggle("is-active", l.getAttribute("href") === `#${current}`));
  }, { passive: true });
}

async function init() {
  loadStorage();
  renderSavedLocations();
  renderCompareChips();
  bindEvents();

  earth = createEarthController({
    onSelectLocation: (lat, lon, name) => loadLocation(lat, lon, name),
    onHoverCoords: (lat, lon) => setText("stageCoordsHud", `LAT ${lat.toFixed(4)}° · LON ${lon.toFixed(4)}°`),
  });
  earth.init();

  // Check backend health pill
  fetchHealth()
    .then(() => setText("liveDataPillText", "Live · Open-Meteo"))
    .catch(() => setText("liveDataPillText", "Offline"));

  // Load initial city + global station markers + default comparison in parallel
  loadLocation(state.location.lat, state.location.lon, state.location.name, { fly: false });

  fetchFeatured()
    .then((res) => {
      state.stations = res.stations || [];
      earth.setStationMarkers(state.stations);
      renderStations();
    })
    .catch(() => {
      const grid = document.getElementById("stationGrid");
      if (grid) grid.innerHTML = `<div class="chart-empty" style="position:static;grid-column:1/-1;">Global station feed temporarily unavailable.</div>`;
    });

  runComparison();
}

// Since scripts load with `defer` / `type="module"`, wait until Cesium/Leaflet/Chart globals are ready.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
