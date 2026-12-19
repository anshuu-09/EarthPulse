
// ==========================================
// EARTHPULSE - MAIN APPLICATION
// CesiumJS + Leaflet + Open-Meteo + Chart.js
// ==========================================

// DOM ELEMENTS
const cityInput = document.getElementById("cityInput");
const searchBtn = document.getElementById("searchBtn");

const cityName = document.getElementById("cityName");
const temperature = document.getElementById("temperature");
const weatherDescription = document.getElementById("weatherDescription");
const humidity = document.getElementById("humidity");
const windSpeed = document.getElementById("windSpeed");

const aqiValue = document.getElementById("aqiValue");
const aqiDescription = document.getElementById("aqiDescription");

const forecastGrid = document.getElementById("forecastGrid");
const forecastLocation = document.getElementById("forecastLocation");

const mapCityName = document.getElementById("mapCityName");
const mapLatitude = document.getElementById("mapLatitude");
const mapLongitude = document.getElementById("mapLongitude");
const mapLocation = document.getElementById("mapLocation");

// APPLICATION STATE
let pollutionChartInstance = null;
let streetMap = null;
let locationMarker = null;
let globeViewer = null;
let selectedGlobeMarker = null;

// REQUEST CONTROL
let environmentRequestController = null;
let environmentRequestId = 0;
let activeEnvironmentKey = null;
let lastLoadedEnvironmentKey = null;
let citySearchInProgress = false;

// ==========================================
// WEATHER CODE DESCRIPTIONS
// ==========================================

const weatherDescriptions = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Depositing rime fog",
    51: "Light drizzle",
    53: "Moderate drizzle",
    55: "Dense drizzle",
    61: "Slight rain",
    63: "Moderate rain",
    65: "Heavy rain",
    71: "Slight snowfall",
    73: "Moderate snowfall",
    75: "Heavy snowfall",
    80: "Rain showers",
    81: "Moderate rain showers",
    82: "Violent rain showers",
    95: "Thunderstorm",
    96: "Thunderstorm with hail",
    99: "Severe thunderstorm"
};

// ==========================================
// INITIALIZE CESIUM SATELLITE GLOBE
// ==========================================

function initializeGlobe() {
    const globeElement = document.getElementById("globeViz");

    if (!globeElement) {
        console.error("Cesium container #globeViz not found.");
        return;
    }

    if (typeof Cesium === "undefined") {
        console.error("CesiumJS library has not loaded.");
        return;
    }

    try {
        globeViewer = new Cesium.Viewer(globeElement, {
            animation: false,
            timeline: false,
            baseLayerPicker: false,
            geocoder: false,
            homeButton: false,
            sceneModePicker: false,
            navigationHelpButton: false,
            infoBox: false,
            selectionIndicator: false,
            fullscreenButton: false,
            baseLayer: false,
            scene3DOnly: true,
            requestRenderMode: false
        });

        globeViewer.scene.globe.baseColor =
            Cesium.Color.fromCssColorString("#101c2b");

        globeViewer.scene.globe.enableLighting = true;
        globeViewer.scene.skyAtmosphere.show = true;

        const satelliteProvider =
            new Cesium.UrlTemplateImageryProvider({
                url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
                credit: "Tiles © Esri",
                maximumLevel: 19
            });

        globeViewer.imageryLayers.addImageryProvider(
            satelliteProvider
        );

        globeViewer.camera.setView({
            destination: Cesium.Cartesian3.fromDegrees(
                0, 20, 20000000
            )
        });

        const clickHandler =
            new Cesium.ScreenSpaceEventHandler(
                globeViewer.scene.canvas
            );

        clickHandler.setInputAction(function (movement) {
            const cartesian =
                globeViewer.camera.pickEllipsoid(
                    movement.position,
                    globeViewer.scene.globe.ellipsoid
                );

            if (!cartesian) return;

            const cartographic =
                Cesium.Cartographic.fromCartesian(cartesian);

            const lat = Cesium.Math.toDegrees(
                cartographic.latitude
            );

            const lon = Cesium.Math.toDegrees(
                cartographic.longitude
            );

            loadEnvironment(lat, lon);

        }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

        window.addEventListener("resize", function () {
            if (globeViewer) globeViewer.resize();
        });

        console.log("Cesium satellite globe initialized.");

    } catch (error) {
        console.error("Cesium initialization error:", error);
    }
}

// ==========================================
// FOCUS ON SELECTED CITY
// ==========================================

function focusGlobeLocation(lat, lon, locationName) {
    if (!globeViewer) {
        console.error("Cesium globe is not initialized.");
        return;
    }

    try {
        if (selectedGlobeMarker) {
            globeViewer.entities.remove(selectedGlobeMarker);
        }

        selectedGlobeMarker = globeViewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(lon, lat),

            point: {
                pixelSize: 12,
                color: Cesium.Color.fromCssColorString("#55e6b5"),
                outlineColor: Cesium.Color.WHITE,
                outlineWidth: 2
            },

            label: {
                text: locationName || "Selected location",
                font: "14px sans-serif",
                fillColor: Cesium.Color.WHITE,
                outlineColor: Cesium.Color.BLACK,
                outlineWidth: 3,
                style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                pixelOffset: new Cesium.Cartesian2(0, -24),
                disableDepthTestDistance: Number.POSITIVE_INFINITY
            }
        });

        globeViewer.camera.flyTo({
            destination: Cesium.Cartesian3.fromDegrees(
                lon, lat, 5000
            ),
            duration: 3
        });

    } catch (error) {
        console.error("Globe location error:", error);
    }
}

