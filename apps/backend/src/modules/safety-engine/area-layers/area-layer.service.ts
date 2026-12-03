import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { access, readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { AREA_LAYER_REGISTRY, type AreaLayerRegistryEntry } from './area-layer.registry';
import { distanceMetres, nearestLayerEntry, pointInFeature } from './area-layer.geo';
import type {
  AreaCountsFile,
  AreaLayerCategoryCount,
  AreaLayerLookupResult,
  AreaLayerSource,
  AreaLayerZone,
  PolygonFeature,
  PolygonFile,
} from './area-layer.types';

export const AREA_LAYER_DIR = Symbol('AREA_LAYER_DIR');

/** Compiled output lives in dist/assets; ts-jest and `nest start` resolve the same relative path under src/assets. */
export const DEFAULT_AREA_LAYER_DIR = path.resolve(__dirname, '../../../assets/area-layers');

export const DEFAULT_RADIUS_METRES = 1609;

interface LayerPoint {
  lat: number;
  lng: number;
  category: number;
  count: number;
}

type LoadedLayer =
  | {
      kind: 'area-counts' | 'incidents';
      source: AreaLayerSource;
      months: number;
      categories: string[];
      points: LayerPoint[];
    }
  | {
      kind: 'polygon';
      source: AreaLayerSource;
      scotlandRate: number;
      features: PolygonFeature[];
    };

const round2 = (n: number): number => Math.round(n * 100) / 100;

function isNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Turns a raw WF-mapping layer file into the in-memory shape.
 * Throws on any unexpected structure so bad data never reaches the API silently.
 */
export function parseAreaLayer(raw: unknown, file: string): LoadedLayer {
  if (!raw || typeof raw !== 'object') throw new Error(`Area layer ${file} is not an object`);
  const doc = raw as Record<string, unknown>;

  if (doc.type === 'FeatureCollection') {
    const polygon = doc as unknown as PolygonFile;
    if (!Array.isArray(polygon.features)) throw new Error(`Area layer ${file} has no features`);
    return {
      kind: 'polygon',
      source: {
        name: polygon.meta.source,
        url: polygon.meta.url,
        period: polygon.meta.period,
        generated: null,
      },
      scotlandRate: polygon.meta.scotlandRate,
      features: polygon.features,
    };
  }

  if (!Array.isArray(doc.rows) || !Array.isArray(doc.cats)) {
    throw new Error(`Area layer ${file} has an unrecognised format`);
  }
  const categories = doc.cats as string[];
  const isIncidents = Array.isArray(doc.descs);
  const rowWidth = isIncidents ? 6 : 4;

  const points: LayerPoint[] = new Array(doc.rows.length);
  for (let i = 0; i < doc.rows.length; i++) {
    const row = doc.rows[i] as unknown[];
    if (!Array.isArray(row) || row.length < rowWidth) {
      throw new Error(`Area layer ${file} row ${i} is malformed`);
    }
    const [lat, lng, category, count] = row as number[];
    if (!isNumber(lat) || !isNumber(lng) || !isNumber(category) || category < 0 || category >= categories.length) {
      throw new Error(`Area layer ${file} row ${i} has invalid coordinates or category`);
    }
    points[i] = {
      lat,
      lng,
      category,
      count: isIncidents ? 1 : isNumber(count) ? count : 0,
    };
  }

  const meta = doc as Partial<AreaCountsFile> & { month?: string };
  const source: AreaLayerSource = {
    name: String(meta.source),
    url: String(meta.source_url),
    period: String(isIncidents ? meta.month : meta.period),
    generated: typeof meta.generated === 'string' ? meta.generated : null,
  };

  return {
    kind: isIncidents ? 'incidents' : 'area-counts',
    source,
    months: isIncidents ? 1 : Math.max(1, Number(meta.months ?? 1)),
    categories,
    points,
  };
}

function emptyResult(
  radiusMetres: number,
  overrides: Partial<AreaLayerLookupResult> = {},
): AreaLayerLookupResult {
  return {
    available: true,
    city: null,
    kind: null,
    source: null,
    coverage: null,
    radiusMetres,
    categories: [],
    totals: { count: 0, monthlyAverage: 0, recordsInRadius: 0 },
    zone: null,
    ...overrides,
  };
}

@Injectable()
export class AreaLayerService implements OnModuleInit {
  private readonly logger = new Logger(AreaLayerService.name);
  private readonly cache = new Map<string, Promise<LoadedLayer>>();

  constructor(@Inject(AREA_LAYER_DIR) private readonly baseDir: string) {}

  /** Startup check: a missing layer file is logged loudly but does not stop the API. */
  async onModuleInit(): Promise<void> {
    const missing: string[] = [];
    for (const entry of AREA_LAYER_REGISTRY) {
      try {
        await access(path.join(this.baseDir, entry.file));
      } catch {
        missing.push(entry.file);
      }
    }
    if (missing.length > 0) {
      this.logger.error(`Area layer files missing from ${this.baseDir}: ${[...new Set(missing)].join(', ')}`);
    } else {
      this.logger.log(`Area layers ready: ${AREA_LAYER_REGISTRY.length} cities`);
    }
  }

  async lookup(lat: number, lng: number, radiusMetres = DEFAULT_RADIUS_METRES): Promise<AreaLayerLookupResult> {
    const entry = nearestLayerEntry(lat, lng);
    if (!entry) return emptyResult(radiusMetres);

    let layer: LoadedLayer;
    try {
      layer = await this.load(entry.file);
    } catch (err) {
      this.logger.error(`Area layer ${entry.file} could not be read: ${(err as Error).message}`);
      return emptyResult(radiusMetres, { available: false, city: entry.city });
    }

    const coverage: AreaLayerLookupResult['coverage'] = {
      partial: entry.partial === true,
      partialNote: entry.partial ? (entry.partialNote ?? 'street crimes only') : null,
      baselineOnly: entry.baselineOnly === true,
    };

    if (layer.kind === 'polygon') {
      return this.lookupPolygon(entry, layer, lat, lng, radiusMetres, coverage);
    }
    return this.lookupPoints(entry, layer, lat, lng, radiusMetres, coverage);
  }

  private lookupPoints(
    entry: AreaLayerRegistryEntry,
    layer: Extract<LoadedLayer, { kind: 'area-counts' | 'incidents' }>,
    lat: number,
    lng: number,
    radiusMetres: number,
    coverage: AreaLayerLookupResult['coverage'],
  ): AreaLayerLookupResult {
    const byCategory = new Map<number, number>();
    let recordsInRadius = 0;
    let total = 0;

    for (const p of layer.points) {
      if (distanceMetres(lat, lng, p.lat, p.lng) > radiusMetres) continue;
      recordsInRadius += 1;
      total += p.count;
      byCategory.set(p.category, (byCategory.get(p.category) ?? 0) + p.count);
    }

    const categories: AreaLayerCategoryCount[] = [...byCategory.entries()]
      .map(([idx, count]) => ({
        type: layer.categories[idx] ?? 'other',
        count: round2(count),
        monthlyAverage: round2(count / layer.months),
      }))
      .sort((a, b) => b.count - a.count);

    return emptyResult(radiusMetres, {
      city: entry.city,
      kind: layer.kind,
      source: layer.source,
      coverage,
      categories,
      totals: {
        count: round2(total),
        monthlyAverage: round2(total / layer.months),
        recordsInRadius,
      },
    });
  }

  private lookupPolygon(
    entry: AreaLayerRegistryEntry,
    layer: Extract<LoadedLayer, { kind: 'polygon' }>,
    lat: number,
    lng: number,
    radiusMetres: number,
    coverage: AreaLayerLookupResult['coverage'],
  ): AreaLayerLookupResult {
    const feature = layer.features.find((f) => pointInFeature(lat, lng, f));
    let zone: AreaLayerZone | null = null;
    if (feature) {
      const p = feature.properties;
      zone = {
        id: p.id,
        name: p.n,
        intermediateZone: p.iz,
        ratePer10k: p.r,
        ratioToScotland: p.x,
        band: p.b,
        scotlandRate: layer.scotlandRate,
      };
    }
    return emptyResult(radiusMetres, {
      city: entry.city,
      kind: 'polygon',
      source: layer.source,
      coverage,
      zone,
    });
  }

  private load(file: string): Promise<LoadedLayer> {
    let pending = this.cache.get(file);
    if (!pending) {
      pending = readFile(path.join(this.baseDir, file), 'utf8')
        .then((text) => parseAreaLayer(JSON.parse(text), file))
        .catch((err: unknown) => {
          // Drop the failed promise so the next request retries the read.
          this.cache.delete(file);
          throw err;
        });
      this.cache.set(file, pending);
    }
    return pending;
  }
}