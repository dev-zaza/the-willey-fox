'use client';

import dynamic from 'next/dynamic';
import type { LatLng } from '@/types';
import type { PinData, SafetyZoneOverlay, H3TileCollection } from '@/lib/api';

// All Leaflet imports must be dynamic (no SSR)
const MapInner = dynamic(() => import('./map-inner').then((m) => ({ default: m.MapInner })), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full bg-surface flex items-center justify-center">
      <div className="text-[#9d8c7a] text-sm">Loading map…</div>
    </div>
  ),
});

export type H3ClickPayload = {
  h3: string;
  score: number | null;
  band: string;
  color: string;
  incidentCount: number;
  lat?: number;
  lng?: number;
};

interface MapViewProps {
  pins?: PinData[];
  route?: LatLng[];
  safetyZones?: SafetyZoneOverlay[];
  h3Tiles?: H3TileCollection | null;
  center?: LatLng;
  zoom?: number;
  userLocation?: LatLng | null;
  sosBeacons?: Array<{ id: string; lat: number; lng: number; message?: string | null; senderName?: string | null }>;
  missingAlerts?: Array<{
    id: string;
    lat: number;
    lng: number;
    name?: string | null;
    photoUrl?: string | null;
  }>;
  onPinClick?: (pin: PinData) => void;
  onSosClick?: (id: string) => void;
  onMissingClick?: (id: string) => void;
  /** Long-press / right-click to create a pin (matches mobile). */
  onMapLongPress?: (latlng: LatLng) => void;
  /** Short tap on empty map loads area safety for that point. */
  onMapClick?: (latlng: LatLng) => void;
  onBoundsChange?: (bounds: { minLat: number; minLng: number; maxLat: number; maxLng: number }) => void;
  onH3Click?: (props: H3ClickPayload) => void;
}

export function MapView(props: MapViewProps) {
  return <MapInner {...props} />;
}
