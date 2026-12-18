import type {
  Ambulance,
  HospitalMatch,
  Incident,
  TrafficAlert,
  TrafficSignalZone,
} from "../../shared/types";
import { generateTrafficAdviceWithAgent } from "../ai/openai-agent";
import { calculateRouteAndEta, haversineKm } from "../aws/location";

export async function buildTrafficAlertForAmbulance(
  ambulance: Ambulance,
  incident: Incident,
  acceptedHospital: HospitalMatch | undefined,
  trafficZones: TrafficSignalZone[]
): Promise<TrafficAlert> {
  const destination =
    ambulance.status === "Transporting" && acceptedHospital
      ? acceptedHospital.hospital.location
      : incident.location;

  const destinationLabel =
    ambulance.status === "Transporting" && acceptedHospital
      ? acceptedHospital.hospital.name
      : incident.locationText;

  const primaryRoute =
    ambulance.activeRoute && ambulance.activeRoute.length >= 2
      ? ambulance.activeRoute
      : (await calculateRouteAndEta(ambulance.location, destination, ambulance.speedKmh ?? 42))
          .geometry;

  // Find static traffic signal zone closest to the route
  let matchedZone: TrafficSignalZone | null = null;
  let minDist = Infinity;

  for (const pt of primaryRoute) {
    for (const zone of trafficZones) {
      const d = haversineKm(pt, zone.location);
      if (d < 2.2 && d < minDist) {
        minDist = d;
        matchedZone = zone;
      }
    }
  }

  const primaryEta = Math.max(
    2,
    Math.round(haversineKm(ambulance.location, destination) * 2.1)
  );

  let alternativeRouteGeometry = primaryRoute;
  let alternativeEtaMinutes = primaryEta;

  if (matchedZone?.alternativeAvailable) {
    const altResult = await calculateRouteAndEta(
      ambulance.location,
      destination,
      ambulance.speedKmh ?? 46,
      matchedZone.alternativeBypassWaypoint
    );
    alternativeRouteGeometry = altResult.geometry;
    alternativeEtaMinutes = Math.max(
      1,
      primaryEta + matchedZone.delayMinutes - matchedZone.timeSavedMinutes
    );
  }

  const advice = await generateTrafficAdviceWithAgent({
    ambulanceId: ambulance.id,
    zone: matchedZone,
    primaryEtaMin: primaryEta + (matchedZone?.delayMinutes ?? 0),
    alternativeEtaMin: alternativeEtaMinutes,
  });

  if (matchedZone?.alternativeAvailable) {
    ambulance.alternativeRoute = alternativeRouteGeometry;
  }

  return {
    id: `TRF-${ambulance.id}`,
    ambulanceId: ambulance.id,
    corridorName: `${ambulance.areaName} -> ${destinationLabel}`,
    hasTraffic: Boolean(matchedZone),
    hasAlternativeRoute: Boolean(matchedZone?.alternativeAvailable),
    usingAlternativeRoute: Boolean(ambulance.usingAlternativeRoute),
    advisoryMessage: advice.advisoryMessage,
    alternativeSummary: advice.alternativeSummary,
    signalsInRoute: matchedZone
      ? [
          matchedZone.junctionName,
          `${matchedZone.signalCount} signals on corridor`,
        ]
      : ["Clear arterial route"],
    primaryRouteGeometry: primaryRoute,
    alternativeRouteGeometry,
    etaMinutes: primaryEta + (matchedZone?.delayMinutes ?? 0),
    alternativeEtaMinutes,
    status: "active",
    updatedAt: new Date().toISOString(),
  };
}
