import type {
  Ambulance,
  HospitalMatch,
  Incident,
  LatLng,
  TrafficAlert,
} from "../../shared/types";

function interpolateAlongPolyline(route: LatLng[], progress: number): LatLng {
  if (route.length === 0) return { lat: 23.0338, lng: 72.567 };
  if (route.length === 1 || progress <= 0) return route[0];
  if (progress >= 1) return route[route.length - 1];

  const scaled = progress * (route.length - 1);
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const a = route[idx];
  const b = route[Math.min(idx + 1, route.length - 1)];

  return {
    lat: Number((a.lat + (b.lat - a.lat) * frac).toFixed(6)),
    lng: Number((a.lng + (b.lng - a.lng) * frac).toFixed(6)),
  };
}

export function stepGpsSimulation(
  ambulances: Ambulance[],
  activeIncident: Incident | null,
  hospitalMatches: HospitalMatch[],
  acceptedHospitalId: string | null,
  trafficAlerts: TrafficAlert[]
): void {
  const acceptedHospital = hospitalMatches.find(
    (h) => h.hospital.id === acceptedHospitalId
  );

  for (const amb of ambulances) {
    if (amb.status !== "En Route" && amb.status !== "Transporting") continue;
    if (!amb.activeRoute || amb.activeRoute.length < 2) continue;

    const stepDelta = amb.status === "Transporting" ? 0.045 : 0.055;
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
      const remaining = Math.max(1, Math.ceil((1 - nextProgress) * Math.max(2, baseTotal)));
      alert.etaMinutes = remaining;
      alert.updatedAt = new Date().toISOString();
    }

    if (nextProgress < 1) continue;
    if (!activeIncident || amb.assignedIncidentId !== activeIncident.id) continue;

    if (amb.status === "En Route") {
      activeIncident.stage = "transporting_to_hospital";
      amb.status = "Transporting";
      amb.routeProgress = 0;
      amb.usingAlternativeRoute = false;

      if (acceptedHospital && acceptedHospital.routeFromIncident.length >= 2) {
        amb.assignedHospitalId = acceptedHospital.hospital.id;
        amb.activeRoute = acceptedHospital.routeFromIncident;
      }
      continue;
    }

    if (amb.status === "Transporting") {
      activeIncident.stage = "completed";
      amb.status = "Available";
      amb.assignedIncidentId = undefined;
      amb.assignedHospitalId = undefined;
      amb.activeRoute = undefined;
      amb.alternativeRoute = undefined;
      amb.usingAlternativeRoute = false;
      amb.routeProgress = 0;
      if (alert) alert.status = "cleared";
    }
  }
}
