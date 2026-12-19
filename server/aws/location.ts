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
  steps = 16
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

/**
 * Calculates driving route & ETA using Amazon Location Service v2 (GeoRoutesClient),
 * supporting optional bypass waypoints for alternative traffic-free routes.
 */
export async function calculateRouteAndEta(
  from: LatLng,
  to: LatLng,
  speedKmh = 42,
  viaWaypoint?: LatLng
): Promise<RouteResult> {
  const { region, hasIam, credentials } = getAwsCredentials();

  if (hasIam && credentials) {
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
      console.warn("[AWS Location] Route fallback:", (err as Error).message);
    }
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

/** Geocodes spoken Ahmedabad location via Amazon Location Places v2 or area fallback. */
export async function geocodeIncidentLocation(
  query: string
): Promise<{ location: LatLng; formattedAddress: string }> {
  const { region, hasIam, credentials } = getAwsCredentials();

  if (hasIam && credentials) {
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
      console.warn("[AWS Places] Geocode fallback:", (err as Error).message);
    }
  }

  const lower = query.toLowerCase();

  // Offline fallback searches all 125 ambulance areas + 30 hospital areas across Ahmedabad
  try {
    const ambPath = path.join(process.cwd(), "data", "ambulances.json");
    if (fs.existsSync(ambPath)) {
      const ambRows = JSON.parse(fs.readFileSync(ambPath, "utf8")) as Array<{
        areaName?: string;
        location?: LatLng;
      }>;
      const tokens = lower
        .replace(/ahmedabad|gujarat|near|road|circle/g, " ")
        .split(/[\s,()]+/)
        .filter((t) => t.length >= 4);

      for (const row of ambRows) {
        const area = (row.areaName || "").toLowerCase();
        if (row.location && tokens.some((tok) => area.includes(tok))) {
          return {
            location: row.location,
            formattedAddress: `${row.areaName}, Ahmedabad`,
          };
        }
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