// ==========================================
// INITIALIZE LEAFLET STREET MAP
// ==========================================

function initializeStreetMap() {
    const mapElement = document.getElementById("streetMap");

    if (!mapElement) {
        console.warn("Street map element not found.");
        return;
    }

    if (typeof L === "undefined") {
        console.warn("Leaflet library has not loaded.");
        return;
    }

    try {
        streetMap = L.map("streetMap").setView([20, 0], 2);

        L.tileLayer(
            "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
            {
                maxZoom: 19,
                attribution:
                    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            }
        ).addTo(streetMap);

        locationMarker = L.marker([20, 0]).addTo(streetMap);

        locationMarker.bindPopup("EarthPulse selected location");

        streetMap.on("click", function (event) {
            loadEnvironment(
                event.latlng.lat,
                event.latlng.lng
            );
        });

        setTimeout(function () {
            streetMap.invalidateSize();
        }, 300);

        console.log("Leaflet street map initialized.");

    } catch (error) {
        console.error("Street map initialization error:", error);
    }
}

// ==========================================
// UPDATE STREET MAP LOCATION
// ==========================================

function updateStreetMap(lat, lon, locationName) {
    if (!streetMap || !locationMarker) return;

    const coordinates = [lat, lon];

    streetMap.setView(coordinates, 11);
    locationMarker.setLatLng(coordinates);

    locationMarker
        .bindPopup(locationName)
        .openPopup();

    if (mapLatitude) {
        mapLatitude.textContent = Number(lat).toFixed(4) + "°";
    }

    if (mapLongitude) {
        mapLongitude.textContent = Number(lon).toFixed(4) + "°";
    }

    if (mapCityName) {
        mapCityName.textContent = locationName;
    }

    if (mapLocation) {
        mapLocation.textContent = "LOCATION SELECTED";
    }

    setTimeout(function () {
        streetMap.invalidateSize();
    }, 100);
}

// ==========================================
// REVERSE GEOCODING
// ==========================================

