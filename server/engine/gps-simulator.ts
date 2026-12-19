import type {
  Ambulance,
  HospitalMatch,
  Incident,
  LatLng,
  TrafficAlert,
} from "../../shared/types";

const loadingWaitTicks = new Map<string, number>();

function interpolateAlongPolyline(route: LatLng[], progress: number): LatLng {
  if (route.length === 0) return { lat: 23.0338, lng: 72.567 };
  if (route.length === 1 || progress <= 0) return route[0];
  if (progress >= 1) return route[route.length - 1];

  const scaled = progress * (route.length - 1);
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const a = route[idx];
  const b = Math.min(idx + 1, route.length - 1) ? route[Math.min(idx + 1, route.length - 1)] : route[idx];

  return {
    lat: Number((a.lat + (b.lat - a.lat) * frac).toFixed(6)),
    lng: Number((a.lng + (b.lng - a.lng) * frac).toFixed(6)),
  };
}

export function clearLoadingTimer(ambulanceId: string): void {
  loadingWaitTicks.delete(ambulanceId);
}

export function clearAllLoadingTimers(): void {
  loadingWaitTicks.clear();
}

/**
 * Real-life multi-phase GPS lifecycle:
 * En Route -> At Incident (GPS stays ON while loading patient) -> Transporting -> Arrived at Hospital (GPS stays ON until handover).
 */
export function stepGpsSimulation(
  ambulances: Ambulance[],
  activeIncident: Incident | null,
  hospitalMatches: HospitalMatch[],
  acceptedHospitalId: string | null,
  trafficAlerts: TrafficAlert[]
): { startedTransportForId?: string } {
  const acceptedHospital = hospitalMatches.find(
    (h) => h.hospital.id === acceptedHospitalId
  );

  for (const amb of ambulances) {
    if (!activeIncident || amb.assignedIncidentId !== activeIncident.id) {
      continue;
    }

    // Hold cleanly at incident with GPS ON until hospital accepts (+ 6s loading pause) or crew starts transport
    if (amb.status === "At Incident") {
      if (acceptedHospital && acceptedHospital.routeFromIncident.length >= 2) {
        const waited = (loadingWaitTicks.get(amb.id) ?? 0) + 1;
        loadingWaitTicks.set(amb.id, waited);
        if (waited >= 6) {
          loadingWaitTicks.delete(amb.id);
          activeIncident.stage = "transporting_to_hospital";
          amb.status = "Transporting";
          amb.assignedHospitalId = acceptedHospital.hospital.id;
          amb.activeRoute = acceptedHospital.routeFromIncident;
          amb.routeProgress = 0;
          amb.usingAlternativeRoute = false;
          return { startedTransportForId: amb.id };
        }
      }
      continue;
    }

    if (amb.status !== "En Route" && amb.status !== "Transporting") continue;
    if (!amb.activeRoute || amb.activeRoute.length < 2) continue;

    // Realistic demo movement (~33s per leg)
    const stepDelta = amb.status === "Transporting" ? 0.028 : 0.032;
    const nextProgress = Math.min(1, (amb.routeProgress ?? 0) + stepDelta);
    amb.routeProgress = nextProgress;
    amb.location = interpolateAlongPolyline(amb.activeRoute, nextProgress);

    const alert = trafficAlerts.find(
      (t) => t.ambulanceId === amb.id && t.status === "active"
    );
    if (alert) {
      const baseTotal = amb.usingAlternativeRoute
        ? alert.alternativeEtaMinutes
        : alert.etaMinutes;
      const remaining = Math.max(
        1,
        Math.ceil((1 - nextProgress) * Math.max(2, baseTotal))
      );
      alert.etaMinutes = remaining;
      alert.updatedAt = new Date().toISOString();
    }

    if (nextProgress < 1) continue;

    if (amb.status === "En Route") {
      activeIncident.stage = "at_incident";
      amb.status = "At Incident";
      amb.routeProgress = 1;
      loadingWaitTicks.set(amb.id, 0);
      continue;
    }

    if (amb.status === "Transporting") {
      activeIncident.stage = "arrived_at_hospital";
      amb.status = "Arrived at Hospital";
      amb.routeProgress = 1;
      if (alert) alert.status = "cleared";
    }
  }

  return {};
}
