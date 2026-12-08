import { destinationOf, mapsUrl } from '../utils/utils.js'
import Icon from './Icon.jsx'

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY

/** The customer's address on a Google map; falls back to an address pin with Google Maps link. */
export default function MapPreview({ customer }) {
  const address = destinationOf(customer)
  if (!API_KEY) {
    return (
      <div className="map-fallback">
        <span className="map-fallback__pin">
          <Icon name="pin" size={20} />
        </span>
        <div className="map-fallback__text">
          <strong>{customer?.name || 'Order address'}</strong>
          <p>{address}</p>
        </div>
        <a href={mapsUrl(customer)} target="_blank" rel="noreferrer" className="map-fallback__link">
          Open map
        </a>
      </div>
    )
  }

  const params = new URLSearchParams({ key: API_KEY, q: address, zoom: '15' })

  return (
    <div className="map-embed">
      <iframe
        className="map map--live"
        title={`Map of ${customer.name}'s address`}
        src={`https://www.google.com/maps/embed/v1/place?${params}`}
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
      />
      <a href={mapsUrl(customer)} target="_blank" rel="noreferrer" className="map-fallback__link">
        Open in Google Maps
      </a>
    </div>
  )
}
