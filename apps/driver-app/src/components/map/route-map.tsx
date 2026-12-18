'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import type * as LeafletNS from 'leaflet';
import { decodePolyline } from '@ridendine/routing';
import { DEFAULT_SERVICE_REGION_CENTER } from '@ridendine/engine';
import { Crosshair, Maximize2 } from 'lucide-react';

export interface MapOfferPin {
  id: string;
  lat: number;
  lng: number;
  label: string;
  payoutLabel?: string;
}

export interface RouteMapProps {
  pickupLat?: number | null;
  pickupLng?: number | null;
  pickupAddress?: string;
  dropoffLat?: number | null;
  dropoffLng?: number | null;
  dropoffAddress?: string;
  driverLat?: number | null;
  driverLng?: number | null;
  polyline?: string | null;
  offerMarkers?: MapOfferPin[];
  etaBadge?: string | null;
  showControls?: boolean;
  className?: string;
}

export function RouteMap({
  pickupLat,
  pickupLng,
  pickupAddress,
  dropoffLat,
  dropoffLng,
  dropoffAddress,
  driverLat,
  driverLng,
  polyline,
  offerMarkers,
  etaBadge,
  showControls = true,
  className,
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletNS.Map | null>(null);
  const tileLayerRef = useRef<LeafletNS.TileLayer | null>(null);
  const routeLayerRef = useRef<LeafletNS.Polyline | null>(null);
  const pickupMarkerRef = useRef<LeafletNS.Marker | null>(null);
  const dropoffMarkerRef = useRef<LeafletNS.Marker | null>(null);
  const driverMarkerRef = useRef<LeafletNS.Marker | null>(null);
  const offerMarkersRef = useRef<LeafletNS.Marker[]>([]);
  const boundsPointsRef = useRef<LeafletNS.LatLng[]>([]);
  const [L, setL] = useState<typeof LeafletNS | null>(null);
  const [isNightMode, setIsNightMode] = useState(false);

  // Sync with 1-tap Night Driving Mode toggle
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncTheme = () => {
      setIsNightMode(document.documentElement.classList.contains('driver-night'));
    };
    syncTheme();
    window.addEventListener('ridendine:driver-theme', syncTheme);
    return () => window.removeEventListener('ridendine:driver-theme', syncTheme);
  }, []);

  // Load Leaflet on client side only
  useEffect(() => {
    let active = true;
    import('leaflet').then((leaflet) => {
      if (!active) return;
      setL(leaflet.default);
    });
    return () => {
      active = false;
    };
  }, []);

  // Initialize Map
  useEffect(() => {
    if (!L || !containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      zoomControl: true,
      attributionControl: true,
    }).setView(DEFAULT_SERVICE_REGION_CENTER, 13);

    mapRef.current = map;

    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 180);

    return () => {
      clearTimeout(timer);
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      tileLayerRef.current = null;
      routeLayerRef.current = null;
      pickupMarkerRef.current = null;
      dropoffMarkerRef.current = null;
      driverMarkerRef.current = null;
      offerMarkersRef.current = [];
    };
  }, [L]);

  // Swap Day (OpenStreetMap) vs Night Driving (CartoDB Dark Matter) tiles dynamically
  useEffect(() => {
    const map = mapRef.current;
    if (!L || !map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }

    const tileUrl = isNightMode
      ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
    const attribution = isNightMode
      ? '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
      : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

    tileLayerRef.current = L.tileLayer(tileUrl, {
      attribution,
      maxZoom: 19,
    }).addTo(map);
  }, [L, isNightMode]);

  // Update Markers, Route Polyline, and Fit Bounds
  useEffect(() => {
    const map = mapRef.current;
    if (!L || !map) return;

    // Clear existing layers
    if (routeLayerRef.current) {
      map.removeLayer(routeLayerRef.current);
      routeLayerRef.current = null;
    }
    if (pickupMarkerRef.current) {
      map.removeLayer(pickupMarkerRef.current);
      pickupMarkerRef.current = null;
    }
    if (dropoffMarkerRef.current) {
      map.removeLayer(dropoffMarkerRef.current);
      dropoffMarkerRef.current = null;
    }
    if (driverMarkerRef.current) {
      map.removeLayer(driverMarkerRef.current);
      driverMarkerRef.current = null;
    }
    for (const m of offerMarkersRef.current) {
      map.removeLayer(m);
    }
    offerMarkersRef.current = [];

    const boundsPoints: LeafletNS.LatLng[] = [];

    const createPickupIcon = () =>
      L.divIcon({
        className: 'route-pickup-marker',
        html: `
          <div style="background:#16a34a;color:#fff;border-radius:20px;padding:4px 9px;font-size:11px;font-weight:700;display:flex;align-items:center;gap:4px;box-shadow:0 3px 6px rgba(0,0,0,0.3);border:2px solid #fff;white-space:nowrap;">
            <svg width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"/></svg>
            <span>Pickup</span>
          </div>
        `,
        iconSize: [72, 26],
        iconAnchor: [36, 13],
      });

    const createDropoffIcon = () =>
      L.divIcon({
        className: 'route-dropoff-marker',
        html: `
          <div style="background:#EA5B26;color:#fff;border-radius:20px;padding:4px 9px;font-size:11px;font-weight:700;display:flex;align-items:center;gap:4px;box-shadow:0 3px 6px rgba(0,0,0,0.3);border:2px solid #fff;white-space:nowrap;">
            <svg width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
            <span>Dropoff</span>
          </div>
        `,
        iconSize: [76, 26],
        iconAnchor: [38, 13],
      });

    const createDriverIcon = () =>
      L.divIcon({
        className: 'route-driver-marker',
        html: `
          <div style="position:relative;width:34px;height:34px;display:flex;align-items:center;justify-content:center;">
            <span style="position:absolute;width:34px;height:34px;border-radius:50%;background:rgba(13,148,136,0.32);"></span>
            <div style="background:#0d9488;color:#fff;border-radius:50%;width:22px;height:22px;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.45);border:2.5px solid #fff;z-index:2;">
              <svg width="12" height="12" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/></svg>
            </div>
          </div>
        `,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });

    const createOfferIcon = (payout?: string) =>
      L.divIcon({
        className: 'route-offer-marker',
        html: `
          <div style="background:#0f172a;color:#2dd4bf;border-radius:16px;padding:3px 8px;font-size:11px;font-weight:800;box-shadow:0 3px 8px rgba(0,0,0,0.35);border:2px solid #2dd4bf;white-space:nowrap;">
            ${payout ? payout : 'Offer'}
          </div>
        `,
        iconSize: [64, 24],
        iconAnchor: [32, 12],
      });

    // 1. Pickup Marker
    if (typeof pickupLat === 'number' && typeof pickupLng === 'number' && Number.isFinite(pickupLat) && Number.isFinite(pickupLng)) {
      const pickupPos = L.latLng(pickupLat, pickupLng);
      boundsPoints.push(pickupPos);
      const marker = L.marker(pickupPos, { icon: createPickupIcon() }).addTo(map);
      marker.bindPopup(`
        <div style="font-family: inherit; font-size: 13px;">
          <strong style="color: #16a34a;">Pickup Location</strong><br/>
          <span>${pickupAddress || 'Pickup'}</span>
        </div>
      `);
      pickupMarkerRef.current = marker;
    }

    // 2. Dropoff Marker
    if (typeof dropoffLat === 'number' && typeof dropoffLng === 'number' && Number.isFinite(dropoffLat) && Number.isFinite(dropoffLng)) {
      const dropoffPos = L.latLng(dropoffLat, dropoffLng);
      boundsPoints.push(dropoffPos);
      const marker = L.marker(dropoffPos, { icon: createDropoffIcon() }).addTo(map);
      marker.bindPopup(`
        <div style="font-family: inherit; font-size: 13px;">
          <strong style="color: #EA5B26;">Dropoff Location</strong><br/>
          <span>${dropoffAddress || 'Dropoff'}</span>
        </div>
      `);
      dropoffMarkerRef.current = marker;
    }

    // 3. Pending Offer Pins (Dashboard Live Map)
    if (Array.isArray(offerMarkers) && offerMarkers.length > 0) {
      for (const pin of offerMarkers) {
        if (!Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) continue;
        const pos = L.latLng(pin.lat, pin.lng);
        boundsPoints.push(pos);
        const marker = L.marker(pos, { icon: createOfferIcon(pin.payoutLabel) }).addTo(map);
        marker.bindPopup(`
          <div style="font-family: inherit; font-size: 13px;">
            <strong>${pin.label}</strong>${pin.payoutLabel ? `<br/><span style="color:#16a34a;font-weight:700;">${pin.payoutLabel}</span>` : ''}
          </div>
        `);
        offerMarkersRef.current.push(marker);
      }
    }

    // 4. Driver GPS Marker
    if (typeof driverLat === 'number' && typeof driverLng === 'number' && Number.isFinite(driverLat) && Number.isFinite(driverLng)) {
      const driverPos = L.latLng(driverLat, driverLng);
      boundsPoints.push(driverPos);
      const marker = L.marker(driverPos, { icon: createDriverIcon() }).addTo(map);
      marker.bindPopup(`
        <div style="font-family: inherit; font-size: 13px;">
          <strong style="color: #0d9488;">Your Location (GPS)</strong><br/>
          <span style="font-size: 11px; color: #6b7280;">${driverLat.toFixed(5)}, ${driverLng.toFixed(5)}</span>
        </div>
      `);
      driverMarkerRef.current = marker;
    }

    // 5. Route Polyline
    if (polyline) {
      try {
        const decoded = decodePolyline(polyline);
        if (decoded.length >= 2) {
          const latLngs = decoded.map((p) => L.latLng(p.lat, p.lng));
          latLngs.forEach((pt) => boundsPoints.push(pt));
          const line = L.polyline(latLngs, {
            color: '#EA5B26',
            weight: 5,
            opacity: 0.9,
            lineJoin: 'round',
          }).addTo(map);
          routeLayerRef.current = line;
        }
      } catch {
        // Fall back below
      }
    }

    if (!routeLayerRef.current && (pickupLat != null || dropoffLat != null)) {
      const fallbackPoints: LeafletNS.LatLng[] = [];
      if (typeof driverLat === 'number' && typeof driverLng === 'number') fallbackPoints.push(L.latLng(driverLat, driverLng));
      if (typeof pickupLat === 'number' && typeof pickupLng === 'number') fallbackPoints.push(L.latLng(pickupLat, pickupLng));
      if (typeof dropoffLat === 'number' && typeof dropoffLng === 'number') fallbackPoints.push(L.latLng(dropoffLat, dropoffLng));

      if (fallbackPoints.length >= 2) {
        const line = L.polyline(fallbackPoints, {
          color: '#EA5B26',
          weight: 4,
          opacity: 0.85,
          dashArray: '8, 8',
        }).addTo(map);
        routeLayerRef.current = line;
      }
    }

    boundsPointsRef.current = boundsPoints;

    if (boundsPoints.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPoints), {
        padding: [36, 36],
        maxZoom: 16,
      });
    } else if (boundsPoints.length === 1 && boundsPoints[0]) {
      map.setView(boundsPoints[0], 14);
    } else {
      map.setView(DEFAULT_SERVICE_REGION_CENTER, 13);
    }
  }, [L, pickupLat, pickupLng, pickupAddress, dropoffLat, dropoffLng, dropoffAddress, driverLat, driverLng, polyline, offerMarkers]);

  const handleRecenterDriver = useCallback(() => {
    const map = mapRef.current;
    if (!L || !map) return;
    if (typeof driverLat === 'number' && typeof driverLng === 'number' && Number.isFinite(driverLat) && Number.isFinite(driverLng)) {
      map.setView(L.latLng(driverLat, driverLng), 15, { animate: true });
    } else {
      map.setView(DEFAULT_SERVICE_REGION_CENTER, 13, { animate: true });
    }
  }, [L, driverLat, driverLng]);

  const handleFitRoute = useCallback(() => {
    const map = mapRef.current;
    if (!L || !map) return;
    const pts = boundsPointsRef.current;
    if (pts.length >= 2) {
      map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 16, animate: true });
    } else if (pts.length === 1 && pts[0]) {
      map.setView(pts[0], 14, { animate: true });
    } else {
      map.setView(DEFAULT_SERVICE_REGION_CENTER, 13, { animate: true });
    }
  }, [L]);

  return (
    <div className={`relative ${className || 'h-56 w-full'}`}>
      {!L && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-surfaceMuted">
          <span className="text-xs font-medium text-textMuted">Loading live map &amp; GPS...</span>
        </div>
      )}
      {etaBadge && (
        <div className="pointer-events-none absolute left-14 top-2.5 z-[1000] max-w-[70%] rounded-lg bg-[#0a1628]/90 px-3 py-1.5 text-xs font-bold text-white shadow-md backdrop-blur-xs">
          {etaBadge}
        </div>
      )}
      {showControls && L && (
        <div className="absolute right-2.5 top-2.5 z-[1000] flex flex-col gap-1.5">
          <button
            type="button"
            onClick={handleRecenterDriver}
            title="Center on my GPS location"
            aria-label="Center on my GPS location"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white/95 text-text shadow-md hover:bg-surfaceMuted"
          >
            <Crosshair className="h-4 w-4 text-[#0d9488]" />
          </button>
          <button
            type="button"
            onClick={handleFitRoute}
            title="Fit full route"
            aria-label="Fit full route"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white/95 text-text shadow-md hover:bg-surfaceMuted"
          >
            <Maximize2 className="h-4 w-4 text-text" />
          </button>
        </div>
      )}
      <div
        ref={containerRef}
        className="h-full w-full rounded-inherit"
        style={{ minHeight: '180px' }}
      />
    </div>
  );
}
