// Backend API client for EarthPulse Flask endpoints.

async function requestJson(url, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.error || `Request failed (${res.status})`;
      throw new Error(msg);
    }
    return data;
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error("Request timed out. Please try again.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function fetchEnvironment(lat, lon) {
  return requestJson(`/api/environment?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`);
}

export function fetchHistory(lat, lon, days = 14) {
  return requestJson(`/api/history?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&days=${days}`);
}

export function fetchSearch(query, count = 6) {
  return requestJson(`/api/search?q=${encodeURIComponent(query)}&count=${count}`, 12000);
}

export function fetchReverse(lat, lon) {
  return requestJson(`/api/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, 10000);
}

export function fetchFeatured() {
  return requestJson(`/api/featured`, 20000);
}

export function fetchCompare(locations) {
  const encoded = locations.map((loc) => `${loc.lat},${loc.lon}`).join("|");
  return requestJson(`/api/compare?locations=${encodeURIComponent(encoded)}`, 25000);
}

export function fetchRadar() {
  return requestJson(`/api/radar`, 10000);
}

export function fetchHealth() {
  return requestJson(`/api/health`, 6000);
}

export function getReportUrl(lat, lon, name, format) {
  return `/api/report?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&name=${encodeURIComponent(name)}&format=${encodeURIComponent(format)}`;
}
