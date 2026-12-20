"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { Compass, MapPin, Maximize2, Minimize2, Minus, Plus, Search } from "lucide-react";
import { SAARTHI_CONFIG } from "../../shared/config";
import type {
  Ambulance,
  Hospital,
  Incident,
  TrafficAlert,
} from "../../shared/types";

import {
  getAwsOrFallbackMapStyle,
  getFallbackMapStyle,
  type MapMode,
} from "@/lib/map-style";

interface PlaceSuggestion {
  label: string;
  subtitle: string;
  lat: number;
  lng: number;
}

interface LiveMapProps {
  ambulances: Ambulance[];
  hospitals: Hospital[];
  activeIncident: Incident | null;
  trafficAlerts: TrafficAlert[];
  acceptedHospitalId: string | null;
  requestedHospitalId: string | null;
  assignedAmbulanceId: string | null;
  awsLocationConfigured: boolean;
  isFullscreenMap?: boolean;
  onToggleFullscreen?: () => void;
  onSetIncidentLocation?: (params: {
    query?: string;
    lat?: number;
    lng?: number;
  }) => void;
}

export function LiveMap({
  ambulances,
  hospitals,
  activeIncident,
  trafficAlerts,
  acceptedHospitalId,
  requestedHospitalId,
  assignedAmbulanceId,
  awsLocationConfigured,
  isFullscreenMap,
  onToggleFullscreen,
  onSetIncidentLocation,
}: LiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const [mapMode, setMapMode] = useState<MapMode>("map");
  const [mapReady, setMapReady] = useState(false);
  const [awsErrorMsg, setAwsErrorMsg] = useState<string | null>(null);
  const [placeQuery, setPlaceQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [pinDropMode, setPinDropMode] = useState(false);
  const pinDropModeRef = useRef(false);
  const onSetLocationRef = useRef(onSetIncidentLocation);
  onSetLocationRef.current = onSetIncidentLocation;
  pinDropModeRef.current = pinDropMode;
  const [activeProvider, setActiveProvider] = useState<
    "aws_v1" | "aws_v2" | "fallback"
  >("fallback");
  const lastFocusedLocRef = useRef<string>("");

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const initial = getAwsOrFallbackMapStyle("map");
    setActiveProvider(initial.provider);

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: initial.style,
      validateStyle: false,
      center: [
        SAARTHI_CONFIG.DEFAULT_CENTER.lng,
        SAARTHI_CONFIG.DEFAULT_CENTER.lat,
      ],
      zoom: SAARTHI_CONFIG.DEFAULT_ZOOM,
    });
    map.on("load", () => setMapReady(true));
    map.on("click", (ev) => {
      if (pinDropModeRef.current && onSetLocationRef.current) {
        onSetLocationRef.current({ lat: ev.lngLat.lat, lng: ev.lngLat.lng });
        setPinDropMode(false);
      }
    });
    map.on("error", (ev) => {
      const msg = (ev?.error as { message?: string } | undefined)?.message || "";
      if (
        initial.provider !== "fallback" &&
        !awsErrorMsg &&
        (msg.includes("403") ||
          msg.includes("404") ||
          msg.includes("400") ||
          msg.includes("Failed to fetch") ||
          msg.includes("style"))
      ) {
        setAwsErrorMsg(
          `AWS Map fallback triggered (${msg.slice(0, 60) || "check region/key"})`
        );
        setActiveProvider("fallback");
        setMapReady(false);
        map.setStyle(getFallbackMapStyle("map"), { validate: false });
        map.once("styledata", () => setMapReady(true));
      }
    });
    mapRef.current = map;

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      markersRef.current.forEach((m) => m.remove());
      markersRef.current.clear();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Live Uber/Rapido-style place autocomplete suggestions
  useEffect(() => {
    const q = placeQuery.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      fetch(`/api/places/suggest?q=${encodeURIComponent(q)}`)
        .then((r) => r.json())
        .then((data: { suggestions?: PlaceSuggestion[] }) => {
          setSuggestions(data.suggestions ?? []);
        })
        .catch(() => setSuggestions([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [placeQuery]);

  const handleModeChange = (mode: MapMode) => {
    setMapMode(mode);
    if (!mapRef.current) return;
    setMapReady(false);
    const next = awsErrorMsg
      ? { style: getFallbackMapStyle(mode), provider: "fallback" as const }
      : getAwsOrFallbackMapStyle(mode);
    setActiveProvider(next.provider);
    mapRef.current.setStyle(next.style, { validate: false });
    mapRef.current.once("styledata", () => setMapReady(true));
  };

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const activeKeys = new Set<string>();

    const hasMissionHighlight = Boolean(
      assignedAmbulanceId || acceptedHospitalId || requestedHospitalId
    );

    // 1. Ambulance markers (assigned unit highlighted prominently)
    for (const amb of ambulances) {
      const key = `amb-${amb.id}`;
      activeKeys.add(key);

      const isAssigned = amb.id === assignedAmbulanceId;
      const isPending = amb.status === "Pending";
      const isActiveUnit =
        isAssigned ||
        isPending ||
        amb.status === "En Route" ||
        amb.status === "At Incident" ||
        amb.status === "Transporting" ||
        amb.status === "Arrived at Hospital";

      const ringColor = isAssigned
        ? "#1d4ed8"
        : isPending
        ? "#f59e0b"
        : amb.status === "Available"
        ? "#16a34a"
        : "#94a3b8";

      const size = isAssigned ? 40 : isPending ? 34 : 22;
      const fontSize = isAssigned ? 18 : isPending ? 15 : 10;
      const labelText = isAssigned
        ? `${amb.callSign} • ASSIGNED (${amb.status})`
        : isPending
        ? `${amb.callSign} • PENDING`
        : "";

      let marker = markersRef.current.get(key);
      if (!marker) {
        const el = document.createElement("div");
        el.innerHTML = `
          <div data-wrap style="display:flex;flex-direction:column;align-items:center;">
            <div data-badge style="width:${size}px;height:${size}px;border-radius:9999px;background:#fff;border:3px solid ${ringColor};box-shadow:${
          isAssigned
            ? "0 0 0 6px rgba(37,99,235,0.28), 0 4px 12px rgba(0,0,0,0.3)"
            : "0 2px 6px rgba(0,0,0,0.22)"
        };display:flex;align-items:center;justify-content:center;font-size:${fontSize}px;">
              🚑
            </div>
            <span data-alabel style="display:${
              labelText ? "inline-block" : "none"
            };margin-top:3px;padding:2px 7px;border-radius:9999px;background:${
          isAssigned ? "#1d4ed8" : "#d97706"
        };color:#fff;font-size:10px;font-weight:800;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.25);">${labelText}</span>
          </div>
        `;
        el.style.zIndex = isAssigned ? "40" : isPending ? "30" : "1";
        marker = new maplibregl.Marker({ element: el })
          .setLngLat([amb.location.lng, amb.location.lat])
          .setPopup(
            new maplibregl.Popup({ offset: 14 }).setHTML(
              `<strong>${amb.callSign} (${amb.type})</strong><br/>Status: ${amb.status}<br/>${amb.areaName}`
            )
          )
          .addTo(map);
        markersRef.current.set(key, marker);
      } else {
        marker.setLngLat([amb.location.lng, amb.location.lat]);
        const root = marker.getElement();
        root.style.zIndex = isAssigned ? "40" : isPending ? "30" : "1";
        root.style.opacity = hasMissionHighlight && !isActiveUnit ? "0.65" : "1";

        const badge = root.querySelector("[data-badge]") as HTMLElement | null;
        if (badge) {
          badge.style.borderColor = ringColor;
          badge.style.width = `${size}px`;
          badge.style.height = `${size}px`;
          badge.style.fontSize = `${fontSize}px`;
          badge.style.boxShadow = isAssigned
            ? "0 0 0 6px rgba(37,99,235,0.28), 0 4px 12px rgba(0,0,0,0.3)"
            : "0 2px 6px rgba(0,0,0,0.22)";
        }

        const alabel = root.querySelector("[data-alabel]") as HTMLElement | null;
        if (alabel) {
          alabel.style.display = labelText ? "inline-block" : "none";
          alabel.style.background = isAssigned ? "#1d4ed8" : "#d97706";
          alabel.textContent = labelText;
        }
      }
    }

    // 2. Hospital markers (assigned/requested hospital highlighted prominently)
    for (const hosp of hospitals) {
      const key = `hosp-${hosp.id}`;
      activeKeys.add(key);
      const isAccepted = hosp.id === acceptedHospitalId;
      const isRequested = !isAccepted && hosp.id === requestedHospitalId;
      const isSelected = isAccepted || isRequested;

      const hBg = isAccepted ? "#059669" : isRequested ? "#d97706" : "#f5f3ff";
      const hColor = isSelected ? "#fff" : "#7c3aed";
      const hBorder = isAccepted ? "#047857" : isRequested ? "#b45309" : "#8b5cf6";
      const hSize = isSelected ? 38 : 24;
      const shortHospName = hosp.name.split("(")[0].trim();
      const hLabel = isAccepted
        ? `${shortHospName} • ASSIGNED`
        : isRequested
        ? `${shortHospName} • REQUESTED`
        : "";

      let marker = markersRef.current.get(key);
      if (!marker) {
        const el = document.createElement("div");
        el.innerHTML = `
          <div style="display:flex;flex-direction:column;align-items:center;">
            <div data-hbadge style="width:${hSize}px;height:${hSize}px;border-radius:8px;background:${hBg};color:${hColor};border:2.5px solid ${hBorder};box-shadow:${
          isSelected
            ? "0 0 0 6px rgba(5,150,105,0.28), 0 4px 12px rgba(0,0,0,0.3)"
            : "0 2px 6px rgba(0,0,0,0.18)"
        };display:flex;align-items:center;justify-content:center;font-weight:800;font-size:${
          isSelected ? 15 : 12
        }px;">
              H
            </div>
            <span data-hlabel style="display:${
              hLabel ? "inline-block" : "none"
            };margin-top:3px;padding:2px 7px;border-radius:9999px;background:${
          isAccepted ? "#059669" : "#d97706"
        };color:#fff;font-size:10px;font-weight:800;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.25);">${hLabel}</span>
          </div>
        `;
        el.style.zIndex = isSelected ? "35" : "2";
        marker = new maplibregl.Marker({ element: el })
          .setLngLat([hosp.location.lng, hosp.location.lat])
          .setPopup(
            new maplibregl.Popup({ offset: 14 }).setHTML(
              `<strong>${hosp.name}</strong><br/>${hosp.areaName}`
            )
          )
          .addTo(map);
        markersRef.current.set(key, marker);
      } else {
        const root = marker.getElement();
        root.style.zIndex = isSelected ? "35" : "2";
        root.style.opacity = hasMissionHighlight && !isSelected ? "0.7" : "1";

        const badge = root.querySelector("[data-hbadge]") as HTMLElement | null;
        if (badge) {
          badge.style.width = `${hSize}px`;
          badge.style.height = `${hSize}px`;
          badge.style.fontSize = `${isSelected ? 15 : 12}px`;
          badge.style.background = hBg;
          badge.style.color = hColor;
          badge.style.borderColor = hBorder;
          badge.style.boxShadow = isSelected
            ? "0 0 0 6px rgba(5,150,105,0.28), 0 4px 12px rgba(0,0,0,0.3)"
            : "0 2px 6px rgba(0,0,0,0.18)";
        }

        const hlabel = root.querySelector("[data-hlabel]") as HTMLElement | null;
        if (hlabel) {
          hlabel.style.display = hLabel ? "inline-block" : "none";
          hlabel.style.background = isAccepted ? "#059669" : "#d97706";
          hlabel.textContent = hLabel;
        }
      }
    }

    if (activeIncident) {
      const key = "active-incident";
      activeKeys.add(key);
      let marker = markersRef.current.get(key);
      if (!marker) {
        const el = document.createElement("div");
        el.innerHTML = `
          <div style="display:flex;flex-direction:column;align-items:center;">
            <div class="incident-pulse" style="width:36px;height:36px;border-radius:9999px;background:#ef4444;border:3px solid #fff;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:15px;">
              !
            </div>
            <span data-ilabel style="margin-top:3px;padding:2px 6px;border-radius:4px;background:#b91c1c;color:#fff;font-size:10px;font-weight:700;white-space:nowrap;">${activeIncident.locationText.split(",")[0]}</span>
          </div>
        `;
        marker = new maplibregl.Marker({ element: el })
          .setLngLat([activeIncident.location.lng, activeIncident.location.lat])
          .setPopup(
            new maplibregl.Popup({ offset: 18 }).setHTML(
              `<strong>Incident (${activeIncident.requiredAmbulanceType})</strong><br/>${activeIncident.locationText}`
            )
          )
          .addTo(map);
        markersRef.current.set(key, marker);
      } else {
        marker.setLngLat([activeIncident.location.lng, activeIncident.location.lat]);
        const ilabel = marker.getElement().querySelector("[data-ilabel]") as HTMLElement | null;
        if (ilabel) ilabel.textContent = activeIncident.locationText.split(",")[0];
      }

      const locKey = `${activeIncident.location.lat},${activeIncident.location.lng}`;
      if (lastFocusedLocRef.current !== locKey) {
        lastFocusedLocRef.current = locKey;
        map.flyTo({
          center: [activeIncident.location.lng, activeIncident.location.lat],
          zoom: 13.4,
        });
      }
    } else {
      lastFocusedLocRef.current = "";
    }

    for (const [key, marker] of markersRef.current.entries()) {
      if (!activeKeys.has(key)) {
        marker.remove();
        markersRef.current.delete(key);
      }
    }
  }, [
    ambulances,
    hospitals,
    activeIncident,
    acceptedHospitalId,
    requestedHospitalId,
    assignedAmbulanceId,
  ]);

  // Draw primary route + alternative bypass route
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const assignedAmb = ambulances.find((a) => a.id === assignedAmbulanceId);
    const primaryCoords =
      assignedAmb?.activeRoute?.map((p) => [p.lng, p.lat]) ?? [];
    const altAlert = trafficAlerts.find(
      (t) => t.ambulanceId === assignedAmbulanceId && t.hasAlternativeRoute
    );
    const altCoords =
      altAlert?.alternativeRouteGeometry.map((p) => [p.lng, p.lat]) ?? [];

    const upsert = (
      id: string,
      color: string,
      width: number,
      coords: number[][],
      dashed = false
    ) => {
      const geojson = {
        type: "FeatureCollection" as const,
        features:
          coords.length >= 2
            ? [
                {
                  type: "Feature" as const,
                  properties: {},
                  geometry: { type: "LineString" as const, coordinates: coords },
                },
              ]
            : [],
      };
      const existing = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
      if (existing) {
        existing.setData(geojson);
      } else {
        map.addSource(id, { type: "geojson", data: geojson });
        map.addLayer({
          id: `${id}-layer`,
          type: "line",
          source: id,
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": color,
            "line-width": width,
            ...(dashed ? { "line-dasharray": [2, 2] } : {}),
          },
        });
      }
    };

    upsert("saarthi-alt-route", "#10b981", 3.5, altCoords, true);
    upsert("saarthi-primary-route", "#2563eb", 4.5, primaryCoords, false);
  }, [ambulances, assignedAmbulanceId, trafficAlerts, mapReady]);

  return (
    <div className="relative w-full h-full bg-slate-100">
      <div ref={containerRef} className="w-full h-full" />

      {/* Top-Left Map / Satellite Toggle */}
      <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
        <div className="flex items-center bg-white rounded-lg shadow-md border border-slate-200 p-0.5">
          <button
            onClick={() => handleModeChange("map")}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md ${
              mapMode === "map"
                ? "bg-blue-600 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Map
          </button>
          <button
            onClick={() => handleModeChange("satellite")}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md ${
              mapMode === "satellite"
                ? "bg-blue-600 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Satellite
          </button>
        </div>

        <div className="px-2.5 py-1.5 rounded-lg bg-white/95 shadow border border-slate-200 text-[11px] font-medium text-slate-700 hidden sm:block">
          {awsErrorMsg
            ? `● ${awsErrorMsg}`
            : activeProvider === "aws_v2"
            ? "● Amazon Location v2 Live"
            : activeProvider === "aws_v1"
            ? "● Amazon Location v1 Map Live"
            : awsLocationConfigured
            ? "● Amazon Location Ready"
            : "● Local Map Sim (Add AWS Key in .env)"}
        </div>

        {onSetIncidentLocation && (
          <div className="relative flex items-center gap-1.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (placeQuery.trim()) {
                  onSetIncidentLocation({ query: placeQuery.trim() });
                  setSuggestions([]);
                }
              }}
              className="flex items-center bg-white rounded-lg shadow-md border border-slate-200 px-2.5 py-1.5"
            >
              <Search className="w-3.5 h-3.5 text-slate-400 mr-1.5 shrink-0" />
              <input
                value={placeQuery}
                onChange={(e) => setPlaceQuery(e.target.value)}
                placeholder="Search pickup/incident location..."
                className="text-xs text-slate-800 w-44 sm:w-56 focus:outline-none"
              />
            </form>

            <button
              type="button"
              onClick={() => setPinDropMode((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg shadow-md border text-xs font-semibold flex items-center gap-1 ${
                pinDropMode
                  ? "bg-rose-600 text-white border-rose-600 animate-pulse"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
              title="Click anywhere on the map to drop the incident pin"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>{pinDropMode ? "Click Map..." : "Pin on Map"}</span>
            </button>

            {suggestions.length > 0 && (
              <div className="absolute top-10 left-0 w-72 bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden z-30">
                {suggestions.map((item, idx) => (
                  <button
                    key={`${item.label}-${idx}`}
                    type="button"
                    onClick={() => {
                      setPlaceQuery(item.label);
                      setSuggestions([]);
                      onSetIncidentLocation({
                        query: `${item.label}, ${item.subtitle}`,
                        lat: item.lat,
                        lng: item.lng,
                      });
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-blue-50 border-b last:border-b-0 border-slate-100 flex items-start gap-2"
                  >
                    <MapPin className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {item.label}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {item.subtitle}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Top-Right Fullscreen + Recenter */}
      <div className="absolute top-3 right-3 z-10 flex items-center gap-2">
        {onToggleFullscreen && (
          <button
            onClick={onToggleFullscreen}
            title={isFullscreenMap ? "Exit Fullscreen Map" : "Fullscreen Map"}
            className="px-2.5 h-9 bg-white rounded-lg shadow-md border border-slate-200 flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {isFullscreenMap ? (
              <>
                <Minimize2 className="w-4 h-4" />
                <span>Exit Fullscreen</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-4 h-4" />
                <span>Fullscreen</span>
              </>
            )}
          </button>
        )}
        <button
          onClick={() => {
            const c = activeIncident?.location ?? SAARTHI_CONFIG.DEFAULT_CENTER;
            mapRef.current?.flyTo({
              center: [c.lng, c.lat],
              zoom: SAARTHI_CONFIG.DEFAULT_ZOOM,
            });
          }}
          title="Recenter Map"
          className="w-9 h-9 bg-white rounded-lg shadow-md border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50"
        >
          <Compass className="w-4 h-4" />
        </button>
      </div>

      {/* Bottom-Left Zoom Controls */}
      <div className="absolute bottom-5 left-3 z-10 flex flex-col bg-white rounded-lg shadow-md border border-slate-200 overflow-hidden">
        <button
          onClick={() => mapRef.current?.zoomIn()}
          className="w-9 h-9 flex items-center justify-center text-slate-700 hover:bg-slate-50 border-b border-slate-200"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          onClick={() => mapRef.current?.zoomOut()}
          className="w-9 h-9 flex items-center justify-center text-slate-700 hover:bg-slate-50"
        >
          <Minus className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
