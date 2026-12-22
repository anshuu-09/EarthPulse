// Chart.js 4.4.8 visualizations (explicit light-mode hex colors — never CSS vars inside canvas).

import { POLLUTANT_SPECS } from "./constants.js";

const PALETTE = {
  ink: "#0b1e34",
  secondary: "#334e68",
  muted: "#64748b",
  grid: "rgba(11, 30, 52, 0.06)",
  emerald: "#0f9f78",
  emeraldSoft: "rgba(15, 159, 120, 0.14)",
  blue: "#0284c7",
  blueSoft: "rgba(2, 132, 199, 0.14)",
  amber: "#d97706",
  amberSoft: "rgba(217, 119, 6, 0.14)",
  rose: "#dc2626",
  slate: "#64748b",
  compareColors: ["#0f9f78", "#0284c7", "#d97706", "#7c3aed"],
};

const FONT = {
  family: "'Inter', system-ui, sans-serif",
  size: 11,
};

const instances = {};

function destroyChart(id) {
  if (instances[id]) {
    instances[id].destroy();
    delete instances[id];
  }
}

function setEmpty(emptyId, canvasId, show, msg = null) {
  const emptyEl = document.getElementById(emptyId);
  const canvasEl = document.getElementById(canvasId);
  if (emptyEl) {
    if (msg) emptyEl.textContent = msg;
    emptyEl.hidden = !show;
  }
  if (canvasEl) {
    canvasEl.style.visibility = show ? "hidden" : "visible";
  }
}

function baseOptions(yTitle = "", extra = {}) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: {
        display: true,
        position: "top",
        align: "end",
        labels: {
          color: PALETTE.secondary,
          font: { ...FONT, weight: "600" },
          boxWidth: 10,
          boxHeight: 10,
          usePointStyle: true,
          pointStyle: "circle",
          padding: 12,
        },
      },
      tooltip: {
        backgroundColor: "rgba(11, 30, 52, 0.94)",
        titleColor: "#f8fafc",
        bodyColor: "#e2e8f0",
        padding: 10,
        cornerRadius: 8,
        titleFont: { ...FONT, weight: "700" },
        bodyFont: FONT,
      },
      ...(extra.plugins || {}),
    },
    scales: {
      x: {
        ticks: { color: PALETTE.muted, font: FONT, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 },
        grid: { display: false },
        border: { color: PALETTE.grid },
      },
      y: {
        title: yTitle ? { display: true, text: yTitle, color: PALETTE.muted, font: { ...FONT, size: 10.5 } } : undefined,
        ticks: { color: PALETTE.muted, font: FONT },
        grid: { color: PALETTE.grid },
        border: { display: false },
        ...(extra.y || {}),
      },
    },
  };
}

function formatHourLabel(iso) {
  if (!iso || iso.length < 16) return iso || "";
  const day = iso.slice(5, 10);
  const hr = iso.slice(11, 16);
  return `${day} ${hr}`;
}

export function renderWeatherTrendChart(hourly, mode = "temp") {
  const canvas = document.getElementById("weatherTrendChart");
  if (!canvas || typeof Chart === "undefined") return;

  const times = hourly?.time || [];
  if (!times.length) {
    destroyChart("weatherTrend");
    setEmpty("weatherTrendEmpty", "weatherTrendChart", true);
    return;
  }
  setEmpty("weatherTrendEmpty", "weatherTrendChart", false);

  const labels = times.map(formatHourLabel);
  let datasets = [];
  let yTitle = "";
  let extraY = {};

  if (mode === "rain") {
    yTitle = "Probability (%)";
    extraY = { min: 0, max: 100 };
    datasets = [{
      label: "Precipitation %",
      data: hourly.precipitation_probability || [],
      type: "bar",
      backgroundColor: "rgba(2, 132, 199, 0.55)",
      borderRadius: 4,
    }];
  } else if (mode === "wind") {
    yTitle = "km/h";
    extraY = { beginAtZero: true };
    datasets = [{
      label: "Wind Speed (km/h)",
      data: hourly.wind_speed_10m || [],
      borderColor: PALETTE.emerald,
      backgroundColor: PALETTE.emeraldSoft,
      fill: true,
      tension: 0.35,
      pointRadius: 0,
      borderWidth: 2,
    }];
  } else {
    yTitle = "°C";
    datasets = [
      {
        label: "Temperature (°C)",
        data: hourly.temperature_2m || [],
        borderColor: PALETTE.blue,
        backgroundColor: PALETTE.blueSoft,
        fill: true,
        tension: 0.35,
        pointRadius: 0,
        borderWidth: 2.2,
      },
    ];
  }

  destroyChart("weatherTrend");
  instances.weatherTrend = new Chart(canvas, {
    type: "line",
    data: { labels, datasets },
    options: baseOptions(yTitle, { y: extraY }),
  });
}

