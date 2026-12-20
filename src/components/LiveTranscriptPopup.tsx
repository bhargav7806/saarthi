"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, MessageSquareText } from "lucide-react";
import type { CallStatus, Incident } from "../../shared/types";

interface LiveTranscriptPopupProps {
  callStatus: CallStatus;
  liveTranscript: string;
  activeIncident: Incident | null;
}

export function LiveTranscriptPopup({
  callStatus,
  liveTranscript,
  activeIncident,
}: LiveTranscriptPopupProps) {
  const [minimized, setMinimized] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const text = (liveTranscript || activeIncident?.transcript || "").trim();
  const visible = callStatus === "in_call" || Boolean(text);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [text]);

  if (!visible) return null;

  return (
    <div className="absolute bottom-5 right-4 z-20 w-80 max-w-[calc(100%-4rem)] bg-white/95 backdrop-blur rounded-xl shadow-xl border border-slate-200 overflow-hidden">
      <div className="px-3 py-2 bg-slate-900 text-white flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquareText className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span className="text-xs font-semibold truncate">
            Live Call Transcript
          </span>
          {callStatus === "in_call" && (
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping shrink-0" />
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {activeIncident?.languageDetected && (
            <span className="px-1.5 py-0.5 rounded bg-slate-700 text-[10px] font-medium text-slate-200">
              {activeIncident.languageDetected}
            </span>
          )}
          <button
            type="button"
            onClick={() => setMinimized((m) => !m)}
            className="p-0.5 rounded hover:bg-slate-700 text-slate-300"
            title={minimized ? "Expand transcript" : "Minimize transcript"}
          >
            {minimized ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {!minimized && (
        <div
          ref={scrollRef}
          className="p-3 max-h-28 overflow-y-auto text-xs text-slate-700 leading-relaxed space-y-1.5 bg-white"
        >
          {text ? (
            <p className="whitespace-pre-wrap break-words">&ldquo;{text}&rdquo;</p>
          ) : (
            <p className="text-slate-400 italic">
              Listening... speak into microphone to stream live transcript.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
