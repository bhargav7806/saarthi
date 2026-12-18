"use client";

import { AlertTriangle, CheckCircle2, Navigation, Route } from "lucide-react";
import type { TrafficAlert, TrafficSignalZone } from "../../shared/types";

interface TrafficAlertsViewProps {
  trafficAlerts: TrafficAlert[];
  trafficZones: TrafficSignalZone[];
}

export function TrafficAlertsView({
  trafficAlerts,
  trafficZones,
}: TrafficAlertsViewProps) {
  return (
    <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
      <div className="max-w-5xl mx-auto space-y-5">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Traffic Alerts & AI Alternative Route Advisory
          </h1>
          <p className="text-xs text-slate-500">
            Checks traffic signals along active ambulance routes and tells both Call
            Center & Ambulance Crew whether congestion exists and if a faster
            alternative route is available.
          </p>
        </div>

        {/* Active Ambulance Route Advisories */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Active Ambulance Corridor Alerts
          </h2>
          {trafficAlerts.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-xs text-slate-500">
              No ambulance is currently En Route. Accept a dispatch request to see
              live traffic signal & alternative route checks.
            </div>
          ) : (
            trafficAlerts.map((alert) => (
              <div
                key={alert.id}
                className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {alert.hasTraffic ? (
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    )}
                    <span className="font-bold text-xs text-slate-900">
                      {alert.ambulanceId} — {alert.corridorName}
                    </span>
                  </div>

                  <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 text-xs font-semibold flex items-center gap-1">
                    <Navigation className="w-3.5 h-3.5" />
                    ETA:{" "}
                    {alert.usingAlternativeRoute
                      ? alert.alternativeEtaMinutes
                      : alert.etaMinutes}{" "}
                    min
                  </span>
                </div>

                <div className="text-xs text-slate-700 bg-amber-50/70 border border-amber-200 rounded-lg p-2.5">
                  <strong>Traffic Status:</strong> {alert.advisoryMessage}
                </div>

                <div
                  className={`text-xs rounded-lg p-2.5 border flex items-center gap-2 ${
                    alert.hasAlternativeRoute
                      ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                      : "bg-slate-50 border-slate-200 text-slate-700"
                  }`}
                >
                  <Route className="w-4 h-4 shrink-0" />
                  <span>
                    <strong>Alternative Route:</strong> {alert.alternativeSummary}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Static Ahmedabad Signal Dataset */}
        <div className="space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Monitored Ahmedabad Signal Zones (Static Traffic Dataset)
          </h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {trafficZones.map((zone) => (
              <div
                key={zone.id}
                className="bg-white rounded-xl border border-slate-200 p-3.5 text-xs space-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">
                    {zone.junctionName}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      zone.congestionLevel === "heavy"
                        ? "bg-rose-100 text-rose-700"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {zone.congestionLevel} (+{zone.delayMinutes}m)
                  </span>
                </div>
                <div className="text-slate-500">
                  {zone.area} • {zone.signalCount} traffic signals
                </div>
                <div className="text-[11px] text-emerald-700 font-medium">
                  {zone.alternativeAvailable
                    ? `Alt Route: ${zone.alternativeRoadName} (saves ${zone.timeSavedMinutes}m)`
                    : "No faster bypass available"}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
