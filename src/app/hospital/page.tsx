"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import maplibregl from "maplibre-gl";
import {
  AlertOctagon,
  Ambulance as AmbulanceIcon,
  Building2,
  CheckCircle2,
  Clock,
  LogOut,
  ShieldX,
  XCircle,
} from "lucide-react";
import { SAARTHI_CONFIG } from "@shared/config";
import { getAwsOrFallbackMapStyle, getFallbackMapStyle } from "@/lib/map-style";
import { useSaarthiSocket } from "@/hooks/useSaarthiSocket";

export default function HospitalPortalPage() {
  const router = useRouter();
  const { snapshot, connected, hospitalRespond } = useSaarthiSocket();
  const [hospitalId, setHospitalId] = useState("AMD-HOSP-001");
  const [autoFollowAssigned, setAutoFollowAssigned] = useState(true);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ambMarkerRef = useRef<maplibregl.Marker | null>(null);
  const hospMarkerRef = useRef<maplibregl.Marker | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qHosp = params.get("hospitalId");
    if (qHosp) {
      setHospitalId(qHosp);
      return;
    }

    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d: { user?: { role?: string; entityId?: string } | null }) => {
        if (d.user?.role === "hospital" && d.user.entityId) {
          setHospitalId(d.user.entityId);
        }
      })
      .catch(() => {});
  }, []);

  // Directly redirect / switch to whichever hospital is assigned (or changed by ambulance side!)
  const activeAssignedOrRequestedId =
    snapshot?.dispatch?.acceptedHospitalId ||
    snapshot?.dispatch?.requestedHospitalId ||
    null;

  useEffect(() => {
    if (
      autoFollowAssigned &&
      activeAssignedOrRequestedId &&
      activeAssignedOrRequestedId !== hospitalId
    ) {
      setHospitalId(activeAssignedOrRequestedId);
      router.replace(
        `/hospital?hospitalId=${encodeURIComponent(activeAssignedOrRequestedId)}`
      );
    }
  }, [autoFollowAssigned, activeAssignedOrRequestedId, hospitalId, router]);

  const currentHospital = snapshot?.hospitals.find((h) => h.id === hospitalId);
  const activeIncident = snapshot?.activeIncident ?? null;
  const dispatch = snapshot?.dispatch;

  const isRequested =
    Boolean(activeIncident) &&
    dispatch?.requestedHospitalId === hospitalId &&
    dispatch?.acceptedHospitalId !== hospitalId;

  const isAccepted =
    Boolean(activeIncident) && dispatch?.acceptedHospitalId === hospitalId;

  const revocationNotice = dispatch?.revokedHospitalNotices?.[hospitalId];

  const assignedAmbulance = snapshot?.ambulances.find(
    (a) => a.id === dispatch?.assignedAmbulanceId
  );

  const activeAlert = snapshot?.trafficAlerts.find(
    (t) => t.ambulanceId === assignedAmbulance?.id && t.status === "active"
  );

  // Feature 2: Blinkit-style Live GPS Map ONLY when accepted (revoked immediately if family changes!)
  useEffect(() => {
    if (!isAccepted || !mapContainerRef.current) {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        ambMarkerRef.current = null;
        hospMarkerRef.current = null;
      }
      return;
    }

    if (!mapRef.current) {
      const center = currentHospital?.location ?? SAARTHI_CONFIG.DEFAULT_CENTER;
      const chosen = getAwsOrFallbackMapStyle("map");
      const map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: chosen.style,
        validateStyle: false,
        center: [center.lng, center.lat],
        zoom: 13,
      });
      map.on("error", () => {
        if (chosen.provider !== "fallback") {
          map.setStyle(getFallbackMapStyle("map"), { validate: false });
        }
      });
      map.on("load", () => {
        const coords =
          assignedAmbulance?.activeRoute?.map((p) => [p.lng, p.lat]) ?? [];
        map.addSource("hosp-route", {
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
          id: "hosp-route-line",
          type: "line",
          source: "hosp-route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#2563eb", "line-width": 4.5 },
        });
      });
      mapRef.current = map;
    }

    const map = mapRef.current;

    if (currentHospital) {
      if (!hospMarkerRef.current) {
        const el = document.createElement("div");
        el.innerHTML = `<div style="width:32px;height:32px;border-radius:8px;background:#059669;color:#fff;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-weight:800;">H</div>`;
        hospMarkerRef.current = new maplibregl.Marker({ element: el })
          .setLngLat([currentHospital.location.lng, currentHospital.location.lat])
          .addTo(map);
      }
    }

    if (assignedAmbulance) {
      if (!ambMarkerRef.current) {
        const el = document.createElement("div");
        el.innerHTML = `<div style="width:34px;height:34px;border-radius:9999px;background:#fff;border:3px solid #2563eb;display:flex;align-items:center;justify-content:center;font-size:16px;box-shadow:0 3px 10px rgba(0,0,0,0.25);">🚑</div>`;
        ambMarkerRef.current = new maplibregl.Marker({ element: el })
          .setLngLat([
            assignedAmbulance.location.lng,
            assignedAmbulance.location.lat,
          ])
          .addTo(map);
      } else {
        ambMarkerRef.current.setLngLat([
          assignedAmbulance.location.lng,
          assignedAmbulance.location.lat,
        ]);
      }

      const src = map.getSource("hosp-route") as
        | maplibregl.GeoJSONSource
        | undefined;
      if (
        src &&
        assignedAmbulance.activeRoute &&
        assignedAmbulance.activeRoute.length >= 2
      ) {
        src.setData({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: {
                type: "LineString",
                coordinates: assignedAmbulance.activeRoute.map((p) => [
                  p.lng,
                  p.lat,
                ]),
              },
            },
          ],
        });
      }
      map.panTo([
        assignedAmbulance.location.lng,
        assignedAmbulance.location.lat,
      ]);
    }
  }, [isAccepted, currentHospital, assignedAmbulance]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  };

  const progressPct = (() => {
    const st = assignedAmbulance?.status;
    const p = assignedAmbulance?.routeProgress ?? 0;
    if (!assignedAmbulance) return 10;
    if (st === "En Route") return Math.max(12, Math.round(12 + p * 35));
    if (st === "At Incident") return 50;
    if (st === "Transporting") return Math.round(52 + p * 44);
    if (st === "Arrived at Hospital") return 100;
    return 15;
  })();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Header */}
      <header className="h-14 bg-white border-b border-slate-200 px-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center text-purple-700">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900">
              {currentHospital?.name || hospitalId}
            </div>
            <div className="text-[11px] text-slate-500">
              Saarthi Hospital Authority Portal
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setAutoFollowAssigned((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${
              autoFollowAssigned
                ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                : "bg-slate-100 border-slate-200 text-slate-600"
            }`}
            title="Automatically redirect to the currently assigned hospital (and follow ambulance-side hospital changes)"
          >
            {autoFollowAssigned ? "● Auto-Redirect: ON" : "Auto-Redirect: OFF"}
          </button>

          {snapshot && (
            <select
              value={hospitalId}
              onChange={(e) => {
                setHospitalId(e.target.value);
                router.replace(
                  `/hospital?hospitalId=${encodeURIComponent(e.target.value)}`
                );
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              {snapshot.hospitals.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.id} — {h.name}
                </option>
              ))}
            </select>
          )}

          <span className="text-xs font-medium text-slate-600">
            {connected ? "● Live" : "Connecting..."}
          </span>

          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Logout</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto p-6 space-y-5">
        {/* Feature 3: Family Override Notification + GPS Tracking Revoked */}
        {revocationNotice && !isAccepted && !isRequested && (
          <div className="bg-rose-50 border-2 border-rose-300 rounded-2xl p-5 flex items-start gap-3 shadow-sm">
            <ShieldX className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-rose-900">
                Patient Redirected — GPS Tracking Denied
              </h2>
              <p className="text-xs text-rose-800">{revocationNotice}</p>
            </div>
          </div>
        )}

        {/* Feature 1: Incoming Patient Request Notification */}
        {isRequested && activeIncident && (
          <div className="bg-white rounded-2xl border-2 border-amber-400 p-6 shadow-md space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-amber-800 font-bold text-sm">
                <AlertOctagon className="w-5 h-5 text-amber-600" />
                <span>Incoming Patient Transfer Request from Call Center</span>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-rose-100 text-rose-700 text-xs font-bold uppercase">
                {activeIncident.severity}
              </span>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 bg-slate-50 rounded-xl p-4 border border-slate-200 text-xs">
              <div>
                <span className="text-slate-400">Incident Location:</span>
                <div className="font-bold text-slate-900">
                  {activeIncident.locationText}
                </div>
              </div>
              <div>
                <span className="text-slate-400">Category & Ambulance:</span>
                <div className="font-bold text-blue-700">
                  {activeIncident.category.toUpperCase()} •{" "}
                  {activeIncident.requiredAmbulanceType}
                </div>
              </div>
              <div className="sm:col-span-2">
                <span className="text-slate-400">
                  Patient Condition (Heard by Agent):
                </span>
                <div className="font-semibold text-slate-800 mt-0.5">
                  {activeIncident.situationSummary}
                </div>
              </div>
              <div>
                <span className="text-slate-400">Caller:</span>{" "}
                <strong>{activeIncident.patientDetails.callerName}</strong> (
                {activeIncident.patientDetails.callerPhone})
              </div>
              <div>
                <span className="text-slate-400">Patients:</span>{" "}
                <strong>{activeIncident.patientCount}</strong>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => hospitalRespond(hospitalId, "accept")}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Accept Patient (Beds Available)</span>
              </button>
              <button
                onClick={() => hospitalRespond(hospitalId, "decline")}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <XCircle className="w-4 h-4" />
                <span>Decline (Unavailable)</span>
              </button>
            </div>
          </div>
        )}

        {/* Feature 2: Blinkit-Style Live GPS Arrival Tracking (ONLY while accepted) */}
        {isAccepted && activeIncident && (
          <div className="bg-white rounded-2xl border border-emerald-300 shadow-md overflow-hidden">
            <div className="bg-emerald-600 text-white p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs uppercase tracking-wider text-emerald-100 font-semibold">
                  Patient Confirmed • Prepare Emergency Bay
                </div>
                <div className="text-xl font-extrabold flex items-center gap-2 mt-0.5">
                  <Clock className="w-5 h-5" />
                  <span>
                    {assignedAmbulance?.status === "Arrived at Hospital"
                      ? `Ambulance ${assignedAmbulance.id} arrived at hospital!`
                      : assignedAmbulance?.status === "At Incident"
                      ? `Ambulance ${assignedAmbulance.id} loading patient at scene`
                      : assignedAmbulance?.status === "Transporting"
                      ? `Ambulance ${assignedAmbulance.id} transporting patient to hospital`
                      : assignedAmbulance
                      ? `Ambulance ${assignedAmbulance.id} is en route to scene`
                      : "Waiting for Ambulance Dispatch"}
                  </span>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full bg-white text-emerald-800 text-xs font-bold">
                {assignedAmbulance?.status || "Preparing"}
              </span>
            </div>

            {/* Blinkit-style progress stepper */}
            <div className="p-5 space-y-4">
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold text-slate-600">
                  <span>Ambulance Dispatched</span>
                  <span>Incident Pickup</span>
                  <span>Arriving at {currentHospital?.name.split("(")[0]}</span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-500"
                    style={{ width: `${Math.max(15, progressPct)}%` }}
                  />
                </div>
              </div>

              <div className="text-xs bg-slate-50 rounded-xl p-3 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-semibold text-slate-800">
                  <AmbulanceIcon className="w-4 h-4 text-blue-600" />
                  {activeIncident.situationSummary}
                </span>
                <span className="text-slate-500">
                  Patients: {activeIncident.patientCount} •{" "}
                  {activeIncident.requiredAmbulanceType}
                </span>
              </div>

              <div
                ref={mapContainerRef}
                className="w-full h-80 rounded-xl overflow-hidden border border-slate-200"
              />
            </div>
          </div>
        )}

        {/* Normal Standby State */}
        {!isRequested && !isAccepted && (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-2">
            <Building2 className="w-10 h-10 text-slate-300 mx-auto" />
            <h2 className="text-sm font-bold text-slate-800">
              Normal Standby — No Active Incoming Transfer
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              When the Call Center sends a patient request to{" "}
              <strong>{currentHospital?.name}</strong>, incident details and
              Accept/Decline options will appear here. Live GPS tracking is only
              visible after acceptance.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
