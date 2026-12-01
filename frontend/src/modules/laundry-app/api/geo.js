/* The customer's current position, and the address found there. */
import { hasMapsKey, importLibrary, toAddressFields } from './maps.js'

const AREA_MAX_LENGTH = 30
const LINE_MAX_LENGTH = 200

export function getPosition() {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.geolocation) {
      reject(new Error('This device cannot share its location here.'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude }),
      (error) =>
        reject(
          new Error(
            error.code === error.PERMISSION_DENIED
              ? 'Location access is blocked.'
              : 'Could not get your location.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    )
  })
}

/** Address fields for a position; the coordinates stand in if no address is found. */
export async function describePosition(location) {
  let fields = null
  if (hasMapsKey) {
    try {
      const { Geocoder } = await importLibrary('geocoding')
      const { results } = await new Geocoder().geocode({ location })
      fields = toAddressFields(results)
    } catch {
      // The position itself is what the driver needs.
    }
  }
  const line = fields?.line || `Near ${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`
  return {
    line: line.slice(0, LINE_MAX_LENGTH),
    area: (fields?.area || 'Current location').slice(0, AREA_MAX_LENGTH),
    city: (fields?.city || '').slice(0, 60),
    pincode: (fields?.pincode || '').slice(0, 10),
  }
}

/** Metres between two nearby points. */
export function metresBetween(a, b) {
  const radians = (degrees) => (degrees * Math.PI) / 180
  const x = radians(b.lng - a.lng) * Math.cos(radians((a.lat + b.lat) / 2))
  const y = radians(b.lat - a.lat)
  return Math.hypot(x, y) * 6_371_000
}
