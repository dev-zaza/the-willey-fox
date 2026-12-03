import type { PolygonFeature } from './area-layer.types';
import { AREA_LAYER_REGISTRY, DEFAULT_RADIUS_DEGREES, type AreaLayerRegistryEntry } from './area-layer.registry';

const METRES_PER_DEGREE_LAT = 110540;
const METRES_PER_DEGREE_LNG_EQUATOR = 111320;

/** Equirectangular distance in metres. Accurate well within a city, which is the only scale used here. */
export function distanceMetres(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dy = (lat2 - lat1) * METRES_PER_DEGREE_LAT;
  const dx = (lng2 - lng1) * METRES_PER_DEGREE_LNG_EQUATOR * Math.cos((lat1 * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

/**
 * Same rule as WF-mapping's wfUSCityNear: take the nearest registry centre (in degrees),
 * and use it only if the point is within that city's coverage radius.
 */
export function nearestLayerEntry(
  lat: number,
  lng: number,
  entries: readonly AreaLayerRegistryEntry[] = AREA_LAYER_REGISTRY,
): AreaLayerRegistryEntry | null {
  let best: AreaLayerRegistryEntry | null = null;
  let bestDistance = Infinity;
  for (const entry of entries) {
    const d = Math.hypot(entry.centre.lat - lat, entry.centre.lng - lng);
    if (d < bestDistance) {
      bestDistance = d;
      best = entry;
    }
  }
  if (!best) return null;
  const radius = best.radiusDegrees ?? DEFAULT_RADIUS_DEGREES;
  return bestDistance <= radius ? best : null;
}

/** Ray-casting test. Ring is [lng, lat] pairs as in GeoJSON. */
function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInPolygon(lng: number, lat: number, rings: number[][][]): boolean {
  const [outer, ...holes] = rings;
  if (!outer || !pointInRing(lng, lat, outer)) return false;
  return !holes.some((hole) => pointInRing(lng, lat, hole));
}

export function pointInFeature(lat: number, lng: number, feature: PolygonFeature): boolean {
  const { type, coordinates } = feature.geometry;
  if (type === 'Polygon') {
    return pointInPolygon(lng, lat, coordinates as number[][][]);
  }
  return (coordinates as number[][][][]).some((polygon) => pointInPolygon(lng, lat, polygon));
}
