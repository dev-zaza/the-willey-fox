// Raw file formats written by WF-mapping's build scripts (new/data/**), copied by
// safetag/scripts/sync-wf-mapping-safety.mjs into apps/backend/src/assets/area-layers/**.

/** Counts per small area: rows = [lat, lng, categoryIndex, count]. */
export interface AreaCountsFile {
  source: string;
  source_url: string;
  points_source?: string;
  period: string;
  months?: number;
  averaged_over_months?: number;
  generated: string;
  note?: string;
  unit?: string;
  types?: string;
  cats: string[];
  rows: Array<[number, number, number, number]>;
}

/** Single-month incident file (Houston): rows = [lat, lng, categoryIndex, day, descIndex, streetIndex]. */
export interface IncidentsFile {
  source: string;
  source_url: string;
  month: string;
  generated: string;
  note?: string;
  cats: string[];
  descs: string[];
  streets: string[];
  rows: Array<[number, number, number, number, number, number]>;
}

export interface PolygonProperties {
  /** Data zone code, e.g. S01008417. */
  id: string;
  /** Data zone name. */
  n: string;
  /** Intermediate zone name. */
  iz: string;
  /** Recorded crime rate per 10,000 residents. */
  r: number;
  /** Rate divided by the Scotland rate. */
  x: number;
  /** Colour band 0–5 from WF-mapping (0 = no data). */
  b: number;
}

export interface PolygonFeature {
  type: 'Feature';
  properties: PolygonProperties;
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: number[][][] | number[][][][] };
}

/** Scottish data zones (SIMD 2020 crime indicator). */
export interface PolygonFile {
  type: 'FeatureCollection';
  meta: { source: string; url: string; scotlandRate: number; period: string };
  features: PolygonFeature[];
}

export type AreaLayerKind = 'area-counts' | 'incidents' | 'polygon';

export interface AreaLayerSource {
  name: string;
  url: string;
  period: string;
  generated: string | null;
}

export interface AreaLayerCoverage {
  partial: boolean;
  partialNote: string | null;
  baselineOnly: boolean;
}

export interface AreaLayerCategoryCount {
  type: string;
  count: number;
  monthlyAverage: number;
}

export interface AreaLayerZone {
  id: string;
  name: string;
  intermediateZone: string;
  ratePer10k: number;
  ratioToScotland: number;
  band: number;
  scotlandRate: number;
}

export interface AreaLayerLookupResult {
  /** False when the layer file for the matched city could not be read. */
  available: boolean;
  city: string | null;
  kind: AreaLayerKind | null;
  source: AreaLayerSource | null;
  coverage: AreaLayerCoverage | null;
  radiusMetres: number;
  categories: AreaLayerCategoryCount[];
  totals: { count: number; monthlyAverage: number; recordsInRadius: number };
  zone: AreaLayerZone | null;
}
