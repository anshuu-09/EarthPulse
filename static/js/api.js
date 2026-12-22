// Backend API client for EarthPulse Flask endpoints.

async function requestJson(url, timeoutMs = 32000, retries = 1) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }
      return data;
    } catch (err) {
      lastErr = err.name === "AbortError" ? new Error("Request timed out. Please try again.") : err;
      if (attempt < retries && (err.name === "AbortError" || err.name === "TypeError")) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      throw lastErr;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

export function fetchEnvironment(lat, lon) {
  return requestJson(`/api/environment?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, 32000, 1);
}

export function fetchHistory(lat, lon, days = 14) {
  return requestJson(`/api/history?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&days=${days}`, 32000, 0);
}

export function fetchSearch(query, count = 6) {
  return requestJson(`/api/search?q=${encodeURIComponent(query)}&count=${count}`, 15000, 0);
}

export function fetchReverse(lat, lon) {
  return requestJson(`/api/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, 12000, 0);
}

export function fetchFeatured() {
  return requestJson(`/api/featured`, 32000, 1);
}

export function fetchCompare(locations) {
  const encoded = locations.map((loc) => `${loc.lat},${loc.lon}`).join("|");
  return requestJson(`/api/compare?locations=${encodeURIComponent(encoded)}`, 35000, 1);
}

export function fetchRadar() {
  return requestJson(`/api/radar`, 15000, 0);
}

export function fetchHealth() {
  return requestJson(`/api/health`, 8000, 0);
}

export function getReportUrl(lat, lon, name, format) {
  return `/api/report?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&name=${encodeURIComponent(name)}&format=${encodeURIComponent(format)}`;
}
