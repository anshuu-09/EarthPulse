"""Deterministic environmental intelligence derived solely from real readings.

References:
- European Air Quality Index (EEA): Good <=20, Fair <=40, Moderate <=60,
  Poor <=80, Very poor <=100, Extremely poor >100
- WHO 2021 Global Air Quality Guidelines (24-hour / short-term reference values):
  PM2.5: 15 µg/m³, PM10: 45 µg/m³, NO2: 25 µg/m³, SO2: 40 µg/m³,
  O3 (8-hour): 100 µg/m³, CO (24-hour): 4000 µg/m³
- WMO weather interpretation codes
"""

WEATHER_CODES = {
    0: {"label": "Clear sky", "category": "clear"},
    1: {"label": "Mainly clear", "category": "clear"},
    2: {"label": "Partly cloudy", "category": "partly-cloudy"},
    3: {"label": "Overcast", "category": "cloudy"},
    45: {"label": "Fog", "category": "fog"},
    48: {"label": "Rime fog", "category": "fog"},
    51: {"label": "Light drizzle", "category": "rain"},
    53: {"label": "Moderate drizzle", "category": "rain"},
    55: {"label": "Dense drizzle", "category": "rain"},
    56: {"label": "Light freezing drizzle", "category": "snow"},
    57: {"label": "Dense freezing drizzle", "category": "snow"},
    61: {"label": "Slight rain", "category": "rain"},
    63: {"label": "Moderate rain", "category": "rain"},
    65: {"label": "Heavy rain", "category": "rain-heavy"},
    66: {"label": "Light freezing rain", "category": "snow"},
    67: {"label": "Heavy freezing rain", "category": "snow"},
    71: {"label": "Slight snowfall", "category": "snow"},
    73: {"label": "Moderate snowfall", "category": "snow"},
    75: {"label": "Heavy snowfall", "category": "snow"},
    77: {"label": "Snow grains", "category": "snow"},
    80: {"label": "Light rain showers", "category": "rain"},
    81: {"label": "Moderate rain showers", "category": "rain"},
    82: {"label": "Heavy rain showers", "category": "rain-heavy"},
    85: {"label": "Light snow showers", "category": "snow"},
    86: {"label": "Heavy snow showers", "category": "snow"},
    95: {"label": "Thunderstorm", "category": "storm"},
    96: {"label": "Thunderstorm with slight hail", "category": "storm"},
    99: {"label": "Thunderstorm with heavy hail", "category": "storm"},
}

WHO_GUIDELINES = {
    "pm2_5": {"label": "PM2.5", "limit": 15.0, "unit": "µg/m³", "basis": "WHO 2021 24-hour guideline"},
    "pm10": {"label": "PM10", "limit": 45.0, "unit": "µg/m³", "basis": "WHO 2021 24-hour guideline"},
    "nitrogen_dioxide": {"label": "NO₂", "limit": 25.0, "unit": "µg/m³", "basis": "WHO 2021 24-hour guideline"},
    "sulphur_dioxide": {"label": "SO₂", "limit": 40.0, "unit": "µg/m³", "basis": "WHO 2021 24-hour guideline"},
    "ozone": {"label": "O₃", "limit": 100.0, "unit": "µg/m³", "basis": "WHO 2021 8-hour peak guideline"},
    "carbon_monoxide": {"label": "CO", "limit": 4000.0, "unit": "µg/m³", "basis": "WHO 2021 24-hour guideline"},
}