async function getLocationName(lat, lon) {
    try {
        const response = await fetch(
            `https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}`
        );

        if (!response.ok) {
            throw new Error("Location lookup failed.");
        }

        const data = await response.json();
        const properties = data.features?.[0]?.properties;

        if (!properties) {
            return "Selected location";
        }

        const place =
            properties.city ||
            properties.town ||
            properties.village ||
            properties.name ||
            "Unknown location";

        const state = properties.state || "";
        const country = properties.country || "";

        return [place, state, country]
            .filter(Boolean)
            .filter(
                (value, index, array) =>
                    array.indexOf(value) === index
            )
            .join(", ");

    } catch (error) {
        console.error("Reverse geocoding error:", error);
        return "Selected location";
    }
}

// ==========================================
// LOAD ENVIRONMENT DATA
// ==========================================

async function loadEnvironment(lat, lon, locationName = null) {

    const requestKey =
        `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;

    // Ignore duplicate requests for the same location.
    if (
        activeEnvironmentKey === requestKey ||
        lastLoadedEnvironmentKey === requestKey
    ) {
        console.log("Duplicate environment request ignored:", requestKey);
        return;
    }

    // Cancel any previous environment request.
    if (environmentRequestController) {
        environmentRequestController.abort();
    }

    environmentRequestController = new AbortController();

    const controller = environmentRequestController;
    const currentRequestId = ++environmentRequestId;

    activeEnvironmentKey = requestKey;

    try {
        if (weatherDescription) {
            weatherDescription.textContent =
                "Loading environmental data...";
        }

        const response = await fetch(
            `/api/environment?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
            { signal: controller.signal }
        );

        const data = await response.json().catch(() => ({}));

        if (!response.ok || !data.success) {
            throw new Error(
                data.error || `Environmental API error: ${response.status}`
            );
        }

        // Ignore results from older requests.
        if (currentRequestId !== environmentRequestId) return;

        const weather = data.weather || {};
        const air = data.air_quality || {};

        let selectedName = locationName;

        if (!selectedName) {
            selectedName = await getLocationName(lat, lon);
        }

        // Check again after reverse geocoding.
        if (currentRequestId !== environmentRequestId) return;

        if (cityName) {
            cityName.textContent = selectedName;
        }

        if (temperature) {
            temperature.textContent =
                weather.temperature_2m != null
                    ? `${weather.temperature_2m}°C`
                    : "--°C";
        }

        if (humidity) {
            humidity.textContent =
                weather.relative_humidity_2m != null
                    ? `${weather.relative_humidity_2m}%`
                    : "--%";
        }

        if (windSpeed) {
            windSpeed.textContent =
                weather.wind_speed_10m != null
                    ? `${weather.wind_speed_10m} km/h`
                    : "-- km/h";
        }

        if (weatherDescription) {
            weatherDescription.textContent =
                weatherDescriptions[weather.weather_code] ||
                "Weather information unavailable";
        }

        if (aqiValue) {
            aqiValue.textContent =
                air.european_aqi != null
                    ? Math.round(air.european_aqi)
                    : "--";
        }

        if (aqiDescription) {
            aqiDescription.textContent =
                getAQIDescription(air.european_aqi);
        }

        updateStreetMap(lat, lon, selectedName);
        updatePollutionAnalytics(air);

        // Use forecast data already returned by Flask.
        // No additional Open-Meteo request is made here.
        if (data.forecast) {
            displayForecast(data.forecast);
        } else if (forecastGrid) {
            forecastGrid.innerHTML =
                '<div class="forecast-empty">Forecast data unavailable.</div>';
        }

        if (forecastLocation) {
            forecastLocation.textContent =
                selectedName.toUpperCase();
        }

        focusGlobeLocation(lat, lon, selectedName);

        lastLoadedEnvironmentKey = requestKey;

        console.log("Environment updated:", selectedName);

    } catch (error) {

        if (error.name === "AbortError") {
            console.log("Previous environment request cancelled.");
            return;
        }

        console.error("Environment loading error:", error);

        if (currentRequestId === environmentRequestId) {

            if (weatherDescription) {
                weatherDescription.textContent = error.message;
            }

            if (forecastGrid) {
                forecastGrid.innerHTML =
                    '<div class="forecast-empty">Unable to load forecast. Please try again later.</div>';
            }
        }

    } finally {

        if (currentRequestId === environmentRequestId) {
            activeEnvironmentKey = null;
            environmentRequestController = null;
        }
    }
}

