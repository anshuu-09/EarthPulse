# EarthPulse — Environmental Intelligence Platform

EarthPulse is a dark-themed environmental intelligence web application built with **Python Flask**, **CesiumJS**, **Leaflet**, and **Chart.js**. Explore live weather, European & US air quality, pollutant guidelines, forecasts, historical trends, threshold alerts, multi-city comparisons, and exportable environmental reports across an interactive 3D Earth.

---

## Features

- **Interactive 3D Earth & 2D Dark Map**
  - CesiumJS 3D satellite globe with live color-coded AQI pins, smooth fly-to navigation, optional solar day/night terminator, and click-anywhere inspection.
  - Seamless switcher to a 2D Leaflet map with **Esri World Imagery** (Satellite) and **Esri World Dark Gray Canvas** (Dark Map) — zero API keys required.
  - Live **RainViewer** precipitation radar overlay with UTC timestamp pill.
- **Smart Location Search**
  - Debounced autocomplete powered by the backend-proxied Open-Meteo Geocoding API, keyboard navigation, quick-jump city chips, geolocation ("My Location"), and saved favorites (`localStorage`).
- **Compact Environmental Overview**
  - Floating dark-glass location panel on the globe plus a streamlined 5-cell overview strip displaying live temperature, condition, EU/US AQI toggle, humidity, wind, and composite **Health Index** (with methodology breakdown modal).
- **Forecast & Analytics**
  - 7-day daily weather forecast with highs/lows, precipitation probability, and peak UV.
  - **Hourly Weather Trend** (next 48h: Temperature / Rain % / Wind).
  - **Air Quality Trend** (past 24h + next 48h: EU AQI / PM2.5 / PM10 / O₃ with WHO/EEA threshold lines).
  - **Pollutant Comparison** vs. WHO 2021 short-term guideline limits (`PM2.5`, `PM10`, `NO₂`, `SO₂`, `CO`, `O₃`).
  - **Historical Comparison** backed strictly by real data: Open-Meteo **ERA5 Archive** (14-day daily min/max temperature) and past 7-day daily mean AQI/PM2.5.
  - Detailed atmospheric strip (pressure, cloud cover, UV index, wind gusts).
- **Environmental Insights & Threshold Alerts**
  - Plain-language interpretations grounded in live measurements and 7-day forecast trends relative to EEA and WHO 2021 benchmarks.
  - Alerts clearly labeled as **Live** or **Forecast**, showing the measured value, threshold, and timestamp.
- **Side-by-Side City Comparison**
  - Compare 2–4 cities simultaneously via cache-first batched backend requests, rendered in both a best-value highlighted table and a grouped Chart.js bar chart.
- **Global Location Explorer**
  - Live feed of 12 curated reference cities with AQI filtering and multi-criteria sorting.
- **Exportable Environmental Report**
  - Clean modal summary with downloadable **CSV**, **JSON**, **Markdown**, and print-ready **PDF** export.

---

## Project Structure

```text
EarthPulse/
├── app.py                   # Flask server, API routes, validation, batching & reports
├── services/
│   ├── __init__.py
│   ├── cache.py             # Bounded LRU+TTL cache, single-flight coalescing & cooldowns
│   └── intelligence.py      # Health index, EEA/WHO classification, insights & alerts
├── templates/
│   └── index.html           # Dark, globe-first semantic HTML layout
├── static/
│   ├── style.css            # Midnight-navy dark design system & responsive rules
│   └── js/
│       ├── api.js           # Resilient fetch client with timeouts & retries
│       ├── constants.js     # Weather codes, dark-calibrated SVG icons & AQI scales
│       ├── charts.js        # Chart.js 4.4.8 dark-theme charts
│       ├── globe.js         # CesiumJS 3D globe + Leaflet 2D map controller
│       └── main.js          # Application state & UI orchestration
├── requirements.txt
└── README.md
```

---

## Setup & Run Locally

### 1. Create and activate a virtual environment (recommended)

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

### 2. Install dependencies

```powershell
pip install -r requirements.txt
```

### 3. Start the Flask server

```powershell
python app.py
```

### 4. Open in your browser

Visit **[http://127.0.0.1:5000/](http://127.0.0.1:5000/)**

---

## Backend API Routes

All upstream API calls run through Flask with bounded LRU+TTL caching, single-flight request deduplication, transient socket retry handling (`Connection: close`), stale-cache fallback, and rate-limit cooldowns. No API keys are exposed in frontend JavaScript.

| Route | Purpose |
|---|---|
| `GET /` | Serves the EarthPulse web application |
| `GET /api/health` | Service status, uptime, cache stats, and active cooldowns |
| `GET /api/environment?lat=&lon=` | Live weather, 7-day forecast, 48h hourly data, air quality, health score, insights & alerts |
| `GET /api/search?q=&count=` | Cached Open-Meteo geocoding search |
| `GET /api/reverse?lat=&lon=` | Cached Photon reverse geocoding with coordinates fallback |
| `GET /api/history?lat=&lon=&days=` | Real ERA5 historical daily weather (7–30 days) + past 7-day daily mean air quality |
| `GET /api/featured` | Batched live weather & AQI for 12 global reference cities |
| `GET /api/compare?locations=lat,lon\|lat,lon` | Cache-first batched comparison for 2–4 locations |
| `GET /api/radar` | RainViewer live precipitation radar frame metadata |
| `GET /api/report?lat=&lon=&name=&format=` | Export environmental report as `json`, `csv`, or `markdown` |

---

## Data Providers & Attribution

- [Open-Meteo](https://open-meteo.com/) — Weather forecast, ERA5 historical archive, geocoding, and CAMS air quality data.
- [Photon (Komoot)](https://photon.komoot.io/) — Reverse geocoding.
- [RainViewer](https://www.rainviewer.com/) — Live precipitation radar tiles.
- [Esri](https://www.arcgis.com/) — World Imagery satellite & World Dark Gray Canvas basemaps.
- [CesiumJS](https://cesium.com/platform/cesiumjs/) — 3D globe rendering engine.
- [Leaflet](https://leafletjs.com/) — Interactive 2D mapping.
- [Chart.js](https://www.chartjs.org/) — Data visualization.

*Note: All environmental figures are retrieved live from upstream APIs with zero fabricated data. Satellite imagery capture dates vary by provider and region.*
