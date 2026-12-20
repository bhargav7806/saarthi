"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  HeartPulse,
  LogOut,
  Mic,
  MicOff,
  PhoneOff,
  Send,
} from "lucide-react";
import { AmbulanceRanking } from "@/components/AmbulanceRanking";
import { CallLogsView } from "@/components/CallLogsView";
import { FleetView } from "@/components/FleetView";
import { HospitalInfoView } from "@/components/HospitalInfoView";
import { LiveMap } from "@/components/LiveMap";
import { LiveTranscriptPopup } from "@/components/LiveTranscriptPopup";
import { Sidebar, type NavTab } from "@/components/Sidebar";
import { TrafficAlertsView } from "@/components/TrafficAlertsView";
import { useSaarthiSocket } from "@/hooks/useSaarthiSocket";
import type { SortMode } from "@shared/types";

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60)
    .toString()
    .padStart(2, "0");
  const s = Math.floor(sec % 60)
    .toString()
    .padStart(2, "0");
  return `${m}:${s}`;
}

export default function CallCenterPage() {
  const router = useRouter();
  const {
    snapshot,
    connected,
    isRecordingMic,
    liveTranscript,
    micNotice,
    startMicRecordingCall,
    stopAndHangUpCall,
    sendLiveTranscript,
    sendAmbulanceRequest,
    ambulanceCompleteHandover,
    sendHospitalRequest,
    familyOverrideHospital,
    addAmbulance,
    removeAmbulance,
    changeSortMode,
    setIncidentLocation,
    resetSimulation,
  } = useSaarthiSocket();

  const [activeTab, setActiveTab] = useState<NavTab>("live_map");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [fullscreenMap, setFullscreenMap] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>("best_match");
  const [showTextAssist, setShowTextAssist] = useState(false);
  const [manualText, setManualText] = useState("");

  const handleSortChange = (mode: SortMode) => {
    setSortMode(mode);
    changeSortMode(mode);
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  };

  const toggleFullscreenMap = () => {
    setFullscreenMap((prev) => {
      const next = !prev;
      setSidebarCollapsed(next);
      return next;
    });
  };

  const now = snapshot ? new Date(snapshot.serverTime) : new Date();
  const formattedDate = now.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const formattedTime = now.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });

  const activeAlertsCount =
    snapshot?.trafficAlerts.filter((t) => t.status === "active").length ?? 0;

  const callStatus = snapshot?.callStatus ?? "idle";

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-50 overflow-hidden">
      {/* Header */}
      <header className="h-14 shrink-0 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
              <HeartPulse className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 leading-tight">
                Saarthi
              </div>
              <div className="text-[11px] text-slate-500 leading-tight">
                Call Center Control
              </div>
            </div>
          </div>

          {/* Caller Microphone Recorder Tool */}
          <div className="flex items-center gap-2">
            {!isRecordingMic ? (
              <button
                onClick={() => void startMicRecordingCall()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-sm"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Start Caller Mic</span>
              </button>
            ) : (
              <button
                onClick={() => stopAndHangUpCall()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold animate-pulse"
              >
                <MicOff className="w-3.5 h-3.5 text-rose-400" />
                <span>Stop & Hang Up</span>
              </button>
            )}

            <button
              onClick={() => setShowTextAssist((v) => !v)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
              title="Type or paste spoken caller text during mic demo"
            >
              Live Speech Text
            </button>
          </div>
        </div>

        {/* Upper-Right Call Status + Date + Logout */}
        <div className="flex items-center gap-3.5 text-xs">
          {/* Required Upper-Right Call Status */}
          <div
            className={`px-3 py-1.5 rounded-lg border font-semibold flex items-center gap-2 ${
              callStatus === "in_call"
                ? "bg-rose-50 border-rose-300 text-rose-700"
                : callStatus === "hung_up"
                ? "bg-amber-50 border-amber-300 text-amber-800"
                : "bg-slate-50 border-slate-200 text-slate-600"
            }`}
          >
            {callStatus === "in_call" ? (
              <>
                <span className="w-2 h-2 rounded-full bg-rose-600 animate-ping" />
                <span>In Call • {formatClock(snapshot?.activeCallSeconds ?? 0)}</span>
              </>
            ) : callStatus === "hung_up" ? (
              <>
                <PhoneOff className="w-3.5 h-3.5" />
                <span>Hung Up • Top Rank Ready</span>
              </>
            ) : (
              <>
                <span
                  className={`w-2 h-2 rounded-full ${
                    connected ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                <span>Standby</span>
              </>
            )}
          </div>

          <div className="hidden md:flex items-center gap-2 text-slate-600">
            <Calendar className="w-4 h-4 text-slate-400" />
            <div className="leading-tight">
              <div className="font-medium text-slate-800">{formattedDate}</div>
              <div className="text-[11px] text-slate-500">{formattedTime}</div>
            </div>
          </div>

          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-medium"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Logout</span>
          </button>
        </div>
      </header>

      {/* Optional compact live speech / transcript bar when active */}
      {(showTextAssist || isRecordingMic || micNotice) && (
        <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center gap-2 text-xs">
          {liveTranscript && (
            <span className="text-slate-700 italic truncate max-w-xl">
              Live Speech: &ldquo;{liveTranscript}&rdquo;
            </span>
          )}
          {micNotice && (
            <span className="text-amber-700 font-medium">{micNotice}</span>
          )}
          {showTextAssist && (
            <div className="flex items-center gap-2 flex-1 min-w-[280px]">
              <input
                value={manualText}
                onChange={(e) => {
                  setManualText(e.target.value);
                  if (e.target.value.trim().length > 6) {
                    sendLiveTranscript(e.target.value);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    stopAndHangUpCall(manualText);
                    setManualText("");
                    setShowTextAssist(false);
                  }
                }}
                placeholder="Speak or type emergency e.g. 'Accident happened in Kalupur railway station and 3 patients are injured'..."
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1 text-xs"
              />
              <button
                onClick={() => {
                  stopAndHangUpCall(manualText);
                  setManualText("");
                  setShowTextAssist(false);
                }}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-blue-600 text-white font-semibold"
              >
                <Send className="w-3 h-3" />
                <span>Hang Up & Lock Top</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          activeAlertsCount={activeAlertsCount}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          onReset={resetSimulation}
        />

        {!snapshot ? (
          <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
            Connecting to Saarthi...
          </div>
        ) : activeTab === "live_map" ? (
          <>
            <main className="flex-1 relative min-w-0 h-full">
              <LiveMap
                ambulances={snapshot.ambulances}
                hospitals={snapshot.hospitals}
                activeIncident={snapshot.activeIncident}
                trafficAlerts={snapshot.trafficAlerts}
                acceptedHospitalId={snapshot.dispatch.acceptedHospitalId}
                requestedHospitalId={snapshot.dispatch.requestedHospitalId}
                assignedAmbulanceId={snapshot.dispatch.assignedAmbulanceId}
                awsLocationConfigured={
                  snapshot.integrations.awsLocationConfigured
                }
                isFullscreenMap={fullscreenMap}
                onToggleFullscreen={toggleFullscreenMap}
                onSetIncidentLocation={setIncidentLocation}
              />
              <LiveTranscriptPopup
                callStatus={callStatus}
                liveTranscript={liveTranscript}
                activeIncident={snapshot.activeIncident}
              />
            </main>

            {!fullscreenMap && (
              <AmbulanceRanking
                ambulances={snapshot.ambulances}
                hospitals={snapshot.hospitals}
                rankedAmbulances={snapshot.rankedAmbulances}
                hospitalMatches={snapshot.hospitalMatches}
                dispatch={snapshot.dispatch}
                activeIncident={snapshot.activeIncident}
                callStatus={snapshot.callStatus}
                sortMode={sortMode}
                onChangeSortMode={handleSortChange}
                onSendAmbulanceRequest={sendAmbulanceRequest}
                onSendHospitalRequest={sendHospitalRequest}
                onFamilyOverrideHospital={familyOverrideHospital}
                onCompleteHandover={ambulanceCompleteHandover}
              />
            )}
          </>
        ) : activeTab === "fleet" ? (
          <FleetView
            ambulances={snapshot.ambulances}
            onAddAmbulance={addAmbulance}
            onRemoveAmbulance={removeAmbulance}
          />
        ) : activeTab === "call_logs" ? (
          <CallLogsView callLogs={snapshot.callLogs} />
        ) : activeTab === "traffic_alerts" ? (
          <TrafficAlertsView
            trafficAlerts={snapshot.trafficAlerts}
            trafficZones={snapshot.trafficZones}
          />
        ) : (
          <HospitalInfoView
            hospitals={snapshot.hospitals}
            hospitalMatches={snapshot.hospitalMatches}
            activeIncident={snapshot.activeIncident}
            dispatch={snapshot.dispatch}
            onSendHospitalRequest={sendHospitalRequest}
            onFamilyOverrideHospital={familyOverrideHospital}
          />
        )}
      </div>
    </div>
  );
}
