import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { AreaLayerService, DEFAULT_AREA_LAYER_DIR, parseAreaLayer } from './area-layer.service';
import { AREA_LAYER_REGISTRY, type AreaLayerRegistryEntry } from './area-layer.registry';
import { nearestLayerEntry, pointInFeature } from './area-layer.geo';
import type { PolygonFeature } from './area-layer.types';

const DIR = DEFAULT_AREA_LAYER_DIR;

function entry(city: string): AreaLayerRegistryEntry {
  const found = AREA_LAYER_REGISTRY.find((e) => e.city === city);
  if (!found) throw new Error(`No registry entry for ${city}`);
  return found;
}

/** First row in a points file within `degrees` of a centre, so tests use real data. */
async function rowNear(file: string, centre: { lat: number; lng: number }, degrees: number) {
  const doc = JSON.parse(await readFile(path.join(DIR, file), 'utf8')) as { rows: number[][] };
  const row = doc.rows.find(
    (r) => Math.abs(r[0] - centre.lat) <= degrees && Math.abs(r[1] - centre.lng) <= degrees,
  );
  if (!row) throw new Error(`No row in ${file} within ${degrees}° of ${JSON.stringify(centre)}`);
  return { lat: row[0], lng: row[1] };
}

describe('area layer registry and files', () => {
  it('every registry file exists and parses into a known layer kind', async () => {
    const files = [...new Set(AREA_LAYER_REGISTRY.map((e) => e.file))];
    expect(files).toHaveLength(28);
    for (const file of files) {
      const raw = JSON.parse(await readFile(path.join(DIR, file), 'utf8')) as unknown;
      const layer = parseAreaLayer(raw, file);
      expect(['area-counts', 'incidents', 'polygon']).toContain(layer.kind);
    }
  }, 60000);

  it('city names are unique', () => {
    const cities = AREA_LAYER_REGISTRY.map((e) => e.city);
    expect(new Set(cities).size).toBe(cities.length);
  });
});

describe('nearestLayerEntry', () => {
  it('snaps a point to the nearest city within its radius', () => {
    expect(nearestLayerEntry(35.658, 139.7016)?.city).toBe('Tokyo'); // Shibuya
    expect(nearestLayerEntry(-27.4698, 153.0251)?.city).toBe('Brisbane');
    expect(nearestLayerEntry(-28.0167, 153.4)?.city).toBe('Gold Coast');
  });

  it('returns null outside every city radius', () => {
    expect(nearestLayerEntry(30, -40)).toBeNull(); // mid-Atlantic
    expect(nearestLayerEntry(48.8566, 2.3522)).toBeNull(); // Paris has no layer
  });
});