export function renderAirTrendChart(hourlyAir, metric = "european_aqi") {
  const canvas = document.getElementById("airTrendChart");
  if (!canvas || typeof Chart === "undefined") return;

  const times = hourlyAir?.time || [];
  const raw = hourlyAir?.[metric] || [];
  if (!times.length || !raw.some((v) => v != null)) {
    destroyChart("airTrend");
    setEmpty("airTrendEmpty", "airTrendChart", true);
    return;
  }
  setEmpty("airTrendEmpty", "airTrendChart", false);

  const meta = {
    european_aqi: { label: "European AQI", unit: "AQI", threshold: 60, thLabel: "EEA Poor (60)", color: PALETTE.emerald, bg: PALETTE.emeraldSoft },
    pm2_5: { label: "PM2.5 (µg/m³)", unit: "µg/m³", threshold: 15, thLabel: "WHO 24h (15)", color: PALETTE.blue, bg: PALETTE.blueSoft },
    pm10: { label: "PM10 (µg/m³)", unit: "µg/m³", threshold: 45, thLabel: "WHO 24h (45)", color: PALETTE.amber, bg: PALETTE.amberSoft },
    ozone: { label: "Ozone O₃ (µg/m³)", unit: "µg/m³", threshold: 100, thLabel: "WHO 8h (100)", color: "#7c3aed", bg: "rgba(124,58,237,0.12)" },
  }[metric] || { label: metric, unit: "", threshold: null, color: PALETTE.emerald, bg: PALETTE.emeraldSoft };

  const datasets = [
    {
      label: meta.label,
      data: raw,
      borderColor: meta.color,
      backgroundColor: meta.bg,
      fill: true,
      tension: 0.35,
      pointRadius: 0,
      borderWidth: 2.2,
    },
  ];
  if (meta.threshold != null) {
    datasets.push({
      label: meta.thLabel,
      data: times.map(() => meta.threshold),
      borderColor: "rgba(220, 38, 38, 0.55)",
      borderDash: [5, 5],
      borderWidth: 1.5,
      pointRadius: 0,
      fill: false,
    });
  }

  destroyChart("airTrend");
  instances.airTrend = new Chart(canvas, {
    type: "line",
    data: { labels: times.map(formatHourLabel), datasets },
    options: baseOptions(meta.unit, { y: { beginAtZero: true } }),
  });
}

export function renderPollutionChart(air) {
  const canvas = document.getElementById("pollutionChart");
  if (!canvas || typeof Chart === "undefined") return;

  const hasAny = POLLUTANT_SPECS.some((p) => air?.[p.key] != null);
  if (!hasAny) {
    destroyChart("pollution");
    setEmpty("pollutionEmpty", "pollutionChart", true);
    return;
  }
  setEmpty("pollutionEmpty", "pollutionChart", false);

  const labels = POLLUTANT_SPECS.map((p) => p.label);
  const rawVals = POLLUTANT_SPECS.map((p) => (air?.[p.key] != null ? Number(air[p.key]) : null));
  const pctVals = POLLUTANT_SPECS.map((p, idx) =>
    rawVals[idx] != null ? Math.round((rawVals[idx] / p.limit) * 100) : 0
  );
  const colors = pctVals.map((pct) => {
    if (pct > 150) return "#dc2626";
    if (pct > 100) return "#ea580c";
    if (pct > 75) return "#d97706";
    return "#0f9f78";
  });

  destroyChart("pollution");
  instances.pollution = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "% of WHO 2021 Guideline",
          data: pctVals,
          backgroundColor: colors,
          borderRadius: 6,
          barThickness: 18,
        },
      ],
    },
    options: {
      ...baseOptions("% of WHO guideline", {
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "rgba(11, 30, 52, 0.94)",
            callbacks: {
              label(ctx) {
                const spec = POLLUTANT_SPECS[ctx.dataIndex];
                const raw = rawVals[ctx.dataIndex];
                if (raw == null) return "Unavailable";
                return `${raw.toFixed(1)} µg/m³ (${ctx.parsed.x}% of ${spec.limit} µg/m³ WHO limit)`;
              },
            },
          },
        },
        y: { grid: { display: false } },
      }),
      indexAxis: "y",
      scales: {
        x: {
          beginAtZero: true,
          title: { display: true, text: "% of WHO 2021 limit (100% = guideline)", color: PALETTE.muted, font: { ...FONT, size: 10.5 } },
          ticks: { color: PALETTE.muted, font: FONT, callback: (v) => `${v}%` },
          grid: { color: PALETTE.grid },
          border: { display: false },
        },
        y: {
          ticks: { color: PALETTE.ink, font: { ...FONT, weight: "700" } },
          grid: { display: false },
          border: { display: false },
        },
      },
    },
  });
}

