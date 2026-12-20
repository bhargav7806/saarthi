import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { parse } from "node:url";
import next from "next";
import * as XLSX from "xlsx";
import { WebSocketServer, WebSocket } from "ws";
import { SAARTHI_CONFIG } from "../shared/config";
import type {
  Ambulance,
  AmbulanceType,
  CallLog,
  CallStatus,
  Hospital,
  HospitalMatch,
  Incident,
  RankedAmbulance,
  SaarthiSnapshot,
  SortMode,
  TrafficAlert,
  TrafficSignalZone,
  UserRole,
} from "../shared/types";
import {
  analyzeLiveSpeechWithAgent,
  transcribeAudioBufferWithOpenAI,
} from "./ai/openai-agent";
import {
  authenticateCredentials,
  parseSessionFromRequest,
  signSessionCookie,
} from "./auth/accounts";
import {
  calculateRouteAndEta,
  geocodeIncidentLocation,
  reverseGeocodeLocation,
  suggestPlaces,
} from "./aws/location";
import {
  deleteAmbulanceFromDb,
  getRecordingAudio,
  initPostgres,
  isPostgresConnected,
  loadAmbulancesFromDb,
  loadCallLogsFromDb,
  loadHospitalsFromDb,
  saveCallLogAndAudio,
  seedAmbulancesIfEmpty,
  seedHospitalsIfEmpty,
  upsertAmbulanceInDb,
} from "./db/postgres";
import { ensureEnvLoaded, getIntegrationStatus } from "./env";
import { rankAvailableAmbulances } from "./engine/ambulance-ranker";
import {
  createInitialDispatchState,
  findNextDispatchCandidate,
  startPendingRequest,
  tickDispatchTimer,
} from "./engine/dispatch-timer";
import {
  clearAllLoadingTimers,
  clearLoadingTimer,
  stepGpsSimulation,
} from "./engine/gps-simulator";
import { evaluateHospitalsForIncident } from "./engine/hospital-selector";
import { buildTrafficAlertForAmbulance } from "./engine/traffic-alerts";

ensureEnvLoaded();

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT || 3000);
const nextApp = next({ dev });
const nextHandler = nextApp.getRequestHandler();

function readJson<T>(relPath: string): T[] {
  const full = path.join(process.cwd(), relPath);
  if (!fs.existsSync(full)) return [];
  return JSON.parse(fs.readFileSync(full, "utf8")) as T[];
}

const seedAmbulances = readJson<Ambulance>("data/ambulances.json");
const seedHospitals = readJson<Hospital>("data/hospitals.json");
const trafficZones = readJson<TrafficSignalZone>("data/traffic-zones.json");

let ambulances: Ambulance[] = structuredClone(seedAmbulances);
let hospitals: Hospital[] = structuredClone(seedHospitals);
let activeIncident: Incident | null = null;
let rankedAmbulances: RankedAmbulance[] = [];
let hospitalMatches: HospitalMatch[] = [];
let dispatch = createInitialDispatchState();
let trafficAlerts: TrafficAlert[] = [];
let callLogs: CallLog[] = [];
let sortMode: SortMode = "best_match";
let callStatus: CallStatus = "idle";
let activeCallSeconds = 0;
let activeCallId: string | null = null;
let triageSeq = 0;

const clients = new Set<WebSocket>();

function getSnapshot(): SaarthiSnapshot {
  return {
    serverTime: new Date().toISOString(),
    integrations: getIntegrationStatus(isPostgresConnected()),
    ambulances,
    hospitals,
    activeIncident,
    rankedAmbulances,
    hospitalMatches,
    dispatch,
    trafficAlerts,
    trafficZones,
    callLogs,
    callStatus,
    activeCallSeconds,
  };
}

