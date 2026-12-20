"use client";

import {
  AlertTriangle,
  Ambulance as AmbulanceIcon,
  Building2,
  Clock,
  Send,
  Trophy,
} from "lucide-react";
import { SAARTHI_CONFIG } from "../../shared/config";
import type {
  Ambulance,
  CallStatus,
  DispatchState,
  Hospital,
  HospitalMatch,
  Incident,
  RankedAmbulance,
  SortMode,
} from "../../shared/types";

interface AmbulanceRankingProps {
  ambulances: Ambulance[];
  hospitals: Hospital[];
  rankedAmbulances: RankedAmbulance[];
  hospitalMatches: HospitalMatch[];
  dispatch: DispatchState;
  activeIncident: Incident | null;
  callStatus: CallStatus;
  sortMode: SortMode;
  onChangeSortMode: (mode: SortMode) => void;
  onSendAmbulanceRequest: (ambulanceId: string) => void;
  onSendHospitalRequest: (hospitalId: string) => void;
  onFamilyOverrideHospital: (hospitalId: string) => void;
  onCompleteHandover: (ambulanceId: string) => void;
}

export function AmbulanceRanking({
  ambulances,
  hospitals,
  rankedAmbulances,
  hospitalMatches,
  dispatch,
  activeIncident,
  callStatus,
  sortMode,
  onChangeSortMode,
  onSendAmbulanceRequest,
  onSendHospitalRequest,
  onFamilyOverrideHospital,
  onCompleteHandover,
}: AmbulanceRankingProps) {
  const matchedIds = new Set(hospitalMatches.map((m) => m.hospital.id));
  const allHospitalOptions: Hospital[] = [
    ...hospitalMatches.map((m) => m.hospital),
    ...hospitals.filter((h) => !matchedIds.has(h.id)),
  ];

  const topHospital = allHospitalOptions[0];
  const requestedOrAcceptedHospitalId =
    dispatch.acceptedHospitalId || dispatch.requestedHospitalId || "";
  const assignedAmb = ambulances.find(
    (a) => a.id === dispatch.assignedAmbulanceId
  );

  return (
    <aside className="w-80 shrink-0 bg-white border-l border-slate-200 flex flex-col h-full">
      <div className="p-3.5 border-b border-slate-200 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-500" />
            <h2 className="font-semibold text-slate-900 text-sm">
              Ambulance Ranking
            </h2>
          </div>
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
            {callStatus === "in_call"
              ? "Live Adjusting..."
              : callStatus === "hung_up"
              ? "Ready • Top Locked"
              : "Available Only"}
          </span>
        </div>

        {/* During active call/incident: single fastest nearest-circle sort only */}
        {activeIncident || callStatus === "in_call" ? (
          <div className="flex items-center justify-between text-[11px] bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1.5 text-blue-800 font-semibold">
            <span>Auto-Sort:</span>
            <span>Fastest Nearest (Concentric Circle)</span>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span className="shrink-0">Sort By:</span>
            <select
              value={sortMode}
              onChange={(e) => onChangeSortMode(e.target.value as SortMode)}
              className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="fastest_eta">Nearest First</option>
              <option value="type">Ambulance Type</option>
            </select>
          </div>
        )}

        {activeIncident && (
          <div className="rounded-lg bg-blue-50/70 border border-blue-200 p-2.5 text-[11px] text-slate-800 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-blue-800">
                Need: {activeIncident.requiredAmbulanceType}
              </span>
              <span className="uppercase font-semibold text-rose-700">
                {activeIncident.severity}
              </span>
            </div>
            <div className="text-slate-600 truncate">
              <strong>Loc:</strong> {activeIncident.locationText}
            </div>
            <div className="text-slate-600 line-clamp-2">
              {activeIncident.situationSummary}
            </div>
          </div>
        )}

        {dispatch.escalationAlert?.active && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 p-2 text-xs text-rose-800 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-[11px]">{dispatch.escalationAlert.message}</div>
          </div>
        )}

        {dispatch.pendingAmbulanceId && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-amber-900">
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                Waiting for {dispatch.pendingAmbulanceId}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-amber-200 text-amber-900">
                {dispatch.secondsRemaining}s
              </span>
            </div>
            <div className="w-full h-1.5 bg-amber-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-amber-600 transition-all duration-500"
                style={{
                  width: `${
                    (dispatch.secondsRemaining /
                      SAARTHI_CONFIG.DISPATCH_TIMEOUT_SECONDS) *
                    100
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {assignedAmb && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-emerald-900">
                Assigned: {assignedAmb.id} ({assignedAmb.type})
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                {assignedAmb.status}
              </span>
            </div>
            <div className="text-[11px] text-emerald-800">
              GPS Live •{" "}
              {assignedAmb.status === "At Incident"
                ? "Loading patient at incident scene"
                : assignedAmb.status === "Arrived at Hospital"
                ? "Patient arrived at hospital"
                : assignedAmb.status === "Transporting"
                ? "Driving to hospital"
                : "En route to incident"}
            </div>
            {assignedAmb.status === "Arrived at Hospital" && (
              <button
                onClick={() => onCompleteHandover(assignedAmb.id)}
                className="w-full py-1 rounded bg-slate-900 text-white text-[11px] font-semibold"
              >
                Complete Handover & Reset Unit
              </button>
            )}
          </div>
        )}
      </div>

      {/* Ranked Ambulances List (NO ETA, NO km, NO percentage shown in UI!) */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {rankedAmbulances.map((item, idx) => {
          const { ambulance } = item;
          const isTopAfterHangup = callStatus === "hung_up" && idx === 0;
          const isPending = dispatch.pendingAmbulanceId === ambulance.id;
          const skipped =
            item.declinedForCurrentIncident || item.timedOutForCurrentIncident;

          return (
            <div
              key={ambulance.id}
              className={`rounded-xl border p-2.5 transition-all ${
                isTopAfterHangup
                  ? "border-blue-500 bg-blue-50/40 ring-1 ring-blue-300"
                  : isPending
                  ? "border-amber-400 bg-amber-50/40"
                  : skipped
                  ? "border-slate-200 bg-slate-50 opacity-60"
                  : "border-slate-200 bg-white hover:border-blue-200"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-400 w-5">
                    {idx + 1}
                  </span>
                  <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                    <AmbulanceIcon className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-900">
                        {ambulance.callSign}
                      </span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-slate-100 text-slate-700">
                        {ambulance.type}
                      </span>
                    </div>
                    <div className="text-[11px] text-emerald-600 font-medium truncate max-w-[165px]">
                      • Available • {ambulance.areaName.split("(")[0].trim()}
                    </div>
                  </div>
                </div>

                {isTopAfterHangup && (
                  <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">
                    TOP PICK
                  </span>
                )}
              </div>

              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 pl-7">
                <span className="truncate pr-2 text-[10px] text-slate-500">
                  {item.fitReason.replace(/in\s+[\d.]+\s*km\s*/i, "")}
                </span>

                {activeIncident && !skipped && !dispatch.assignedAmbulanceId && (
                  <button
                    onClick={() => onSendAmbulanceRequest(ambulance.id)}
                    disabled={isPending}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 disabled:bg-amber-500 text-white text-[11px] font-semibold shrink-0"
                  >
                    <Send className="w-3 h-3" />
                    <span>{isPending ? "Pending" : "Send Request"}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Hospital Request & Override Footer (NO ETA/km shown) */}
      {activeIncident && allHospitalOptions.length > 0 && (
        <div className="p-3 border-t border-slate-200 bg-slate-50 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-bold text-slate-800 flex items-center gap-1">
              <Building2 className="w-3.5 h-3.5 text-purple-600" />
              Hospital Assignment
            </span>
            {dispatch.acceptedHospitalId ? (
              <span className="text-emerald-700 font-bold">Accepted</span>
            ) : dispatch.requestedHospitalId ? (
              <span className="text-amber-700 font-bold">Request Sent</span>
            ) : (
              <span className="text-slate-500">Ready to Send</span>
            )}
          </div>

          <div className="flex gap-1.5">
            <select
              value={requestedOrAcceptedHospitalId || topHospital?.id || ""}
              onChange={(e) => {
                if (dispatch.acceptedHospitalId) {
                  onFamilyOverrideHospital(e.target.value);
                } else {
                  onSendHospitalRequest(e.target.value);
                }
              }}
              className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-800"
            >
              {allHospitalOptions.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>

            {!requestedOrAcceptedHospitalId && topHospital && (
              <button
                onClick={() => onSendHospitalRequest(topHospital.id)}
                className="px-2.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-semibold shrink-0"
              >
                Send
              </button>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
