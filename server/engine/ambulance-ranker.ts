import type {
  Ambulance,
  AmbulanceType,
  Incident,
  RankedAmbulance,
  SortMode,
} from "../../shared/types";
import { calculateRouteAndEta, haversineKm } from "../aws/location";

function isTypeEligible(
  ambType: AmbulanceType,
  requiredType: AmbulanceType
): { eligible: boolean; reason: string } {
  if (ambType === requiredType) {
    return { eligible: true, reason: `Exact ${requiredType} match` };
  }

  switch (requiredType) {
    case "NICU/Pediatric":
      if (ambType === "ALS") {
        return { eligible: true, reason: "ALS backup for pediatric/neonatal case" };
      }
      return { eligible: false, reason: "" };

    case "ALS":
      return { eligible: false, reason: "" };

    case "BLS":
      if (ambType === "ALS" || ambType === "MFR") {
        return { eligible: true, reason: `Nearby ${ambType} ready for BLS case` };
      }
      return { eligible: false, reason: "" };

    case "MFR":
      if (ambType === "BLS" || ambType === "ALS") {
        return { eligible: true, reason: `Nearby ${ambType} stabilization unit` };
      }
      return { eligible: false, reason: "" };

    case "PTV":
      if (ambType === "BLS") {
        return { eligible: true, reason: "BLS backup for patient transfer" };
      }
      return { eligible: false, reason: "" };
  }
}

/**
 * Expanding Concentric Circle Nearest-Ambulance Search (n = 0.5 km step):
 * 1) Marks incident center and expands circles by n = 0.5 km (0.5, 1.0, 1.5, ... km).
 * 2) The very first ambulance found in the innermost circle becomes the Top Pick.
 * 3) Continues collecting up to 8 nearest candidates, calculates fast street routes
 *    for only those top candidates, and ranks strictly by fastest arrival (single mode).
 */
export async function rankAvailableAmbulances(
  ambulances: Ambulance[],
  incident: Incident | null,
  declinedIds: string[] = [],
  timedOutIds: string[] = [],
  sortMode: SortMode = "fastest_eta"
): Promise<RankedAmbulance[]> {
  const availableOnly = ambulances.filter((a) => a.status === "Available");

  if (!incident) {
    const baseline = availableOnly.map((ambulance) => {
      const parsedMin = parseInt(ambulance.baseEtaLabel || "8", 10) || 8;
      const dist = Number(((parsedMin * 40) / 60).toFixed(1));
      return {
        ambulance,
        etaMinutes: parsedMin,
        distanceKm: dist,
        rankScore: parsedMin,
        routeGeometry: [],
        fitReason: `${ambulance.type} • ${ambulance.areaName}`,
      } satisfies RankedAmbulance;
    });

    if (sortMode === "type") {
      baseline.sort(
        (a, b) =>
          a.ambulance.type.localeCompare(b.ambulance.type) ||
          a.etaMinutes - b.etaMinutes
      );
    } else if (sortMode === "shortest_distance") {
      baseline.sort((a, b) => a.distanceKm - b.distanceKm);
    } else {
      baseline.sort((a, b) => a.etaMinutes - b.etaMinutes);
    }
    return baseline;
  }

  const requiredType = incident.requiredAmbulanceType;

  // Compute straight-line distance from incident for all eligible Available units
  const candidates = availableOnly
    .map((amb) => {
      const fit = isTypeEligible(amb.type, requiredType);
      return {
        amb,
        fit,
        straightKm: haversineKm(incident.location, amb.location),
      };
    })
    .filter((entry) => entry.fit.eligible);

  // Concentric Circle Expansion with increment n = 0.5 km across ALL eligible units
  const STEP_KM = 0.5;
  const MAX_RADIUS_KM = 40;
  const picked: typeof candidates = [];
  const seenIds = new Set<string>();

  for (let radius = STEP_KM; radius <= MAX_RADIUS_KM; radius += STEP_KM) {
    const inRing = candidates
      .filter((c) => !seenIds.has(c.amb.id) && c.straightKm <= radius)
      .sort((a, b) => a.straightKm - b.straightKm);

    for (const c of inRing) {
      seenIds.add(c.amb.id);
      picked.push(c);
    }
  }

  for (const c of candidates) {
    if (!seenIds.has(c.amb.id)) {
      picked.push(c);
    }
  }

  // Exact street routes for innermost 10 circle units; instant road-factor ETA for the rest
  const ranked = await Promise.all(
    picked.map(async ({ amb, fit, straightKm }, circleIdx) => {
      const route =
        circleIdx < 10
          ? await calculateRouteAndEta(
              amb.location,
              incident.location,
              amb.speedKmh ?? 42
            )
          : {
              distanceKm: Number(Math.max(0.3, straightKm * 1.32).toFixed(1)),
              etaMinutes: Math.max(
                1,
                Math.round(((straightKm * 1.32) / (amb.speedKmh ?? 42)) * 60)
              ),
              geometry: [amb.location, incident.location],
              source: "simulation" as const,
            };

      const declined = declinedIds.includes(amb.id);
      const timedOut = timedOutIds.includes(amb.id);

      let fitReason =
        circleIdx === 0
          ? `Nearest in ${Math.max(0.5, Math.ceil(straightKm * 2) / 2).toFixed(1)} km circle • ${fit.reason}`
          : `${fit.reason}`;
      if (declined) fitReason = "Declined this dispatch";
      else if (timedOut) fitReason = "No reply in 60s (timed out)";

      return {
        ambulance: amb,
        etaMinutes: route.etaMinutes,
        distanceKm: route.distanceKm,
        rankScore: straightKm,
        routeGeometry: route.geometry,
        fitReason,
        declinedForCurrentIncident: declined,
        timedOutForCurrentIncident: timedOut,
      } satisfies RankedAmbulance;
    })
  );

  // Single fastest ordering during active incident (declined/timed-out go to bottom)
  ranked.sort((a, b) => {
    const aSkip = a.declinedForCurrentIncident || a.timedOutForCurrentIncident ? 1 : 0;
    const bSkip = b.declinedForCurrentIncident || b.timedOutForCurrentIncident ? 1 : 0;
    if (aSkip !== bSkip) return aSkip - bSkip;
    return (
      a.etaMinutes - b.etaMinutes ||
      a.distanceKm - b.distanceKm ||
      a.rankScore - b.rankScore
    );
  });

  return ranked;
}
