"use client";

import { Building2, Download, MapPin, Send } from "lucide-react";
import type {
  DispatchState,
  Hospital,
  HospitalMatch,
  Incident,
} from "../../shared/types";

interface HospitalInfoViewProps {
  hospitals: Hospital[];
  hospitalMatches: HospitalMatch[];
  activeIncident: Incident | null;
  dispatch: DispatchState;
  onSendHospitalRequest: (hospitalId: string) => void;
  onFamilyOverrideHospital: (hospitalId: string) => void;
}

export function HospitalInfoView({
  hospitals,
  hospitalMatches,
  activeIncident,
  dispatch,
  onSendHospitalRequest,
  onFamilyOverrideHospital,
}: HospitalInfoViewProps) {
  const matchedIds = new Set(hospitalMatches.map((m) => m.hospital.id));
  const unmatchedHospitals = hospitals
    .filter((h) => !matchedIds.has(h.id))
    .map((h) => ({
      hospital: h,
      etaFromIncidentMinutes: 0,
      distanceFromIncidentKm: 0,
      suitabilityScore: 0,
      routeFromIncident: [],
      status: "standby" as const,
    }));

  const orderedList =
    hospitalMatches.length > 0
      ? [...hospitalMatches, ...unmatchedHospitals]
      : hospitals.map((h) => ({
          hospital: h,
          etaFromIncidentMinutes: 0,
          distanceFromIncidentKm: 0,
          suitabilityScore: 0,
          routeFromIncident: [],
          status: "standby" as const,
        }));

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
      <div className="max-w-6xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Hospital Fleet ({hospitals.length} Ahmedabad Hospitals)
            </h1>
            <p className="text-xs text-slate-500">
              Shows Hospital Name, Capabilities (used by AI agent), and Location.
              Bed/capacity decisions are handled directly by each hospital when
              they receive a patient request.
            </p>
          </div>

          <a
            href="/api/export/hospitals.xlsx"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Excel (.xlsx)</span>
          </a>
        </div>

        <div className="grid md:grid-cols-2 gap-3.5">
          {orderedList.map((match) => {
            const { hospital } = match;
            const isAccepted = dispatch.acceptedHospitalId === hospital.id;
            const isRequested = dispatch.requestedHospitalId === hospital.id;

            return (
              <div
                key={hospital.id}
                className={`bg-white rounded-xl border p-4 shadow-sm space-y-2.5 ${
                  isAccepted
                    ? "border-emerald-500 ring-1 ring-emerald-400"
                    : isRequested
                    ? "border-amber-400"
                    : "border-slate-200"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-700 flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-slate-900">
                        {hospital.name}
                      </h3>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span>{hospital.areaName}</span>
                      </div>
                    </div>
                  </div>

                  {activeIncident && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                        isAccepted
                          ? "bg-emerald-100 text-emerald-800"
                          : isRequested
                          ? "bg-amber-100 text-amber-800"
                          : matchedIds.has(hospital.id)
                          ? "bg-blue-50 text-blue-700"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {isAccepted
                        ? "Assigned (Accepted)"
                        : isRequested
                        ? "Request Sent"
                        : matchedIds.has(hospital.id)
                        ? "Capable Match"
                        : "Standby"}
                    </span>
                  )}
                </div>

                <div className="text-[11px] text-slate-700 bg-slate-50 rounded-lg px-2.5 py-2 border border-slate-100">
                  <strong>Capabilities:</strong> {hospital.capabilitiesText}
                </div>

                {activeIncident && (
                  <div className="flex gap-2">
                    {!isAccepted && !isRequested && (
                      <button
                        onClick={() =>
                          dispatch.acceptedHospitalId
                            ? onFamilyOverrideHospital(hospital.id)
                            : onSendHospitalRequest(hospital.id)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold"
                      >
                        <Send className="w-3 h-3" />
                        <span>
                          {dispatch.acceptedHospitalId
                            ? "Family Override to This Hospital"
                            : "Send Patient Request"}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
