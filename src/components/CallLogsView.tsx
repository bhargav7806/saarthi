"use client";

import { PhoneCall, Volume2 } from "lucide-react";
import type { CallLog } from "../../shared/types";

interface CallLogsViewProps {
  callLogs: CallLog[];
}

export function CallLogsView({ callLogs }: CallLogsViewProps) {
  return (
    <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
      <div className="max-w-5xl mx-auto space-y-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Call Logs & Stored Call Recordings
          </h1>
          <p className="text-xs text-slate-500">
            Every caller microphone recording, AI-detected language, live triage
            output, and dispatch decision is stored in PostgreSQL (with local audio
            backup).
          </p>
        </div>

        {callLogs.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
            No call recordings yet. Click the Microphone button in the header to
            simulate a live emergency call.
          </div>
        ) : (
          <div className="space-y-3">
            {callLogs.map((log) => (
              <div
                key={log.id}
                className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <PhoneCall className="w-4 h-4 text-rose-500" />
                    <span className="font-bold text-xs text-slate-900">
                      {log.id}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-[11px] font-medium text-slate-700">
                      {log.language}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-[11px] font-semibold text-blue-700">
                      {log.requiredType} • {log.severity.toUpperCase()}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {new Date(log.timestamp).toLocaleString()} • {log.durationSeconds}s
                  </span>
                </div>

                <p className="text-xs text-slate-700 bg-slate-50 p-2.5 rounded-lg border border-slate-100 italic">
                  &ldquo;{log.transcript}&rdquo;
                </p>

                {log.recordingUrl && (
                  <div className="flex items-center gap-2.5 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                    <Volume2 className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="text-[11px] font-semibold text-slate-700">
                      Stored Call Recording:
                    </span>
                    <audio
                      controls
                      src={log.recordingUrl}
                      className="h-8 flex-1"
                    />
                  </div>
                )}

                <div className="flex flex-wrap gap-4 text-[11px] text-slate-600">
                  <span>
                    <strong>Location:</strong> {log.incidentLocation}
                  </span>
                  <span>
                    <strong>Ambulance:</strong>{" "}
                    {log.assignedAmbulanceId || "Pending"}
                  </span>
                  <span>
                    <strong>Hospital:</strong>{" "}
                    {log.selectedHospitalName || "Pending"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