export function renderHistoryChart(historyPayload, mode = "weather") {
  const canvas = document.getElementById("historyChart");
  const labelEl = document.getElementById("historySourceLabel");
  if (!canvas || typeof Chart === "undefined") return;

  if (mode === "air") {
    if (labelEl) labelEl.textContent = "Open-Meteo CAMS · Past 7 Days Daily Mean";
    const aq = historyPayload?.air_history;
    const times = aq?.daily?.time || [];
    if (!aq?.available || !times.length) {
      destroyChart("history");
      setEmpty("historyEmpty", "historyChart", true, aq?.error || "Recent air quality history unavailable.");
      return;
    }
    setEmpty("historyEmpty", "historyChart", false);
    destroyChart("history");
    instances.history = new Chart(canvas, {
      type: "line",
      data: {
        labels: times.map((d) => d.slice(5)),
        datasets: [
          {
            label: "Mean EU AQI",
            data: aq.daily.european_aqi || [],
            borderColor: PALETTE.emerald,
            backgroundColor: PALETTE.emeraldSoft,
            fill: true,
            tension: 0.3,
            borderWidth: 2.2,
            pointRadius: 3,
          },
          {
            label: "Mean PM2.5 (µg/m³)",
            data: aq.daily.pm2_5 || [],
            borderColor: PALETTE.blue,
            backgroundColor: "transparent",
            tension: 0.3,
            borderWidth: 2,
            borderDash: [4, 3],
            pointRadius: 2.5,
          },
        ],
      },
      options: baseOptions("Value", { y: { beginAtZero: true } }),
    });
    return;
  }

  if (labelEl) labelEl.textContent = "ERA5 Archive · Real 14-Day History";
  const wh = historyPayload?.weather_history;
  const times = wh?.daily?.time || [];
  if (!wh?.available || !times.length) {
    destroyChart("history");
    setEmpty("historyEmpty", "historyChart", true, wh?.error || "Historical weather archive unavailable for this location.");
    return;
  }
  setEmpty("historyEmpty", "historyChart", false);
  destroyChart("history");
  instances.history = new Chart(canvas, {
    type: "line",
    data: {
      labels: times.map((d) => d.slice(5)),
      datasets: [
        {
          label: "Daily Max (°C)",
          data: wh.daily.temperature_2m_max || [],
          borderColor: "#ea580c",
          backgroundColor: "rgba(234, 88, 12, 0.08)",
          fill: "+1",
          tension: 0.3,
          borderWidth: 2,
          pointRadius: 2.5,
        },
        {
          label: "Daily Min (°C)",
          data: wh.daily.temperature_2m_min || [],
          borderColor: PALETTE.blue,
          backgroundColor: "transparent",
          tension: 0.3,
          borderWidth: 2,
          pointRadius: 2.5,
        },
      ],
    },
    options: baseOptions("°C"),
  });
}

export function renderCompareChart(items, metricGroup = "air") {
  const canvas = document.getElementById("compareChart");
  if (!canvas || typeof Chart === "undefined") return;

  const valid = (items || []).filter((it) => !it.error);
  if (valid.length < 2) {
    destroyChart("compare");
    setEmpty("compareEmpty", "compareChart", true);
    return;
  }
  setEmpty("compareEmpty", "compareChart", false);

  const labels = valid.map((it) => (it.name || `${it.latitude},${it.longitude}`).split(",")[0]);
  let datasets = [];
  let yTitle = "";

  if (metricGroup === "temp") {
    yTitle = "°C / Score";
    datasets = [
      {
        label: "Temperature (°C)",
        data: valid.map((it) => it.weather?.temperature_2m ?? null),
        backgroundColor: PALETTE.blue,
        borderRadius: 6,
      },
      {
        label: "Health Index (0-100)",
        data: valid.map((it) => it.health_indicator?.score ?? null),
        backgroundColor: PALETTE.emerald,
        borderRadius: 6,
      },
    ];
  } else if (metricGroup === "atm") {
    yTitle = "% / km/h";
    datasets = [
      {
        label: "Humidity (%)",
        data: valid.map((it) => it.weather?.relative_humidity_2m ?? null),
        backgroundColor: PALETTE.blue,
        borderRadius: 6,
      },
      {
        label: "Wind Speed (km/h)",
        data: valid.map((it) => it.weather?.wind_speed_10m ?? null),
        backgroundColor: PALETTE.amber,
        borderRadius: 6,
      },
    ];
  } else {
    yTitle = "Index / µg/m³";
    datasets = [
      {
        label: "European AQI",
        data: valid.map((it) => it.air_quality?.european_aqi ?? null),
        backgroundColor: PALETTE.emerald,
        borderRadius: 6,
      },
      {
        label: "PM2.5 (µg/m³)",
        data: valid.map((it) => it.air_quality?.pm2_5 ?? null),
        backgroundColor: PALETTE.amber,
        borderRadius: 6,
      },
    ];
  }

  destroyChart("compare");
  instances.compare = new Chart(canvas, {
    type: "bar",
    data: { labels, datasets },
    options: baseOptions(yTitle, { y: { beginAtZero: true } }),
  });
}
