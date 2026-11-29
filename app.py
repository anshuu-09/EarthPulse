
from flask import Flask, render_template, request, jsonify
import requests

app = Flask(__name__)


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

        # Current weather and 7-day forecast
        weather_url = "https://api.open-meteo.com/v1/forecast"

        weather_params = {
            "latitude": lat,
            "longitude": lon,
            "current": "temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code",
            "daily": "temperature_2m_max,temperature_2m_min,weather_code",
            "forecast_days": 7,
            "timezone": "auto"
        }

        weather_response = requests.get(
            weather_url,
            params=weather_params,
            timeout=15
        )

        weather_response.raise_for_status()
        weather_data = weather_response.json()

        # Current air quality
        air_url = "https://air-quality-api.open-meteo.com/v1/air-quality"

        air_params = {
            "latitude": lat,
            "longitude": lon,
"current": "european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,sulphur_dioxide,carbon_monoxide",
            "timezone": "auto"
        }

        air_response = requests.get(
            air_url,
            params=air_params,
            timeout=15
        )

        air_response.raise_for_status()
        air_data = air_response.json()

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

    except requests.RequestException as error:
        print("API Error:", error)

        return jsonify({
            "success": False,
            "error": "Unable to retrieve environmental data."
        }), 502


if __name__ == "__main__":
    app.run(debug=True)
