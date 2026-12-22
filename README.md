# EarthPulse


# 🌍 EarthPulse — Live Environment Monitor

## 🌐 Live Demo

Experience **EarthPulse – Live Environment Monitor** directly in your browser!

🚀 **[Open EarthPulse Web App](https://earthpulse-lnqu.onrender.com/)**

Explore the interactive 3D satellite globe, search for cities, monitor real-time weather and air quality, view pollution analytics, and check the 7-day weather forecast — all in one place.

*No installation required. Simply open the live application and explore!*

EarthPulse is an interactive environmental monitoring dashboard that helps users explore locations around the world and view local weather, air-quality information, and pollution data.

Search for a city or select a point on the 3D globe to explore its environmental conditions.

## ✨ Features

- 🌎 **Interactive 3D Globe:** Explore the planet using CesiumJS with satellite imagery.
- 🔍 **City Search:** Search for cities and automatically fly the globe to the selected location.
- 🌤️ **Weather Information:** View temperature, humidity, wind speed, and weather conditions.
- 🌫️ **Air Quality Monitoring:** View the European Air Quality Index (AQI) and its status.
- 📊 **Pollution Analytics:** Explore PM2.5, PM10, nitrogen dioxide, sulphur dioxide, carbon monoxide, and ozone readings.
- 📈 **Pollution Chart:** Compare pollutant readings through interactive charts.
- 📅 **7-Day Forecast:** View daily weather forecasts for selected locations.
- 🗺️ **Interactive Street Map:** Explore locations using Leaflet and OpenStreetMap.
- 📍 **Location Details:** View selected places with latitude and longitude.

## 🧰 Tech Stack

| Technology | Purpose |
|---|---|
| Python | Backend programming |
| Flask | Web framework |
| HTML5 | Page structure |
| CSS3 | Styling and responsive layout |
| JavaScript | Frontend functionality |
| CesiumJS | 3D globe and satellite imagery |
| Leaflet | Interactive street maps |
| OpenStreetMap | Map data |
| Chart.js | Data visualization |
| Open-Meteo | Weather, forecast and air-quality data |
| Photon | Reverse geocoding |

## 📁 Project Structure

```text
EarthPulse/
│
├── app.py
├── requirements.txt
├── README.md
├── .gitignore
│
├── templates/
│   └── index.html
│
└── static/
    ├── style.css
    └── app.js
```

## 🚀 Installation and Setup

### 1. Clone the Repository

```bash
git clone https://github.com/YOUR-USERNAME/earthpulse-live-environment-monitor.git
```

### 2. Navigate to the Project Folder

```bash
cd earthpulse-live-environment-monitor
```

### 3. Create a Virtual Environment

```bash
python -m venv venv
```

### 4. Activate the Virtual Environment

For Windows PowerShell:

```powershell
.\venv\Scripts\Activate.ps1
```

### 5. Install Dependencies

```bash
pip install -r requirements.txt
```

### 6. Run the Application

```bash
python app.py
```

### 7. Open in Browser

Visit:

```text
http://127.0.0.1:5000/
```

## 🖥️ How to Use

1. Launch the EarthPulse application.
2. Enter a city name in the search box.
3. Click the Explore button.
4. Watch the 3D globe zoom towards the selected location.
5. Explore weather conditions and air-quality information.
6. View pollution analytics and the 7-day forecast.
7. Use the interactive street map to explore locations.
8. Click another point on the globe or map to view its environmental data.

## 📊 Environmental Data

EarthPulse uses external data services to retrieve environmental information.

The displayed values may vary depending on location, data availability, and provider updates.

The European AQI is an air-quality index and is not identical to every country's national AQI system.

## 🖼️ Screenshots

Add screenshots of your application inside a folder named `screenshots`.

Example:

```markdown
![EarthPulse Dashboard](screenshots/dashboard.png)

![Satellite Globe](screenshots/satellite-globe.png)

![Pollution Analytics](screenshots/pollution-analytics.png)
```

## 🌐 Data Sources and Attribution

- [Open-Meteo](https://open-meteo.com/) – Weather, forecast and air-quality data.
- [Esri World Imagery](https://www.arcgis.com/) – Satellite imagery.
- [OpenStreetMap](https://www.openstreetmap.org/) – Street-map data.
- [Photon](https://photon.komoot.io/) – Reverse geocoding.
- [CesiumJS](https://cesium.com/platform/cesiumjs/) – 3D globe engine.
- [Leaflet](https://leafletjs.com/) – Interactive maps.
- [Chart.js](https://www.chartjs.org/) – Data visualization.

Please review third-party provider terms, attribution requirements and usage limits before deploying the project publicly.

**Note:** Satellite imagery is not necessarily live. Its resolution and capture date depend on the imagery provider and location.

## 🔮 Future Improvements

- Add historical environmental data.
- Introduce more environmental indicators.
- Add saved locations and location comparisons.
- Improve map interactions and visualization.
- Add more detailed environmental insights.
- Deploy the application online.

## 👨‍💻 About

EarthPulse is a learning and portfolio project developed to explore Python, web development, API integration, interactive mapping, and environmental data visualization.

---

⭐ If you find this project interesting, consider giving the repository a star!
