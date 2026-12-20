import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import type {
  Ambulance,
  AmbulanceStatus,
  AmbulanceType,
  CallLog,
  Hospital,
} from "../../shared/types";
import { ensureEnvLoaded } from "../env";

let pool: Pool | null = null;
let pgConnected = false;

/**
 * Matches user's exact PostgreSQL schema from ahmedabad_fleet_hospitals_postgres.sql
 * plus saarthi_call_logs for call history and stored audio recordings.
 */
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS hospitals (
  hospital_id VARCHAR(20) PRIMARY KEY,
  hospital_name VARCHAR(255) NOT NULL,
  capabilities TEXT,
  location TEXT,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  aws_coordinates VARCHAR(50),
  eta VARCHAR(50),
  distance DOUBLE PRECISION
);

CREATE TABLE IF NOT EXISTS ambulances (
  ambulance_id VARCHAR(20) PRIMARY KEY,
  location TEXT,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  aws_coordinates VARCHAR(50),
  ambulance_type VARCHAR(50),
  availability VARCHAR(50),
  eta VARCHAR(50),
  contact VARCHAR(50)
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
    console.log("[PostgreSQL] Connected and schema verified (ambulances, hospitals, saarthi_call_logs).");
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

export async function loadAmbulancesFromDb(): Promise<Ambulance[]> {
  if (!pool || !pgConnected) return [];
  try {
    const res = await pool.query(
      `SELECT ambulance_id, location, latitude, longitude, ambulance_type, availability, eta, contact
       FROM ambulances
       ORDER BY ambulance_id ASC`
    );
    return res.rows.map((r) => ({
      id: String(r.ambulance_id),
      callSign: String(r.ambulance_id),
      type: (String(r.ambulance_type || "BLS") as AmbulanceType),
      status: (String(r.availability || "Available") as AmbulanceStatus),
      location: {
        lat: Number(r.latitude),
        lng: Number(r.longitude),
      },
      areaName: String(r.location || ""),
      contact: String(r.contact || ""),
      baseEtaLabel: r.eta ? String(r.eta) : "",
      speedKmh: 42,
    }));
  } catch (err) {
    console.warn("[PostgreSQL] Load ambulances error:", (err as Error).message);
    return [];
  }
}

export async function loadHospitalsFromDb(): Promise<Hospital[]> {
  if (!pool || !pgConnected) return [];
  try {
    const res = await pool.query(
      `SELECT hospital_id, hospital_name, capabilities, location, latitude, longitude
       FROM hospitals
       ORDER BY hospital_id ASC`
    );
    return res.rows.map((r) => {
      const capText = String(r.capabilities || "");
      const capabilities = capText
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

      return {
        id: String(r.hospital_id),
        name: String(r.hospital_name),
        capabilitiesText: capText,
        capabilities,
        areaName: String(r.location || ""),
        location: {
          lat: Number(r.latitude),
          lng: Number(r.longitude),
        },
      };
    });
  } catch (err) {
    console.warn("[PostgreSQL] Load hospitals error:", (err as Error).message);
    return [];
  }
}

/** Seeds the ambulances table ONLY if it currently has 0 rows. */
export async function seedAmbulancesIfEmpty(ambulances: Ambulance[]): Promise<void> {
  if (!pool || !pgConnected) return;
  try {
    const countRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM ambulances");
    if ((countRes.rows[0]?.cnt ?? 0) > 0) return;

    for (const a of ambulances) {
      await upsertAmbulanceInDb(a);
    }
  } catch (err) {
    console.warn("[PostgreSQL] Seed ambulances error:", (err as Error).message);
  }
}

/** Seeds the hospitals table ONLY if it currently has 0 rows. */
export async function seedHospitalsIfEmpty(hospitals: Hospital[]): Promise<void> {
  if (!pool || !pgConnected) return;
  try {
    const countRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM hospitals");
    if ((countRes.rows[0]?.cnt ?? 0) > 0) return;

    for (const h of hospitals) {
      await pool.query(
        `INSERT INTO hospitals (hospital_id, hospital_name, capabilities, location, latitude, longitude, aws_coordinates)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (hospital_id) DO NOTHING`,
        [
          h.id,
          h.name,
          h.capabilitiesText,
          h.areaName,
          h.location.lat,
          h.location.lng,
          `[${h.location.lng}, ${h.location.lat}]`,
        ]
      );
    }
  } catch (err) {
    console.warn("[PostgreSQL] Seed hospitals error:", (err as Error).message);
  }
}

export async function upsertAmbulanceInDb(a: Ambulance): Promise<void> {
  if (!pool || !pgConnected) return;
  try {
    await pool.query(
      `INSERT INTO ambulances (
        ambulance_id, location, latitude, longitude, aws_coordinates,
        ambulance_type, availability, eta, contact
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (ambulance_id) DO UPDATE SET
        location = EXCLUDED.location,
        latitude = EXCLUDED.latitude,
        longitude = EXCLUDED.longitude,
        aws_coordinates = EXCLUDED.aws_coordinates,
        ambulance_type = EXCLUDED.ambulance_type,
        availability = EXCLUDED.availability,
        contact = EXCLUDED.contact`,
      [
        a.id,
        a.areaName,
        a.location.lat,
        a.location.lng,
        `[${a.location.lng}, ${a.location.lat}]`,
        a.type,
        a.status,
        a.baseEtaLabel || "",
        a.contact,
      ]
    );
  } catch (err) {
    console.warn("[PostgreSQL] Upsert ambulance error:", (err as Error).message);
  }
}

export async function deleteAmbulanceFromDb(ambulanceId: string): Promise<void> {
  if (!pool || !pgConnected) return;
  try {
    await pool.query("DELETE FROM ambulances WHERE ambulance_id = $1", [
      ambulanceId,
    ]);
  } catch (err) {
    console.warn("[PostgreSQL] Delete ambulance error:", (err as Error).message);
  }
}

export async function saveCallLogAndAudio(
  log: CallLog,
  audioBuffer?: Buffer
): Promise<void> {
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
        transcript = CASE
          WHEN LENGTH(EXCLUDED.transcript) > LENGTH(saarthi_call_logs.transcript)
            THEN EXCLUDED.transcript
          ELSE saarthi_call_logs.transcript
        END,
        assigned_ambulance_id = COALESCE(EXCLUDED.assigned_ambulance_id, saarthi_call_logs.assigned_ambulance_id),
        selected_hospital_name = COALESCE(EXCLUDED.selected_hospital_name, saarthi_call_logs.selected_hospital_name),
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
