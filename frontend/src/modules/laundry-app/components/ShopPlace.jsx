import { hasMapsKey } from '../api/maps.js'
import LiveMap from './LiveMap.jsx'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const directionsUrl = (location, address) =>
  location
    ? `https://www.google.com/maps/dir/?api=1&destination=${location.lat},${location.lng}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address ?? '')}`

/** "Mon–Fri 9:00–21:00 · Sun closed", from the shop's weekly hours. Null when the shop set none. */
export function hoursText(hours) {
  if (!hours) return null
  return hours
    .map((h) => `${DAYS[h.day]} ${h.closed ? 'closed' : `${h.open}–${h.close}`}`)
    .join(' · ')
}

/** Where the customer goes for a self drop-off or collection: address, map, directions and hours. */
export default function ShopPlace({ name, address, location, hours, instructions, showMap = true }) {
  const opening = hoursText(hours)
  return (
    <section className="card shop-place">
      <div>
        <h3>{name}</h3>
        <p>{address}</p>
        {opening && <p className="muted">Open: {opening}</p>}
        {instructions && <p className="muted">{instructions}</p>}
        <a className="text-button" href={directionsUrl(location, address)} target="_blank" rel="noreferrer">
          Get directions ›
        </a>
      </div>
      {showMap && hasMapsKey && location && (
        <LiveMap className="shop-place__map" markers={[{ id: 'shop', position: location, kind: 'shop', label: 'S', title: name }]} />
      )}
    </section>
  )
}
