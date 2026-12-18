import fs from "node:fs";
import path from "node:path";
import type { IntegrationStatus } from "../shared/types";

let loaded = false;

export function ensureEnvLoaded(): void {
  if (loaded) return;
  loaded = true;
  const envPath = path.join(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    if (!(key in process.env) || process.env[key] === "") {
      process.env[key] = val;
    }
  }
}

export function getAwsCredentials() {
  ensureEnvLoaded();
  const region =
    process.env.AWS_REGION?.trim() ||
    process.env.NEXT_PUBLIC_AWS_REGION?.trim() ||
    "";
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID?.trim() || "";
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.trim() || "";
  const hasIam = Boolean(region && accessKeyId && secretAccessKey);

  return {
    region,
    hasIam,
    credentials: hasIam ? { accessKeyId, secretAccessKey } : undefined,
  };
}

export function getIntegrationStatus(postgresConnected: boolean): IntegrationStatus {
  ensureEnvLoaded();
  const { region, hasIam } = getAwsCredentials();
  const locationKey = process.env.NEXT_PUBLIC_AWS_LOCATION_API_KEY?.trim() || "";
  const openAiKey = process.env.OPENAI_API_KEY?.trim() || "";
  const databaseUrl = process.env.DATABASE_URL?.trim() || "";

  return {
    postgresConfigured: Boolean(databaseUrl),
    postgresConnected,
    openAiConfigured: Boolean(openAiKey),
    awsLocationConfigured: Boolean(region && (locationKey || hasIam)),
    awsRegion: region || "not-set",
  };
}