// ==========================================
// AIR QUALITY DESCRIPTION
// EUROPEAN AQI
// ==========================================

function getAQIDescription(aqi) {
    if (aqi == null) {
        return "Air quality data unavailable";
    }

    if (aqi <= 20) return "Good air quality";
    if (aqi <= 40) return "Fair air quality";
    if (aqi <= 60) return "Moderate air quality";
    if (aqi <= 80) return "Poor air quality";
    if (aqi <= 100) return "Very poor air quality";

    return "Extremely poor air quality";
}

// ==========================================
// POLLUTION ANALYTICS
// ==========================================

function updatePollutionAnalytics(air) {

    const pollutants = [
        {
            key: "pm2_5",
            valueId: "pm25Value",
            barId: "pm25Bar",
            label: "PM2.5",
            max: 100
        },
        {
            key: "pm10",
            valueId: "pm10Value",
            barId: "pm10Bar",
            label: "PM10",
            max: 150
        },
        {
            key: "nitrogen_dioxide",
            valueId: "no2Value",
            barId: "no2Bar",
            label: "NO₂",
            max: 100
        },
        {
            key: "sulphur_dioxide",
            valueId: "so2Value",
            barId: "so2Bar",
            label: "SO₂",
            max: 100
        },
        {
            key: "carbon_monoxide",
            valueId: "coValue",
            barId: "coBar",
            label: "CO",
            max: 10000
        },
        {
            key: "ozone",
            valueId: "o3Value",
            barId: "o3Bar",
            label: "O₃",
            max: 200
        }
    ];

    const values = [];

    pollutants.forEach(function (pollutant) {

        const value = air[pollutant.key];

        const valueElement =
            document.getElementById(pollutant.valueId);

        const barElement =
            document.getElementById(pollutant.barId);

        const numericValue =
            value != null && Number.isFinite(Number(value))
                ? Number(value)
                : null;

        if (valueElement) {
            valueElement.textContent =
                numericValue !== null
                    ? numericValue.toFixed(1)
                    : "--";
        }

        if (barElement) {
            const percentage =
                numericValue !== null
                    ? Math.min(
                        (numericValue / pollutant.max) * 100,
                        100
                    )
                    : 0;

            barElement.style.width = `${percentage}%`;
        }

        values.push(numericValue);
    });

    const aqi = air.european_aqi;
    const statusText =
        document.getElementById("aqiStatusText");

    if (statusText) {

        if (aqi == null) {
            statusText.textContent = "AWAITING DATA";
        } else if (aqi <= 20) {
            statusText.textContent = "GOOD AIR QUALITY";
        } else if (aqi <= 40) {
            statusText.textContent = "FAIR AIR QUALITY";
        } else if (aqi <= 60) {
            statusText.textContent = "MODERATE AIR QUALITY";
        } else if (aqi <= 80) {
            statusText.textContent = "POOR AIR QUALITY";
        } else if (aqi <= 100) {
            statusText.textContent = "VERY POOR AIR QUALITY";
        } else {
            statusText.textContent = "EXTREMELY POOR AIR QUALITY";
        }
    }

    const chartCanvas =
        document.getElementById("pollutionChart");

    if (!chartCanvas || typeof Chart === "undefined") {
        return;
    }

    if (pollutionChartInstance) {
        pollutionChartInstance.destroy();
    }

    pollutionChartInstance = new Chart(chartCanvas, {
        type: "bar",

        data: {
            labels: pollutants.map(item => item.label),

            datasets: [{
                label: "Concentration (µg/m³)",
                data: values.map(value => value ?? 0),

                backgroundColor: [
                    "#55e6b5",
                    "#35b9d8",
                    "#4d9de0",
                    "#7c83fd",
                    "#b28dff",
                    "#4dd0e1"
                ],

                borderRadius: 8,
                borderSkipped: false
            }]
        },

        options: {
            responsive: true,
            maintainAspectRatio: false,

            plugins: {
                legend: {
                    labels: {
                        color: "#a9bbc5"
                    }
                }
            },

            scales: {
                x: {
                    ticks: {
                        color: "#a9bbc5"
                    },
                    grid: {
                        display: false
                    }
                },

                y: {
                    beginAtZero: true,

                    ticks: {
                        color: "#a9bbc5"
                    },

                    grid: {
                        color: "rgba(255,255,255,0.07)"
                    }
                }
            }
        }
    });
}

