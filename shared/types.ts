export type AmbulanceType =
  | "MFR"
  | "ALS"
  | "BLS"
  | "PTV"
  | "NICU/Pediatric";

export type AmbulanceStatus =
  | "Available"
  | "Pending"
  | "En Route"
  | "At Incident"
  | "Transporting"
  | "Arrived at Hospital"
  | "On Duty"
  | "Maintenance";

export type EmergencyCategory =
  | "cardiac"
  | "trauma"
  | "pediatric_neonatal"
  | "maternity"
  | "first_aid"
  | "transfer"
  | "general";

export type SeverityLevel = "critical" | "moderate" | "minor";

export type CallStatus = "idle" | "in_call" | "hung_up";

export type UserRole = "call_center" | "hospital" | "ambulance";

export interface AuthUser {
  username: string;
  role: UserRole;
  entityId?: string; // e.g. AMD-HOSP-001 or AMD-AMB-001
  displayName: string;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Ambulance {
  id: string;
  callSign: string;
  type: AmbulanceType;
  status: AmbulanceStatus;
  location: LatLng;
  areaName: string;
  contact: string;
  baseEtaLabel?: string;
  assignedIncidentId?: string;
  assignedHospitalId?: string;
  activeRoute?: LatLng[];
  alternativeRoute?: LatLng[];
  usingAlternativeRoute?: boolean;
  routeProgress?: number; // 0..1
  speedKmh?: number;
}

export interface RankedAmbulance {
  ambulance: Ambulance;
  etaMinutes: number;
  distanceKm: number;
  rankScore: number; // Internal backend sort score only (no % shown in UI)
  routeGeometry: LatLng[];
  fitReason: string;
  declinedForCurrentIncident?: boolean;
  timedOutForCurrentIncident?: boolean;
}

export interface Hospital {
  id: string;
  name: string;
  capabilitiesText: string;
  capabilities: string[];
  areaName: string;
  location: LatLng;
}

export interface HospitalMatch {
  hospital: Hospital;
  etaFromIncidentMinutes: number;
  distanceFromIncidentKm: number;
  suitabilityScore: number;
  routeFromIncident: LatLng[];
  status:
    | "standby"
    | "request_sent"
    | "accepted"
    | "declined"
    | "revoked_by_family";
  rejectionReason?: string;
}

export interface Incident {
  id: string;
  locationText: string;
  location: LatLng;
  category: EmergencyCategory;
  severity: SeverityLevel;
  requiredAmbulanceType: AmbulanceType;
  patientCount: number;
  situationSummary: string;
  patientDetails: {
    callerName: string;
    callerPhone: string;
    patientAgeApprox: string;
    notes: string;
  };
  languageDetected: string;
  transcript: string;
  createdAt: string;
  stage:
    | "call_active"
    | "hung_up_ready"
    | "dispatch_pending"
    | "ambulance_en_route"
    | "at_incident"
    | "transporting_to_hospital"
    | "arrived_at_hospital"
    | "completed";
}

export interface DispatchState {
  activeIncidentId: string | null;
  pendingAmbulanceId: string | null;
  secondsRemaining: number;
  attemptedAmbulanceIds: string[];
  declinedAmbulanceIds: string[];
  timedOutAmbulanceIds: string[];
  assignedAmbulanceId: string | null;
  requestedHospitalId: string | null;
  acceptedHospitalId: string | null;
  declinedHospitalIds: string[];
  revokedHospitalNotices: Record<string, string>;
  escalationAlert: {
    active: boolean;
    message: string;
    triggeredAt: string;
  } | null;
}

export interface TrafficSignalZone {
  id: string;
  junctionName: string;
  area: string;
  location: LatLng;
  congestionLevel: "heavy" | "moderate" | "clear";
  delayMinutes: number;
  signalCount: number;
  alternativeAvailable: boolean;
  alternativeRoadName: string;
  alternativeBypassWaypoint: LatLng;
  timeSavedMinutes: number;
}

export interface TrafficAlert {
  id: string;
  ambulanceId: string;
  corridorName: string;
  hasTraffic: boolean;
  hasAlternativeRoute: boolean;
  usingAlternativeRoute: boolean;
  advisoryMessage: string;
  alternativeSummary: string;
  signalsInRoute: string[];
  primaryRouteGeometry: LatLng[];
  alternativeRouteGeometry: LatLng[];
  etaMinutes: number;
  alternativeEtaMinutes: number;
  status: "active" | "cleared";
  updatedAt: string;
}

export interface CallLog {
  id: string;
  timestamp: string;
  durationSeconds: number;
  language: string;
  transcript: string;
  incidentLocation: string;
  category: EmergencyCategory;
  severity: SeverityLevel;
  requiredType: AmbulanceType;
  assignedAmbulanceId: string | null;
  selectedHospitalName: string | null;
  recordingUrl: string | null;
  recordingMimeType: string | null;
}

export interface IntegrationStatus {
  postgresConfigured: boolean;
  postgresConnected: boolean;
  openAiConfigured: boolean;
  awsLocationConfigured: boolean;
  awsRegion: string;
}

export interface SaarthiSnapshot {
  serverTime: string;
  integrations: IntegrationStatus;
  ambulances: Ambulance[];
  hospitals: Hospital[];
  activeIncident: Incident | null;
  rankedAmbulances: RankedAmbulance[];
  hospitalMatches: HospitalMatch[];
  dispatch: DispatchState;
  trafficAlerts: TrafficAlert[];
  trafficZones: TrafficSignalZone[];
  callLogs: CallLog[];
  callStatus: CallStatus;
  activeCallSeconds: number;
}

export type SortMode = "best_match" | "fastest_eta" | "shortest_distance" | "type";
