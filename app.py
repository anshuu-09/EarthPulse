
from flask import Flask, render_template, request, jsonify
import requests
import time
import threading

app = Flask(__name__)

# ==========================================
# CONFIGURATION
# ==========================================

CACHE_DURATION = 600
DEFAULT_COOLDOWN = 600
MAX_COOLDOWN = 1800

weather_cache = {}
air_cache = {}
api_cooldowns = {}

cache_lock = threading.Lock()
session = requests.Session()


# ==========================================
# CUSTOM API ERROR
# ==========================================

class APIError(Exception):
    def __init__(self, message, status=502):
        self.message = message
        self.status = status
        super().__init__(message)


# ==========================================
# CACHE FUNCTIONS
# ==========================================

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


# ==========================================
# RATE LIMIT MANAGEMENT
# ==========================================

def is_api_in_cooldown(api_name):
    with cache_lock:
        cooldown_until = api_cooldowns.get(api_name, 0)
        return time.time() < cooldown_until


def set_api_cooldown(api_name, seconds):
    seconds = max(60, min(seconds, MAX_COOLDOWN))

    with cache_lock:
        api_cooldowns[api_name] = time.time() + seconds

    print(f"{api_name} API cooldown: {seconds} seconds")


# ==========================================
# API REQUEST HANDLER
# ==========================================

def fetch_api(api_name, url, params, cache, key):

    cached = get_cached_data(cache, key)

    if cached is not None:
        return cached

    if is_api_in_cooldown(api_name):
        raise APIError(
            f"{api_name} data is temporarily rate-limited. "
            "Please try again later.",
            429
        )

    try:
        response = session.get(
            url,
            params=params,
            timeout=20
        )

        if response.status_code == 429:
            retry_after = response.headers.get("Retry-After")

            try:
                cooldown = int(retry_after)
            except (TypeError, ValueError):
                cooldown = DEFAULT_COOLDOWN

            set_api_cooldown(api_name, cooldown)

            raise APIError(
                f"{api_name} service is rate-limited. "
                "Please try again later.",
                429
            )

        response.raise_for_status()

        data = response.json()

        save_cached_data(cache, key, data)

        return data

    except APIError:
        raise

    except requests.Timeout:
        raise APIError(
            f"{api_name} service timed out.",
            504
        )

    except requests.RequestException as error:
        print(f"{api_name} connection error:", error)

        raise APIError(
            f"Unable to connect to {api_name} service.",
            502
        )


# ==========================================
# WEATHER API
# ==========================================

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


# ==========================================
# AIR QUALITY API
# ==========================================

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


# ==========================================
# HOME PAGE
# ==========================================

@app.route("/")
def home():
    return render_template("index.html")


# ==========================================
# ENVIRONMENT API
# ==========================================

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

    except (TypeError, ValueError):
        return jsonify({
            "success": False,
            "error": "Invalid coordinates."
        }), 400

    # Fetch both services independently.
    weather_data = None
    air_data = None

    errors = {}

    try:
        weather_data = get_weather(lat, lon)

    except APIError as error:
        errors["weather"] = error.message
        print("Weather API error:", error.message)

    try:
        air_data = get_air_quality(lat, lon)

    except APIError as error:
        errors["air_quality"] = error.message
        print("Air quality API error:", error.message)

    # If both services fail, return an error.
    if weather_data is None and air_data is None:

        status = (
            429 if any(
                "rate-limited" in message.lower()
                for message in errors.values()
            )
            else 502
        )

        return jsonify({
            "success": False,
            "errors": errors,
            "error": "Environmental data is temporarily unavailable."
        }), status

    # Return available data even if one service fails.
    return jsonify({
        "success": True,
        "latitude": lat,
        "longitude": lon,

        "weather": (
            weather_data.get("current", {})
            if weather_data else {}
        ),

        "forecast": (
            weather_data.get("daily", {})
            if weather_data else {}
        ),

        "air_quality": (
            air_data.get("current", {})
            if air_data else {}
        ),

        "errors": errors
    })


# ==========================================
# START SERVER
# ==========================================

if __name__ == "__main__":
    app.run(debug=False)
