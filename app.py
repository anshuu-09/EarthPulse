"""EarthPulse — Environmental Intelligence Platform (Flask Backend)."""

from datetime import datetime, timedelta, timezone
import csv
import io
import math
import time
import threading

from flask import Flask, Response, jsonify, render_template, request
import requests

from services.cache import CooldownRegistry, InFlightGroup, TTLCache
from services.intelligence import (
    WEATHER_CODES,
    WHO_GUIDELINES,
    classify_eu_aqi,
    compute_dominant_pollutant,
    compute_health_indicator,
    generate_alerts,
    generate_insights,
)

app = Flask(__name__)
app.config["TEMPLATES_AUTO_RELOAD"] = True
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0

# ==========================================
# CONFIGURATION & CACHES
# ==========================================

START_TIME = time.time()

weather_cache = TTLCache(ttl_seconds=600, max_size=256, max_stale_seconds=14400)
air_cache = TTLCache(ttl_seconds=600, max_size=256, max_stale_seconds=14400)
search_cache = TTLCache(ttl_seconds=3600, max_size=256, max_stale_seconds=86400)
reverse_cache = TTLCache(ttl_seconds=86400, max_size=512, max_stale_seconds=604800)
history_cache = TTLCache(ttl_seconds=3600, max_size=128, max_stale_seconds=21600)
featured_cache = TTLCache(ttl_seconds=900, max_size=4, max_stale_seconds=14400)
radar_cache = TTLCache(ttl_seconds=300, max_size=4, max_stale_seconds=1800)

cooldowns = CooldownRegistry(default_cooldown=45, max_cooldown=600)
inflight = InFlightGroup()

REQUEST_HEADERS = {
    "User-Agent": "EarthPulse/2.1 (Environmental Intelligence Platform)",
    "Connection": "close",
}

FEATURED_CITIES = [
    {"id": "london", "name": "London, United Kingdom", "short": "London", "lat": 51.5072, "lon": -0.1276},
    {"id": "new-york", "name": "New York, United States", "short": "New York", "lat": 40.7128, "lon": -74.0060},
    {"id": "tokyo", "name": "Tokyo, Japan", "short": "Tokyo", "lat": 35.6762, "lon": 139.6503},
    {"id": "delhi", "name": "New Delhi, India", "short": "New Delhi", "lat": 28.6139, "lon": 77.2090},
    {"id": "jakarta", "name": "Jakarta, Indonesia", "short": "Jakarta", "lat": -6.2088, "lon": 106.8456},
    {"id": "paris", "name": "Paris, France", "short": "Paris", "lat": 48.8566, "lon": 2.3522},
    {"id": "sydney", "name": "Sydney, Australia", "short": "Sydney", "lat": -33.8688, "lon": 151.2093},
    {"id": "cairo", "name": "Cairo, Egypt", "short": "Cairo", "lat": 30.0444, "lon": 31.2357},
    {"id": "sao-paulo", "name": "São Paulo, Brazil", "short": "São Paulo", "lat": -23.5505, "lon": -46.6333},
    {"id": "nairobi", "name": "Nairobi, Kenya", "short": "Nairobi", "lat": -1.2921, "lon": 36.8219},
    {"id": "singapore", "name": "Singapore", "short": "Singapore", "lat": 1.3521, "lon": 103.8198},
    {"id": "reykjavik", "name": "Reykjavik, Iceland", "short": "Reykjavik", "lat": 64.1466, "lon": -21.9426},
]


def _utc_iso():
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


class APIError(Exception):
    def __init__(self, message, status=502):
        self.message = message
        self.status = status
        super().__init__(message)


# ==========================================
# SECURITY & CACHE HEADERS
# ==========================================

