import { hasMapsKey } from '../maps/maps.js'
import LocationPicker from '../maps/LocationPicker.jsx'

const toPoint = (shop) => {
  const point = { lat: Number(shop?.lat), lng: Number(shop?.lng) }
  return shop?.lat && shop?.lng && Number.isFinite(point.lat + point.lng) ? point : undefined
}

/** A shop's position on the map, which trip distances are measured from. */
export default function ShopLocation({ title = 'Shop location', note, shop, onChange }) {
  const bind = (name) => ({
    value: shop?.[name] ?? '',
    onChange: (e) => onChange({ [name]: e.target.value }),
  })
  const coordinate = { type: 'number', step: 'any', inputMode: 'decimal' }

  return (
    <section className="card block">
      <h2>{title}</h2>
      <p className="hint">{note}</p>
      {hasMapsKey && (
        <LocationPicker
          initial={toPoint(shop)}
          onPick={({ location, line }) =>
            onChange({ ...location, ...(line && { address: line.slice(0, 200) }) })
          }
        />
      )}
      <div className="billing__fields">
        <label className="field">
          Latitude
          <input {...coordinate} min={-90} max={90} placeholder="22.7533" {...bind('lat')} />
        </label>
        <label className="field">
          Longitude
          <input {...coordinate} min={-180} max={180} placeholder="75.8937" {...bind('lng')} />
        </label>
        <label className="field billing__wide">
          Shop address (for your reference)
          <input maxLength={200} {...bind('address')} />
        </label>
      </div>
    </section>
  )
}
