import * as Location from 'expo-location';

/**
 * The phone's position, asking for location permission the first time it is needed.
 * Rejects with `.code` = 'denied' or 'unavailable', like the browser's geolocation errors.
 */
export async function currentPosition(timeoutMs) {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) throw Object.assign(new Error('denied'), { code: 'denied' });
  const position = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
    new Promise((_, reject) =>
      setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'unavailable' })), timeoutMs),
    ),
  ]).catch((err) => {
    throw Object.assign(err ?? new Error('unavailable'), { code: err?.code ?? 'unavailable' });
  });
  return { lat: position.coords.latitude, lng: position.coords.longitude };
}