@app.after_request
def add_headers(response):
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    # Ensure HTML/JS/CSS always reflect live updates without stale mix-and-match assets
    if response.mimetype in ("text/html", "text/css", "application/javascript", "text/javascript"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    return response


# ==========================================
# VALIDATION & RESILIENT FETCH HELPERS
# ==========================================

def parse_coordinates(lat_raw, lon_raw):
    try:
        lat = float(lat_raw)
        lon = float(lon_raw)
    except (TypeError, ValueError):
        raise ValueError("Invalid coordinates. Both lat and lon must be numeric.")

    if not (math.isfinite(lat) and math.isfinite(lon)):
        raise ValueError("Coordinates must be finite numbers.")
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
        raise ValueError("Coordinates are out of range (lat: -90..90, lon: -180..180).")
    return lat, lon


def _coord_key(lat, lon):
    return (round(float(lat), 2), round(float(lon), 2))


def _do_http_get(url, params, timeout=10, retries=2):
    """Execute GET with fresh connections and retry on transient socket/5xx errors.

    Using Connection: close avoids RemoteDisconnected errors when Open-Meteo
    drops idle keep-alive sockets between requests.
    """
    last_exc = None
    for attempt in range(retries + 1):
        try:
            resp = requests.get(
                url,
                params=params,
                headers=REQUEST_HEADERS,
                timeout=timeout,
            )
            if resp.status_code in (502, 503, 504) and attempt < retries:
                time.sleep(0.35 * (attempt + 1))
                continue
            return resp
        except (requests.ConnectionError, requests.Timeout) as exc:
            last_exc = exc
            if attempt < retries:
                time.sleep(0.35 * (attempt + 1))
                continue
            raise
    if last_exc:
        raise last_exc


def fetch_json(api_name, url, params, cache, key, timeout=10):
    """Fetch JSON with TTL cache, single-flight coalescing, retries, and stale fallback."""
    cached, hit, fetched_at = cache.get(key, allow_stale=False)
    if hit and cached is not None:
        return cached, True, fetched_at, False

    def _work():
        # Double-check cache after winning single-flight lock
        c2, h2, f2 = cache.get(key, allow_stale=False)
        if h2 and c2 is not None:
            return c2, True, f2, False

        if cooldowns.is_limited(api_name):
            stale, s_hit, s_fetched = cache.get(key, allow_stale=True)
            if s_hit and stale is not None:
                return stale, True, s_fetched, True
            wait_s = cooldowns.remaining_seconds(api_name)
            raise APIError(
                f"{api_name} service is temporarily rate-limited. Retry in ~{wait_s}s.",
                429,
            )

        try:
            resp = _do_http_get(url, params, timeout=timeout, retries=2)

            if resp.status_code == 429:
                retry_after = resp.headers.get("Retry-After")
                try:
                    wait_s = int(retry_after)
                except (TypeError, ValueError):
                    wait_s = None
                applied = cooldowns.set_cooldown(api_name, wait_s)
                print(f"[{api_name}] 429 rate-limited; cooldown set to {applied}s")
                stale, s_hit, s_fetched = cache.get(key, allow_stale=True)
                if s_hit and stale is not None:
                    return stale, True, s_fetched, True
                raise APIError(
                    f"{api_name} service is rate-limited. Please retry in ~{applied}s.",
                    429,
                )

            resp.raise_for_status()
            data = resp.json()
            now_iso = _utc_iso()
            cache.set(key, data, fetched_at=now_iso)
            return data, False, now_iso, False

        except APIError:
            raise
        except requests.Timeout:
            stale, s_hit, s_fetched = cache.get(key, allow_stale=True)
            if s_hit and stale is not None:
                return stale, True, s_fetched, True
            print(f"[{api_name}] timeout after retries")
            raise APIError(f"{api_name} service timed out.", 504)
        except (requests.RequestException, ValueError) as exc:
            stale, s_hit, s_fetched = cache.get(key, allow_stale=True)
            if s_hit and stale is not None:
                return stale, True, s_fetched, True
            print(f"[{api_name}] upstream error: {exc}")
            raise APIError(f"Unable to reach {api_name} service.", 502)

    return inflight.run((api_name, key), _work)


# ==========================================
# UPSTREAM DATA FETCHERS
# ==========================================

WEATHER_CURRENT_FIELDS = (
    "temperature_2m,"
    "relative_humidity_2m,"
    "apparent_temperature,"
    "is_day,"
    "precipitation,"
    "rain,"
    "weather_code,"
    "cloud_cover,"
    "pressure_msl,"
    "surface_pressure,"
    "wind_speed_10m,"
    "wind_direction_10m,"
    "wind_gusts_10m"
)

WEATHER_HOURLY_FIELDS = (
    "temperature_2m,"
    "relative_humidity_2m,"
    "precipitation_probability,"
    "wind_speed_10m,"
    "weather_code,"
    "uv_index"
)

WEATHER_DAILY_FIELDS = (
    "weather_code,"
    "temperature_2m_max,"
    "temperature_2m_min,"
    "apparent_temperature_max,"
    "apparent_temperature_min,"
    "precipitation_sum,"
    "precipitation_probability_max,"
    "wind_speed_10m_max,"
    "uv_index_max,"
    "sunrise,"
    "sunset"
)

AIR_CURRENT_FIELDS = (
    "european_aqi,"
    "us_aqi,"
    "pm2_5,"
    "pm10,"
    "nitrogen_dioxide,"
    "ozone,"
    "sulphur_dioxide,"
    "carbon_monoxide,"
    "dust,"
    "uv_index"
)

AIR_HOURLY_FIELDS = (
    "european_aqi,"
    "us_aqi,"
    "pm2_5,"
    "pm10,"
    "ozone,"
    "nitrogen_dioxide"
)

WEATHER_URL = "https://api.open-meteo.com/v1/forecast"
AIR_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"


def get_weather(lat, lon):
    key = _coord_key(lat, lon)
    params = {
        "latitude": lat,
        "longitude": lon,
        "current": WEATHER_CURRENT_FIELDS,
        "hourly": WEATHER_HOURLY_FIELDS,
        "daily": WEATHER_DAILY_FIELDS,
        "forecast_days": 7,
        "timezone": "auto",
    }
    return fetch_json("weather", WEATHER_URL, params, weather_cache, key)


def get_air_quality(lat, lon):
    key = _coord_key(lat, lon)
    params = {
        "latitude": lat,
        "longitude": lon,
        "current": AIR_CURRENT_FIELDS,
        "hourly": AIR_HOURLY_FIELDS,
        "past_days": 1,
        "forecast_days": 2,
        "timezone": "auto",
    }
    return fetch_json("air_quality", AIR_URL, params, air_cache, key)


def _fetch_batch_into_cache(api_name, url, coords, extra_params, cache):
    """Fetch multiple uncached coordinates in a single Open-Meteo call and seed per-city cache."""
    results = {}
    missing = []
    meta = {}

    for lat, lon in coords:
        key = _coord_key(lat, lon)
        cached, hit, fetched_at = cache.get(key, allow_stale=False)
        if hit and cached is not None:
            results[key] = cached
            meta[key] = {"cached": True, "stale": False, "fetched_at": fetched_at}
        else:
            if key not in [m[0] for m in missing]:
                missing.append((key, lat, lon))

    if missing and not cooldowns.is_limited(api_name):
        lats = ",".join(str(item[1]) for item in missing)
        lons = ",".join(str(item[2]) for item in missing)
        params = {"latitude": lats, "longitude": lons, **extra_params}
        try:
            resp = _do_http_get(url, params, timeout=12, retries=2)
            if resp.status_code == 429:
                retry_after = resp.headers.get("Retry-After")
                try:
                    wait_s = int(retry_after)
                except (TypeError, ValueError):
                    wait_s = None
                applied = cooldowns.set_cooldown(api_name, wait_s)
                print(f"[{api_name}] batch 429 rate-limited; cooldown {applied}s")
                # Fall back to stale cache immediately after rate limit
                for lat, lon in coords:
                    key = _coord_key(lat, lon)
                    stale, s_hit, s_fetched = cache.get(key, allow_stale=True)
                    if s_hit and stale is not None:
                        results[key] = stale
                        meta[key] = {"cached": True, "stale": True, "fetched_at": s_fetched}
                raise APIError(f"{api_name} service is rate-limited. Please retry in ~{cooldowns.remaining_seconds(api_name)}s.", 429)
            else:
                resp.raise_for_status()
                raw = resp.json()
                raw_list = raw if isinstance(raw, list) else [raw]
                now_iso = _utc_iso()
                for idx, (key, _lat, _lon) in enumerate(missing):
                    if idx < len(raw_list) and isinstance(raw_list[idx], dict):
                        cache.set(key, raw_list[idx], fetched_at=now_iso)
                        results[key] = raw_list[idx]
                        meta[key] = {"cached": False, "stale": False, "fetched_at": now_iso}
        except (requests.RequestException, ValueError, APIError) as exc:
            print(f"[{api_name}] batch error: {exc}")

    # Fall back to stale cache entries for any still-missing coordinate
    for lat, lon in coords:
        key = _coord_key(lat, lon)
        if key not in results:
            stale, s_hit, s_fetched = cache.get(key, allow_stale=True)
            if s_hit and stale is not None:
                results[key] = stale
                meta[key] = {"cached": True, "stale": True, "fetched_at": s_fetched}

    return results, meta


def _assemble_environment_payload(lat, lon, weather_data, air_data, errors, cache_info):
    current_weather = weather_data.get("current", {}) if weather_data else {}
    daily_forecast = weather_data.get("daily", {}) if weather_data else {}
    hourly_weather = weather_data.get("hourly", {}) if weather_data else {}
    current_air = air_data.get("current", {}) if air_data else {}
    hourly_air = air_data.get("hourly", {}) if air_data else {}

    # Limit hourly weather slice to next 48 hours from current time
    hw_times = hourly_weather.get("time") or []
    cw_time = current_weather.get("time")
    start_idx = 0
    if cw_time and hw_times:
        hour_prefix = cw_time[:13]
        for idx, t in enumerate(hw_times):
            if t.startswith(hour_prefix):
                start_idx = idx
                break
    end_idx = start_idx + 48
    trimmed_hourly_weather = {
        k: (v[start_idx:end_idx] if isinstance(v, list) else v)
        for k, v in hourly_weather.items()
    }

    health = compute_health_indicator(current_weather, current_air)
    dominant = compute_dominant_pollutant(current_air)
    aqi_band = classify_eu_aqi(current_air.get("european_aqi"))
    insights = generate_insights(current_weather, current_air, daily_forecast, hourly_air)
    alerts = generate_alerts(current_weather, current_air, daily_forecast)

    w_code = current_weather.get("weather_code")
    w_meta = WEATHER_CODES.get(w_code, {"label": "Unavailable", "category": "unknown"})

    return {
        "success": True,
        "latitude": round(lat, 5),
        "longitude": round(lon, 5),
        "weather": current_weather,
        "weather_meta": w_meta,
        "forecast": daily_forecast,
        "hourly": trimmed_hourly_weather,
        "air_quality": current_air,
        "air_quality_hourly": hourly_air,
        "aqi_classification": aqi_band,
        "dominant_pollutant": dominant,
        "health_indicator": health,
        "insights": insights,
        "alerts": alerts,
        "who_guidelines": WHO_GUIDELINES,
        "metadata": {
            "timezone": (weather_data or air_data or {}).get("timezone"),
            "timezone_abbreviation": (weather_data or air_data or {}).get("timezone_abbreviation"),
            "elevation_m": (weather_data or {}).get("elevation"),
            "current_units": (weather_data or {}).get("current_units", {}),
            "daily_units": (weather_data or {}).get("daily_units", {}),
            "air_units": (air_data or {}).get("current_units", {}),
            "fetched_at": _utc_iso(),
            "cache": cache_info,
            "providers": [
                {"name": "Open-Meteo Weather & Forecast API", "url": "https://open-meteo.com/"},
                {"name": "Open-Meteo Air Quality API (CAMS)", "url": "https://open-meteo.com/en/docs/air-quality-api"},
            ],
        },
        "errors": errors,
    }


def build_environment_payload(lat, lon):
    """Fetch weather + air quality independently and assemble enriched payload."""
    weather_data = None
    air_data = None
    errors = {}
    cache_info = {}

    try:
        weather_data, w_cached, w_fetched, w_stale = get_weather(lat, lon)
        cache_info["weather"] = {"cached": w_cached, "stale": w_stale, "fetched_at": w_fetched}
    except APIError as err:
        errors["weather"] = err.message

    try:
        air_data, a_cached, a_fetched, a_stale = get_air_quality(lat, lon)
        cache_info["air_quality"] = {"cached": a_cached, "stale": a_stale, "fetched_at": a_fetched}
    except APIError as err:
        errors["air_quality"] = err.message

    if weather_data is None and air_data is None:
        is_rl = any("rate-limited" in msg.lower() for msg in errors.values())
        return {
            "success": False,
            "errors": errors,
            "error": "Environmental data is temporarily unavailable. Please try again shortly.",
        }, (429 if is_rl else 502)

    return _assemble_environment_payload(lat, lon, weather_data, air_data, errors, cache_info), 200


# ==========================================
# PAGE & API ROUTES
# ==========================================

@app.route("/")
def home():
    return render_template("index.html")


@app.route("/api/health")
def health():
    return jsonify({
        "status": "ok",
        "service": "EarthPulse",
        "version": "2.1",
        "uptime_seconds": round(time.time() - START_TIME),
        "timestamp": _utc_iso(),
        "caches": {
            "weather": weather_cache.stats(),
            "air_quality": air_cache.stats(),
            "search": search_cache.stats(),
            "reverse": reverse_cache.stats(),
            "history": history_cache.stats(),
            "featured": featured_cache.stats(),
        },
        "active_cooldowns": cooldowns.snapshot(),
    })


@app.route("/api/environment")
def environment():
    try:
        lat, lon = parse_coordinates(request.args.get("lat"), request.args.get("lon"))
    except ValueError as err:
        return jsonify({"success": False, "error": str(err)}), 400

    payload, status = build_environment_payload(lat, lon)
    return jsonify(payload), status


@app.route("/api/search")
def search_locations():
    query = (request.args.get("q") or "").strip()
    if len(query) < 2:
        return jsonify({"success": False, "error": "Enter at least 2 characters to search."}), 400
    if len(query) > 100:
        return jsonify({"success": False, "error": "Search query is too long."}), 400

    try:
        count = int(request.args.get("count", 6))
    except (TypeError, ValueError):
        count = 6
    count = max(1, min(count, 10))

    key = (query.lower(), count)
    try:
        data, cached, fetched_at, stale = fetch_json(
            "geocoding",
            "https://geocoding-api.open-meteo.com/v1/search",
            {"name": query, "count": count, "language": "en", "format": "json"},
            search_cache,
            key,
            timeout=12,
        )
    except APIError as err:
        return jsonify({"success": False, "error": err.message}), err.status

    results = []
    for item in data.get("results") or []:
        parts = [item.get("name"), item.get("admin1"), item.get("country")]
        label = ", ".join(dict.fromkeys([p for p in parts if p]))
        results.append({
            "id": item.get("id"),
            "name": item.get("name"),
            "admin1": item.get("admin1"),
            "country": item.get("country"),
            "country_code": item.get("country_code"),
            "display_name": label,
            "latitude": item.get("latitude"),
            "longitude": item.get("longitude"),
            "population": item.get("population"),
            "timezone": item.get("timezone"),
            "elevation": item.get("elevation"),
        })

    return jsonify({
        "success": True,
        "query": query,
        "results": results,
        "cached": cached,
        "stale": stale,
        "fetched_at": fetched_at,
        "provider": "Open-Meteo Geocoding API",
    })


@app.route("/api/reverse")
def reverse_geocode():
    try:
        lat, lon = parse_coordinates(request.args.get("lat"), request.args.get("lon"))
    except ValueError as err:
        return jsonify({"success": False, "error": str(err)}), 400

    key = _coord_key(lat, lon)
    fallback_name = f"{abs(lat):.2f}°{'N' if lat >= 0 else 'S'}, {abs(lon):.2f}°{'E' if lon >= 0 else 'W'}"

    try:
        data, cached, fetched_at, stale = fetch_json(
            "photon_reverse",
            "https://photon.komoot.io/reverse",
            {"lat": round(lat, 4), "lon": round(lon, 4)},
            reverse_cache,
            key,
            timeout=10,
        )
        props = (data.get("features") or [{}])[0].get("properties", {}) if data else {}
        if props:
            place = props.get("city") or props.get("town") or props.get("village") or props.get("name") or props.get("county")
            state = props.get("state")
            country = props.get("country")
            parts = list(dict.fromkeys([p for p in [place, state, country] if p]))
            label = ", ".join(parts) if parts else fallback_name
            return jsonify({
                "success": True,
                "display_name": label,
                "city": place,
                "state": state,
                "country": country,
                "country_code": (props.get("countrycode") or "").upper() or None,
                "cached": cached,
                "stale": stale,
                "fetched_at": fetched_at,
                "provider": "Photon (Komoot / OpenStreetMap)",
            })
    except APIError:
        pass

    return jsonify({
        "success": True,
        "display_name": fallback_name,
        "city": None,
        "state": None,
        "country": None,
        "country_code": None,
        "cached": False,
        "provider": "Coordinates fallback",
    })


@app.route("/api/history")
def historical_data():
    """Return real historical daily weather (ERA5 Archive) and recent 7d air quality."""
    try:
        lat, lon = parse_coordinates(request.args.get("lat"), request.args.get("lon"))
    except ValueError as err:
        return jsonify({"success": False, "error": str(err)}), 400

    try:
        days = int(request.args.get("days", 14))
    except (TypeError, ValueError):
        days = 14
    days = max(7, min(days, 30))

    end_date = (datetime.now(timezone.utc) - timedelta(days=2)).date()
    start_date = end_date - timedelta(days=days - 1)
    key = (_coord_key(lat, lon), days, end_date.isoformat())

    weather_history = None
    air_history = None
    errors = {}

    try:
        wh_data, wh_cached, wh_fetched, wh_stale = fetch_json(
            "archive",
            "https://archive-api.open-meteo.com/v1/archive",
            {
                "latitude": lat,
                "longitude": lon,
                "start_date": start_date.isoformat(),
                "end_date": end_date.isoformat(),
                "daily": "temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,wind_speed_10m_max",
                "timezone": "auto",
            },
            history_cache,
            ("weather_hist",) + key,
            timeout=20,
        )
        weather_history = {
            "available": bool(wh_data and wh_data.get("daily", {}).get("time")),
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
            "daily": wh_data.get("daily", {}) if wh_data else {},
            "units": wh_data.get("daily_units", {}) if wh_data else {},
            "cached": wh_cached,
            "stale": wh_stale,
            "fetched_at": wh_fetched,
            "provider": "Open-Meteo Historical Weather API (ERA5 reanalysis)",
        }
    except APIError as err:
        errors["weather_history"] = err.message
        weather_history = {"available": False, "error": err.message}

    try:
        aq_data, aq_cached, aq_fetched, aq_stale = fetch_json(
            "air_quality_history",
            AIR_URL,
            {
                "latitude": lat,
                "longitude": lon,
                "hourly": "european_aqi,pm2_5,pm10,ozone,nitrogen_dioxide",
                "past_days": 7,
                "forecast_days": 1,
                "timezone": "auto",
            },
            history_cache,
            ("air_hist", _coord_key(lat, lon), datetime.now(timezone.utc).date().isoformat()),
            timeout=20,
        )
        hourly = (aq_data or {}).get("hourly", {})
        times = hourly.get("time") or []
        buckets = {}
        metrics = ["european_aqi", "pm2_5", "pm10", "ozone", "nitrogen_dioxide"]
        for i, ts in enumerate(times):
            day = ts[:10]
            b = buckets.setdefault(day, {m: [] for m in metrics})
            for m in metrics:
                arr = hourly.get(m) or []
                if i < len(arr) and arr[i] is not None:
                    b[m].append(float(arr[i]))
        sorted_days = sorted(buckets.keys())
        daily_aq = {"time": sorted_days}
        for m in metrics:
            daily_aq[m] = [
                round(sum(buckets[d][m]) / len(buckets[d][m]), 1) if buckets[d][m] else None
                for d in sorted_days
            ]
        air_history = {
            "available": bool(sorted_days),
            "daily": daily_aq,
            "units": (aq_data or {}).get("hourly_units", {}),
            "cached": aq_cached,
            "stale": aq_stale,
            "fetched_at": aq_fetched,
            "provider": "Open-Meteo Air Quality API (recent daily averages)",
        }
    except APIError as err:
        errors["air_history"] = err.message
        air_history = {"available": False, "error": err.message}

    return jsonify({
        "success": bool(weather_history.get("available") or air_history.get("available")),
        "latitude": round(lat, 5),
        "longitude": round(lon, 5),
        "weather_history": weather_history,
        "air_history": air_history,
        "errors": errors,
        "fetched_at": _utc_iso(),
    })


@app.route("/api/featured")
def featured_stations():
    """Return live weather + AQI for curated global cities in 2 batched requests."""
    lats = ",".join(str(c["lat"]) for c in FEATURED_CITIES)
    lons = ",".join(str(c["lon"]) for c in FEATURED_CITIES)

    weather_list = []
    air_list = []
    errors = {}
    fetched_at = _utc_iso()
    cached_flag = False

    try:
        w_raw, w_cached, w_fetched, _ = fetch_json(
            "weather",
            WEATHER_URL,
            {
                "latitude": lats,
                "longitude": lons,
                "current": "temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code",
                "timezone": "auto",
            },
            featured_cache,
            "featured_weather_v2",
            timeout=18,
        )
        weather_list = w_raw if isinstance(w_raw, list) else [w_raw]
        fetched_at = w_fetched or fetched_at
        cached_flag = w_cached
    except APIError as err:
        errors["weather"] = err.message

    try:
        a_raw, a_cached, _, _ = fetch_json(
            "air_quality",
            AIR_URL,
            {
                "latitude": lats,
                "longitude": lons,
                "current": "european_aqi,us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone",
                "timezone": "auto",
            },
            featured_cache,
            "featured_air_v2",
            timeout=18,
        )
        air_list = a_raw if isinstance(a_raw, list) else [a_raw]
        cached_flag = cached_flag or a_cached
    except APIError as err:
        errors["air_quality"] = err.message

    if not weather_list and not air_list:
        return jsonify({"success": False, "error": "Global station feed temporarily unavailable.", "errors": errors}), 502

    stations = []
    for idx, city in enumerate(FEATURED_CITIES):
        wc = (weather_list[idx].get("current", {}) if idx < len(weather_list) and isinstance(weather_list[idx], dict) else {})
        ac = (air_list[idx].get("current", {}) if idx < len(air_list) and isinstance(air_list[idx], dict) else {})
        code = wc.get("weather_code")
        stations.append({
            **city,
            "temperature_2m": wc.get("temperature_2m"),
            "relative_humidity_2m": wc.get("relative_humidity_2m"),
            "wind_speed_10m": wc.get("wind_speed_10m"),
            "weather_code": code,
            "weather_label": WEATHER_CODES.get(code, {}).get("label", "Unavailable"),
            "european_aqi": ac.get("european_aqi"),
            "us_aqi": ac.get("us_aqi"),
            "pm2_5": ac.get("pm2_5"),
            "pm10": ac.get("pm10"),
            "aqi_classification": classify_eu_aqi(ac.get("european_aqi")),
            "dominant_pollutant": compute_dominant_pollutant(ac),
            "health_indicator": compute_health_indicator(wc, ac),
            "timestamp": wc.get("time") or ac.get("time"),
        })

    return jsonify({
        "success": True,
        "stations": stations,
        "cached": cached_flag,
        "fetched_at": fetched_at,
        "errors": errors,
        "provider": "Open-Meteo Weather & Air Quality APIs",
    })


@app.route("/api/compare")
def compare_locations():
    """Compare 2-4 locations using cache-first batched Open-Meteo requests."""
    raw = (request.args.get("locations") or "").strip()
    if not raw:
        return jsonify({"success": False, "error": "Provide 2 to 4 locations as lat,lon|lat,lon."}), 400

    pairs = [p.strip() for p in raw.split("|") if p.strip()]
    if len(pairs) < 2 or len(pairs) > 4:
        return jsonify({"success": False, "error": "Compare supports between 2 and 4 locations at once."}), 400

    coords = []
    for pair in pairs:
        parts = pair.split(",")
        if len(parts) != 2:
            return jsonify({"success": False, "error": f"Invalid coordinate pair: {pair}"}), 400
        try:
            coords.append(parse_coordinates(parts[0], parts[1]))
        except ValueError as err:
            return jsonify({"success": False, "error": str(err)}), 400

    weather_map, weather_meta = _fetch_batch_into_cache(
        "weather",
        WEATHER_URL,
        coords,
        {
            "current": WEATHER_CURRENT_FIELDS,
            "hourly": WEATHER_HOURLY_FIELDS,
            "daily": WEATHER_DAILY_FIELDS,
            "forecast_days": 7,
            "timezone": "auto",
        },
        weather_cache,
    )

    air_map, air_meta = _fetch_batch_into_cache(
        "air_quality",
        AIR_URL,
        coords,
        {
            "current": AIR_CURRENT_FIELDS,
            "hourly": AIR_HOURLY_FIELDS,
            "past_days": 1,
            "forecast_days": 2,
            "timezone": "auto",
        },
        air_cache,
    )

    results = []
    for lat, lon in coords:
        key = _coord_key(lat, lon)
        w_data = weather_map.get(key)
        a_data = air_map.get(key)
        if w_data is None and a_data is None:
            results.append({
                "latitude": round(lat, 5),
                "longitude": round(lon, 5),
                "error": "Environmental data temporarily unavailable for this location.",
            })
            continue

        errs = {}
        if w_data is None:
            errs["weather"] = "Weather data unavailable."
        if a_data is None:
            errs["air_quality"] = "Air quality data unavailable."

        c_info = {
            "weather": weather_meta.get(key),
            "air_quality": air_meta.get(key),
        }
        payload = _assemble_environment_payload(lat, lon, w_data, a_data, errs, c_info)
        results.append({
            "latitude": payload["latitude"],
            "longitude": payload["longitude"],
            "weather": payload["weather"],
            "weather_meta": payload["weather_meta"],
            "air_quality": payload["air_quality"],
            "aqi_classification": payload["aqi_classification"],
            "dominant_pollutant": payload["dominant_pollutant"],
            "health_indicator": payload["health_indicator"],
            "alerts_count": len(payload["alerts"]),
            "timezone": payload["metadata"]["timezone"],
            "errors": errs,
        })

    return jsonify({
        "success": any("error" not in r for r in results),
        "locations": results,
        "fetched_at": _utc_iso(),
        "provider": "Open-Meteo Weather & Air Quality APIs",
    })


@app.route("/api/radar")
def radar_metadata():
    """Proxy RainViewer public precipitation radar tile metadata (key-less)."""
    try:
        data, cached, fetched_at, stale = fetch_json(
            "rainviewer",
            "https://api.rainviewer.com/public/weather-maps.json",
            {},
            radar_cache,
            "rainviewer_latest",
            timeout=10,
        )
        host = data.get("host", "https://tilecache.rainviewer.com")
        past = (data.get("radar") or {}).get("past") or []
        latest = past[-1] if past else None
        if not latest or not latest.get("path"):
            return jsonify({"success": False, "available": False, "error": "No live radar frames available."}), 200

        return jsonify({
            "success": True,
            "available": True,
            "host": host,
            "path": latest["path"],
            "time": latest.get("time"),
            "time_iso": datetime.fromtimestamp(latest["time"], tz=timezone.utc).isoformat().replace("+00:00", "Z") if latest.get("time") else None,
            "tile_url": f"{host}{latest['path']}/256/{{z}}/{{x}}/{{y}}/2/1_1.png",
            "cached": cached,
            "stale": stale,
            "fetched_at": fetched_at,
            "provider": "RainViewer Public Weather Radar",
        })
    except APIError as err:
        return jsonify({"success": False, "available": False, "error": err.message}), 200


@app.route("/api/report")
def export_report():
    """Generate a structured, downloadable environmental report."""
    try:
        lat, lon = parse_coordinates(request.args.get("lat"), request.args.get("lon"))
    except ValueError as err:
        return jsonify({"success": False, "error": str(err)}), 400

    name = (request.args.get("name") or f"{lat:.4f}, {lon:.4f}").strip()[:120]
    fmt = (request.args.get("format") or "json").lower().strip()
    if fmt not in ("json", "csv", "markdown"):
        return jsonify({"success": False, "error": "Format must be json, csv, or markdown."}), 400

    payload, status = build_environment_payload(lat, lon)
    if status != 200 or not payload.get("success"):
        return jsonify(payload), status

    slug = "".join(ch if ch.isalnum() else "_" for ch in name.lower()).strip("_")[:48] or "location"
    date_tag = datetime.now(timezone.utc).strftime("%Y%m%d")

    if fmt == "json":
        report = {
            "report_title": f"EarthPulse Environmental Report — {name}",
            "location": {
                "name": name,
                "latitude": payload["latitude"],
                "longitude": payload["longitude"],
                "timezone": payload["metadata"]["timezone"],
                "elevation_m": payload["metadata"]["elevation_m"],
            },
            "generated_at": payload["metadata"]["fetched_at"],
            "environmental_health_indicator": payload["health_indicator"],
            "current_weather": payload["weather"],
            "weather_condition": payload["weather_meta"]["label"],
            "air_quality": payload["air_quality"],
            "aqi_classification": payload["aqi_classification"],
            "dominant_pollutant": payload["dominant_pollutant"],
            "insights": payload["insights"],
            "alerts": payload["alerts"],
            "forecast_7d": payload["forecast"],
            "providers": payload["metadata"]["providers"],
        }
        return Response(
            jsonify(report).get_data(as_text=True),
            mimetype="application/json",
            headers={"Content-Disposition": f'attachment; filename="earthpulse_{slug}_{date_tag}.json"'},
        )

    if fmt == "csv":
        out = io.StringIO()
        writer = csv.writer(out)
        writer.writerow(["Section", "Metric", "Value", "Unit/Context", "Timestamp"])
        ts = payload["metadata"]["fetched_at"]
        writer.writerow(["Location", "Name", name, "", ts])
        writer.writerow(["Location", "Coordinates", f"{payload['latitude']}, {payload['longitude']}", "lat, lon", ts])
        writer.writerow(["Location", "Timezone", payload["metadata"].get("timezone") or "", "", ts])
        if payload["health_indicator"]:
            writer.writerow(["Health", "Composite Score", payload["health_indicator"]["score"], f"0-100 ({payload['health_indicator']['label']})", ts])
        w = payload["weather"]
        wu = payload["metadata"].get("current_units", {})
        writer.writerow(["Weather", "Condition", payload["weather_meta"]["label"], "WMO code", w.get("time", ts)])
        for k, label in [
            ("temperature_2m", "Temperature"),
            ("apparent_temperature", "Feels Like"),
            ("relative_humidity_2m", "Humidity"),
            ("wind_speed_10m", "Wind Speed"),
            ("wind_gusts_10m", "Wind Gusts"),
            ("pressure_msl", "Sea-Level Pressure"),
            ("cloud_cover", "Cloud Cover"),
            ("precipitation", "Precipitation"),
        ]:
            if w.get(k) is not None:
                writer.writerow(["Weather", label, w.get(k), wu.get(k, ""), w.get("time", ts)])
        a = payload["air_quality"]
        au = payload["metadata"].get("air_units", {})
        for k, label in [
            ("european_aqi", "European AQI"),
            ("us_aqi", "US AQI"),
            ("pm2_5", "PM2.5"),
            ("pm10", "PM10"),
            ("nitrogen_dioxide", "NO2"),
            ("sulphur_dioxide", "SO2"),
            ("ozone", "O3"),
            ("carbon_monoxide", "CO"),
            ("uv_index", "UV Index"),
        ]:
            if a.get(k) is not None:
                writer.writerow(["Air Quality", label, a.get(k), au.get(k, ""), a.get("time", ts)])
        for alert in payload["alerts"]:
            writer.writerow([f"Alert ({alert['source']})", alert["title"], alert["value"], f"{alert['severity']} | {alert['threshold']}", alert.get("timestamp", "")])
        return Response(
            out.getvalue(),
            mimetype="text/csv",
            headers={"Content-Disposition": f'attachment; filename="earthpulse_{slug}_{date_tag}.csv"'},
        )

    w = payload["weather"]
    a = payload["air_quality"]
    hi = payload["health_indicator"]
    lines = [
        f"# EarthPulse Environmental Report — {name}",
        "",
        f"- **Coordinates:** {payload['latitude']}, {payload['longitude']}",
        f"- **Timezone:** {payload['metadata'].get('timezone') or 'Unknown'}",
        f"- **Generated (UTC):** {payload['metadata']['fetched_at']}",
        f"- **Data Providers:** Open-Meteo Weather & Air Quality APIs (CAMS)",
        "",
        "## Environmental Health Indicator",
        f"- **Score:** {hi['score']} / 100 ({hi['label']})" if hi else "- **Score:** Unavailable",
        f"- **Methodology:** {hi['methodology']}" if hi else "",
        "",
        "## Current Weather",
        f"- **Condition:** {payload['weather_meta']['label']}",
        f"- **Temperature:** {w.get('temperature_2m', '--')}°C (Feels like {w.get('apparent_temperature', '--')}°C)",
        f"- **Humidity:** {w.get('relative_humidity_2m', '--')}%",
        f"- **Wind:** {w.get('wind_speed_10m', '--')} km/h (Gusts {w.get('wind_gusts_10m', '--')} km/h)",
        f"- **Pressure (MSL):** {w.get('pressure_msl', '--')} hPa",
        f"- **Cloud Cover:** {w.get('cloud_cover', '--')}%",
        "",
        "## Air Quality",
        f"- **European AQI:** {a.get('european_aqi', '--')} ({payload['aqi_classification']['label']})",
        f"- **US AQI:** {a.get('us_aqi', '--')}",
        f"- **PM2.5:** {a.get('pm2_5', '--')} µg/m³ | **PM10:** {a.get('pm10', '--')} µg/m³",
        f"- **NO₂:** {a.get('nitrogen_dioxide', '--')} µg/m³ | **O₃:** {a.get('ozone', '--')} µg/m³",
        f"- **SO₂:** {a.get('sulphur_dioxide', '--')} µg/m³ | **CO:** {a.get('carbon_monoxide', '--')} µg/m³",
        f"- **UV Index:** {a.get('uv_index', '--')}",
        "",
        "## Environmental Insights",
    ]
    for ins in payload["insights"]:
        lines.append(f"- **[{ins['source'].upper()}] {ins['title']}:** {ins['body']}")
    lines.append("")
    lines.append("## Active Alerts")
    if payload["alerts"]:
        for al in payload["alerts"]:
            lines.append(f"- **[{al['source'].upper()} · {al['severity'].upper()}] {al['title']}** ({al['value']} vs {al['threshold']}): {al['message']}")
    else:
        lines.append("- No threshold alerts triggered for current or forecast readings.")

    return Response(
        "\n".join(lines) + "\n",
        mimetype="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="earthpulse_{slug}_{date_tag}.md"'},
    )


if __name__ == "__main__":
    app.run(debug=False, host="127.0.0.1", port=5000)
