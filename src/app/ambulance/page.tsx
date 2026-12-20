"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import maplibregl from "maplibre-gl";
import {
  AlertTriangle,
  Ambulance as AmbulanceIcon,
  CheckCircle2,
  Clock,
  LogOut,
  MapPin,
  Navigation,
  Route,
  XCircle,
} from "lucide-react";
import { SAARTHI_CONFIG } from "@shared/config";
import { getAwsOrFallbackMapStyle, getFallbackMapStyle } from "@/lib/map-style";
import { useSaarthiSocket } from "@/hooks/useSaarthiSocket";

export default function AmbulanceMobileAppPage() {
  const router = useRouter();
  const {
    snapshot,
    connected,
    ambulanceRespond,
    ambulanceStartTransport,
    ambulanceCompleteHandover,
    switchAlternativeRoute,
    familyOverrideHospital,
  } = useSaarthiSocket();
  const [ambulanceId, setAmbulanceId] = useState("AMD-AMB-001");
  const [dismissedPopup, setDismissedPopup] = useState(false);
  const [overrideHospitalChoice, setOverrideHospitalChoice] = useState("");

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ambMarkerRef = useRef<maplibregl.Marker | null>(null);
  const destMarkerRef = useRef<maplibregl.Marker | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d: { user?: { role?: string; entityId?: string } | null }) => {
        if (d.user?.role === "ambulance" && d.user.entityId) {
          setAmbulanceId(d.user.entityId);
        }
      })
      .catch(() => {});
  }, []);

  const currentAmb = snapshot?.ambulances.find((a) => a.id === ambulanceId);
  const activeIncident = snapshot?.activeIncident ?? null;
  const dispatch = snapshot?.dispatch;

  const isPendingForMe =
    Boolean(activeIncident) && dispatch?.pendingAmbulanceId === ambulanceId;

  const isAssignedToMe =
    Boolean(activeIncident) &&
    dispatch?.assignedAmbulanceId === ambulanceId &&
    (currentAmb?.status === "En Route" ||
      currentAmb?.status === "At Incident" ||
      currentAmb?.status === "Transporting" ||
      currentAmb?.status === "Arrived at Hospital");

  const myTrafficAlert = snapshot?.trafficAlerts.find(
    (t) => t.ambulanceId === ambulanceId && t.status === "active"
  );

  // Feature 2: Live GPS Route on Mobile Map
  useEffect(() => {
    if (!isAssignedToMe || !mapContainerRef.current) {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        ambMarkerRef.current = null;
        destMarkerRef.current = null;
      }
      return;
    }

    if (!mapRef.current) {
      const center = currentAmb?.location ?? SAARTHI_CONFIG.DEFAULT_CENTER;
      const chosen = getAwsOrFallbackMapStyle("map");
      const map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: chosen.style,
        validateStyle: false,
        center: [center.lng, center.lat],
        zoom: 13.2,
      });
      map.on("error", () => {
        if (chosen.provider !== "fallback") {
          map.setStyle(getFallbackMapStyle("map"), { validate: false });
        }
      });

      map.on("load", () => {
        const coords =
          currentAmb?.activeRoute?.map((p) => [p.lng, p.lat]) ?? [];
        map.addSource("crew-route", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features:
              coords.length >= 2
                ? [
                    {
                      type: "Feature",
                      properties: {},
                      geometry: { type: "LineString", coordinates: coords },
                    },
                  ]
                : [],
          },
        });
        map.addLayer({
          id: "crew-route-line",
          type: "line",
          source: "crew-route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#2563eb", "line-width": 5 },
        });
      });

      mapRef.current = map;
    }

    const map = mapRef.current;

    if (currentAmb) {
      if (!ambMarkerRef.current) {
        const el = document.createElement("div");
        el.innerHTML = `<div style="width:34px;height:34px;border-radius:9999px;background:#fff;border:3px solid #2563eb;display:flex;align-items:center;justify-content:center;font-size:16px;">🚑</div>`;
        ambMarkerRef.current = new maplibregl.Marker({ element: el })
          .setLngLat([currentAmb.location.lng, currentAmb.location.lat])
          .addTo(map);
      } else {
        ambMarkerRef.current.setLngLat([
          currentAmb.location.lng,
          currentAmb.location.lat,
        ]);
      }

      const routeSrc = map.getSource("crew-route") as
        | maplibregl.GeoJSONSource
        | undefined;
      if (routeSrc && currentAmb.activeRoute && currentAmb.activeRoute.length >= 2) {
        routeSrc.setData({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: {
                type: "LineString",
                coordinates: currentAmb.activeRoute.map((p) => [p.lng, p.lat]),
              },
            },
          ],
        });
      }
      map.panTo([currentAmb.location.lng, currentAmb.location.lat]);
    }

    if (activeIncident) {
      const dest =
        currentAmb?.status === "Transporting" &&
        snapshot?.hospitals.find((h) => h.id === dispatch?.acceptedHospitalId)
          ?.location
          ? snapshot.hospitals.find((h) => h.id === dispatch?.acceptedHospitalId)!
              .location
          : activeIncident.location;

      if (!destMarkerRef.current) {
        const el = document.createElement("div");
        el.innerHTML = `<div class="incident-pulse" style="width:28px;height:28px;border-radius:9999px;background:#ef4444;border:2px solid #fff;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:12px;">!</div>`;
        destMarkerRef.current = new maplibregl.Marker({ element: el })
          .setLngLat([dest.lng, dest.lat])
          .addTo(map);
      } else {
        destMarkerRef.current.setLngLat([dest.lng, dest.lat]);
      }
    }
  }, [isAssignedToMe, currentAmb, activeIncident, dispatch, snapshot?.hospitals]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-0 sm:p-4">
      {/* Mobile Phone Frame */}
      <div className="w-full sm:max-w-[400px] h-screen sm:h-[780px] bg-slate-50 sm:rounded-[34px] sm:border-[6px] sm:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Mobile App Header */}
        <header className="bg-slate-900 text-white px-4 py-3.5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center">
              <AmbulanceIcon className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="text-xs font-bold leading-tight">
                {ambulanceId} ({currentAmb?.type || "ALS"})
              </div>
              <div className="text-[10px] text-slate-300">
                {connected ? "● Crew Online" : "Connecting..."} •{" "}
                {currentAmb?.status || "Available"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {snapshot && (
              <select
                value={ambulanceId}
                onChange={(e) => setAmbulanceId(e.target.value)}
                className="rounded bg-slate-800 text-white text-[10px] px-1.5 py-1 border border-slate-700 max-w-[105px]"
              >
                {snapshot.ambulances.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.id} ({a.type}) — {a.status}
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={handleLogout}
              className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
              title="Logout"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Mobile Body */}
        <main className="flex-1 overflow-y-auto p-3.5 space-y-3 flex flex-col">
          {/* Quick Switch Banner when Call Center dispatches another unit during demo */}
          {dispatch?.pendingAmbulanceId &&
            dispatch.pendingAmbulanceId !== ambulanceId && (
              <button
                onClick={() => setAmbulanceId(dispatch.pendingAmbulanceId!)}
                className="w-full rounded-xl bg-amber-100 border border-amber-300 px-3 py-2 text-[11px] font-bold text-amber-900 flex items-center justify-between hover:bg-amber-200"
              >
                <span>
                  Dispatch sent to {dispatch.pendingAmbulanceId} ({dispatch.secondsRemaining}s)
                </span>
                <span className="underline">Switch View →</span>
              </button>
            )}

          {/* Feature 1: Incoming Dispatch Request */}
          {isPendingForMe && activeIncident && (
            <div className="bg-white rounded-2xl border-2 border-amber-400 p-4 shadow-md space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-rose-600 uppercase">
                  New Emergency Request
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-xs font-bold flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {dispatch?.secondsRemaining}s
                </span>
              </div>

              <div className="space-y-1.5 text-xs bg-slate-50 rounded-xl p-3 border border-slate-200">
                <div className="flex items-start gap-1.5">
                  <MapPin className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-slate-900">
                      {activeIncident.locationText}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {activeIncident.situationSummary}
                    </div>
                  </div>
                </div>
                <div className="text-[11px] text-slate-600 pt-1 border-t border-slate-200">
                  <strong>Severity:</strong> {activeIncident.severity.toUpperCase()}{" "}
                  • <strong>Patients:</strong> {activeIncident.patientCount}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={() => ambulanceRespond(ambulanceId, "accept")}
                  className="py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Accept</span>
                </button>
                <button
                  onClick={() => ambulanceRespond(ambulanceId, "decline")}
                  className="py-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <XCircle className="w-4 h-4" />
                  <span>Decline</span>
                </button>
              </div>
            </div>
          )}

          {/* Feature 3: Traffic Control AI Popup */}
          {isAssignedToMe && myTrafficAlert && !dismissedPopup && (
            <div
              className={`rounded-2xl p-3.5 border shadow-sm space-y-2 ${
                myTrafficAlert.hasTraffic
                  ? "bg-amber-50 border-amber-300"
                  : "bg-emerald-50 border-emerald-300"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 ${
                      myTrafficAlert.hasTraffic
                        ? "text-amber-600"
                        : "text-emerald-600"
                    }`}
                  />
                  <span>Traffic Control AI Alert</span>
                </div>
                <button
                  onClick={() => setDismissedPopup(true)}
                  className="text-[10px] text-slate-500 underline"
                >
                  Hide
                </button>
              </div>

              <p className="text-[11px] text-slate-800 font-medium">
                {myTrafficAlert.advisoryMessage}
              </p>
              <p className="text-[11px] text-slate-700 flex items-center gap-1.5">
                <Route className="w-3.5 h-3.5 shrink-0 text-blue-600" />
                <span>{myTrafficAlert.alternativeSummary}</span>
              </p>

              {myTrafficAlert.hasAlternativeRoute &&
                !myTrafficAlert.usingAlternativeRoute && (
                  <button
                    onClick={() => switchAlternativeRoute(ambulanceId)}
                    className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold"
                  >
                    Switch to Faster Alternative Route
                  </button>
                )}
            </div>
          )}

          {/* Feature 2: Live GPS Route Navigation */}
          {isAssignedToMe && activeIncident ? (
            <div className="flex-1 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col min-h-[380px]">
              <div className="bg-blue-600 text-white px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="font-bold flex items-center gap-1.5">
                  <Navigation className="w-4 h-4" />
                  {currentAmb?.status === "Arrived at Hospital"
                    ? "Arrived at Hospital"
                    : currentAmb?.status === "Transporting"
                    ? "Heading to Hospital"
                    : currentAmb?.status === "At Incident"
                    ? "At Incident Scene"
                    : "Heading to Incident"}
                </span>
                <span className="font-semibold">
                  {currentAmb?.status === "Arrived at Hospital"
                    ? "Arrived"
                    : "Live GPS"}
                </span>
              </div>

              <div ref={mapContainerRef} className="flex-1 w-full min-h-[240px]" />

              <div className="p-3 bg-slate-50 border-t border-slate-200 space-y-2 text-[11px] text-slate-700">
                <div>
                  <strong>Target:</strong>{" "}
                  {currentAmb?.status === "Transporting" ||
                  currentAmb?.status === "Arrived at Hospital"
                    ? snapshot?.hospitals.find(
                        (h) =>
                          h.id ===
                          (dispatch?.acceptedHospitalId ||
                            dispatch?.requestedHospitalId)
                      )?.name || "Assigned Hospital"
                    : activeIncident.locationText}
                </div>

                {currentAmb?.status === "At Incident" && (
                  <button
                    onClick={() => ambulanceStartTransport(ambulanceId)}
                    disabled={
                      !dispatch?.acceptedHospitalId &&
                      !dispatch?.requestedHospitalId
                    }
                    className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-bold"
                  >
                    {dispatch?.acceptedHospitalId || dispatch?.requestedHospitalId
                      ? "Patient Loaded -> Start Drive to Hospital"
                      : "Waiting for Call Center Hospital Selection..."}
                  </button>
                )}

                {currentAmb?.status === "Arrived at Hospital" && (
                  <button
                    onClick={() => ambulanceCompleteHandover(ambulanceId)}
                    className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold"
                  >
                    Complete Handover & Mark Available
                  </button>
                )}

                {snapshot &&
                  snapshot.hospitals.length > 0 &&
                  currentAmb?.status !== "Arrived at Hospital" && (
                    <div className="pt-2 border-t border-slate-200 space-y-1.5">
                      <div className="text-[10px] font-bold text-slate-600 uppercase">
                        Change Assigned Hospital (Updates Everywhere)
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          value={
                            overrideHospitalChoice ||
                            dispatch?.acceptedHospitalId ||
                            dispatch?.requestedHospitalId ||
                            ""
                          }
                          onChange={(e) =>
                            setOverrideHospitalChoice(e.target.value)
                          }
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-medium"
                        >
                          <option value="" disabled>
                            Select new destination hospital...
                          </option>
                          {[
                            ...snapshot.hospitalMatches.map((m) => m.hospital),
                            ...snapshot.hospitals.filter(
                              (h) =>
                                !snapshot.hospitalMatches.some(
                                  (m) => m.hospital.id === h.id
                                )
                            ),
                          ].map((h) => (
                            <option key={h.id} value={h.id}>
                              {h.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            const targetId =
                              overrideHospitalChoice ||
                              dispatch?.acceptedHospitalId ||
                              dispatch?.requestedHospitalId;
                            if (targetId) {
                              familyOverrideHospital(targetId);
                              setOverrideHospitalChoice("");
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-bold shrink-0"
                        >
                          Change
                        </button>
                      </div>
                    </div>
                  )}
              </div>
            </div>
          ) : (
            !isPendingForMe && (
              <div className="flex-1 bg-white rounded-2xl border border-slate-200 p-8 flex flex-col items-center justify-center text-center space-y-2">
                <AmbulanceIcon className="w-10 h-10 text-slate-300" />
                <div className="text-xs font-bold text-slate-800">
                  Ready for Dispatch ({currentAmb?.areaName})
                </div>
                <p className="text-[11px] text-slate-500">
                  When the Call Center sends a request to{" "}
                  <strong>{ambulanceId}</strong>, you will receive the alert
                  and live route here.
                </p>
              </div>
            )
          )}
        </main>
      </div>
    </div>
  );
}