function broadcast(): void {
  const payload = JSON.stringify({ type: "snapshot", data: getSnapshot() });
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

async function refreshRankings(): Promise<void> {
  const [ranked, hospMatches] = await Promise.all([
    rankAvailableAmbulances(
      ambulances,
      activeIncident,
      dispatch.declinedAmbulanceIds,
      dispatch.timedOutAmbulanceIds,
      sortMode
    ),
    activeIncident
      ? evaluateHospitalsForIncident(hospitals, activeIncident, dispatch)
      : Promise.resolve([]),
  ]);
  rankedAmbulances = ranked;
  hospitalMatches = hospMatches;
}

function resetActiveMission(nextCallStatus: CallStatus): void {
  triageSeq += 1;
  clearAllLoadingTimers();
  for (const amb of ambulances) {
    if (
      amb.status === "Pending" ||
      amb.status === "En Route" ||
      amb.status === "At Incident" ||
      amb.status === "Transporting" ||
      amb.status === "Arrived at Hospital"
    ) {
      amb.status = "Available";
    }
    amb.assignedIncidentId = undefined;
    amb.assignedHospitalId = undefined;
    amb.activeRoute = undefined;
    amb.alternativeRoute = undefined;
    amb.usingAlternativeRoute = false;
    amb.routeProgress = 0;
  }
  activeIncident = null;
  hospitalMatches = [];
  dispatch = createInitialDispatchState();
  trafficAlerts = [];
  callStatus = nextCallStatus;
  activeCallSeconds = nextCallStatus === "in_call" ? 1 : 0;
  activeCallId =
    nextCallStatus === "in_call"
      ? `CALL-${Date.now().toString().slice(-5)}`
      : null;
}

async function updateLiveCallTriage(transcript: string): Promise<void> {
  if (!transcript.trim()) return;
  if (
    activeIncident &&
    (activeIncident.stage === "completed" ||
      activeIncident.stage === "arrived_at_hospital")
  ) {
    resetActiveMission(callStatus === "in_call" ? "in_call" : "idle");
  }
  const mySeq = ++triageSeq;
  const extracted = await analyzeLiveSpeechWithAgent(transcript);
  if (mySeq !== triageSeq) return; // Discard stale out-of-order response

  const geocoded = await geocodeIncidentLocation(extracted.locationText);
  if (mySeq !== triageSeq) return;

  const isNew = !activeIncident;
  const incId = activeIncident?.id || `INC-${Date.now().toString().slice(-5)}`;
  if (isNew) {
    activeCallId = activeCallId || `CALL-${Date.now().toString().slice(-5)}`;
  }
  const nextDispatch = isNew ? createInitialDispatchState() : dispatch;
  nextDispatch.activeIncidentId = incId;

  const nextIncident: Incident = {
    id: incId,
    locationText: geocoded.formattedAddress,
    location: geocoded.location,
    category: extracted.category,
    severity: extracted.severity,
    requiredAmbulanceType: extracted.requiredAmbulanceType,
    patientCount: extracted.patientCount,
    situationSummary: extracted.situationSummary,
    patientDetails: activeIncident?.patientDetails ?? {
      callerName: "Emergency Caller (Live Mic)",
      callerPhone: "+91-98XXX-XXXXX",
      patientAgeApprox: "Adult",
      notes: extracted.situationSummary,
    },
    languageDetected: extracted.languageDetected,
    transcript,
    createdAt: activeIncident?.createdAt || new Date().toISOString(),
    stage: callStatus === "in_call" ? "call_active" : "hung_up_ready",
  };
  nextIncident.patientDetails.notes = extracted.situationSummary;

  const [ranked, hospMatches] = await Promise.all([
    rankAvailableAmbulances(
      ambulances,
      nextIncident,
      nextDispatch.declinedAmbulanceIds,
      nextDispatch.timedOutAmbulanceIds,
      sortMode
    ),
    evaluateHospitalsForIncident(hospitals, nextIncident, nextDispatch),
  ]);
  if (mySeq !== triageSeq) return;

  // Commit atomically so the 1s heartbeat never broadcasts half-updated state
  dispatch = nextDispatch;
  activeIncident = nextIncident;
  rankedAmbulances = ranked;
  hospitalMatches = hospMatches;
  broadcast();
}

async function finalizeHangUp(finalTranscript?: string): Promise<void> {
  if (finalTranscript && finalTranscript.trim()) {
    await updateLiveCallTriage(finalTranscript);
  }
  callStatus = "hung_up";

  if (activeIncident) {
    activeIncident.stage = "hung_up_ready";
    const logId = activeCallId || `CALL-${Date.now().toString().slice(-5)}`;
    activeCallId = logId;

    const existingIdx = callLogs.findIndex((c) => c.id === logId);
    const entry: CallLog = {
      id: logId,
      timestamp: new Date().toISOString(),
      durationSeconds: Math.max(1, activeCallSeconds),
      language: activeIncident.languageDetected,
      transcript: activeIncident.transcript,
      incidentLocation: activeIncident.locationText,
      category: activeIncident.category,
      severity: activeIncident.severity,
      requiredType: activeIncident.requiredAmbulanceType,
      assignedAmbulanceId: dispatch.assignedAmbulanceId,
      selectedHospitalName:
        hospitals.find((h) => h.id === dispatch.acceptedHospitalId)?.name ??
        hospitals.find((h) => h.id === dispatch.requestedHospitalId)?.name ??
        null,
      recordingUrl: existingIdx >= 0 ? callLogs[existingIdx].recordingUrl : null,
      recordingMimeType:
        existingIdx >= 0 ? callLogs[existingIdx].recordingMimeType : null,
    };

    if (existingIdx >= 0) callLogs[existingIdx] = entry;
    else callLogs.unshift(entry);

    void saveCallLogAndAudio(entry);
  }

  await refreshRankings();
  broadcast();
}

async function handleAmbulanceAccept(ambulanceId: string): Promise<void> {
  const amb = ambulances.find((a) => a.id === ambulanceId);
  if (!amb || !activeIncident) return;

  amb.status = "En Route";
  amb.assignedIncidentId = activeIncident.id;
  amb.routeProgress = 0;
  amb.usingAlternativeRoute = false;

  const route = await calculateRouteAndEta(
    amb.location,
    activeIncident.location,
    amb.speedKmh ?? 42
  );
  amb.activeRoute = route.geometry;

  dispatch.pendingAmbulanceId = null;
  dispatch.secondsRemaining = 0;
  dispatch.assignedAmbulanceId = amb.id;
  dispatch.escalationAlert = null;
  activeIncident.stage = "ambulance_en_route";

  const acceptedHosp = hospitalMatches.find(
    (h) => h.hospital.id === dispatch.acceptedHospitalId
  );
  const alert = await buildTrafficAlertForAmbulance(
    amb,
    activeIncident,
    acceptedHosp,
    trafficZones
  );
  trafficAlerts = [
    alert,
    ...trafficAlerts.filter((t) => t.ambulanceId !== amb.id),
  ];

  if (callLogs[0]) {
    callLogs[0].assignedAmbulanceId = amb.id;
    void saveCallLogAndAudio(callLogs[0]);
  }

  await refreshRankings();
  broadcast();
}

async function handleAmbulanceDecline(ambulanceId: string): Promise<void> {
  const amb = ambulances.find((a) => a.id === ambulanceId);
  if (amb && amb.status === "Pending") amb.status = "Available";

  if (!dispatch.declinedAmbulanceIds.includes(ambulanceId)) {
    dispatch.declinedAmbulanceIds.push(ambulanceId);
  }
  dispatch.pendingAmbulanceId = null;
  dispatch.secondsRemaining = 0;

  await refreshRankings();

  const next = findNextDispatchCandidate(rankedAmbulances, dispatch);
  if (next && startPendingRequest(next.ambulance.id, ambulances, dispatch)) {
    await refreshRankings();
  } else {
    dispatch.escalationAlert = {
      active: true,
      message: "All matching ambulances declined — manual call center selection needed.",
      triggeredAt: new Date().toISOString(),
    };
  }
  broadcast();
}

async function handleHospitalChange(newHospitalId: string): Promise<void> {
  if (!activeIncident) return;

  const prevAccepted = dispatch.acceptedHospitalId;
  const prevRequested = dispatch.requestedHospitalId;

  // If family overrides after a hospital already accepted, notify & DENY GPS tracking
  if (prevAccepted && prevAccepted !== newHospitalId) {
    dispatch.revokedHospitalNotices[prevAccepted] =
      "Patient's family redirected transfer to another hospital. Live GPS tracking has been revoked and normal standby restored.";
    dispatch.acceptedHospitalId = null;
  } else if (prevRequested && prevRequested !== newHospitalId) {
    dispatch.revokedHospitalNotices[prevRequested] =
      "Call center reassigned patient to another hospital.";
  }

  delete dispatch.revokedHospitalNotices[newHospitalId];
  dispatch.requestedHospitalId = newHospitalId;

  const targetHospName =
    hospitals.find((h) => h.id === newHospitalId)?.name ?? null;
  if (callLogs[0]) {
    callLogs[0].selectedHospitalName = targetHospName;
    void saveCallLogAndAudio(callLogs[0]);
  }

  await refreshRankings();

  const assignedAmb = ambulances.find((a) => a.id === dispatch.assignedAmbulanceId);
  const targetHosp = hospitals.find((h) => h.id === newHospitalId);
  const newHospMatch = hospitalMatches.find((h) => h.hospital.id === newHospitalId);
  if (assignedAmb && targetHosp) {
    assignedAmb.assignedHospitalId = newHospitalId;
    if (
      assignedAmb.status === "Transporting" ||
      assignedAmb.status === "At Incident"
    ) {
      const r = await calculateRouteAndEta(
        assignedAmb.location,
        targetHosp.location,
        assignedAmb.speedKmh ?? 42
      );
      assignedAmb.activeRoute = r.geometry;
      if (assignedAmb.status === "Transporting") {
        assignedAmb.routeProgress = 0;
      }
    }
    const alert = await buildTrafficAlertForAmbulance(
      assignedAmb,
      activeIncident,
      newHospMatch ?? {
        hospital: targetHosp,
        etaFromIncidentMinutes: 5,
        distanceFromIncidentKm: 2,
        suitabilityScore: 80,
        routeFromIncident: [],
        status: "request_sent",
      },
      trafficZones
    );
    trafficAlerts = [
      alert,
      ...trafficAlerts.filter((t) => t.ambulanceId !== assignedAmb.id),
    ];
  }

  broadcast();
}

async function readRequestBody(req: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function startServer() {
  const pgOk = await initPostgres();
  if (pgOk) {
    const [dbAmbs, dbHosps, dbLogs] = await Promise.all([
      loadAmbulancesFromDb(),
      loadHospitalsFromDb(),
      loadCallLogsFromDb(),
    ]);
    if (dbAmbs.length > 0) {
      ambulances = dbAmbs;
      console.log(`[PostgreSQL] Loaded ${dbAmbs.length} ambulances from DB.`);
    } else {
      await seedAmbulancesIfEmpty(ambulances);
    }

    if (dbHosps.length > 0) {
      hospitals = dbHosps;
      console.log(`[PostgreSQL] Loaded ${dbHosps.length} hospitals from DB.`);
    } else {
      await seedHospitalsIfEmpty(hospitals);
    }

    if (dbLogs.length > 0) callLogs = dbLogs;
  }

  await nextApp.prepare();
  await refreshRankings();

  const server = http.createServer(async (req, res) => {
    const parsedUrl = parse(req.url || "/", true);
    const pathname = parsedUrl.pathname || "/";

    // --- Auth API ---
    if (pathname === "/api/auth/login" && req.method === "POST") {
      try {
        const body = JSON.parse((await readRequestBody(req)).toString("utf8")) as {
          role: UserRole;
          username: string;
          password: string;
          entityId?: string;
        };
        const user = authenticateCredentials(
          body.role,
          body.username,
          body.password,
          body.entityId
        );
        if (!user) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid username or password" }));
          return;
        }
        const token = signSessionCookie(user);
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Set-Cookie": `saarthi_session=${encodeURIComponent(
            token
          )}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`,
        });
        res.end(JSON.stringify({ user }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: (err as Error).message }));
      }
      return;
    }

    if (pathname === "/api/auth/logout" && req.method === "POST") {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Set-Cookie": "saarthi_session=; Path=/; HttpOnly; Max-Age=0",
      });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (pathname === "/api/auth/me" && req.method === "GET") {
      const user = parseSessionFromRequest(req);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ user }));
      return;
    }

    // --- Audio Recording Upload & Streaming Playback ---
    if (pathname.startsWith("/api/recordings/")) {
      const callId = pathname.replace("/api/recordings/", "").trim();
      if (req.method === "POST") {
        const audioBuf = await readRequestBody(req);
        const mimeType = String(req.headers["content-type"] || "audio/webm");
        const targetId = callId === "latest" ? activeCallId || `CALL-${Date.now().toString().slice(-5)}` : callId;

        const existing = callLogs.find((c) => c.id === targetId);
        if (existing) {
          existing.recordingUrl = `/api/recordings/${targetId}`;
          existing.recordingMimeType = mimeType;
          if (
            !existing.transcript.trim() ||
            existing.transcript.trim().length < 15 ||
            existing.transcript === "Recorded voice call"
          ) {
            const transcribed = await transcribeAudioBufferWithOpenAI(
              audioBuf,
              mimeType
            );
            if (transcribed?.text) {
              existing.transcript = transcribed.text;
              await updateLiveCallTriage(transcribed.text);
            }
          }
          await saveCallLogAndAudio(existing, audioBuf);
        } else {
          // If audio arrived before hang-up finalized, still transcribe via Whisper if configured
          const whisper = await transcribeAudioBufferWithOpenAI(audioBuf, mimeType);
          if (whisper?.text) {
            await updateLiveCallTriage(whisper.text);
          }
          const log: CallLog = {
            id: targetId,
            timestamp: new Date().toISOString(),
            durationSeconds: Math.max(1, activeCallSeconds),
            language: whisper?.language || activeIncident?.languageDetected || "Auto",
            transcript: whisper?.text || activeIncident?.transcript || "Recorded voice call",
            incidentLocation: activeIncident?.locationText || "Ahmedabad",
            category: activeIncident?.category || "general",
            severity: activeIncident?.severity || "moderate",
            requiredType: activeIncident?.requiredAmbulanceType || "BLS",
            assignedAmbulanceId: dispatch.assignedAmbulanceId,
            selectedHospitalName: null,
            recordingUrl: `/api/recordings/${targetId}`,
            recordingMimeType: mimeType,
          };
          callLogs.unshift(log);
          await saveCallLogAndAudio(log, audioBuf);
        }
        broadcast();
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, recordingUrl: `/api/recordings/${targetId}` }));
        return;
      }

      if (req.method === "GET") {
        const audio = await getRecordingAudio(callId);
        if (!audio) {
          res.writeHead(404);
          res.end("Recording not found");
          return;
        }
        res.writeHead(200, {
          "Content-Type": audio.mimeType,
          "Content-Length": audio.buffer.length,
        });
        res.end(audio.buffer);
        return;
      }
    }

    // --- Excel (.xlsx) Exports for Call Center ---
    if (pathname === "/api/export/ambulances.xlsx") {
      const rows = ambulances.map((a) => ({
        "Ambulance ID": a.id,
        Location: a.areaName,
        Latitude: a.location.lat,
        Longitude: a.location.lng,
        "Ambulance Type": a.type,
        Availability: a.status,
        Contact: a.contact,
      }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(rows),
        "Ahmedabad Ambulances"
      );
      const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      res.writeHead(200, {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="saarthi-ambulances.xlsx"',
      });
      res.end(buf);
      return;
    }

    if (pathname === "/api/export/hospitals.xlsx") {
      const rows = hospitals.map((h) => ({
        "Hospital ID": h.id,
        "Hospital Name": h.name,
        Capabilities: h.capabilitiesText,
        Location: h.areaName,
        Latitude: h.location.lat,
        Longitude: h.location.lng,
      }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(rows),
        "Ahmedabad Hospitals"
      );
      const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      res.writeHead(200, {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="saarthi-hospitals.xlsx"',
      });
      res.end(buf);
      return;
    }

    if (pathname === "/api/snapshot") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(getSnapshot()));
      return;
    }

    if (pathname === "/api/places/suggest") {
      const q = String(parsedUrl.query.q || "").trim();
      const items = await suggestPlaces(q);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ suggestions: items }));
      return;
    }

    if (pathname === "/api/places/reverse") {
      const lat = Number(parsedUrl.query.lat);
      const lng = Number(parsedUrl.query.lng);
      if (Number.isNaN(lat) || Number.isNaN(lng)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid lat/lng" }));
        return;
      }
      const address = await reverseGeocodeLocation(lat, lng);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ address }));
      return;
    }

    if (pathname === "/api/geocode") {
      const q = String(parsedUrl.query.q || "").trim();
      if (!q) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Missing q" }));
        return;
      }
      const geo = await geocodeIncidentLocation(q);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(geo));
      return;
    }

    await nextHandler(req, res, parsedUrl);
  });

  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (ws) => {
    clients.add(ws);
    ws.send(JSON.stringify({ type: "snapshot", data: getSnapshot() }));

    ws.on("message", async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          action: string;
          payload?: Record<string, unknown>;
        };
        const p = msg.payload ?? {};

        switch (msg.action) {
          case "start_mic_call": {
            resetActiveMission("in_call");
            await refreshRankings();
            broadcast();
            break;
          }

          case "live_transcript_update": {
            await updateLiveCallTriage(String(p.transcript || ""));
            break;
          }

          case "hang_up_call": {
            await finalizeHangUp(
              p.transcript ? String(p.transcript) : undefined
            );
            break;
          }

          case "send_ambulance_request": {
            const ambulanceId = String(p.ambulanceId || "");
            if (startPendingRequest(ambulanceId, ambulances, dispatch)) {
              if (activeIncident) activeIncident.stage = "dispatch_pending";
              await refreshRankings();
              broadcast();
            }
            break;
          }

          case "ambulance_respond": {
            const ambulanceId = String(
              p.ambulanceId || dispatch.pendingAmbulanceId || ""
            );
            if (p.decision === "accept") {
              await handleAmbulanceAccept(ambulanceId);
            } else if (p.decision === "decline") {
              await handleAmbulanceDecline(ambulanceId);
            }
            break;
          }

          case "switch_alternative_route": {
            const ambulanceId = String(p.ambulanceId || "");
            const amb = ambulances.find((a) => a.id === ambulanceId);
            if (amb && amb.alternativeRoute && amb.alternativeRoute.length >= 2) {
              amb.activeRoute = amb.alternativeRoute;
              amb.usingAlternativeRoute = true;
              amb.routeProgress = 0;
              const alert = trafficAlerts.find((t) => t.ambulanceId === ambulanceId);
              if (alert) {
                alert.usingAlternativeRoute = true;
                alert.etaMinutes = alert.alternativeEtaMinutes;
              }
              broadcast();
            }
            break;
          }

          case "send_hospital_request": {
            const hospitalId = String(p.hospitalId || "");
            if (hospitalId) {
              await handleHospitalChange(hospitalId);
            }
            break;
          }

          case "hospital_respond": {
            const hospitalId = String(p.hospitalId || "");
            const decision = String(p.decision || "");
            if (decision === "accept" && hospitalId) {
              dispatch.acceptedHospitalId = hospitalId;
              dispatch.requestedHospitalId = hospitalId;
              dispatch.declinedHospitalIds = dispatch.declinedHospitalIds.filter(
                (id) => id !== hospitalId
              );
              delete dispatch.revokedHospitalNotices[hospitalId];
              await refreshRankings();

              const amb = ambulances.find(
                (a) => a.id === dispatch.assignedAmbulanceId
              );
              const hospMatch = hospitalMatches.find(
                (h) => h.hospital.id === hospitalId
              );
              if (amb && activeIncident && hospMatch) {
                amb.assignedHospitalId = hospitalId;
                const alert = await buildTrafficAlertForAmbulance(
                  amb,
                  activeIncident,
                  hospMatch,
                  trafficZones
                );
                trafficAlerts = [
                  alert,
                  ...trafficAlerts.filter((t) => t.ambulanceId !== amb.id),
                ];
              }
              if (callLogs[0]) {
                callLogs[0].selectedHospitalName =
                  hospitals.find((h) => h.id === hospitalId)?.name ?? null;
                void saveCallLogAndAudio(callLogs[0]);
              }
              broadcast();
            } else if (decision === "decline" && hospitalId) {
              if (!dispatch.declinedHospitalIds.includes(hospitalId)) {
                dispatch.declinedHospitalIds.push(hospitalId);
              }
              if (dispatch.requestedHospitalId === hospitalId) {
                dispatch.requestedHospitalId = null;
              }
              dispatch.revokedHospitalNotices[hospitalId] =
                "Declined by hospital due to availability.";
              dispatch.escalationAlert = {
                active: true,
                message: `${
                  hospitals.find((h) => h.id === hospitalId)?.name || hospitalId
                } declined — select the next recommended hospital.`,
                triggeredAt: new Date().toISOString(),
              };
              await refreshRankings();
              broadcast();
            }
            break;
          }

          case "ambulance_start_transport": {
            const ambulanceId = String(p.ambulanceId || dispatch.assignedAmbulanceId || "");
            const amb = ambulances.find((a) => a.id === ambulanceId);
            const targetHospId = dispatch.acceptedHospitalId || dispatch.requestedHospitalId;
            const targetHosp = hospitals.find((h) => h.id === targetHospId);
            if (amb && activeIncident && targetHosp) {
              clearLoadingTimer(amb.id);
              const route = await calculateRouteAndEta(
                amb.location,
                targetHosp.location,
                amb.speedKmh ?? 42
              );
              amb.status = "Transporting";
              amb.assignedHospitalId = targetHosp.id;
              amb.activeRoute = route.geometry;
              amb.routeProgress = 0;
              amb.usingAlternativeRoute = false;
              activeIncident.stage = "transporting_to_hospital";

              const hospMatch = hospitalMatches.find((h) => h.hospital.id === targetHosp.id);
              const alert = await buildTrafficAlertForAmbulance(
                amb,
                activeIncident,
                hospMatch,
                trafficZones
              );
              trafficAlerts = [
                alert,
                ...trafficAlerts.filter((t) => t.ambulanceId !== amb.id),
              ];
              broadcast();
            }
            break;
          }

          case "ambulance_complete_handover": {
            resetActiveMission("idle");
            await refreshRankings();
            broadcast();
            break;
          }

          case "family_override_hospital": {
            const newHospitalId = String(p.hospitalId || "");
            if (newHospitalId) {
              await handleHospitalChange(newHospitalId);
            }
            break;
          }

          case "add_ambulance": {
            const newAmb: Ambulance = {
              id: String(p.id || `AMD-AMB-${ambulances.length + 1}`),
              callSign: String(p.id || `AMD-AMB-${ambulances.length + 1}`),
              type: (String(p.type || "ALS") as AmbulanceType) || "ALS",
              status: "Available",
              location: {
                lat: Number(p.lat) || 23.0338,
                lng: Number(p.lng) || 72.567,
              },
              areaName: String(p.areaName || "Navrangpura, Ahmedabad"),
              contact: String(p.contact || "+91 98250 00999"),
              speedKmh: 42,
            };
            ambulances.unshift(newAmb);
            void upsertAmbulanceInDb(newAmb);
            await refreshRankings();
            broadcast();
            break;
          }

          case "remove_ambulance": {
            const idToRemove = String(p.id || "");
            ambulances = ambulances.filter((a) => a.id !== idToRemove);
            void deleteAmbulanceFromDb(idToRemove);
            await refreshRankings();
            broadcast();
            break;
          }

          case "change_sort_mode": {
            sortMode = (String(p.sortMode || "best_match") as SortMode) || "best_match";
            await refreshRankings();
            broadcast();
            break;
          }

          case "set_incident_location": {
            const locQuery = p.query ? String(p.query) : "";
            const manualLat = typeof p.lat === "number" ? p.lat : null;
            const manualLng = typeof p.lng === "number" ? p.lng : null;

            let resolved: { location: { lat: number; lng: number }; formattedAddress: string };
            if (manualLat !== null && manualLng !== null) {
              const label =
                locQuery.trim() ||
                (await reverseGeocodeLocation(manualLat, manualLng));
              resolved = {
                location: { lat: manualLat, lng: manualLng },
                formattedAddress: label,
              };
            } else {
              resolved = await geocodeIncidentLocation(locQuery);
            }

            if (!activeIncident) {
              const incId = `INC-${Date.now().toString().slice(-5)}`;
              dispatch = createInitialDispatchState();
              dispatch.activeIncidentId = incId;
              activeIncident = {
                id: incId,
                locationText: resolved.formattedAddress,
                location: resolved.location,
                category: "general",
                severity: "moderate",
                requiredAmbulanceType: "BLS",
                patientCount: 1,
                situationSummary: `Manual map pin at ${resolved.formattedAddress}`,
                patientDetails: {
                  callerName: "Operator Map Pin",
                  callerPhone: "+91-98XXX-XXXXX",
                  patientAgeApprox: "Adult",
                  notes: `Location set via map search: ${resolved.formattedAddress}`,
                },
                languageDetected: "Manual",
                transcript: `Location pinned: ${resolved.formattedAddress}`,
                createdAt: new Date().toISOString(),
                stage: "hung_up_ready",
              };
            } else {
              activeIncident.location = resolved.location;
              activeIncident.locationText = resolved.formattedAddress;
            }
            await refreshRankings();
            broadcast();
            break;
          }

          case "reset_simulation": {
            const dbAmbs = await loadAmbulancesFromDb();
            const dbHosps = await loadHospitalsFromDb();
            ambulances = dbAmbs.length > 0 ? dbAmbs : structuredClone(seedAmbulances);
            hospitals = dbHosps.length > 0 ? dbHosps : structuredClone(seedHospitals);
            resetActiveMission("idle");
            await refreshRankings();
            broadcast();
            break;
          }
        }
      } catch (err) {
        console.error("[WS Error]:", err);
      }
    });

    ws.on("close", () => {
      clients.delete(ws);
    });
  });

  let ticks = 0;
  setInterval(async () => {
    ticks += 1;
    if (callStatus === "in_call") {
      activeCallSeconds += 1;
    }

    const timerResult = tickDispatchTimer(ambulances, rankedAmbulances, dispatch);
    const gpsResult = stepGpsSimulation(
      ambulances,
      activeIncident,
      hospitalMatches,
      dispatch.acceptedHospitalId || dispatch.requestedHospitalId,
      trafficAlerts
    );

    if (gpsResult.startedTransportForId && activeIncident) {
      const amb = ambulances.find((a) => a.id === gpsResult.startedTransportForId);
      const hospMatch = hospitalMatches.find(
        (h) => h.hospital.id === (dispatch.acceptedHospitalId || dispatch.requestedHospitalId)
      );
      if (amb) {
        const alert = await buildTrafficAlertForAmbulance(
          amb,
          activeIncident,
          hospMatch,
          trafficZones
        );
        trafficAlerts = [
          alert,
          ...trafficAlerts.filter((t) => t.ambulanceId !== amb.id),
        ];
      }
    }

    if (
      timerResult.timedOutAmbulanceId ||
      timerResult.forwardedToId ||
      ticks % 4 === 0
    ) {
      await refreshRankings();
    }
    broadcast();
  }, SAARTHI_CONFIG.GPS_TICK_MS);

  server.listen(port, () => {
    console.log(`> Saarthi running on http://localhost:${port}`);
  });
}

void startServer();
