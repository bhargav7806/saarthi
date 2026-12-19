import fs from "node:fs";
import path from "node:path";
import {
  CalculateRoutesCommand,
  GeoRoutesClient,
} from "@aws-sdk/client-geo-routes";
import {
  GeoPlacesClient,
  ReverseGeocodeCommand,
  SearchTextCommand,
} from "@aws-sdk/client-geo-places";
import type { LatLng } from "../../shared/types";
import { getAwsCredentials } from "../env";

export interface RouteResult {
  distanceKm: number;
  etaMinutes: number;
  geometry: LatLng[];
  source: "aws_location" | "osrm" | "simulation";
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

const routeCache = new Map<string, { result: RouteResult; ts: number }>();
const geocodeCache = new Map<
  string,
  { location: LatLng; formattedAddress: string }
>();

export async function calculateRouteAndEta(
  from: LatLng,
  to: LatLng,
  speedKmh = 42,
  viaWaypoint?: LatLng
): Promise<RouteResult> {
  const cacheKey = `${from.lat.toFixed(4)},${from.lng.toFixed(4)}->${to.lat.toFixed(4)},${to.lng.toFixed(4)}:${viaWaypoint ? `${viaWaypoint.lat.toFixed(4)},${viaWaypoint.lng.toFixed(4)}` : ""}`;
  const cached = routeCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 60_000) {
    return cached.result;
  }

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
        const result: RouteResult = {
          distanceKm: Number(((summary.Distance ?? 0) / 1000).toFixed(2)),
          etaMinutes: Math.max(1, Math.round((summary.Duration ?? 60) / 60)),
          geometry,
          source: "aws_location",
        };
        routeCache.set(cacheKey, { result, ts: Date.now() });
        return result;
      }
    } catch (err) {
      const msg = (err as Error).message || "";
      if (msg.includes("not authorized") || msg.includes("AccessDenied")) {
        awsRoutesDeniedUntil = Date.now() + 5 * 60 * 1000;
        if (!awsRoutesLogged) {
          awsRoutesLogged = true;
          console.warn(
            "[AWS Location] IAM missing geo-routes:CalculateRoutes; using real-street OSRM routing."
          );
        }
      }
    }
  }

  // Real street-following route via OSRM
  try {
    const coordsStr = viaWaypoint
      ? `${from.lng},${from.lat};${viaWaypoint.lng},${viaWaypoint.lat};${to.lng},${to.lat}`
      : `${from.lng},${from.lat};${to.lng},${to.lat}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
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
        const result: RouteResult = {
          distanceKm: Number((best.distance / 1000).toFixed(2)),
          etaMinutes: Math.max(1, Math.round(best.duration / 60)),
          geometry: raw.map(([lng, lat]) => ({ lat, lng })),
          source: "osrm",
        };
        routeCache.set(cacheKey, { result, ts: Date.now() });
        return result;
      }
    }
  } catch {
    // Fall back to urban road math if completely offline
  }

  const straightKm = viaWaypoint
    ? haversineKm(from, viaWaypoint) + haversineKm(viaWaypoint, to)
    : haversineKm(from, to);
  const roadDistanceKm = Number(Math.max(0.3, straightKm * 1.32).toFixed(1));
  const etaMinutes = Math.max(
    1,
    Math.round((roadDistanceKm / Math.max(20, speedKmh)) * 60)
  );

  const fallbackResult: RouteResult = {
    distanceKm: roadDistanceKm,
    etaMinutes,
    geometry: buildSimulatedRoadGeometry(from, to, viaWaypoint),
    source: "simulation",
  };
  routeCache.set(cacheKey, { result: fallbackResult, ts: Date.now() });
  return fallbackResult;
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

export interface PlaceSuggestion {
  label: string;
  subtitle: string;
  lat: number;
  lng: number;
}

/**
 * Live Uber/Rapido-style autocomplete place suggestions for Ahmedabad.
 * Uses Amazon Location Places v2 (when IAM authorized) or Photon fuzzy search.
 */
export async function suggestPlaces(query: string): Promise<PlaceSuggestion[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];

  const { region, hasIam, credentials } = getAwsCredentials();
  if (hasIam && credentials && Date.now() > awsPlacesDeniedUntil) {
    try {
      const client = new GeoPlacesClient({ region, credentials });
      const res = await client.send(
        new SearchTextCommand({
          QueryText: `${clean}, Ahmedabad`,
          BiasPosition: [72.567, 23.0338],
          MaxResults: 6,
        })
      );
      const items: PlaceSuggestion[] = [];
      for (const item of res.ResultItems ?? []) {
        if (item.Position && item.Position.length >= 2) {
          items.push({
            label: item.Title || clean,
            subtitle: item.Address?.Label || "Ahmedabad, Gujarat",
            lat: item.Position[1],
            lng: item.Position[0],
          });
        }
      }
      if (items.length > 0) return items;
    } catch (err) {
      const msg = (err as Error).message || "";
      if (msg.includes("not authorized") || msg.includes("AccessDenied")) {
        awsPlacesDeniedUntil = Date.now() + 5 * 60 * 1000;
      }
    }
  }

  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(
      `${clean} Ahmedabad`
    )}&lat=23.0338&lon=72.5670&limit=6`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: {
            name?: string;
            street?: string;
            district?: string;
            city?: string;
            state?: string;
          };
        }>;
      };
      const results: PlaceSuggestion[] = [];
      for (const f of data.features ?? []) {
        const coords = f.geometry?.coordinates;
        if (!coords) continue;
        const [lng, lat] = coords;
        if (lat < 22.8 || lat > 23.25 || lng < 72.35 || lng > 72.8) continue;
        const p = f.properties ?? {};
        const label = p.name || p.street || clean;
        const subtitleParts = [p.street, p.district, p.city || "Ahmedabad"]
          .filter(Boolean)
          .filter((v, idx, arr) => arr.indexOf(v) === idx && v !== label);
        results.push({
          label,
          subtitle: subtitleParts.join(", ") || "Ahmedabad, Gujarat",
          lat,
          lng,
        });
      }
      if (results.length > 0) return results;
    }
  } catch {
    // Ignore
  }

  return [];
}

