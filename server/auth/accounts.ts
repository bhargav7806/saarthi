import crypto from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { AuthUser, UserRole } from "../../shared/types";
import { ensureEnvLoaded } from "../env";

function getSecret(): string {
  ensureEnvLoaded();
  return process.env.SESSION_SECRET?.trim() || "saarthi-local-dev-secret-change-me";
}

export function authenticateCredentials(
  role: UserRole,
  username: string,
  password: string,
  entityId?: string
): AuthUser | null {
  const cleanUser = username.trim();
  const cleanPass = password.trim();

  if (role === "call_center") {
    if (
      (cleanUser === "callcenter" || cleanUser === "admin") &&
      cleanPass === "saarthi123"
    ) {
      return {
        username: cleanUser,
        role: "call_center",
        displayName: "Central Call Center Operator",
      };
    }
    return null;
  }

  if (role === "hospital") {
    if (cleanPass !== "hospital123") return null;
    const hospId = entityId?.trim() || (cleanUser.startsWith("AMD-HOSP-") ? cleanUser : "AMD-HOSP-001");
    return {
      username: cleanUser || hospId,
      role: "hospital",
      entityId: hospId,
      displayName: `Hospital Desk (${hospId})`,
    };
  }

  if (role === "ambulance") {
    if (cleanPass !== "ambulance123") return null;
    const ambId = entityId?.trim() || (cleanUser.startsWith("AMD-AMB-") ? cleanUser : "AMD-AMB-001");
    return {
      username: cleanUser || ambId,
      role: "ambulance",
      entityId: ambId,
      displayName: `Ambulance Crew (${ambId})`,
    };
  }

  return null;
}

export function signSessionCookie(user: AuthUser): string {
  const payload = Buffer.from(JSON.stringify(user), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionCookie(token: string | undefined): AuthUser | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("base64url");

  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as AuthUser;
  } catch {
    return null;
  }
}

export function parseSessionFromRequest(req: IncomingMessage): AuthUser | null {
  const cookieHeader = req.headers.cookie || "";
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === "saarthi_session") {
      return verifySessionCookie(decodeURIComponent(rest.join("=")));
    }
  }
  return null;
}