def _num(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    if v != v:  # NaN
        return None
    return v


def classify_eu_aqi(aqi):
    """Return EEA European AQI band metadata."""
    val = _num(aqi)
    if val is None:
        return {"level": "unavailable", "label": "Unavailable", "summary": "Air quality reading not returned."}
    if val <= 20:
        return {"level": "good", "label": "Good", "summary": "Clean air suitable for unrestricted outdoor activity."}
    if val <= 40:
        return {"level": "fair", "label": "Fair", "summary": "Low pollutant concentrations for most people."}
    if val <= 60:
        return {"level": "moderate", "label": "Moderate", "summary": "Acceptable air quality; unusually sensitive individuals should monitor symptoms."}
    if val <= 80:
        return {"level": "poor", "label": "Poor", "summary": "Elevated pollution; sensitive groups should reduce prolonged outdoor exertion."}
    if val <= 100:
        return {"level": "very-poor", "label": "Very Poor", "summary": "High pollutant levels; limit outdoor physical activity."}
    return {"level": "extreme", "label": "Extremely Poor", "summary": "Severe air pollution; avoid outdoor exertion and keep indoor air filtered."}


def compute_dominant_pollutant(air):
    """Determine dominant pollutant relative to WHO 2021 reference limits."""
    if not air:
        return None
    best = None
    for key, spec in WHO_GUIDELINES.items():
        val = _num(air.get(key))
        if val is None:
            continue
        ratio = val / spec["limit"]
        if best is None or ratio > best["ratio"]:
            best = {
                "key": key,
                "label": spec["label"],
                "value": round(val, 1),
                "unit": spec["unit"],
                "limit": spec["limit"],
                "basis": spec["basis"],
                "ratio": round(ratio, 2),
            }
    return best


def compute_health_indicator(weather, air):
    """Compute a transparent 0-100 environmental comfort & health score.

    Only components backed by actual retrieved measurements are included;
    the formula weights air quality (55%), thermal comfort (25%), and
    wind/humidity/UV balance (20%) when all components are available.
    """
    components = {}
    weights = {}

    aqi = _num((air or {}).get("european_aqi"))
    if aqi is not None:
        # 0 AQI -> 100, 20 -> 90, 40 -> 78, 60 -> 58, 80 -> 38, 100 -> 20, 140+ -> 5
        if aqi <= 20:
            aq_score = 100 - (aqi * 0.5)
        elif aqi <= 40:
            aq_score = 90 - ((aqi - 20) * 0.6)
        elif aqi <= 60:
            aq_score = 78 - ((aqi - 40) * 1.0)
        elif aqi <= 100:
            aq_score = 58 - ((aqi - 60) * 0.95)
        else:
            aq_score = max(5, 20 - ((aqi - 100) * 0.35))
        components["air_quality"] = round(aq_score)
        weights["air_quality"] = 0.55

    temp = _num((weather or {}).get("apparent_temperature"))
    if temp is None:
        temp = _num((weather or {}).get("temperature_2m"))
    if temp is not None:
        # Comfort peak between 18°C and 24°C
        if 18 <= temp <= 24:
            t_score = 100
        elif temp < 18:
            t_score = max(15, 100 - (18 - temp) * 3.0)
        else:
            t_score = max(10, 100 - (temp - 24) * 4.5)
        components["thermal_comfort"] = round(t_score)
        weights["thermal_comfort"] = 0.25

    hum = _num((weather or {}).get("relative_humidity_2m"))
    wind = _num((weather or {}).get("wind_speed_10m"))
    uv = _num((air or {}).get("uv_index"))
    atm_parts = []
    if hum is not None:
        if 35 <= hum <= 60:
            atm_parts.append(100)
        elif hum < 35:
            atm_parts.append(max(35, 100 - (35 - hum) * 1.8))
        else:
            atm_parts.append(max(30, 100 - (hum - 60) * 1.6))
    if wind is not None:
        if wind <= 20:
            atm_parts.append(100 - max(0, wind - 12) * 1.5)
        else:
            atm_parts.append(max(20, 88 - (wind - 20) * 1.8))
    if uv is not None:
        if uv <= 2:
            atm_parts.append(100)
        elif uv <= 5:
            atm_parts.append(85)
        elif uv <= 7:
            atm_parts.append(62)
        elif uv <= 10:
            atm_parts.append(40)
        else:
            atm_parts.append(22)
    if atm_parts:
        components["atmospheric_balance"] = round(sum(atm_parts) / len(atm_parts))
        weights["atmospheric_balance"] = 0.20

    if not components:
        return None

    total_weight = sum(weights.values())
    score = round(sum(components[k] * weights[k] for k in components) / total_weight)

    if score >= 80:
        band, label = "excellent", "Favorable"
    elif score >= 65:
        band, label = "good", "Good"
    elif score >= 50:
        band, label = "moderate", "Moderate"
    elif score >= 35:
        band, label = "poor", "Caution"
    else:
        band, label = "critical", "Unfavorable"

    return {
        "score": score,
        "band": band,
        "label": label,
        "components": components,
        "weights_applied": {k: round(w / total_weight, 2) for k, w in weights.items()},
        "methodology": "Composite index weighted from live air quality (55%), thermal comfort (25%), and humidity/wind/UV balance (20%), normalized across available readings.",
    }


def generate_insights(weather, air, forecast, hourly_air=None):
    """Generate concise, factual explanations comparing live data with standards."""
    insights = []
    weather = weather or {}
    air = air or {}
    forecast = forecast or {}

    aqi = _num(air.get("european_aqi"))
    if aqi is not None:
        band = classify_eu_aqi(aqi)
        dominant = compute_dominant_pollutant(air)
        detail = f"European AQI is {round(aqi)} ({band['label']}). {band['summary']}"
        if dominant and dominant["ratio"] >= 1.0:
            detail += (
                f" Primary driver is {dominant['label']} at {dominant['value']} {dominant['unit']}, "
                f"which is {dominant['ratio']:.1f}× the {dominant['basis']} ({dominant['limit']:g} {dominant['unit']})."
            )
        elif dominant:
            detail += (
                f" Highest relative reading is {dominant['label']} at {dominant['value']} {dominant['unit']} "
                f"({round(dominant['ratio'] * 100)}% of the {dominant['basis']})."
            )
        insights.append({
            "id": "air-overview",
            "category": "Air Quality",
            "severity": "warning" if aqi > 60 else ("advisory" if aqi > 40 else "good"),
            "title": f"{band['label']} air quality right now",
            "body": detail,
            "source": "live",
        })

    # PM2.5 benchmark insight
    pm25 = _num(air.get("pm2_5"))
    if pm25 is not None:
        ratio = pm25 / 15.0
        if ratio > 1.0:
            insights.append({
                "id": "pm25-who",
                "category": "Particulates",
                "severity": "warning" if ratio >= 2.0 else "advisory",
                "title": "PM2.5 exceeds WHO 24-hour guideline",
                "body": (
                    f"Fine particulate concentration is {pm25:.1f} µg/m³, which is {ratio:.1f}× the WHO 2021 "
                    "24-hour guideline of 15 µg/m³. Fine particles can penetrate deep into the respiratory tract."
                ),
                "source": "live",
            })
        else:
            insights.append({
                "id": "pm25-who",
                "category": "Particulates",
                "severity": "good",
                "title": "PM2.5 within WHO 24-hour guideline",
                "body": (
                    f"Current PM2.5 is {pm25:.1f} µg/m³, below the WHO 2021 24-hour reference value of 15 µg/m³ "
                    f"({round(ratio * 100)}% of the threshold)."
                ),
                "source": "live",
            })

    # Thermal comfort insight
    temp = _num(weather.get("temperature_2m"))
    apparent = _num(weather.get("apparent_temperature"))
    hum = _num(weather.get("relative_humidity_2m"))
    wind = _num(weather.get("wind_speed_10m"))
    if temp is not None:
        pieces = [f"Ambient temperature is {temp:.1f}°C"]
        if apparent is not None and abs(apparent - temp) >= 1.5:
            pieces[0] += f" (feels like {apparent:.1f}°C)"
        pieces[0] += "."
        if hum is not None:
            if hum >= 75:
                pieces.append(f"Relative humidity is elevated at {round(hum)}%, slowing evaporative cooling.")
            elif hum <= 25:
                pieces.append(f"Air is dry at {round(hum)}% relative humidity, which can irritate airways.")
            else:
                pieces.append(f"Relative humidity sits at {round(hum)}%, a comfortable band for most environments.")
        if wind is not None:
            if wind >= 35:
                pieces.append(f"Strong winds ({wind:.1f} km/h) enhance dispersion of surface pollutants.")
            elif wind <= 6:
                pieces.append(f"Light winds ({wind:.1f} km/h) limit atmospheric dispersion, allowing emissions to linger.")
        insights.append({
            "id": "thermal-comfort",
            "category": "Atmosphere",
            "severity": "advisory" if (temp >= 34 or temp <= 0 or (hum is not None and (hum >= 85 or hum <= 20))) else "info",
            "title": "Thermal & dispersion conditions",
            "body": " ".join(pieces),
            "source": "live",
        })

    # 7-day forecast trend insight
    max_temps = forecast.get("temperature_2m_max") or []
    rain_probs = forecast.get("precipitation_probability_max") or []
    valid_max = [(_num(t), i) for i, t in enumerate(max_temps) if _num(t) is not None]
    if len(valid_max) >= 4:
        first_half = sum(v for v, _ in valid_max[:3]) / 3
        second_half = sum(v for v, _ in valid_max[-3:]) / 3
        delta = second_half - first_half
        trend_text = (
            f"Daily highs are forecast to rise by about {delta:.1f}°C later this week."
            if delta >= 2.0
            else (
                f"Daily highs are forecast to cool by about {abs(delta):.1f}°C later this week."
                if delta <= -2.0
                else "Daily high temperatures are forecast to remain relatively steady over the next 7 days."
            )
        )
        rainy_days = sum(1 for p in rain_probs if _num(p) is not None and _num(p) >= 60)
        if rainy_days:
            trend_text += f" Precipitation probability reaches 60%+ on {rainy_days} of the next {len(rain_probs)} days."
        insights.append({
            "id": "forecast-outlook",
            "category": "Forecast Trend",
            "severity": "info",
            "title": "7-day atmospheric outlook",
            "body": trend_text,
            "source": "forecast",
        })

    # Ozone / UV note
    uv = _num(air.get("uv_index"))
    if uv is not None and uv >= 6:
        insights.append({
            "id": "uv-exposure",
            "category": "Radiation",
            "severity": "warning" if uv >= 8 else "advisory",
            "title": f"High UV index ({uv:.1f})",
            "body": (
                f"Live UV index is {uv:.1f} (WHO {'very high' if uv >= 8 else 'high'} band). "
                "Shade, protective clothing, and broad-spectrum SPF 30+ sunscreen are recommended during peak sun hours."
            ),
            "source": "live",
        })

    return insights


def generate_alerts(weather, air, forecast):
    """Detect threshold-crossing warnings, clearly labeled live vs forecast."""
    alerts = []
    weather = weather or {}
    air = air or {}
    forecast = forecast or {}
    now_ts = weather.get("time") or air.get("time")

    # LIVE AIR QUALITY ALERTS
    aqi = _num(air.get("european_aqi"))
    if aqi is not None:
        if aqi > 100:
            alerts.append({
                "id": "live-aqi-extreme",
                "source": "live",
                "severity": "critical",
                "metric": "European AQI",
                "value": f"{round(aqi)}",
                "threshold": "> 100 (EEA Extremely Poor)",
                "title": "Extremely poor air quality detected",
                "message": "Avoid outdoor physical exertion, keep windows closed, and use air filtration indoors if available.",
                "timestamp": air.get("time") or now_ts,
            })
        elif aqi > 80:
            alerts.append({
                "id": "live-aqi-very-poor",
                "source": "live",
                "severity": "warning",
                "metric": "European AQI",
                "value": f"{round(aqi)}",
                "threshold": "> 80 (EEA Very Poor)",
                "title": "Very poor air quality",
                "message": "Reduce outdoor exertion; sensitive individuals should stay indoors where possible.",
                "timestamp": air.get("time") or now_ts,
            })
        elif aqi > 60:
            alerts.append({
                "id": "live-aqi-poor",
                "source": "live",
                "severity": "advisory",
                "metric": "European AQI",
                "value": f"{round(aqi)}",
                "threshold": "> 60 (EEA Poor)",
                "title": "Elevated air pollution advisory",
                "message": "Children, older adults, and people with respiratory conditions should limit prolonged outdoor activity.",
                "timestamp": air.get("time") or now_ts,
            })

    # LIVE PM2.5 / NO2 / O3 ALERTS vs WHO 2021
    pm25 = _num(air.get("pm2_5"))
    if pm25 is not None and pm25 > 35:
        alerts.append({
            "id": "live-pm25",
            "source": "live",
            "severity": "warning" if pm25 > 55 else "advisory",
            "metric": "PM2.5",
            "value": f"{pm25:.1f} µg/m³",
            "threshold": "> 35 µg/m³ (2.3× WHO 24h)",
            "title": "High fine particulate matter (PM2.5)",
            "message": f"PM2.5 is currently {pm25:.1f} µg/m³, well above the WHO 2021 24-hour guideline of 15 µg/m³.",
            "timestamp": air.get("time") or now_ts,
        })

    o3 = _num(air.get("ozone"))
    if o3 is not None and o3 > 100:
        alerts.append({
            "id": "live-o3",
            "source": "live",
            "severity": "advisory",
            "metric": "Ozone (O₃)",
            "value": f"{o3:.1f} µg/m³",
            "threshold": "> 100 µg/m³ (WHO 8h)",
            "title": "Elevated ground-level ozone",
            "message": "Ground-level ozone exceeds the WHO 8-hour reference value and can aggravate asthma or cause throat irritation.",
            "timestamp": air.get("time") or now_ts,
        })

    # LIVE WEATHER ALERTS
    temp = _num(weather.get("temperature_2m"))
    if temp is not None:
        if temp >= 38:
            alerts.append({
                "id": "live-heat-critical",
                "source": "live",
                "severity": "critical",
                "metric": "Temperature",
                "value": f"{temp:.1f}°C",
                "threshold": "≥ 38°C",
                "title": "Extreme heat warning",
                "message": "Stay hydrated, avoid direct sun exposure, and limit strenuous outdoor work.",
                "timestamp": weather.get("time"),
            })
        elif temp >= 34:
            alerts.append({
                "id": "live-heat",
                "source": "live",
                "severity": "advisory",
                "metric": "Temperature",
                "value": f"{temp:.1f}°C",
                "threshold": "≥ 34°C",
                "title": "High heat advisory",
                "message": "Elevated ambient heat; drink water regularly and take shade breaks.",
                "timestamp": weather.get("time"),
            })
        elif temp <= -5:
            alerts.append({
                "id": "live-cold",
                "source": "live",
                "severity": "warning" if temp <= -15 else "advisory",
                "metric": "Temperature",
                "value": f"{temp:.1f}°C",
                "threshold": "≤ -5°C",
                "title": "Sub-zero cold advisory",
                "message": "Freezing conditions present risk of ice and cold exposure.",
                "timestamp": weather.get("time"),
            })

    wind = _num(weather.get("wind_speed_10m"))
    gusts = _num(weather.get("wind_gusts_10m"))
    if (wind is not None and wind >= 40) or (gusts is not None and gusts >= 60):
        alerts.append({
            "id": "live-wind",
            "source": "live",
            "severity": "warning" if ((wind or 0) >= 60 or (gusts or 0) >= 80) else "advisory",
            "metric": "Wind",
            "value": f"{(gusts if gusts and gusts >= 60 else wind):.1f} km/h",
            "threshold": "≥ 40 km/h sustained or ≥ 60 km/h gusts",
            "title": "Strong wind conditions",
            "message": "High surface winds or gusts may affect outdoor travel and kick up coarse dust.",
            "timestamp": weather.get("time"),
        })

    code = weather.get("weather_code")
    if code in (65, 82, 95, 96, 99):
        label = WEATHER_CODES.get(code, {}).get("label", "Severe weather")
        alerts.append({
            "id": "live-storm",
            "source": "live",
            "severity": "warning" if code in (95, 96, 99) else "advisory",
            "metric": "Weather",
            "value": label,
            "threshold": "WMO severe precipitation / storm code",
            "title": f"Active {label.lower()}",
            "message": "Monitor local weather advisories and exercise caution if traveling outdoors.",
            "timestamp": weather.get("time"),
        })

    uv = _num(air.get("uv_index"))
    if uv is not None and uv >= 8:
        alerts.append({
            "id": "live-uv",
            "source": "live",
            "severity": "warning",
            "metric": "UV Index",
            "value": f"{uv:.1f}",
            "threshold": "≥ 8 (WHO Very High)",
            "title": "Very high UV radiation",
            "message": "Minimize direct midday sun exposure and wear sun protection.",
            "timestamp": air.get("time") or now_ts,
        })

    # FORECAST ALERTS (next 7 days, skipping today index 0 for clear separation)
    times = forecast.get("time") or []
    max_temps = forecast.get("temperature_2m_max") or []
    min_temps = forecast.get("temperature_2m_min") or []
    rain_probs = forecast.get("precipitation_probability_max") or []
    wind_max = forecast.get("wind_speed_10m_max") or []
    uv_max = forecast.get("uv_index_max") or []
    codes = forecast.get("weather_code") or []

    for i in range(1, min(len(times), 7)):
        day = times[i]
        t_max = _num(max_temps[i]) if i < len(max_temps) else None
        t_min = _num(min_temps[i]) if i < len(min_temps) else None
        r_prob = _num(rain_probs[i]) if i < len(rain_probs) else None
        w_max = _num(wind_max[i]) if i < len(wind_max) else None
        u_max = _num(uv_max[i]) if i < len(uv_max) else None
        d_code = codes[i] if i < len(codes) else None

        if d_code in (95, 96, 99):
            alerts.append({
                "id": f"fc-storm-{day}",
                "source": "forecast",
                "severity": "warning",
                "metric": "Thunderstorm",
                "value": WEATHER_CODES.get(d_code, {}).get("label", "Thunderstorm"),
                "threshold": "WMO storm forecast",
                "title": f"Storms forecast for {day}",
                "message": "Thunderstorm activity is indicated in the daily forecast.",
                "timestamp": day,
            })
        elif r_prob is not None and r_prob >= 80:
            alerts.append({
                "id": f"fc-rain-{day}",
                "source": "forecast",
                "severity": "info",
                "metric": "Precipitation",
                "value": f"{round(r_prob)}% probability",
                "threshold": "≥ 80% chance",
                "title": f"High rain likelihood on {day}",
                "message": "Expect wet conditions; plan outdoor activities accordingly.",
                "timestamp": day,
            })

        if t_max is not None and t_max >= 37:
            alerts.append({
                "id": f"fc-heat-{day}",
                "source": "forecast",
                "severity": "advisory",
                "metric": "Forecast High",
                "value": f"{t_max:.1f}°C",
                "threshold": "≥ 37°C",
                "title": f"Extreme heat expected on {day}",
                "message": f"Forecast daytime maximum reaches {t_max:.1f}°C.",
                "timestamp": day,
            })
        if t_min is not None and t_min <= -5:
            alerts.append({
                "id": f"fc-freeze-{day}",
                "source": "forecast",
                "severity": "advisory",
                "metric": "Forecast Low",
                "value": f"{t_min:.1f}°C",
                "threshold": "≤ -5°C",
                "title": f"Hard freeze expected on {day}",
                "message": f"Overnight minimum is forecast to drop to {t_min:.1f}°C.",
                "timestamp": day,
            })
        if w_max is not None and w_max >= 50:
            alerts.append({
                "id": f"fc-wind-{day}",
                "source": "forecast",
                "severity": "advisory",
                "metric": "Forecast Wind",
                "value": f"{w_max:.1f} km/h",
                "threshold": "≥ 50 km/h max wind",
                "title": f"Windy conditions forecast on {day}",
                "message": "Maximum sustained winds are forecast to exceed 50 km/h.",
                "timestamp": day,
            })
        if u_max is not None and u_max >= 9 and not any(a["id"].startswith("fc-uv-") for a in alerts):
            alerts.append({
                "id": f"fc-uv-{day}",
                "source": "forecast",
                "severity": "info",
                "metric": "Peak UV",
                "value": f"{u_max:.1f}",
                "threshold": "≥ 9 (WHO Very High)",
                "title": f"Very high UV forecast for {day}",
                "message": "Peak solar UV radiation is expected to reach very high levels.",
                "timestamp": day,
            })

    severity_rank = {"critical": 0, "warning": 1, "advisory": 2, "info": 3}
    source_rank = {"live": 0, "forecast": 1}
    alerts.sort(key=lambda a: (source_rank.get(a["source"], 2), severity_rank.get(a["severity"], 4)))

    # Keep forecast alerts concise (max 4 forecast alerts alongside all live alerts)
    live_alerts = [a for a in alerts if a["source"] == "live"]
    fc_alerts = [a for a in alerts if a["source"] == "forecast"][:4]
    return live_alerts + fc_alerts
