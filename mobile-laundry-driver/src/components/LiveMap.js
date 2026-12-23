import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE, Polyline } from 'react-native-maps';
import { colors } from '../theme';

export const DEFAULT_CENTER = { lat: 22.7533, lng: 75.8937 }; // Vijay Nagar, Indore
export const MARKER_COLORS = { driver: colors.routeBlue, customer: colors.customer, shop: colors.shop, stale: '#8a8f98' };

const toLatLng = (p) => ({ latitude: p.lat, longitude: p.lng });

/** "#0a55f0" + 0.85 → "rgba(10, 85, 240, 0.85)" (the web's strokeOpacity). */
export function withOpacity(hex, opacity) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${opacity})`;
}

const validMarker = (m) => Number.isFinite(m?.position?.lat) && Number.isFinite(m?.position?.lng);

/** A round label pin, as the web draws on Google Maps / Leaflet. */
export function MapPin({ kind, label }) {
  return (
    <View style={[styles.pin, { backgroundColor: MARKER_COLORS[kind] ?? MARKER_COLORS.customer }]}>
      <Text style={styles.pinText}>{label}</Text>
    </View>
  );
}

/** Route lines: solid or dashed, with the web's colours, widths and opacity. */
export function RouteLines({ routes }) {
  return routes
    .filter((route) => Array.isArray(route.points) && route.points.length >= 2)
    .map((route) => (
      <Polyline
        key={route.id ?? route.points.map((p) => `${p.lat},${p.lng}`).join(';')}
        coordinates={route.points.map(toLatLng)}
        geodesic
        strokeColor={withOpacity(route.color ?? MARKER_COLORS.driver, route.dashed ? 0.9 : (route.opacity ?? 0.85))}
        strokeWidth={route.weight ?? 4}
        lineDashPattern={route.dashed ? [9, 9] : undefined}
      />
    ));
}

/**
 * The web's LiveMapCore (laundry-app/components/LiveMapCore.jsx): a Google map with
 * moving markers and route lines. The view is fitted to them when the set of markers or
 * routes changes, not when they only move, so the driver's own panning is kept.
 */
export default function LiveMap({ markers = [], routes = [], compact = false }) {
  const map = useRef(null);
  const fitted = useRef('');
  const [ready, setReady] = useState(false);
  const shownMarkers = markers.filter(validMarker);

  const shown = [...shownMarkers.map((m) => m.id), ...routes.map((r) => r.id ?? '')].filter(Boolean).sort().join();
  const points = [...shownMarkers.map((m) => m.position), ...routes.flatMap((r) => r.points ?? [])];

  useEffect(() => {
    if (!ready || !map.current || shown === fitted.current) return;
    fitted.current = shown;
    if (points.length === 1) {
      map.current.animateCamera({ center: toLatLng(points[0]), zoom: 15 }, { duration: 0 });
    } else if (points.length) {
      map.current.fitToCoordinates(points.map(toLatLng), {
        edgePadding: { top: 40, right: 40, bottom: 40, left: 40 },
        animated: false,
      });
    }
  });

  return (
    <View style={[styles.map, compact && styles.compact]}>
      <MapView
        ref={map}
        provider={PROVIDER_GOOGLE}
        style={StyleSheet.absoluteFill}
        initialCamera={{ center: toLatLng(DEFAULT_CENTER), zoom: 13, heading: 0, pitch: 0 }}
        onMapReady={() => setReady(true)}
        toolbarEnabled={false}
        zoomControlEnabled
        showsPointsOfInterest={false}
        moveOnMarkerPress={false}
      >
        <RouteLines routes={routes} />
        {shownMarkers.map(({ id, position, kind, label, title }) => (
          <Marker key={id} coordinate={toLatLng(position)} title={title} anchor={{ x: 0.5, y: 0.5 }}>
            <MapPin kind={kind} label={label} />
          </Marker>
        ))}
      </MapView>
      {!ready ? (
        <View style={styles.loading} pointerEvents="none">
          <Text style={styles.loadingText}>Loading map…</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  map: { height: 220, overflow: 'hidden', backgroundColor: colors.mapBg, borderRadius: 16 },
  compact: { height: 168 },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  loadingText: { fontSize: 13, fontWeight: '600', color: colors.ink },
  pin: {
    minWidth: 26,
    height: 26,
    paddingHorizontal: 6,
    borderRadius: 13,
    borderWidth: 2.5,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinText: { color: colors.white, fontSize: 11, fontWeight: '700' },
});
