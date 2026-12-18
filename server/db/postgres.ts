import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import type { Ambulance, CallLog, Hospital } from "../../shared/types";
import { ensureEnvLoaded } from "../env";

let pool: Pool | null = null;
let pgConnected = false;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS saarthi_ambulances (
  id TEXT PRIMARY KEY,
  call_sign TEXT NOT NULL,
  type TEXT NOT NULL,
  status TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  area_name TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  base_eta_label TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS saarthi_hospitals (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  capabilities_text TEXT NOT NULL,
  capabilities JSONB NOT NULL DEFAULT '[]'::jsonb,
  area_name TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS saarthi_call_logs (
  id TEXT PRIMARY KEY,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  language TEXT NOT NULL,
  transcript TEXT NOT NULL,
  incident_location TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  required_type TEXT NOT NULL,
  assigned_ambulance_id TEXT,
  selected_hospital_name TEXT,
  recording_url TEXT,
  recording_mime_type TEXT,
  recording_bytes BYTEA
);
`;

export function isPostgresConnected(): boolean {
  return pgConnected;
}

export async function initPostgres(): Promise<boolean> {
  ensureEnvLoaded();
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (!dbUrl) {
    pgConnected = false;
    return false;
  }

  try {
    pool = new Pool({ connectionString: dbUrl });
    await pool.query(SCHEMA_SQL);
    pgConnected = true;
    console.log("[PostgreSQL] Connected and schema verified.");
    return true;
  } catch (err) {
    console.warn(
      "[PostgreSQL] Connection failed, falling back to local storage:",
      (err as Error).message
    );
    pgConnected = false;
    pool = null;
    return false;
  }
}

export async function syncAmbulancesToDb(ambulances: Ambulance[]): Promise<void> {
  if (!pool || !pgConnected) return;
  try {
    await pool.query("DELETE FROM saarthi_ambulances");
    for (const a of ambulances) {
      await pool.query(
        `INSERT INTO saarthi_ambulances (id, call_sign, type, status, lat, lng, area_name, contact, base_eta_label)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO UPDATE SET
           type = EXCLUDED.type, status = EXCLUDED.status, lat = EXCLUDED.lat, lng = EXCLUDED.lng,
           area_name = EXCLUDED.area_name, contact = EXCLUDED.contact, updated_at = NOW()`,
        [
          a.id,
          a.callSign,
          a.type,
          a.status,
          a.location.lat,
          a.location.lng,
          a.areaName,
          a.contact,
          a.baseEtaLabel || "",
        ]
      );
    }
  } catch (err) {
    console.warn("[PostgreSQL] Sync ambulances error:", (err as Error).message);
  }
}

export async function syncHospitalsToDb(hospitals: Hospital[]): Promise<void> {
  if (!pool || !pgConnected) return;
  try {
    await pool.query("DELETE FROM saarthi_hospitals");
    for (const h of hospitals) {
      await pool.query(
        `INSERT INTO saarthi_hospitals (id, name, capabilities_text, capabilities, area_name, lat, lng)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name, capabilities_text = EXCLUDED.capabilities_text,
           capabilities = EXCLUDED.capabilities, area_name = EXCLUDED.area_name,
           lat = EXCLUDED.lat, lng = EXCLUDED.lng, updated_at = NOW()`,
        [
          h.id,
          h.name,
          h.capabilitiesText,
          JSON.stringify(h.capabilities),
          h.areaName,
          h.location.lat,
          h.location.lng,
        ]
      );
    }
  } catch (err) {
    console.warn("[PostgreSQL] Sync hospitals error:", (err as Error).message);
  }
}

export async function saveCallLogAndAudio(
  log: CallLog,
  audioBuffer?: Buffer
): Promise<void> {
  // Always save local audio fallback under uploads/recordings so audio replay works even without DB
  if (audioBuffer && audioBuffer.length > 0) {
    const dir = path.join(process.cwd(), "uploads", "recordings");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${log.id}.webm`), audioBuffer);
  }

  if (!pool || !pgConnected) return;
  try {
    await pool.query(
      `INSERT INTO saarthi_call_logs (
        id, timestamp, duration_seconds, language, transcript, incident_location,
        category, severity, required_type, assigned_ambulance_id, selected_hospital_name,
        recording_url, recording_mime_type, recording_bytes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      ON CONFLICT (id) DO UPDATE SET
        assigned_ambulance_id = EXCLUDED.assigned_ambulance_id,
        selected_hospital_name = EXCLUDED.selected_hospital_name,
        recording_url = COALESCE(EXCLUDED.recording_url, saarthi_call_logs.recording_url),
        recording_bytes = COALESCE(EXCLUDED.recording_bytes, saarthi_call_logs.recording_bytes)`,
      [
        log.id,
        log.timestamp,
        log.durationSeconds,
        log.language,
        log.transcript,
        log.incidentLocation,
        log.category,
        log.severity,
        log.requiredType,
        log.assignedAmbulanceId,
        log.selectedHospitalName,
        log.recordingUrl,
        log.recordingMimeType,
        audioBuffer ?? null,
      ]
    );
  } catch (err) {
    console.warn("[PostgreSQL] Save call log error:", (err as Error).message);
  }
}

export async function loadCallLogsFromDb(): Promise<CallLog[]> {
  if (!pool || !pgConnected) return [];
  try {
    const res = await pool.query(
      `SELECT id, timestamp, duration_seconds, language, transcript, incident_location,
              category, severity, required_type, assigned_ambulance_id, selected_hospital_name,
              recording_url, recording_mime_type
       FROM saarthi_call_logs
       ORDER BY timestamp DESC
       LIMIT 50`
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      timestamp: new Date(r.timestamp as string).toISOString(),
      durationSeconds: Number(r.duration_seconds),
      language: String(r.language),
      transcript: String(r.transcript),
      incidentLocation: String(r.incident_location),
      category: r.category,
      severity: r.severity,
      requiredType: r.required_type,
      assignedAmbulanceId: r.assigned_ambulance_id ? String(r.assigned_ambulance_id) : null,
      selectedHospitalName: r.selected_hospital_name ? String(r.selected_hospital_name) : null,
      recordingUrl: r.recording_url ? String(r.recording_url) : null,
      recordingMimeType: r.recording_mime_type ? String(r.recording_mime_type) : null,
    }));
  } catch {
    return [];
  }
}

export async function getRecordingAudio(
  callId: string
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (pool && pgConnected) {
    try {
      const res = await pool.query(
        `SELECT recording_bytes, recording_mime_type FROM saarthi_call_logs WHERE id = $1`,
        [callId]
      );
      const row = res.rows[0];
      if (row?.recording_bytes) {
        return {
          buffer: row.recording_bytes as Buffer,
          mimeType: String(row.recording_mime_type || "audio/webm"),
        };
      }
    } catch {
      // Fall back to disk file below
    }
  }

  const diskPath = path.join(process.cwd(), "uploads", "recordings", `${callId}.webm`);
  if (fs.existsSync(diskPath)) {
    return { buffer: fs.readFileSync(diskPath), mimeType: "audio/webm" };
  }
  return null;
}
