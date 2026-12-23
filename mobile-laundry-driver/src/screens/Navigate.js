import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE, Polyline } from 'react-native-maps';
import * as Location from 'expo-location';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hasMapsKey } from '../config';
import { computeRoute } from '../api/maps';
import { useDriverLocation } from '../context/location';
import { useResource } from '../hooks/useResource';
import { useRouter } from '../router';
import { colors } from '../theme';
import { destinationOf, mapsUrl, toCoord } from '../utils/utils';
import { openLink } from '../utils/links';
import Header from '../components/Header';
import LoadState from '../components/LoadState';
import { DEFAULT_CENTER, MapPin, RouteLines } from '../components/LiveMap';
import { Button } from '../components/Button';
import { Screen } from '../components/Screen';

// The route is asked for again only after moving this far, and not too often,
// because each request to Google is billed.
const REROUTE_METRES = 150;
const REROUTE_MS = 20_000;
const STEP_DONE_METRES = 30;

const toLatLng = (p) => ({ latitude: p.lat, longitude: p.lng });

function metresBetween(a, b) {
  const x = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) * Math.PI) / 360);
  return Math.hypot(x, b.lat - a.lat) * 111_320;
}

const distanceText = (metres) => (metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`);

/** The web's Navigate: directions to the customer, or with ?to=shop to the shop, inside the app. */
export default function Navigate({ jobId, toShop }) {
  const { data, error, reload } = useResource(`/jobs/${jobId}`, { interval: 10_000 });

  return (
    <Screen>
      <Header title="Navigation" fallback={`/jobs/${jobId}`} />
      {data ? <Directions {...data} toShop={toShop} /> : <LoadState error={error} onRetry={reload} />}
    </Screen>
  );
}

/** This phone's position while the screen is open (web: geolocation.watchPosition). */
function useMyPosition() {
  const [state, setState] = useState({ position: null, error: '' });

  useEffect(() => {
    let stopped = false;
    let subscription = null;
    (async () => {
      const permission = await Location.requestForegroundPermissionsAsync().catch(() => ({ granted: false }));
      if (stopped) return;
      if (!permission.granted) {
        setState((s) => ({ ...s, error: 'Turn on location to see your route.' }));
        return;
      }
      try {
        const sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 0 },
          ({ coords }) => {
            if (!stopped) setState({ position: { lat: coords.latitude, lng: coords.longitude }, error: '' });
          },
          () => {
            if (!stopped) setState((s) => ({ ...s, error: 'Turn on location to see your route.' }));
          },
        );
        if (stopped) sub.remove();
        else subscription = sub;
      } catch {
        if (!stopped) setState((s) => ({ ...s, error: 'Turn on location to see your route.' }));
      }
    })();
    return () => {
      stopped = true;
      subscription?.remove();
    };
  }, []);

  return state;
}

function Directions({ job, customerLive, toShop }) {
  const { navigate } = useRouter();
  const insets = useSafeAreaInsets();
  const shop = toShop && job.shop;
  const place = shop ? { address: job.shop.address, location: job.shop } : job.customer;
  const live = shop ? null : customerLive;
  const point = live ?? place.location;
  const pinned = Number.isFinite(point?.lat) && Number.isFinite(point?.lng);
  // Without a pin, Google looks up the written address.
  const destination = useMemo(
    () => (pinned ? { lat: point.lat, lng: point.lng } : shop ? place.address : destinationOf(place)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pinned, point?.lat, point?.lng, shop, place.address, place.area],
  );

  const { position: driverLive } = useDriverLocation() ?? {};
  const geo = useMyPosition();
  const position = geo.position ?? toCoord(driverLive);
  const locationError = position ? '' : geo.error;
  const map = useRef(null);
  const asked = useRef(null);
  const [ready, setReady] = useState(false);
  const [route, setRoute] = useState(null);
  const [step, setStep] = useState(0);
  const [following, setFollowing] = useState(true);
  const failed = !hasMapsKey;

  // Ask for a route at the start, then as the driver or the destination moves.
  useEffect(() => {
    if (failed || !position) return;
    const last = asked.current;
    const target = JSON.stringify(destination);
    if (last && (Date.now() - last.at < REROUTE_MS || (last.target === target && metresBetween(last.origin, position) < REROUTE_METRES))) {
      return;
    }
    const request = { at: Date.now(), origin: position, target };
    asked.current = request;

    computeRoute(position, destination)
      .then((found) => {
        if (asked.current !== request) return;
        setRoute(found);
        setStep(0);
      })
      .catch(() => {
        // An old route is still useful if only a refresh failed.
        if (asked.current === request) setRoute((current) => current ?? false);
      });
  }, [failed, position, destination]);

  const steps = useMemo(() => (route ? route.steps : []), [route]);

  // Move on to the next instruction once this step's end is reached.
  useEffect(() => {
    const end = steps[step]?.endLocation;
    if (position && end && step < steps.length - 1 && metresBetween(position, end) < STEP_DONE_METRES) {
      // Reaching a turn moves the banner to the next one.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStep(step + 1);
    }
  }, [position, steps, step]);

  const turn = steps[step + 1] ?? steps[step];
  const turnAt = steps[step]?.endLocation;
  const minutes = route ? Math.max(1, Math.round(route.durationMillis / 60_000)) : 0;

  const targetPoint = pinned ? { lat: point.lat, lng: point.lng } : null;
  const originCounterpoint = toShop ? toCoord(customerLive ?? job.customer?.location) : toCoord(job.shop);
  const showFallback = failed || route === false;

  const fallbackMarkers = [
    targetPoint && {
      id: 'dest',
      position: targetPoint,
      kind: shop ? 'shop' : 'customer',
      label: shop ? 'S' : 'C',
      title: shop ? job.shop.name : job.customer.name,
    },
    originCounterpoint && {
      id: 'origin',
      position: originCounterpoint,
      kind: shop ? 'customer' : 'shop',
      label: shop ? 'C' : 'S',
      title: shop ? job.customer.name : job.shop?.name,
    },
    position && { id: 'me', position, kind: 'driver', label: 'You', title: 'You' },
  ].filter(Boolean);

  const fallbackRoutes = [
    position && targetPoint && { id: 'approach', points: [position, targetPoint], color: '#1750d6', weight: 4 },
    originCounterpoint &&
      targetPoint && { id: 'trip', points: [originCounterpoint, targetPoint], color: '#0a55f0', weight: 3, dashed: true },
  ].filter(Boolean);

  const path = route ? route.path : [];
  const end = pinned ? destination : path[path.length - 1];
  const follow = showFallback ? (position ?? targetPoint ?? originCounterpoint) : (position ?? end);

  // Keeps the map on the driver (or the destination) until the driver moves the map.
  useEffect(() => {
    if (!ready || !following || !follow || !map.current) return;
    map.current.animateCamera({ center: toLatLng(follow) }, { duration: 500 });
  }, [ready, following, follow?.lat, follow?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  const approxMetres = position && targetPoint ? metresBetween(position, targetPoint) : null;
  const approxMinutes = approxMetres != null ? Math.max(1, Math.round(approxMetres / 450)) : null;

  return (
    <View style={styles.navigate}>
      {turn?.instructions ? (
        <View style={styles.turn} accessibilityLiveRegion="polite">
          {position && turnAt ? <Text style={styles.turnDistance}>{distanceText(metresBetween(position, turnAt))}</Text> : null}
          <Text style={styles.turnText}>{turn.instructions}</Text>
        </View>
      ) : null}

      <View style={styles.map}>
        <MapView
          ref={map}
          provider={PROVIDER_GOOGLE}
          style={StyleSheet.absoluteFill}
          initialCamera={{ center: toLatLng(pinned ? point : DEFAULT_CENTER), zoom: 16, heading: 0, pitch: 0 }}
          onMapReady={() => setReady(true)}
          onPanDrag={() => setFollowing(false)}
          toolbarEnabled={false}
          showsPointsOfInterest={false}
          moveOnMarkerPress={false}
        >
          {showFallback ? (
            <>
              <RouteLines routes={fallbackRoutes} />
              {fallbackMarkers.map((m) => (
                <Marker key={m.id} coordinate={toLatLng(m.position)} title={m.title} anchor={{ x: 0.5, y: 0.5 }}>
                  <MapPin kind={m.kind} label={m.label} />
                </Marker>
              ))}
            </>
          ) : (
            <>
              {path.length >= 2 ? <Polyline coordinates={path.map(toLatLng)} strokeColor="#1750d6" strokeWidth={6} /> : null}
              {end && typeof end === 'object' ? <Dot at={end} color={colors.customer} title="Destination" /> : null}
              {position ? <Dot at={position} color="#1750d6" title="You" /> : null}
            </>
          )}
        </MapView>
        {!following ? (
          <Pressable accessibilityRole="button" onPress={() => setFollowing(true)} style={styles.recentre}>
            <Text style={styles.recentreText}>Re-centre</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={[styles.info, { paddingBottom: 18 + insets.bottom }]}>
        {route ? (
          <Text style={styles.eta}>
            <Text style={styles.etaStrong}>{minutes} min</Text> {distanceText(route.distanceMeters)}
          </Text>
        ) : approxMetres != null ? (
          <Text style={styles.eta}>
            <Text style={styles.etaStrong}>~{approxMinutes} min</Text> {distanceText(approxMetres)} straight line
          </Text>
        ) : (
          <Text style={styles.eta}>
            {locationError ||
              (targetPoint ? `Showing ${shop ? 'shop' : 'customer'} location on map` : 'Open Google Maps for written address')}
          </Text>
        )}
        <Text style={styles.address}>
          {shop ? job.shop.name : job.customer.name} · {destinationOf(place)}
        </Text>
        <View style={styles.actions}>
          <Button variant="soft" onPress={() => openLink(mapsUrl(place, live))} style={styles.action}>
            Open in Google Maps
          </Button>
          {job.shop ? (
            <Button
              variant="outline"
              onPress={() => navigate(`/jobs/${job.id}/navigate${toShop ? '' : '?to=shop'}`, { replace: true })}
              style={styles.action}
            >
              {toShop ? 'Go to customer' : 'Go to shop'}
            </Button>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** A round 20 px dot with a white ring (the web's SymbolPath.CIRCLE marker). */
function Dot({ at, color, title }) {
  return (
    <Marker coordinate={toLatLng(at)} title={title} anchor={{ x: 0.5, y: 0.5 }}>
      <View style={[styles.dot, { backgroundColor: color }]} />
    </Marker>
  );
}

const styles = StyleSheet.create({
  navigate: { flex: 1, minHeight: 0 },
  turn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 18,
    backgroundColor: '#1750d6',
  },
  turnDistance: { flexShrink: 0, color: colors.white, fontSize: 20, fontWeight: '700' },
  turnText: { flex: 1, color: colors.white, fontSize: 14, fontWeight: '600' },
  map: { flex: 1, minHeight: 0, backgroundColor: colors.mapBg },
  recentre: {
    position: 'absolute',
    right: 14,
    bottom: 24,
    paddingVertical: 10,
    paddingHorizontal: 16,
    backgroundColor: colors.white,
    borderRadius: 999,
    boxShadow: '0px 4px 12px rgba(15, 27, 51, 0.25)',
  },
  recentreText: { color: '#1750d6', fontWeight: '700', fontSize: 14 },
  info: { gap: 8, paddingTop: 14, paddingHorizontal: 18, backgroundColor: colors.white },
  eta: { fontSize: 15, fontWeight: '600', color: colors.ink },
  etaStrong: { color: colors.etaGreen, fontSize: 22, fontWeight: '700' },
  address: { color: colors.subtle, fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  action: { flexGrow: 1, flexBasis: 140, minHeight: 44 },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 3, borderColor: colors.white },
});