/** Converts map pin coordinates back into a clean street/area name (Rapido/Uber pin-drop). */
export async function reverseGeocodeLocation(
  lat: number,
  lng: number
): Promise<string> {
  const { region, hasIam, credentials } = getAwsCredentials();
  if (hasIam && credentials && Date.now() > awsPlacesDeniedUntil) {
    try {
      const client = new GeoPlacesClient({ region, credentials });
      const res = await client.send(
        new ReverseGeocodeCommand({
          QueryPosition: [lng, lat],
          MaxResults: 1,
        })
      );
      const item = res.ResultItems?.[0];
      if (item?.Address?.Label || item?.Title) {
        return item.Address?.Label || item.Title || "Ahmedabad";
      }
    } catch (err) {
      const msg = (err as Error).message || "";
      if (msg.includes("not authorized") || msg.includes("AccessDenied")) {
        awsPlacesDeniedUntil = Date.now() + 5 * 60 * 1000;
      }
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "SaarthiEmergencyDispatch/1.0 (local-dev)" },
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        name?: string;
        display_name?: string;
      };
      if (data.display_name) {
        return data.display_name.split(",").slice(0, 3).join(", ");
      }
    }
  } catch {
    // Fall back to nearest known area
  }

  return "Selected Location, Ahmedabad";
}

/**
 * Dynamic location geocoding (NO fixed/hardcoded incident list):
 * 1) Amazon Location Places v2 (when IAM authorized)
 * 2) OpenStreetMap Nominatim real-time search biased to Ahmedabad
 * 3) Offline weighted dataset match (only if offline)
 */
