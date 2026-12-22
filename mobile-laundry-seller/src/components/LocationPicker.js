import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { PROVIDER_GOOGLE } from 'react-native-maps';
import { MapPin } from 'lucide-react-native';
import { colors, radius } from '../theme';
import { autocomplete, newSessionToken, placeLocation, reverseGeocode } from '../api/maps';
import { currentPosition } from '../utils/location';
import { useScrollLock } from './Page';
import { Input } from './Field';

const DEFAULT_CENTER = { lat: 22.7533, lng: 75.8937 }; // Vijay Nagar, Indore
const SEARCH_DELAY_MS = 300;
// About 5 m. Smaller shifts of the map are not treated as a new spot.
const MIN_MOVE_DEGREES = 0.00005;

const hasMoved = (a, b) => Math.abs(a.lat - b.lat) > MIN_MOVE_DEGREES || Math.abs(a.lng - b.lng) > MIN_MOVE_DEGREES;

/**
 * A map with a fixed pin in its centre (web: laundry-admin/maps/LocationPicker). Moving the
 * map (by dragging, searching or using the phone's location) calls onPick with the spot and
 * its address. The map opens on `initial` if given.
 */
export default function LocationPicker({ onPick, initial }) {
  // The spot the map opens on, fixed for the life of the picker.
  const [start] = useState(() => initial ?? DEFAULT_CENTER);
  const map = useRef(null);
  const onPickRef = useRef(onPick);
  const picked = useRef(start);
  const center = useRef(start);
  const requestNo = useRef(0);
  const session = useRef(null);
  const alive = useRef(true);
  const lock = useScrollLock();
  const [status, setStatus] = useState('loading'); // loading | ready
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [message, setMessage] = useState('');
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    onPickRef.current = onPick;
  }, [onPick]);

  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const onSettled = async (region) => {
    const location = { lat: region.latitude, lng: region.longitude };
    center.current = location;
    if (!hasMoved(location, picked.current)) return;
    picked.current = location;
    const current = ++requestNo.current;
    setMessage('Finding the address…');
    let fields = null;
    try {
      fields = await reverseGeocode(location);
    } catch {
      // The spot is still saved; the address can be typed by hand.
    }
    if (!alive.current || current !== requestNo.current) return;
    setMessage(
      fields ? 'Address filled in below. Add your flat or house number.' : 'No address found for this spot. Type it below.',
    );
    onPickRef.current({ location, ...fields });
  };

  useEffect(() => {
    const input = query.trim();
    if (status !== 'ready' || input.length < 3) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        // One token covers the typing and the selection, which Google bills as one session.
        session.current ??= newSessionToken();
        const found = await autocomplete(input, center.current, session.current);
        if (cancelled) return;
        setSuggestions(found);
        setMessage(found.length ? '' : 'No places match that search.');
      } catch {
        if (!cancelled) setMessage('Search is not available right now.');
      }
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, status]);

  const moveTo = (location) => {
    map.current?.animateCamera({ center: { latitude: location.lat, longitude: location.lng }, zoom: 17 });
  };

  const choose = async (prediction) => {
    setQuery('');
    setSuggestions([]);
    try {
      const location = await placeLocation(prediction.placeId, session.current ?? newSessionToken());
      session.current = null;
      moveTo(location);
    } catch {
      setMessage('Could not open that place. Try another one.');
    }
  };

  const locate = async () => {
    setLocating(true);
    setMessage('');
    try {
      const location = await currentPosition(10000);
      if (!alive.current) return;
      setLocating(false);
      moveTo(location);
    } catch (error) {
      if (!alive.current) return;
      setLocating(false);
      setMessage(
        error.code === 'denied'
          ? 'Location access is blocked. Search for your address instead.'
          : 'Could not get your location. Search for your address instead.',
      );
    }
  };

  return (
    <View style={styles.picker}>
      <Input
        accessibilityLabel="Search for a place"
        placeholder="Search for your building or street"
        autoComplete="off"
        autoCorrect={false}
        returnKeyType="search"
        editable={status === 'ready'}
        value={query}
        onChangeText={(text) => {
          setQuery(text);
          setMessage('');
          if (text.trim().length < 3) setSuggestions([]);
        }}
        onSubmitEditing={() => {
          // Enter picks the first match rather than submitting the address form.
          if (suggestions[0]) choose(suggestions[0]);
        }}
      />

      {suggestions.length > 0 && (
        <View style={styles.results}>
          {suggestions.map((s, index) => (
            <Pressable
              key={s.placeId}
              accessibilityRole="button"
              onPress={() => choose(s)}
              style={({ pressed }) => [styles.result, index > 0 && styles.resultDivided, pressed && styles.resultPressed]}
            >
              <Text style={styles.resultText}>{s.text}</Text>
            </Pressable>
          ))}
        </View>
      )}

      <View
        style={styles.map}
        onTouchStart={() => lock(true)}
        onTouchEnd={() => lock(false)}
        onTouchCancel={() => lock(false)}
      >
        <MapView
          ref={map}
          provider={PROVIDER_GOOGLE}
          style={StyleSheet.absoluteFill}
          initialCamera={{
            center: { latitude: start.lat, longitude: start.lng },
            zoom: 15,
            heading: 0,
            pitch: 0,
          }}
          zoomControlEnabled
          toolbarEnabled={false}
          showsCompass={false}
          showsMyLocationButton={false}
          rotateEnabled={false}
          pitchEnabled={false}
          onMapReady={() => setStatus('ready')}
          onRegionChangeComplete={onSettled}
        />
        {status === 'ready' ? (
          <View style={styles.pin} pointerEvents="none">
            <MapPin size={34} color={colors.blue} strokeWidth={2.4} />
          </View>
        ) : (
          <View style={styles.loading} pointerEvents="none">
            <Text style={styles.hint}>Loading map…</Text>
          </View>
        )}
      </View>

      <Pressable
        accessibilityRole="button"
        disabled={status !== 'ready' || locating}
        onPress={locate}
        style={({ pressed }) => [
          styles.soft,
          pressed && styles.softPressed,
          (status !== 'ready' || locating) && styles.disabled,
        ]}
      >
        <Text style={styles.softText}>{locating ? 'Finding you…' : 'Use my current location'}</Text>
      </Pressable>

      {message ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  picker: { gap: 10 },
  results: { overflow: 'hidden', borderWidth: 1, borderColor: colors.line, borderRadius: radius.field },
  result: { minHeight: 44, paddingVertical: 10, paddingHorizontal: 14, justifyContent: 'center' },
  resultDivided: { borderTopWidth: 1, borderTopColor: colors.line },
  resultPressed: { backgroundColor: colors.field },
  resultText: { fontSize: 13, fontWeight: '600', color: colors.ink },
  map: { height: 220, overflow: 'hidden', borderRadius: radius.lg, backgroundColor: colors.field },
  pin: { position: 'absolute', top: '50%', left: '50%', marginLeft: -17, marginTop: -30.6 },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 19.5 },
  soft: {
    minHeight: 42,
    borderRadius: radius.pill,
    backgroundColor: colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  softPressed: { backgroundColor: colors.blueSoftStrong },
  softText: { color: colors.blueDark, fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.6 },
});
