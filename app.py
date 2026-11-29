
from flask import Flask, render_template, request, jsonify
import requests
import time
import threading

app = Flask(__name__)

# Cache successful API responses for 10 minutes
CACHE_DURATION = 600
weather_cache = {}
air_cache = {}
cache_lock = threading.Lock()

session = requests.Session()


def get_cached_data(cache, key):
    """Return cached data if it has not expired."""
    with cache_lock:
        item = cache.get(key)

        if item and time.time() - item["time"] < CACHE_DURATION:
            return item["data"]

    return None


def save_cached_data(cache, key, data):
    """Save successful API data."""
    with cache_lock:
        cache[key] = {
            "data": data,
            "time": time.time()
        }


def get_weather(lat, lon):
    key = (round(lat, 3), round(lon, 3))

    cached = get_cached_data(weather_cache, key)

    if cached is not None:
        print("Weather cache hit:", key)
        return cached

    url = "https://api.open-meteo.com/v1/forecast"

    params = {
        "latitude": lat,
        "longitude": lon,
        "current": "temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code",
        "daily": "temperature_2m_max,temperature_2m_min,weather_code",
        "forecast_days": 7,
        "timezone": "auto"
    }

    response = session.get(url, params=params, timeout=20)
    response.raise_for_status()

    data = response.json()
    save_cached_data(weather_cache, key, data)

    return data


def get_air_quality(lat, lon):
    key = (round(lat, 3), round(lon, 3))

    cached = get_cached_data(air_cache, key)

    if cached is not None:
        print("Air quality cache hit:", key)
        return cached

    url = "https://air-quality-api.open-meteo.com/v1/air-quality"

    params = {
        "latitude": lat,
        "longitude": lon,
        "current": "european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,sulphur_dioxide,carbon_monoxide",
        "timezone": "auto"
    }

    response = session.get(url, params=params, timeout=20)
    response.raise_for_status()

    data = response.json()
    save_cached_data(air_cache, key, data)

    return data


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/api/environment")
def environment():

    try:
        lat = float(request.args.get("lat"))
        lon = float(request.args.get("lon"))

        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            return jsonify({
                "success": False,
                "error": "Coordinates are out of range."
            }), 400

        weather_data = get_weather(lat, lon)
        air_data = get_air_quality(lat, lon)

        return jsonify({
            "success": True,
            "latitude": lat,
            "longitude": lon,
            "weather": weather_data.get("current", {}),
            "forecast": weather_data.get("daily", {}),
            "air_quality": air_data.get("current", {})
        })

    except (TypeError, ValueError):
        return jsonify({
            "success": False,
            "error": "Invalid coordinates."
        }), 400

    except requests.HTTPError as error:
        status_code = error.response.status_code if error.response is not None else 502

        print("Open-Meteo HTTP Error:", error)

        if status_code == 429:
            return jsonify({
                "success": False,
                "error": "The environmental data service is temporarily rate-limited. Please try again later."
            }), 429

        return jsonify({
            "success": False,
            "error": "The environmental data service returned an error."
        }), 502

    except requests.RequestException as error:
        print("API Connection Error:", error)

        return jsonify({
            "success": False,
            "error": "Unable to connect to the environmental data service."
        }), 502


if __name__ == "__main__":
    app.run(debug=False)