export async function geocodeIncidentLocation(
  query: string
): Promise<{ location: LatLng; formattedAddress: string }> {
  const cleanQuery = query.trim();
  const cacheKey = cleanQuery.toLowerCase();
  const hit = geocodeCache.get(cacheKey);
  if (hit) return hit;

  // 1. Amazon Location Places v2
  const { region, hasIam, credentials } = getAwsCredentials();
  if (hasIam && credentials && Date.now() > awsPlacesDeniedUntil) {
    try {
      const client = new GeoPlacesClient({ region, credentials });
      const res = await client.send(
        new SearchTextCommand({
          QueryText: `${cleanQuery}, Ahmedabad, Gujarat`,
          BiasPosition: [72.567, 23.0338],
          MaxResults: 1,
        })
      );
      const item = res.ResultItems?.[0];
      if (item?.Position && item.Position.length >= 2) {
        const result = {
          location: { lat: item.Position[1], lng: item.Position[0] },
          formattedAddress: item.Title || cleanQuery,
        };
        geocodeCache.set(cacheKey, result);
        return result;
      }
    } catch (err) {
      const msg = (err as Error).message || "";
      if (msg.includes("not authorized") || msg.includes("AccessDenied")) {
        awsPlacesDeniedUntil = Date.now() + 5 * 60 * 1000;
        if (!awsPlacesLogged) {
          awsPlacesLogged = true;
          console.warn(
            "[AWS Places] IAM missing geo-places:SearchText; using Nominatim live geocoder."
          );
        }
      }
    }
  }

  // 2. Dynamic real-world Nominatim geocoding (works for exact addresses & roads)
  try {
    const searchUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
      `${cleanQuery}, Ahmedabad, Gujarat`
    )}&format=json&limit=1&viewbox=72.38,23.22,72.76,22.85`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2800);
    const nomRes = await fetch(searchUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent": "SaarthiEmergencyDispatch/1.0 (local-dev)",
      },
    });
    clearTimeout(timer);

    if (nomRes.ok) {
      const rows = (await nomRes.json()) as Array<{
        lat: string;
        lon: string;
        display_name?: string;
      }>;
      if (rows[0]) {
        const lat = Number(rows[0].lat);
        const lng = Number(rows[0].lon);
        if (lat >= 22.8 && lat <= 23.25 && lng >= 72.35 && lng <= 72.8) {
          const result = {
            location: { lat, lng },
            formattedAddress: cleanQuery || rows[0].display_name || "Ahmedabad",
          };
          geocodeCache.set(cacheKey, result);
          return result;
        }
      }
    }
  } catch {
    // Fall through to Photon fuzzy search
  }

  // 3. Photon fuzzy place search (handles spoken/landmark names like "Alpha One Mall Vastrapur")
  try {
    const phoUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(
      `${cleanQuery} Ahmedabad`
    )}&lat=23.0338&lon=72.5670&limit=3`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2800);
    const phoRes = await fetch(phoUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (phoRes.ok) {
      const data = (await phoRes.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: { name?: string };
        }>;
      };
      for (const f of data.features ?? []) {
        const coords = f.geometry?.coordinates;
        if (!coords) continue;
        const [lng, lat] = coords;
        if (lat >= 22.8 && lat <= 23.25 && lng >= 72.35 && lng <= 72.8) {
          const result = {
            location: { lat, lng },
            formattedAddress: cleanQuery || f.properties?.name || "Ahmedabad",
          };
          geocodeCache.set(cacheKey, result);
          return result;
        }
      }
    }
  } catch {
    // Fall back to weighted DB search if offline
  }

  // 3. Offline weighted fallback across 125 ambulance + 30 hospital coordinates
  try {
    const specificTokens = cacheKey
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
          if (text.includes(tok)) score += tok.length;
        }
        if (score > bestScore) {
          bestScore = score;
          bestCand = c;
        }
      }

      if (bestCand && bestScore > 0) {
        const result = {
          location: bestCand.location,
          formattedAddress: cleanQuery || bestCand.label,
        };
        geocodeCache.set(cacheKey, result);
        return result;
      }
    }
  } catch {
    // Ignore
  }

  return {
    location: { lat: 23.0338, lng: 72.567 },
    formattedAddress: cleanQuery || "Ahmedabad",
  };
}
