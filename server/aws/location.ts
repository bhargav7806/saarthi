import fs from "node:fs";
import path from "node:path";
import {
  CalculateRoutesCommand,
  GeoRoutesClient,
} from "@aws-sdk/client-geo-routes";
import {
  GeoPlacesClient,
  SearchTextCommand,
} from "@aws-sdk/client-geo-places";
import type { LatLng } from "../../shared/types";
import { getAwsCredentials } from "../env";

export interface RouteResult {
  distanceKm: number;
  etaMinutes: number;
  geometry: LatLng[];
  source: "aws_location" | "simulation";
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function buildSimulatedRoadGeometry(
  from: LatLng,
  to: LatLng,
  viaWaypoint?: LatLng,
  steps = 20
): LatLng[] {
  const midLat = viaWaypoint
    ? viaWaypoint.lat
    : (from.lat + to.lat) / 2 + (to.lng - from.lng) * 0.08;
  const midLng = viaWaypoint
    ? viaWaypoint.lng
    : (from.lng + to.lng) / 2 - (to.lat - from.lat) * 0.08;

  const points: LatLng[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const inv = 1 - t;
    const lat = inv * inv * from.lat + 2 * inv * t * midLat + t * t * to.lat;
    const lng = inv * inv * from.lng + 2 * inv * t * midLng + t * t * to.lng;
    points.push({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
  }
  return points;
}

let awsRoutesDeniedUntil = 0;
let awsPlacesDeniedUntil = 0;
let awsRoutesLogged = false;
let awsPlacesLogged = false;

export async function calculateRouteAndEta(
  from: LatLng,
  to: LatLng,
  speedKmh = 42,
  viaWaypoint?: LatLng
): Promise<RouteResult> {
  const { region, hasIam, credentials } = getAwsCredentials();

  if (hasIam && credentials && Date.now() > awsRoutesDeniedUntil) {
    try {
      const client = new GeoRoutesClient({ region, credentials });
      const res = await client.send(
        new CalculateRoutesCommand({
          Origin: [from.lng, from.lat],
          Destination: [to.lng, to.lat],
          ...(viaWaypoint
            ? { Waypoints: [{ Position: [viaWaypoint.lng, viaWaypoint.lat] }] }
            : {}),
          TravelMode: "Car",
          OptimizeRoutingFor: "FastestRoute",
          LegGeometryFormat: "Simple",
        })
      );
      const route = res.Routes?.[0];
      const summary = route?.Summary;
      const geometry: LatLng[] = [];
      for (const leg of route?.Legs ?? []) {
        for (const pt of leg.Geometry?.LineString ?? []) {
          geometry.push({ lat: pt[1], lng: pt[0] });
        }
      }

      if (summary && geometry.length >= 2) {
        return {
          distanceKm: Number(((summary.Distance ?? 0) / 1000).toFixed(2)),
          etaMinutes: Math.max(1, Math.round((summary.Duration ?? 60) / 60)),
          geometry,
          source: "aws_location",
        };
      }
    } catch (err) {
      const msg = (err as Error).message || "";
      if (msg.includes("not authorized") || msg.includes("AccessDenied")) {
        awsRoutesDeniedUntil = Date.now() + 5 * 60 * 1000;
        if (!awsRoutesLogged) {
          awsRoutesLogged = true;
          console.warn("[AWS Location] IAM missing geo-routes:CalculateRoutes; using real-street OSRM/sim fallback.");
        }
      } else {
        console.warn("[AWS Location] Route fallback:", msg);
      }
    }
  }

  // Real street-following route via OSRM when AWS GeoRoutes is unconfigured/unauthorized
  try {
    const coordsStr = viaWaypoint
      ? `${from.lng},${from.lat};${viaWaypoint.lng},${viaWaypoint.lat};${to.lng},${to.lat}`
      : `${from.lng},${from.lat};${to.lng},${to.lat}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1600);
    const osrmRes = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=simplified&geometries=geojson`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (osrmRes.ok) {
      const data = (await osrmRes.json()) as {
        routes?: Array<{
          distance: number;
          duration: number;
          geometry?: { coordinates?: Array<[number, number]> };
        }>;
      };
      const best = data.routes?.[0];
      const raw = best?.geometry?.coordinates;
      if (best && raw && raw.length >= 2) {
        return {
          distanceKm: Number((best.distance / 1000).toFixed(2)),
          etaMinutes: Math.max(1, Math.round(best.duration / 60)),
          geometry: raw.map(([lng, lat]) => ({ lat, lng })),
          source: "simulation",
        };
      }
    }
  } catch {
    // Fall back to urban road math if offline
  }

  const straightKm = viaWaypoint
    ? haversineKm(from, viaWaypoint) + haversineKm(viaWaypoint, to)
    : haversineKm(from, to);
  const roadDistanceKm = Number(Math.max(0.3, straightKm * 1.32).toFixed(1));
  const etaMinutes = Math.max(
    1,
    Math.round((roadDistanceKm / Math.max(20, speedKmh)) * 60)
  );

  return {
    distanceKm: roadDistanceKm,
    etaMinutes,
    geometry: buildSimulatedRoadGeometry(from, to, viaWaypoint),
    source: "simulation",
  };
}

const GENERIC_PLACE_WORDS = new Set([
  "ahmedabad",
  "gujarat",
  "india",
  "near",
  "road",
  "cross",
  "circle",
  "char",
  "rasta",
  "hospital",
  "garden",
  "bridge",
  "metro",
  "station",
  "railway",
  "bus",
  "stand",
  "market",
  "chowk",
  "chokdi",
  "underpass",
  "lake",
  "temple",
  "highway",
  "phase",
  "gidc",
]);

const EXACT_LANDMARKS: Array<{
  keys: string[];
  location: LatLng;
  label: string;
}> = [
  {
    keys: ["kalupur railway", "kalupur station", "ahmedabad junction", "kalupur"],
    location: { lat: 23.0268, lng: 72.6012 },
    label: "Kalupur Railway Station, Ahmedabad",
  },
  {
    keys: ["sabarmati railway", "sabarmati station"],
    location: { lat: 23.0774, lng: 72.5836 },
    label: "Sabarmati Railway Station, Ahmedabad",
  },
  {
    keys: ["navrangpura", "stadium circle", "cg road"],
    location: { lat: 23.0365, lng: 72.5611 },
    label: "Navrangpura, Ahmedabad",
  },
  {
    keys: ["vastrapur"],
    location: { lat: 23.0389, lng: 72.5291 },
    label: "Vastrapur Lake, Ahmedabad",
  },
  {
    keys: ["thaltej", "zydus"],
    location: { lat: 23.0588, lng: 72.5172 },
    label: "Thaltej, Ahmedabad",
  },
  {
    keys: ["ashram road", "income tax", "ellis bridge", "ellisbridge"],
    location: { lat: 23.0407, lng: 72.5696 },
    label: "Ashram Road / Ellisbridge, Ahmedabad",
  },
  {
    keys: ["satellite", "shivranjani", "jodhpur"],
    location: { lat: 23.0258, lng: 72.5292 },
    label: "Satellite, Ahmedabad",
  },
  {
    keys: ["maninagar", "kankaria"],
    location: { lat: 22.9968, lng: 72.6033 },
    label: "Maninagar, Ahmedabad",
  },
  {
    keys: ["bopal", "south bopal"],
    location: { lat: 23.0289, lng: 72.473 },
    label: "Bopal, Ahmedabad",
  },
  {
    keys: ["naroda", "bapunagar"],
    location: { lat: 23.0401, lng: 72.6345 },
    label: "Naroda / Bapunagar, Ahmedabad",
  },
  {
    keys: ["asarwa", "civil hospital", "shahibaug"],
    location: { lat: 23.0529, lng: 72.603 },
    label: "Asarwa / Shahibaug, Ahmedabad",
  },
  {
    keys: ["paldi", "vasna"],
    location: { lat: 23.0138, lng: 72.5635 },
    label: "Paldi / Vasna, Ahmedabad",
  },
  {
    keys: ["sola", "science city", "gota"],
    location: { lat: 23.0734, lng: 72.5284 },
    label: "Sola / Science City, Ahmedabad",
  },
  {
    keys: ["motera", "stadium", "chandkheda"],
    location: { lat: 23.0917, lng: 72.5975 },
    label: "Motera / Chandkheda, Ahmedabad",
  },
];

/** Geocodes spoken Ahmedabad location via Amazon Location Places v2 or weighted area fallback. */
export async function geocodeIncidentLocation(
  query: string
): Promise<{ location: LatLng; formattedAddress: string }> {
  const lower = query.toLowerCase();

  // Check exact well-known landmarks first if query directly names one (avoids generic "station" mismatch)
  const exactHit = EXACT_LANDMARKS.find((lm) =>
    lm.keys.some((k) => lower.includes(k))
  );

  const { region, hasIam, credentials } = getAwsCredentials();
  if (hasIam && credentials && Date.now() > awsPlacesDeniedUntil) {
    try {
      const client = new GeoPlacesClient({ region, credentials });
      const res = await client.send(
        new SearchTextCommand({
          QueryText: `${query}, Ahmedabad, Gujarat`,
          BiasPosition: [72.567, 23.0338],
          MaxResults: 1,
        })
      );
      const item = res.ResultItems?.[0];
      if (item?.Position && item.Position.length >= 2) {
        return {
          location: { lat: item.Position[1], lng: item.Position[0] },
          formattedAddress: item.Title || query,
        };
      }
    } catch (err) {
      const msg = (err as Error).message || "";
      if (msg.includes("not authorized") || msg.includes("AccessDenied")) {
        awsPlacesDeniedUntil = Date.now() + 5 * 60 * 1000;
        if (!awsPlacesLogged) {
          awsPlacesLogged = true;
          console.warn("[AWS Places] IAM missing geo-places:SearchText; using local city geocoder.");
        }
      } else {
        console.warn("[AWS Places] Geocode fallback:", msg);
      }
    }
  }

  if (exactHit) {
    return {
      location: exactHit.location,
      formattedAddress: query.trim() || exactHit.label,
    };
  }

  // Weighted match across all 125 ambulance areas & 30 hospital areas (ignoring generic stopwords)
  try {
    const specificTokens = lower
      .split(/[\s,()/-]+/)
      .filter((t) => t.length >= 3 && !GENERIC_PLACE_WORDS.has(t));

    if (specificTokens.length > 0) {
      const candidates: Array<{ label: string; location: LatLng }> = [];
      for (const rel of ["data/hospitals.json", "data/ambulances.json"]) {
        const p = path.join(process.cwd(), rel);
        if (!fs.existsSync(p)) continue;
        const rows = JSON.parse(fs.readFileSync(p, "utf8")) as Array<{
          name?: string;
          areaName?: string;
          location?: LatLng;
        }>;
        for (const r of rows) {
          if (r.location) {
            candidates.push({
              label: `${r.name ? r.name + ", " : ""}${r.areaName || ""}`,
              location: r.location,
            });
          }
        }
      }

      let bestScore = 0;
      let bestCand: { label: string; location: LatLng } | null = null;
      for (const c of candidates) {
        const text = c.label.toLowerCase();
        let score = 0;
        for (const tok of specificTokens) {
          if (text.includes(tok)) {
            score += tok.length;
          }
        }
        if (score > bestScore) {
          bestScore = score;
          bestCand = c;
        }
      }

      if (bestCand && bestScore > 0) {
        return {
          location: bestCand.location,
          formattedAddress: query.trim() || bestCand.label,
        };
      }
    }
  } catch {
    // Continue to central fallback
  }

  return {
    location: { lat: 23.0338, lng: 72.567 },
    formattedAddress: query || "Navrangpura, Ahmedabad",
  };
}
