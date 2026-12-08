import { useDriverLocation } from '../context/location.jsx'
import { Link } from '../routes/router.jsx'
import { buildOrderMapData, destinationOf, mapsUrl } from '../utils/utils.js'
import Icon from './Icon.jsx'
import LiveMap from './LiveMap.jsx'
import MapPreview from './MapPreview.jsx'

/**
 * Displays the map location, customer & shop pins, route stops, and quick
 * navigation links for any pickup or delivery job.
 */
export default function OrderLocationMap({
  job,
  customerLive = null,
  compact = false,
  showStops = true,
  showNavigateLink = true,
}) {
  const { position } = useDriverLocation() ?? {}
  const { custPoint, shopPoint, driverPoint, markers, routes } = buildOrderMapData(job, {
    customerLive,
    driverPosition: position,
  })

  const isPickup = job.type === 'pickup'
  const hasOrderPin = Boolean(custPoint || shopPoint)
  const customerAddress = destinationOf(job.customer)
  const shopPlace = job.shop
    ? { address: job.shop.address || job.shop.name, location: shopPoint }
    : null

  const firstStop = isPickup
    ? { badge: 'C', kind: 'customer', title: `Pick up · ${job.customer.name}`, detail: customerAddress }
    : shopPlace
      ? { badge: 'S', kind: 'shop', title: `Collect from · ${job.shop.name}`, detail: job.shop.address || job.shop.name }
      : null

  const secondStop = isPickup
    ? shopPlace
      ? { badge: 'S', kind: 'shop', title: `Drop at · ${job.shop.name}`, detail: job.shop.address || job.shop.name }
      : null
    : { badge: 'C', kind: 'customer', title: `Deliver to · ${job.customer.name}`, detail: customerAddress }

  return (
    <section className={`location-card${compact ? ' location-card--compact' : ''}`}>
      {showStops && (firstStop || secondStop) && (
        <div className="location-card__stops">
          {[firstStop, secondStop].filter(Boolean).map((stop) => (
            <div key={stop.title} className="location-card__stop">
              <span className={`location-pin location-pin--${stop.kind}`}>{stop.badge}</span>
              <div>
                <strong>{stop.title}</strong>
                {stop.detail && <p>{stop.detail}</p>}
              </div>
            </div>
          ))}
        </div>
      )}

      {hasOrderPin ? (
        <LiveMap
          className={compact ? 'live-map--compact' : ''}
          markers={markers}
          routes={routes}
        />
      ) : (
        <MapPreview customer={job.customer} />
      )}

      {customerLive && (
        <p className="live-customer" role="status">
          {job.customer.name} is sharing their live location.
        </p>
      )}

      <div className="location-card__footer">
        <div className="location-card__legend">
          {custPoint && (
            <span>
              <i className="location-dot location-dot--customer" /> Customer
            </span>
          )}
          {shopPoint && (
            <span>
              <i className="location-dot location-dot--shop" /> Shop
            </span>
          )}
          {driverPoint && (
            <span>
              <i className="location-dot location-dot--driver" /> You
            </span>
          )}
          {job.distanceKm != null && <span>· {job.distanceKm} km</span>}
        </div>

        <div className="location-card__actions">
          {showNavigateLink && job.status === 'assigned' && (
            <Link to={`/jobs/${job.id}/navigate`} className="location-card__btn location-card__btn--primary">
              <Icon name="navigate" size={14} />
              Navigate
            </Link>
          )}
          <a
            href={mapsUrl(job.customer, customerLive)}
            target="_blank"
            rel="noreferrer"
            className="location-card__btn"
          >
            <Icon name="pin" size={14} />
            {compact ? 'Google Maps' : 'Customer map'}
          </a>
          {!compact && shopPlace && (
            <a href={mapsUrl(shopPlace)} target="_blank" rel="noreferrer" className="location-card__btn">
              <Icon name="pin" size={14} />
              Shop map
            </a>
          )}
        </div>
      </div>
    </section>
  )
}
