import type {
  DispatchState,
  Hospital,
  HospitalMatch,
  Incident,
} from "../../shared/types";
import { calculateRouteAndEta, haversineKm } from "../aws/location";

function scoreCapabilityMatch(hospital: Hospital, incident: Incident): number {
  const caps = hospital.capabilitiesText.toLowerCase();
  let score = 50;

  if (caps.includes("emergency 24/7")) score += 10;
  if (caps.includes("icu")) score += 10;

  switch (incident.category) {
    case "cardiac":
      if (caps.includes("cardiac") || caps.includes("cardiology")) score += 30;
      else return 0;
      break;
    case "trauma":
      if (caps.includes("trauma") || caps.includes("orthopedics")) score += 28;
      else if (incident.severity === "critical") return 0;
      break;
    case "pediatric_neonatal":
      if (caps.includes("nicu") || caps.includes("pediatrics")) score += 30;
      else if (caps.includes("multi-specialty")) score += 10;
      else return 0;
      break;
    case "maternity":
      if (caps.includes("maternity")) score += 30;
      else if (caps.includes("multi-specialty")) score += 12;
      else return 0;
      break;
    default:
      if (caps.includes("multi-specialty") || caps.includes("general")) score += 15;
  }

  return score;
}

/**
 * Evaluates ALL capable hospitals out of the 30 Ahmedabad hospitals
 * (calculating street routes for the closest 12 and instant road-factor ETAs for the rest).
 */
export async function evaluateHospitalsForIncident(
  hospitals: Hospital[],
  incident: Incident,
  dispatch: DispatchState
): Promise<HospitalMatch[]> {
  const scored = hospitals
    .map((h) => ({
      hospital: h,
      capScore: scoreCapabilityMatch(h, incident),
      straightKm: haversineKm(incident.location, h.location),
    }))
    .filter((item) => item.capScore > 0)
    .sort((a, b) => a.straightKm - b.straightKm);

  const matches: HospitalMatch[] = await Promise.all(
    scored.map(async ({ hospital, capScore, straightKm }, idx) => {
      // Exact street route for closest 12; fast road-factor ETA for remaining capable hospitals
      const route =
        idx < 12
          ? await calculateRouteAndEta(incident.location, hospital.location, 38)
          : {
              distanceKm: Number(Math.max(0.3, straightKm * 1.32).toFixed(1)),
              etaMinutes: Math.max(
                1,
                Math.round(((straightKm * 1.32) / 38) * 60)
              ),
              geometry: [incident.location, hospital.location],
              source: "simulation" as const,
            };

      const isDeclined = dispatch.declinedHospitalIds.includes(hospital.id);
      const suitabilityScore = isDeclined
        ? 0
        : Math.max(10, capScore - route.etaMinutes * 3);

      let status: HospitalMatch["status"] = "standby";
      if (isDeclined) {
        status = "declined";
      } else if (dispatch.acceptedHospitalId === hospital.id) {
        status = "accepted";
      } else if (dispatch.requestedHospitalId === hospital.id) {
        status = "request_sent";
      } else if (dispatch.revokedHospitalNotices[hospital.id]) {
        status = "revoked_by_family";
      }

      return {
        hospital,
        etaFromIncidentMinutes: route.etaMinutes,
        distanceFromIncidentKm: route.distanceKm,
        suitabilityScore,
        routeFromIncident: route.geometry,
        status,
        rejectionReason: isDeclined ? "Declined by hospital" : undefined,
      } satisfies HospitalMatch;
    })
  );

  matches.sort((a, b) => b.suitabilityScore - a.suitabilityScore);
  return matches;
}
