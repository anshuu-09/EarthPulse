
from flask import Flask, render_template, request, jsonify
import requests
import time
import threading

app = Flask(__name__)

CACHE_DURATION = 600
RATE_LIMIT_COOLDOWN = 300

weather_cache = {}
air_cache = {}
api_cooldowns = {}

cache_lock = threading.Lock()
session = requests.Session()


def get_cached_data(cache, key):
    with cache_lock:
        item = cache.get(key)

        if item and time.time() - item["time"] < CACHE_DURATION:
            print("Cache hit:", key)
            return item["data"]

    return None


def save_cached_data(cache, key, data):
    with cache_lock:
        cache[key] = {
            "data": data,
            "time": time.time()
        }


def check_cooldown(api_name):
    with cache_lock:
        until = api_cooldowns.get(api_name, 0)

        if time.time() < until:
            return True

        return False


def activate_cooldown(api_name):
    with cache_lock:
        api_cooldowns[api_name] = (
            time.time() + RATE_LIMIT_COOLDOWN
        )


def fetch_api(api_name, url, params, cache, key):
    cached = get_cached_data(cache, key)

    if cached is not None:
        return cached

    if check_cooldown(api_name):
        raise requests.HTTPError(
            f"{api_name} API is temporarily rate-limited."
        )

    response = session.get(
        url,
        params=params,
        timeout=20
    )

    if response.status_code == 429:
        activate_cooldown(api_name)
        response.raise_for_status()

    response.raise_for_status()

    data = response.json()
    save_cached_data(cache, key, data)

    return data


def get_weather(lat, lon):
    key = (round(lat, 2), round(lon, 2))

    url = "https://api.open-meteo.com/v1/forecast"

    params = {
        "latitude": lat,
        "longitude": lon,
        "current": (
            "temperature_2m,"
            "relative_humidity_2m,"
            "wind_speed_10m,"
            "weather_code"
        ),
        "daily": (
            "temperature_2m_max,"
            "temperature_2m_min,"
            "weather_code"
        ),
        "forecast_days": 7,
        "timezone": "auto"
    }

    return fetch_api(
        "weather",
        url,
        params,
        weather_cache,
        key
    )


def get_air_quality(lat, lon):
    key = (round(lat, 2), round(lon, 2))

    url = "https://air-quality-api.open-meteo.com/v1/air-quality"

    params = {
        "latitude": lat,
        "longitude": lon,
        "current": (
            "european_aqi,pm2_5,pm10,"
            "nitrogen_dioxide,ozone,"
            "sulphur_dioxide,carbon_monoxide"
        ),
        "timezone": "auto"
    }

    return fetch_api(
        "air_quality",
        url,
        params,
        air_cache,
        key
    )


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
        status = (
            error.response.status_code
            if error.response is not None
            else 429 if "rate-limited" in str(error)
            else 502
        )

        print("API HTTP Error:", error)

        return jsonify({
            "success": False,
            "error": (
                "Environmental data is temporarily rate-limited. "
                "Please try again after a few minutes."
                if status == 429
                else "The environmental data service returned an error."
            )
        }), status

    except requests.RequestException as error:
        print("API Connection Error:", error)

        return jsonify({
            "success": False,
            "error": "Unable to connect to the environmental data service."
        }), 502


if __name__ == "__main__":
    app.run(debug=False)
