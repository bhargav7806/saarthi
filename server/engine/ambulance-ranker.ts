import { SAARTHI_CONFIG } from "../../shared/config";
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
): { eligible: boolean; fitBonus: number; reason: string } {
  if (ambType === requiredType) {
    return { eligible: true, fitBonus: 100, reason: `Exact ${requiredType} match` };
  }

  switch (requiredType) {
    case "NICU/Pediatric":
      // NICU/Pediatric primary; ALS allowed as critical backup
      if (ambType === "ALS") {
        return {
          eligible: true,
          fitBonus: 80,
          reason: "ALS backup for pediatric/neonatal case",
        };
      }
      return { eligible: false, fitBonus: 0, reason: "" };

    case "ALS":
      // Critical / Cardiac / Severe Trauma strictly requires ALS
      return { eligible: false, fitBonus: 0, reason: "" };

    case "BLS":
      // Standard Emergency: BLS primary + nearby ALS / MFR if closer
      if (ambType === "ALS") {
        return { eligible: true, fitBonus: 92, reason: "Nearby ALS unit ready for BLS case" };
      }
      if (ambType === "MFR") {
        return { eligible: true, fitBonus: 84, reason: "Nearby MFR rapid responder" };
      }
      return { eligible: false, fitBonus: 0, reason: "" };

    case "MFR":
      // First-aid / Rapid Stabilization: MFR primary + nearby BLS/ALS
      if (ambType === "BLS" || ambType === "ALS") {
        return { eligible: true, fitBonus: 88, reason: `Nearby ${ambType} stabilization backup` };
      }
      return { eligible: false, fitBonus: 0, reason: "" };

    case "PTV":
      // Non-emergency transfer: PTV primary + BLS backup
      if (ambType === "BLS") {
        return { eligible: true, fitBonus: 85, reason: "BLS backup for patient transfer" };
      }
      return { eligible: false, fitBonus: 0, reason: "" };
  }
}

/**
 * Ranks ONLY "Available" ambulances (excludes On Duty, Maintenance, Pending, En Route, Transporting).
 * Computes top candidates fast using geospatial pre-filter + exact route calculation,
 * with NO percentage exposed in the UI.
 */
export async function rankAvailableAmbulances(
  ambulances: Ambulance[],
  incident: Incident | null,
  declinedIds: string[] = [],
  timedOutIds: string[] = [],
  sortMode: SortMode = "best_match"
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
        rankScore: Math.max(10, 100 - parsedMin * 3),
        routeGeometry: [],
        fitReason: `${ambulance.type} • ${ambulance.areaName}`,
      } satisfies RankedAmbulance;
    });

    return applySort(baseline, sortMode).slice(0, 20);
  }

  const requiredType = incident.requiredAmbulanceType;

  // Filter capable units, then take top 15 nearest by Haversine so live ranking is instantaneous
  const capable = availableOnly
    .map((amb) => ({
      amb,
      fit: isTypeEligible(amb.type, requiredType),
      straightKm: haversineKm(amb.location, incident.location),
    }))
    .filter((entry) => entry.fit.eligible)
    .sort((a, b) => a.straightKm - b.straightKm)
    .slice(0, 15);

  const ranked = await Promise.all(
    capable.map(async ({ amb, fit }) => {
      const route = await calculateRouteAndEta(
        amb.location,
        incident.location,
        amb.speedKmh ?? 42
      );

      const etaScore = Math.max(15, 105 - route.etaMinutes * 5);
      const rankScore =
        etaScore * SAARTHI_CONFIG.SCORE_WEIGHTS.eta +
        fit.fitBonus * SAARTHI_CONFIG.SCORE_WEIGHTS.equipmentFit;

      const declined = declinedIds.includes(amb.id);
      const timedOut = timedOutIds.includes(amb.id);

      let fitReason = fit.reason;
      if (declined) fitReason = "Declined this dispatch";
      else if (timedOut) fitReason = "No reply in 15s (timed out)";

      return {
        ambulance: amb,
        etaMinutes: route.etaMinutes,
        distanceKm: route.distanceKm,
        rankScore,
        routeGeometry: route.geometry,
        fitReason,
        declinedForCurrentIncident: declined,
        timedOutForCurrentIncident: timedOut,
      } satisfies RankedAmbulance;
    })
  );

  return applySort(ranked, sortMode);
}

function applySort(
  items: RankedAmbulance[],
  sortMode: SortMode
): RankedAmbulance[] {
  const copy = [...items];
  copy.sort((a, b) => {
    const aSkip = a.declinedForCurrentIncident || a.timedOutForCurrentIncident ? 1 : 0;
    const bSkip = b.declinedForCurrentIncident || b.timedOutForCurrentIncident ? 1 : 0;
    if (aSkip !== bSkip) return aSkip - bSkip;

    if (sortMode === "fastest_eta") {
      return a.etaMinutes - b.etaMinutes || a.distanceKm - b.distanceKm;
    }
    if (sortMode === "shortest_distance") {
      return a.distanceKm - b.distanceKm || a.etaMinutes - b.etaMinutes;
    }
    if (sortMode === "type") {
      return (
        a.ambulance.type.localeCompare(b.ambulance.type) ||
        a.etaMinutes - b.etaMinutes
      );
    }
    return b.rankScore - a.rankScore || a.etaMinutes - b.etaMinutes;
  });
  return copy;
}
