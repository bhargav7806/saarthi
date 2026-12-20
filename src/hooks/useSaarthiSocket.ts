"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AmbulanceType,
  SaarthiSnapshot,
  SortMode,
} from "../../shared/types";

interface SpeechRecognitionAlt {
  transcript: string;
}
interface SpeechRecognitionRes {
  isFinal: boolean;
  0: SpeechRecognitionAlt;
}
interface SpeechRecognitionEvt {
  results: ArrayLike<SpeechRecognitionRes>;
}
interface SpeechRecognitionObj {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: SpeechRecognitionEvt) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
}

export function useSaarthiSocket() {
  const [snapshot, setSnapshot] = useState<SaarthiSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [micNotice, setMicNotice] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const speechRecRef = useRef<SpeechRecognitionObj | null>(null);
  const transcriptRef = useRef("");
  const committedTranscriptRef = useRef("");
  const isRecordingRef = useRef(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;
    const proto = window.location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      if (active) setConnected(true);
    };
    ws.onclose = () => {
      if (active) setConnected(false);
    };
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as {
          type: string;
          data: SaarthiSnapshot;
        };
        if (msg.type === "snapshot") {
          setSnapshot(msg.data);
        }
      } catch {
        // Ignore malformed packets
      }
    };

    return () => {
      active = false;
      ws.close();
    };
  }, []);

  const sendAction = useCallback(
    (action: string, payload: Record<string, unknown> = {}) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ action, payload }));
      }
    },
    []
  );

  const startMicRecordingCall = useCallback(async () => {
    setMicNotice(null);
    setLiveTranscript("");
    transcriptRef.current = "";
    committedTranscriptRef.current = "";
    recordedChunksRef.current = [];

    sendAction("start_mic_call");
    isRecordingRef.current = true;
    setIsRecordingMic(true);

    // 1. Start actual MediaRecorder to save full call audio to PostgreSQL
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        const blob = new Blob(recordedChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        if (blob.size > 0) {
          try {
            await fetch("/api/recordings/latest", {
              method: "POST",
              headers: { "Content-Type": blob.type || "audio/webm" },
              body: blob,
            });
          } catch {
            // Best effort upload
          }
        }
        stream.getTracks().forEach((t) => t.stop());
      };
      recorder.start(1000);
    } catch (err) {
      setMicNotice(
        `Microphone capture unavailable (${(err as Error).message}). You can still speak via typed quick call.`
      );
    }

    // 2. Live speech recognition -> continuously updates OpenAI triage & ambulance ranking in background
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionObj;
      webkitSpeechRecognition?: new () => SpeechRecognitionObj;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (SpeechRec) {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-IN";
      let sessionLatest = "";
      rec.onresult = (event) => {
        let sessionFinal = "";
        let sessionInterim = "";
        for (let i = 0; i < event.results.length; i++) {
          const piece = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            sessionFinal += piece + " ";
          } else {
            sessionInterim += piece + " ";
          }
        }
        sessionLatest = (sessionFinal + sessionInterim).trim();
        const combined = [committedTranscriptRef.current, sessionLatest]
          .filter(Boolean)
          .join(" ")
          .trim();

        transcriptRef.current = combined;
        setLiveTranscript(combined);

        if (combined.length > 5) {
          if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = setTimeout(() => {
            sendAction("live_transcript_update", { transcript: combined });
          }, 450);
        }
      };
      rec.onerror = () => {
        // Keep audio recorder running even if browser speech recognition errors
      };
      (rec as unknown as { onend?: () => void }).onend = () => {
        // Preserve previous session words across brief pauses before restarting
        if (sessionLatest) {
          committedTranscriptRef.current = [
            committedTranscriptRef.current,
            sessionLatest,
          ]
            .filter(Boolean)
            .join(" ")
            .trim();
          sessionLatest = "";
        }
        if (isRecordingRef.current && speechRecRef.current === rec) {
          try {
            rec.start();
          } catch {
            // Ignore restart race
          }
        }
      };
      try {
        rec.start();
        speechRecRef.current = rec;
      } catch {
        // Ignore if mic busy
      }
    }
  }, [sendAction]);

  const stopAndHangUpCall = useCallback(
    (overrideTranscript?: string) => {
      isRecordingRef.current = false;
      setIsRecordingMic(false);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // Ignore
        }
        speechRecRef.current = null;
      }
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== "inactive"
      ) {
        mediaRecorderRef.current.stop();
      }
      const finalText = overrideTranscript ?? transcriptRef.current;
      sendAction("hang_up_call", { transcript: finalText });
    },
    [sendAction]
  );

  const sendLiveTranscript = useCallback(
    (transcript: string) => {
      transcriptRef.current = transcript;
      setLiveTranscript(transcript);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        sendAction("live_transcript_update", { transcript });
      }, 350);
    },
    [sendAction]
  );

  const ambulanceStartTransport = useCallback(
    (ambulanceId: string) =>
      sendAction("ambulance_start_transport", { ambulanceId }),
    [sendAction]
  );

  const ambulanceCompleteHandover = useCallback(
    (ambulanceId: string) =>
      sendAction("ambulance_complete_handover", { ambulanceId }),
    [sendAction]
  );

  const sendAmbulanceRequest = useCallback(
    (ambulanceId: string) =>
      sendAction("send_ambulance_request", { ambulanceId }),
    [sendAction]
  );

  const ambulanceRespond = useCallback(
    (ambulanceId: string, decision: "accept" | "decline") =>
      sendAction("ambulance_respond", { ambulanceId, decision }),
    [sendAction]
  );

  const switchAlternativeRoute = useCallback(
    (ambulanceId: string) =>
      sendAction("switch_alternative_route", { ambulanceId }),
    [sendAction]
  );

  const sendHospitalRequest = useCallback(
    (hospitalId: string) =>
      sendAction("send_hospital_request", { hospitalId }),
    [sendAction]
  );

  const hospitalRespond = useCallback(
    (hospitalId: string, decision: "accept" | "decline") =>
      sendAction("hospital_respond", { hospitalId, decision }),
    [sendAction]
  );

  const familyOverrideHospital = useCallback(
    (hospitalId: string) =>
      sendAction("family_override_hospital", { hospitalId }),
    [sendAction]
  );

  const addAmbulance = useCallback(
    (data: {
      id: string;
      type: AmbulanceType;
      areaName: string;
      lat: number;
      lng: number;
      contact: string;
    }) => sendAction("add_ambulance", data),
    [sendAction]
  );

  const removeAmbulance = useCallback(
    (id: string) => sendAction("remove_ambulance", { id }),
    [sendAction]
  );

  const changeSortMode = useCallback(
    (sortMode: SortMode) => sendAction("change_sort_mode", { sortMode }),
    [sendAction]
  );

  const setIncidentLocation = useCallback(
    (params: { query?: string; lat?: number; lng?: number }) =>
      sendAction("set_incident_location", params),
    [sendAction]
  );

  const resetSimulation = useCallback(() => {
    setLiveTranscript("");
    transcriptRef.current = "";
    committedTranscriptRef.current = "";
    sendAction("reset_simulation");
  }, [sendAction]);

  return {
    snapshot,
    connected,
    isRecordingMic,
    liveTranscript,
    micNotice,
    startMicRecordingCall,
    stopAndHangUpCall,
    sendLiveTranscript,
    sendAmbulanceRequest,
    ambulanceRespond,
    ambulanceStartTransport,
    ambulanceCompleteHandover,
    switchAlternativeRoute,
    sendHospitalRequest,
    hospitalRespond,
    familyOverrideHospital,
    addAmbulance,
    removeAmbulance,
    changeSortMode,
    setIncidentLocation,
    resetSimulation,
  };
}