// ==========================================
// DISPLAY FORECAST CARDS
// ==========================================

function displayForecast(daily) {

    if (!forecastGrid || !daily || !daily.time) {
        return;
    }

    forecastGrid.innerHTML = "";

    for (let i = 0; i < daily.time.length; i++) {

        const date = new Date(
            daily.time[i] + "T12:00:00"
        );

        const dayName =
            i === 0
                ? "Today"
                : date.toLocaleDateString("en-US", {
                    weekday: "short"
                });

        const description =
            weatherDescriptions[daily.weather_code[i]] ||
            "Unknown";

        const maxTemp = daily.temperature_2m_max[i];
        const minTemp = daily.temperature_2m_min[i];

        const rain = daily.precipitation_probability_max
            ? daily.precipitation_probability_max[i]
            : null;

        const card = document.createElement("div");
        card.className = "forecast-card";

        card.innerHTML = `
            <div class="forecast-day">${dayName}</div>
            <div class="forecast-icon">☁</div>
            <div class="forecast-condition">${description}</div>
            <div class="forecast-temperature">
                ${Math.round(maxTemp)}° / ${Math.round(minTemp)}°
            </div>
            <div class="forecast-rain">
                Rain: ${rain ?? "--"}%
            </div>
        `;

        forecastGrid.appendChild(card);
    }
}

// ==========================================
// CITY SEARCH
// OPEN-METEO GEOCODING API
// ==========================================

async function searchCity() {

    // Prevent multiple simultaneous city searches.
    if (citySearchInProgress) {
        return;
    }

    const city = cityInput?.value.trim();

    if (!city) {
        alert("Please enter a city name.");
        return;
    }

    citySearchInProgress = true;

    try {

        if (searchBtn) {
            searchBtn.disabled = true;
            searchBtn.textContent = "SEARCHING...";
        }

        const response = await fetch(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`
        );

        if (!response.ok) {
            throw new Error("City search failed.");
        }

        const data = await response.json();

        if (!data.results || data.results.length === 0) {
            alert("City not found. Try another city.");
            return;
        }

        const result = data.results[0];

        const locationName = [
            result.name,
            result.admin1,
            result.country
        ]
            .filter(Boolean)
            .filter(
                (value, index, array) =>
                    array.indexOf(value) === index
            )
            .join(", ");

        await loadEnvironment(
            result.latitude,
            result.longitude,
            locationName
        );

    } catch (error) {

        console.error("City search error:", error);

        alert(
            "Unable to search for this city. Please try again."
        );

    } finally {

        citySearchInProgress = false;

        if (searchBtn) {
            searchBtn.disabled = false;
            searchBtn.textContent = "EXPLORE ↗";
        }
    }
}

// ==========================================
// SEARCH EVENTS
// ==========================================

if (searchBtn) {
    searchBtn.addEventListener("click", searchCity);
}

if (cityInput) {
    cityInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
            searchCity();
        }
    });
}

// ==========================================
// START APPLICATION
// ==========================================

document.addEventListener("DOMContentLoaded", function () {

    initializeStreetMap();
    initializeGlobe();

    console.log("EarthPulse application started.");

});
