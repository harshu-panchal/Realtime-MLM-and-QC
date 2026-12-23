import * as Location from 'expo-location';

const TIMEOUT_MS = 10_000;

/**
 * The phone's position (web: laundry-app/api/geo.js getPosition). Asks for location
 * permission the first time it is needed; errors carry the web's messages.
 */
export async function getPosition() {
  let granted = false;
  try {
    ({ granted } = await Location.requestForegroundPermissionsAsync());
  } catch {
    throw new Error('This device cannot share its location here.');
  }
  if (!granted) throw new Error('Location access is blocked.');
  try {
    const position = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS)),
    ]);
    return { lat: position.coords.latitude, lng: position.coords.longitude };
  } catch {
    throw new Error('Could not get your location.');
  }
}
