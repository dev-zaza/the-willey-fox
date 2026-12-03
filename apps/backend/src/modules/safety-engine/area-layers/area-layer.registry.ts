// Which static layer file serves which city. Mirrors WF-mapping's US_CITY_APIS and
// GLOBAL_CITIES (new/index.html): same file, same coverage radius (degrees from the city
// centre), same partial / baselineOnly flags. A point is served by the nearest centre,
// and only if it lies within that city's radius.

export interface AreaLayerRegistryEntry {
  city: string;
  centre: { lat: number; lng: number };
  /** Path relative to assets/area-layers. */
  file: string;
  /** Coverage radius in degrees from the centre. Defaults to DEFAULT_RADIUS_DEGREES. */
  radiusDegrees?: number;
  /** Partial data that must not move the city's rating (WF-mapping `baselineOnly`). */
  baselineOnly?: boolean;
  /** Layer covers only some crime types or areas (WF-mapping `partial`). */
  partial?: boolean;
  partialNote?: string;
}

export const DEFAULT_RADIUS_DEGREES = 0.6;

export const AREA_LAYER_REGISTRY: readonly AreaLayerRegistryEntry[] = [
  // United States
  { city: 'Austin', centre: { lat: 30.2672, lng: -97.7431 }, file: 'us/austin.json', radiusDegrees: 0.3, partial: true, partialNote: 'serious (Part I) offences only' },
  { city: 'Phoenix', centre: { lat: 33.4484, lng: -112.074 }, file: 'us/phoenix.json', radiusDegrees: 0.35 },
  { city: 'Louisville', centre: { lat: 38.2527, lng: -85.7585 }, file: 'us/louisville.json', radiusDegrees: 0.25 },
  { city: 'Milwaukee', centre: { lat: 43.0389, lng: -87.9065 }, file: 'us/milwaukee.json', radiusDegrees: 0.2 },
  { city: 'Houston', centre: { lat: 29.7604, lng: -95.3698 }, file: 'houston/hpd_latest.json' },

  // Canada
  { city: 'Vancouver', centre: { lat: 49.2827, lng: -123.1207 }, file: 'canada/vancouver.json', radiusDegrees: 0.12, partial: true, partialNote: 'offences against a person have no published location' },
  { city: 'Ottawa', centre: { lat: 45.4215, lng: -75.6972 }, file: 'canada/ottawa.json', radiusDegrees: 0.35 },

  // Australia
  { city: 'Sydney', centre: { lat: -33.8688, lng: 151.2093 }, file: 'australia/nsw.json', radiusDegrees: 0.5 },
  { city: 'Melbourne', centre: { lat: -37.8136, lng: 144.9631 }, file: 'australia/vic.json', radiusDegrees: 0.5 },
  { city: 'Adelaide', centre: { lat: -34.9285, lng: 138.6007 }, file: 'australia/sa.json', radiusDegrees: 0.35 },
  { city: 'Brisbane', centre: { lat: -27.4698, lng: 153.0251 }, file: 'australia/qld.json', radiusDegrees: 0.4 },
  { city: 'Gold Coast', centre: { lat: -28.0167, lng: 153.4 }, file: 'australia/qld.json', radiusDegrees: 0.25 },
  { city: 'Cairns', centre: { lat: -16.9186, lng: 145.7781 }, file: 'australia/qld.json', radiusDegrees: 0.2 },

  // Japan (7 street crimes only: baselineOnly)
  { city: 'Tokyo', centre: { lat: 35.6762, lng: 139.6503 }, file: 'tokyo/mpd_chome.json', radiusDegrees: 0.45 },
  { city: 'Osaka', centre: { lat: 34.6937, lng: 135.5023 }, file: 'japan/osaka.json', radiusDegrees: 0.3, baselineOnly: true, partial: true },
  { city: 'Kyoto', centre: { lat: 35.0116, lng: 135.7681 }, file: 'japan/kyoto.json', radiusDegrees: 0.2, baselineOnly: true, partial: true },
  { city: 'Kobe', centre: { lat: 34.6901, lng: 135.1955 }, file: 'japan/hyogo.json', radiusDegrees: 0.25, baselineOnly: true, partial: true },
  { city: 'Nagoya', centre: { lat: 35.1815, lng: 136.9066 }, file: 'japan/aichi.json', radiusDegrees: 0.35, baselineOnly: true, partial: true },
  { city: 'Fukuoka', centre: { lat: 33.5904, lng: 130.4017 }, file: 'japan/fukuoka.json', radiusDegrees: 0.35, baselineOnly: true, partial: true },
  { city: 'Saitama', centre: { lat: 35.8617, lng: 139.6455 }, file: 'japan/saitama.json', radiusDegrees: 0.3, baselineOnly: true, partial: true },
  { city: 'Chiba', centre: { lat: 35.6073, lng: 140.1063 }, file: 'japan/chiba.json', radiusDegrees: 0.3, baselineOnly: true, partial: true },
  { city: 'Sapporo', centre: { lat: 43.0618, lng: 141.3545 }, file: 'japan/hokkaido.json', radiusDegrees: 0.3, baselineOnly: true, partial: true },
  { city: 'Sendai', centre: { lat: 38.2682, lng: 140.8694 }, file: 'japan/miyagi.json', radiusDegrees: 0.25, baselineOnly: true, partial: true },
  { city: 'Hiroshima', centre: { lat: 34.3853, lng: 132.4553 }, file: 'japan/hiroshima.json', radiusDegrees: 0.3, baselineOnly: true, partial: true },

  // Europe
  { city: 'Berlin', centre: { lat: 52.52, lng: 13.405 }, file: 'berlin/kriminalitaetsatlas.json', radiusDegrees: 0.25 },
  { city: 'Amsterdam', centre: { lat: 52.3676, lng: 4.9041 }, file: 'netherlands/nl_buurt.json', radiusDegrees: 0.1 },
  { city: 'Rotterdam', centre: { lat: 51.9244, lng: 4.4777 }, file: 'netherlands/nl_buurt.json', radiusDegrees: 0.12 },
  { city: 'The Hague', centre: { lat: 52.0705, lng: 4.3007 }, file: 'netherlands/nl_buurt.json', radiusDegrees: 0.08 },
  { city: 'Utrecht', centre: { lat: 52.0907, lng: 5.1214 }, file: 'netherlands/nl_buurt.json', radiusDegrees: 0.08 },
  { city: 'Edinburgh', centre: { lat: 55.9533, lng: -3.1883 }, file: 'scotland-dz/edinburgh.json' },
  { city: 'Glasgow', centre: { lat: 55.8642, lng: -4.2518 }, file: 'scotland-dz/glasgow.json' },
  { city: 'Aberdeen', centre: { lat: 57.1497, lng: -2.0943 }, file: 'scotland-dz/aberdeen.json' },
  { city: 'Inverness', centre: { lat: 57.4778, lng: -4.2247 }, file: 'scotland-dz/inverness.json' },
];