describe('AreaLayerService.lookup', () => {
  const service = new AreaLayerService(DIR);

  it('returns area counts with monthly averages for an area-count city (Tokyo)', async () => {
    const at = await rowNear('tokyo/mpd_chome.json', entry('Tokyo').centre, 0.2);
    const res = await service.lookup(at.lat, at.lng, 200);

    expect(res.available).toBe(true);
    expect(res.city).toBe('Tokyo');
    expect(res.kind).toBe('area-counts');
    expect(res.source?.period).toBe('Jan–Sep 2026');
    expect(res.totals.recordsInRadius).toBeGreaterThanOrEqual(1);
    expect(res.totals.monthlyAverage).toBeCloseTo(res.totals.count / 9, 1);
    const summed = res.categories.reduce((s, c) => s + c.count, 0);
    expect(summed).toBeCloseTo(res.totals.count, 1);
    expect(res.coverage).toEqual({ partial: false, partialNote: null, baselineOnly: false });
  });

  it('flags baselineOnly and partial coverage for Japan street-crime layers (Osaka)', async () => {
    const at = await rowNear('japan/osaka.json', entry('Osaka').centre, 0.1);
    const res = await service.lookup(at.lat, at.lng, 300);

    expect(res.city).toBe('Osaka');
    expect(res.coverage).toEqual({ partial: true, partialNote: 'street crimes only', baselineOnly: true });
  });

  it('uses the explicit partial note for Austin', async () => {
    const at = await rowNear('us/austin.json', entry('Austin').centre, 0.1);
    const res = await service.lookup(at.lat, at.lng, 1609);

    expect(res.coverage?.partialNote).toBe('serious (Part I) offences only');
  });

  it('reads Houston incident rows as one record each (single month)', async () => {
    const at = await rowNear('houston/hpd_latest.json', entry('Houston').centre, 0.1);
    const res = await service.lookup(at.lat, at.lng, 500);

    expect(res.city).toBe('Houston');
    expect(res.kind).toBe('incidents');
    expect(res.totals.monthlyAverage).toBe(res.totals.count);
    expect(res.categories.every((c) => Number.isInteger(c.count))).toBe(true);
    expect(res.totals.recordsInRadius).toBeGreaterThanOrEqual(1);
  });

  it('returns the Scottish data zone that contains the point (Edinburgh)', async () => {
    const res = await service.lookup(55.9521, -3.1965);

    expect(res.city).toBe('Edinburgh');
    expect(res.kind).toBe('polygon');
    expect(res.zone).not.toBeNull();
    expect(res.zone?.id).toMatch(/^S01/);
    expect(typeof res.zone?.ratePer10k).toBe('number');
    expect(res.zone?.scotlandRate).toBe(289.6);
  });

  it('returns an empty result far from every layer', async () => {
    const res = await service.lookup(0, 0);

    expect(res.available).toBe(true);
    expect(res.city).toBeNull();
    expect(res.categories).toEqual([]);
    expect(res.totals).toEqual({ count: 0, monthlyAverage: 0, recordsInRadius: 0 });
  });

  it('defaults the radius to 1609 metres', async () => {
    const res = await service.lookup(0, 0);
    expect(res.radiusMetres).toBe(1609);
  });

  it('reports unavailable (not an error) when the layer file is missing', async () => {
    const empty = await mkdtemp(path.join(tmpdir(), 'area-layers-'));
    const missing = new AreaLayerService(empty);
    const at = entry('Tokyo').centre;
    const res = await missing.lookup(at.lat, at.lng);

    expect(res.available).toBe(false);
    expect(res.city).toBe('Tokyo');
    expect(res.categories).toEqual([]);
  });
});

describe('parseAreaLayer', () => {
  it('rejects an unrecognised document', () => {
    expect(() => parseAreaLayer({ foo: 1 }, 'bad.json')).toThrow(/unrecognised format/);
  });

  it('rejects a category index outside cats', () => {
    const doc = { source: 's', source_url: 'u', period: 'p', cats: ['a'], rows: [[51.5, -0.1, 3, 1]] };
    expect(() => parseAreaLayer(doc, 'x.json')).toThrow(/invalid coordinates or category/);
  });

  it('treats a file with descs as single-incident rows', () => {
    const doc = {
      source: 's', source_url: 'u', month: '2026-05', cats: ['a'], descs: ['d'], streets: ['x'],
      rows: [[29.7, -95.3, 0, 1, 0, 0]],
    };
    const layer = parseAreaLayer(doc, 'h.json');
    expect(layer.kind).toBe('incidents');
    if (layer.kind !== 'polygon') expect(layer.points[0].count).toBe(1);
  });
});

describe('pointInFeature', () => {
  const square: PolygonFeature = {
    type: 'Feature',
    properties: { id: 'S', n: 'sq', iz: 'iz', r: 1, x: 1, b: 1 },
    geometry: {
      type: 'Polygon',
      // [lng, lat] ring with a square hole in the middle
      coordinates: [
        [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
        [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]],
      ],
    },
  };

  it('is true inside the outer ring and false inside a hole or outside', () => {
    expect(pointInFeature(2, 2, square)).toBe(true);
    expect(pointInFeature(5, 5, square)).toBe(false);
    expect(pointInFeature(20, 20, square)).toBe(false);
  });
});
