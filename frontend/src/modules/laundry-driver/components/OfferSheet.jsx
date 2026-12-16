import { useDriverLocation } from '../context/location.jsx'
import { useResource } from '../hooks/useResource.js'
import { destinationOf, formatRupees, jobTitle, jobWindow, plural, roadDistanceKm } from '../utils/utils.js'
import Countdown from './Countdown.jsx'
import Icon from './Icon.jsx'
import OrderLocationMap from './OrderLocationMap.jsx'
import PayBreakdown from './PayBreakdown.jsx'

const PAID_BY = { online: 'Paid online', wallet: 'Paid by wallet' }

/** A new request, docked to the bottom of the Jobs screen with everything about the booking. */
export default function OfferSheet({
  offer,
  today,
  busy,
  onAccept,
  onDecline,
  onAcceptStop,
  onDeclineStop,
  busyStopId,
}) {
  // The booked items only come with the job's own details.
  const { data } = useResource(`/jobs/${offer.id}`)
  const { position } = useDriverLocation() ?? {}
  const { customer, shop, payment } = offer
  const shopDistanceKm = roadDistanceKm(position, shop) ?? offer.shopDistanceKm

  const rows = [
    ['When', jobWindow(offer, today)],
    ['Shop distance', shopDistanceKm != null && `${shopDistanceKm} km away`],
    ['Trip distance', offer.distanceKm != null && `${offer.distanceKm} km`],
    ['Zone', offer.zoneName],
    ['Customer', customer.name],
    ['Address', destinationOf(customer)],
    ['Note', customer.note],
    ['Shop', shop && `${shop.name}, ${shop.address}`],
    ['Service', offer.service],
    ['Load', `${plural(offer.bags, 'bag')}, ${plural(offer.pieces, 'piece')}${offer.weightKg ? `, ${offer.weightKg} kg` : ''}`],
    ['Payment', payment.method === 'cod' ? `Cash on delivery ${formatRupees(payment.amount)}` : PAID_BY[payment.method]],
  ].filter(([, value]) => value)

  return (
    <section className="offer" aria-live="polite">
      <div className="offer__top">
        <span className="offer__icon">
          <Icon name="bell" />
        </span>
        <div>
          <h2>New {offer.type} request</h2>
          <p>{jobTitle(offer)}</p>
          {offer.route && <span className="badge">Stop {offer.route.seq} of {offer.route.total}</span>}
          {offer.offerExpiresAt && <Countdown until={offer.offerExpiresAt} />}
        </div>
      </div>

      <div className="offer__body">
        <OrderLocationMap job={offer} compact showNavigateLink={false} />
        <dl className="offer__details">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {offer.routeStops?.length > 1 && (
          <>
            <h3>This run · {offer.routeStops.length} bookings</h3>
            <ul className="offer__stops">
              {offer.routeStops.map((s) => (
                <li key={s.code} className="offer__stop">
                  <div className="offer__stop-info">
                    <strong>{s.current ? `#${s.code} · this one` : `#${s.code}`}</strong>
                    <span>
                      {s.address}
                      {s.pieces ? ` · ${plural(s.pieces, 'piece')}` : ''}
                    </span>
                  </div>
                  {!s.current && s.status === 'offered' && (
                    <div className="offer__stop-actions">
                      <button
                        type="button"
                        className="button button--outline button--small"
                        disabled={busy || busyStopId === s.id}
                        onClick={() => onDeclineStop(s.id)}
                      >
                        Decline
                      </button>
                      <button
                        type="button"
                        className="button button--blue button--small"
                        disabled={busy || busyStopId === s.id}
                        onClick={() => onAcceptStop(s.id)}
                      >
                        Accept
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
        {data?.items?.length > 0 && (
          <>
            <h3>Booked by customer</h3>
            <dl className="offer__details">
              {data.items.map((item, i) => (
                <div key={i}>
                  <dt>{item.name}</dt>
                  <dd>× {item.qty}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
        <h3>Your earning</h3>
        <PayBreakdown pay={offer.pay} />
      </div>

      <div className="offer__actions">
        <button type="button" className="button button--outline" disabled={busy} onClick={onDecline}>
          Decline
        </button>
        <button type="button" className="button button--blue" disabled={busy} onClick={onAccept}>
          Accept · {formatRupees(offer.pay.net)}
        </button>
      </div>
    </section>
  )
}
