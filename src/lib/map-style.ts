import type maplibregl from "maplibre-gl";

export type MapMode = "map" | "satellite";

export function getFallbackMapStyle(
  mode: MapMode
): maplibregl.StyleSpecification {
  if (mode === "satellite") {
    return {
      version: 8,
      sources: {
        sat: {
          type: "raster",
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
          ],
          tileSize: 256,
        },
      },
      layers: [{ id: "sat-layer", type: "raster", source: "sat" }],
    };
  }

  return {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
      },
    },
    layers: [{ id: "osm-layer", type: "raster", source: "osm" }],
  };
}

/**
 * Supports BOTH Amazon Location Service:
 * 1) Classic v1 Map Resource (when NEXT_PUBLIC_AWS_LOCATION_MAP_NAME is set -> maps/v0/maps/<name>/style-descriptor)
 * 2) New v2 Standalone Maps (when no map name is set -> v2/styles/<Standard|Satellite>/descriptor)
 * Falls back cleanly to OSM/Satellite tiles when keys are blank.
 */
export function getAwsOrFallbackMapStyle(
  mode: MapMode
): {
  style: string | maplibregl.StyleSpecification;
  provider: "aws_v1" | "aws_v2" | "fallback";
} {
  const region = process.env.NEXT_PUBLIC_AWS_REGION?.trim();
  const apiKey = process.env.NEXT_PUBLIC_AWS_LOCATION_API_KEY?.trim();
  const v1MapName = process.env.NEXT_PUBLIC_AWS_LOCATION_MAP_NAME?.trim();
  const v1SatMapName =
    process.env.NEXT_PUBLIC_AWS_LOCATION_SATELLITE_MAP_NAME?.trim();

  if (region && apiKey) {
    // Classic v1 Map resource (works in all regions including ap-south-1 Mumbai)
    if (v1MapName) {
      const targetName =
        mode === "satellite" && v1SatMapName ? v1SatMapName : v1MapName;
      return {
        style: `https://maps.geo.${region}.amazonaws.com/maps/v0/maps/${encodeURIComponent(
          targetName
        )}/style-descriptor?key=${encodeURIComponent(apiKey)}`,
        provider: "aws_v1",
      };
    }

    // New v2 Standalone Maps (Standard / Satellite)
    const v2MapStyle =
      process.env.NEXT_PUBLIC_AWS_LOCATION_MAP_STYLE?.trim() || "Standard";
    const v2SatStyle =
      process.env.NEXT_PUBLIC_AWS_LOCATION_SATELLITE_STYLE?.trim() ||
      "Satellite";
    const styleName = mode === "satellite" ? v2SatStyle : v2MapStyle;

    return {
      style: `https://maps.geo.${region}.amazonaws.com/v2/styles/${encodeURIComponent(
        styleName
      )}/descriptor?key=${encodeURIComponent(apiKey)}`,
      provider: "aws_v2",
    };
  }

  return { style: getFallbackMapStyle(mode), provider: "fallback" };
}
