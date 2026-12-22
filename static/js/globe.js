// Interactive 3D Earth (CesiumJS) + Dark 2D Map (Leaflet) visualization controller.

import { escapeHtml, getAqiStyle } from "./constants.js";

function createAqiPinSvg(aqi, color, ink = "#ffffff", isActive = false) {
  const label = aqi != null && Number.isFinite(Number(aqi)) ? Math.round(Number(aqi)) : "·";
  const ring = isActive
    ? `<circle cx="24" cy="24" r="22" fill="none" stroke="#2dd4bf" stroke-width="2.5" opacity="0.95"/>`
    : "";
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">
      ${ring}
      <circle cx="24" cy="24" r="17" fill="${color}" stroke="#070d18" stroke-width="2.5"/>
      <text x="24" y="29" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="13" font-weight="800" fill="${ink}">${label}</text>
    </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

export function createEarthController({ onSelectLocation, onHoverCoords }) {
  let globeViewer = null;
  let cesiumSatelliteLayer = null;
  let cesiumDarkLayer = null;
  let cesiumRadarLayer = null;
  let cesiumSelectedEntity = null;
  const cesiumStationEntities = [];

  let streetMap = null;
  let leafletMarker = null;
  let leafletSatLayer = null;
  let leafletDarkLayer = null;
  let leafletRadarLayer = null;
  let leafletStationsGroup = null;

  let currentMode = "globe";
  let baseStyle = "satellite"; // "satellite" | "dark"
  let markersVisible = true;
  let radarVisible = false;
  let radarTileUrl = null;
  let lightingEnabled = false;
  let lastCoords = { lat: 51.5072, lon: -0.1276, name: "London, United Kingdom" };

  function initGlobe() {
    const el = document.getElementById("globeViz");
    if (!el || typeof Cesium === "undefined") {
      console.warn("CesiumJS unavailable; switching to 2D Map.");
      setMode("map");
      return;
    }

    try {
      globeViewer = new Cesium.Viewer(el, {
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
        requestRenderMode: false,
      });

      const scene = globeViewer.scene;
      scene.backgroundColor = Cesium.Color.fromCssColorString("#050a16");
      scene.globe.baseColor = Cesium.Color.fromCssColorString("#09192e");
      scene.globe.enableLighting = lightingEnabled;
      scene.skyAtmosphere.show = true;
      scene.skyAtmosphere.hueShift = -0.02;
      scene.skyAtmosphere.saturationShift = 0.1;
      scene.skyAtmosphere.brightnessShift = 0.06;

      cesiumSatelliteLayer = globeViewer.imageryLayers.addImageryProvider(
        new Cesium.UrlTemplateImageryProvider({
          url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
          credit: "Imagery © Esri",
          maximumLevel: 19,
        })
      );

      cesiumDarkLayer = globeViewer.imageryLayers.addImageryProvider(
        new Cesium.UrlTemplateImageryProvider({
          url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
          credit: "Basemap © Esri",
          maximumLevel: 16,
        })
      );
      cesiumDarkLayer.show = false;

      globeViewer.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(22, 20, 19000000),
      });

      const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);

      handler.setInputAction((movement) => {
        const picked = scene.pick(movement.position);
        if (Cesium.defined(picked) && picked.id && picked.id.epData) {
          const d = picked.id.epData;
          onSelectLocation(d.lat, d.lon, d.name, { fromPin: true });
          return;
        }
        const cartesian = globeViewer.camera.pickEllipsoid(movement.position, scene.globe.ellipsoid);
        if (!cartesian) return;
        const carto = Cesium.Cartographic.fromCartesian(cartesian);
        onSelectLocation(Cesium.Math.toDegrees(carto.latitude), Cesium.Math.toDegrees(carto.longitude), null);
      }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

      handler.setInputAction((movement) => {
        const cartesian = globeViewer.camera.pickEllipsoid(movement.endPosition, scene.globe.ellipsoid);
        if (cartesian && onHoverCoords) {
          const carto = Cesium.Cartographic.fromCartesian(cartesian);
          onHoverCoords(Cesium.Math.toDegrees(carto.latitude), Cesium.Math.toDegrees(carto.longitude));
        }
      }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

      window.addEventListener("resize", () => {
        if (globeViewer) globeViewer.resize();
      });
    } catch (err) {
      console.error("Cesium initialization failed:", err);
      setMode("map");
    }
  }

  function initMap() {
    const el = document.getElementById("streetMap");
    if (!el || typeof L === "undefined") return;

    try {
      streetMap = L.map(el, { zoomControl: false, worldCopyJump: true }).setView([20, 10], 2);

      leafletDarkLayer = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
        maxZoom: 16,
        attribution: "Basemap &copy; Esri",
      });
      leafletSatLayer = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
        maxZoom: 19,
        attribution: "Tiles &copy; Esri",
      });
      leafletSatLayer.addTo(streetMap);

      leafletStationsGroup = L.layerGroup().addTo(streetMap);

      leafletMarker = L.circleMarker([lastCoords.lat, lastCoords.lon], {
        radius: 9,
        color: "#070d18",
        weight: 3,
        fillColor: "#2dd4bf",
        fillOpacity: 1,
      }).addTo(streetMap);

      streetMap.on("click", (evt) => {
        onSelectLocation(evt.latlng.lat, evt.latlng.lng, null);
      });

      streetMap.on("mousemove", (evt) => {
        if (onHoverCoords) onHoverCoords(evt.latlng.lat, evt.latlng.lng);
      });

      setTimeout(() => streetMap.invalidateSize(), 250);
    } catch (err) {
      console.error("Leaflet initialization failed:", err);
    }
  }

  function init() {
    initGlobe();
    initMap();
  }

  function setMode(mode) {
    currentMode = mode;
    const globeEl = document.getElementById("globeViz");
    const mapEl = document.getElementById("streetMap");
    const globeBtn = document.getElementById("modeGlobeBtn");
    const mapBtn = document.getElementById("modeMapBtn");

    if (mode === "map") {
      globeEl?.classList.remove("is-visible");
      mapEl?.classList.add("is-visible");
      globeBtn?.classList.remove("is-active");
      globeBtn?.setAttribute("aria-selected", "false");
      mapBtn?.classList.add("is-active");
      mapBtn?.setAttribute("aria-selected", "true");
      if (streetMap) {
        setTimeout(() => {
          streetMap.invalidateSize();
          streetMap.setView([lastCoords.lat, lastCoords.lon], Math.max(streetMap.getZoom(), 4));
        }, 120);
      }
    } else {
      mapEl?.classList.remove("is-visible");
      globeEl?.classList.add("is-visible");
      mapBtn?.classList.remove("is-active");
      mapBtn?.setAttribute("aria-selected", "false");
      globeBtn?.classList.add("is-active");
      globeBtn?.setAttribute("aria-selected", "true");
      if (globeViewer) setTimeout(() => globeViewer.resize(), 120);
    }
  }

  function focusLocation(lat, lon, name, aqi = null, { fly = true } = {}) {
    lastCoords = { lat, lon, name };
    const st = getAqiStyle(aqi, "eu");

    if (globeViewer && typeof Cesium !== "undefined") {
      if (cesiumSelectedEntity) {
        globeViewer.entities.remove(cesiumSelectedEntity);
      }
      cesiumSelectedEntity = globeViewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(lon, lat),
        billboard: {
          image: createAqiPinSvg(aqi, st.color, st.ink, true),
          width: 44,
          height: 44,
          verticalOrigin: Cesium.VerticalOrigin.CENTER,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: (name || "Selected").split(",")[0],
          font: "600 13px Inter, sans-serif",
          fillColor: Cesium.Color.fromCssColorString("#eef2f7"),
          outlineColor: Cesium.Color.fromCssColorString("#070d18"),
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -32),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
      cesiumSelectedEntity.epData = { lat, lon, name };

      if (fly) {
        globeViewer.camera.flyTo({
          destination: Cesium.Cartesian3.fromDegrees(lon, lat, 3400000),
          duration: 1.8,
        });
      }
    }

    if (streetMap && leafletMarker) {
      leafletMarker.setLatLng([lat, lon]);
      leafletMarker.setStyle({ fillColor: st.color });
      leafletMarker.bindPopup(
        `<strong>${escapeHtml(name || "Selected location")}</strong><br>EU AQI: ${aqi != null ? Math.round(aqi) : "--"} (${st.label})`
      );
      if (fly && currentMode === "map") {
        streetMap.flyTo([lat, lon], 8, { duration: 1.2 });
      }
    }
  }

  function setStationMarkers(stations) {
    if (globeViewer && typeof Cesium !== "undefined") {
      cesiumStationEntities.forEach((ent) => globeViewer.entities.remove(ent));
      cesiumStationEntities.length = 0;

      (stations || []).forEach((s) => {
        const st = getAqiStyle(s.european_aqi, "eu");
        const ent = globeViewer.entities.add({
          show: markersVisible,
          position: Cesium.Cartesian3.fromDegrees(s.lon, s.lat),
          billboard: {
            image: createAqiPinSvg(s.european_aqi, st.color, st.ink, false),
            width: 30,
            height: 30,
            verticalOrigin: Cesium.VerticalOrigin.CENTER,
            disableDepthTestDistance: 1.5e7,
          },
          label: {
            text: s.short || s.name,
            font: "600 11px Inter, sans-serif",
            fillColor: Cesium.Color.fromCssColorString("#e2e8f0"),
            outlineColor: Cesium.Color.fromCssColorString("#070d18"),
            outlineWidth: 3,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            pixelOffset: new Cesium.Cartesian2(0, -23),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 1.4e7),
          },
        });
        ent.epData = { lat: s.lat, lon: s.lon, name: s.name };
        cesiumStationEntities.push(ent);
      });
    }

    if (streetMap && leafletStationsGroup) {
      leafletStationsGroup.clearLayers();
      (stations || []).forEach((s) => {
        const st = getAqiStyle(s.european_aqi, "eu");
        const icon = L.divIcon({
          className: "ep-leaflet-pin",
          html: `<div style="width:28px;height:28px;border-radius:50%;background:${st.color};border:2px solid #070d18;color:${st.ink};display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;box-shadow:0 3px 10px rgba(0,0,0,0.45);">${s.european_aqi != null ? Math.round(s.european_aqi) : "·"}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        });
        const m = L.marker([s.lat, s.lon], { icon }).on("click", () => {
          onSelectLocation(s.lat, s.lon, s.name, { fromPin: true });
        });
        m.bindTooltip(`${s.short}: AQI ${s.european_aqi != null ? Math.round(s.european_aqi) : "--"} (${st.label})`, { direction: "top", offset: [0, -14] });
        leafletStationsGroup.addLayer(m);
      });
      if (!markersVisible) streetMap.removeLayer(leafletStationsGroup);
    }
  }

  function toggleMarkers() {
    markersVisible = !markersVisible;
    cesiumStationEntities.forEach((ent) => {
      ent.show = markersVisible;
    });
    if (streetMap && leafletStationsGroup) {
      if (markersVisible) leafletStationsGroup.addTo(streetMap);
      else streetMap.removeLayer(leafletStationsGroup);
    }
    return markersVisible;
  }

  function setRadarOverlay(tileUrl, enabled) {
    radarTileUrl = tileUrl || radarTileUrl;
    radarVisible = Boolean(enabled && radarTileUrl);

    if (globeViewer && typeof Cesium !== "undefined") {
      if (cesiumRadarLayer) {
        globeViewer.imageryLayers.remove(cesiumRadarLayer, true);
        cesiumRadarLayer = null;
      }
      if (radarVisible) {
        cesiumRadarLayer = globeViewer.imageryLayers.addImageryProvider(
          new Cesium.UrlTemplateImageryProvider({
            url: radarTileUrl,
            maximumLevel: 7,
            credit: "Radar © RainViewer",
          })
        );
        cesiumRadarLayer.alpha = 0.62;
      }
    }

    if (streetMap) {
      if (leafletRadarLayer) {
        streetMap.removeLayer(leafletRadarLayer);
        leafletRadarLayer = null;
      }
      if (radarVisible) {
        leafletRadarLayer = L.tileLayer(radarTileUrl, {
          maxZoom: 12,
          maxNativeZoom: 7,
          opacity: 0.6,
          attribution: "Radar &copy; RainViewer",
        }).addTo(streetMap);
      }
    }
    return radarVisible;
  }

  function toggleBaseStyle() {
    baseStyle = baseStyle === "satellite" ? "dark" : "satellite";
    if (cesiumSatelliteLayer && cesiumDarkLayer) {
      cesiumSatelliteLayer.show = baseStyle === "satellite";
      cesiumDarkLayer.show = baseStyle === "dark";
    }
    if (streetMap && leafletSatLayer && leafletDarkLayer) {
      if (baseStyle === "satellite") {
        streetMap.removeLayer(leafletDarkLayer);
        leafletSatLayer.addTo(streetMap);
      } else {
        streetMap.removeLayer(leafletSatLayer);
        leafletDarkLayer.addTo(streetMap);
      }
      if (leafletRadarLayer) leafletRadarLayer.bringToFront();
    }
    return baseStyle;
  }

  function toggleLighting() {
    lightingEnabled = !lightingEnabled;
    if (globeViewer) globeViewer.scene.globe.enableLighting = lightingEnabled;
    return lightingEnabled;
  }

  function zoomIn() {
    if (currentMode === "map" && streetMap) {
      streetMap.zoomIn();
    } else if (globeViewer) {
      const dist = globeViewer.camera.positionCartographic.height;
      globeViewer.camera.zoomIn(Math.max(dist * 0.35, 120000));
    }
  }

  function zoomOut() {
    if (currentMode === "map" && streetMap) {
      streetMap.zoomOut();
    } else if (globeViewer) {
      const dist = globeViewer.camera.positionCartographic.height;
      globeViewer.camera.zoomOut(Math.min(dist * 0.6, 12000000));
    }
  }

  function resetView() {
    if (currentMode === "map" && streetMap) {
      streetMap.flyTo([20, 10], 2, { duration: 1.0 });
    } else if (globeViewer && typeof Cesium !== "undefined") {
      globeViewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(22, 20, 19000000),
        duration: 1.4,
      });
    }
  }

  return {
    init,
    setMode,
    focusLocation,
    setStationMarkers,
    toggleMarkers,
    setRadarOverlay,
    toggleBaseStyle,
    toggleLighting,
    zoomIn,
    zoomOut,
    resetView,
    getMode: () => currentMode,
  };
}
