import { useState } from 'react'
import { Link, useRouter } from '../routes/router.jsx'
import { useDriverLocation } from '../context/location.jsx'
import { useZoneRequests } from '../context/requests.jsx'
import { formatRupees, jobWindow, roadDistanceKm } from '../utils/utils.js'
import Countdown from './Countdown.jsx'
import Icon from './Icon.jsx'
import { useToast } from './Toast.jsx'

/**
 * Live zone broadcast request docked on the Jobs screen so drivers sitting on the
 * home screen immediately receive incoming zone bookings without switching tabs.
 */
export default function ZoneRequestSheet({ item, totalCount, serverNow, onDismiss, onAccepted }) {
  const { navigate } = useRouter()
  const { position } = useDriverLocation() ?? {}
  const { acceptRequest, rejectRequest } = useZoneRequests()
  const showToast = useToast()
  const [busy, setBusy] = useState(false)

  const isReturn = item.tripType === 'RETURN'
  const shopDistanceKm = roadDistanceKm(position, item.shopLocation) ?? item.shopDistanceKm
  const rows = [
    [
      'When',
      jobWindow({
        day: item.pickup?.day,
        slotLabel: item.pickup?.slotLabel,
        startAt: item.pickup?.startAt,
        dueAt: item.pickup?.dueAt,
        type: isReturn ? 'delivery' : 'pickup',
      }),
    ],
    ['Shop', item.shopName],
    ['Shop distance', shopDistanceKm != null && `${shopDistanceKm} km away`],
    ['Zone', item.zone],
    ['Pickup distance', !isReturn && item.distanceKm != null && `${item.distanceKm} km away`],
    ['Trip distance', item.tripDistanceKm != null && `${item.tripDistanceKm} km`],
    ['Booking', `#${item.booking}`],
    ['Earning', item.estimatedEarning != null && `About ${formatRupees(item.estimatedEarning)}`],
  ].filter(([, value]) => value)

  const handleDecline = async () => {
    setBusy(true)
    try {
      await rejectRequest(item.id)
      showToast('Request declined')
    } catch (err) {
      showToast(err.message)
    } finally {
      setBusy(false)
    }
  }

  const handleAccept = async () => {
    setBusy(true)
    try {
      const { job } = await acceptRequest(item.id)
      showToast('Booking is yours')
      onAccepted?.()
      navigate(`/jobs/${job.id}`)
    } catch (err) {
      showToast(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="offer" aria-live="polite">
      <div className="offer__top">
        <span className="offer__icon">
          <Icon name="bell" />
        </span>
        <div className="offer__head">
          <h2>{isReturn ? 'New return delivery request' : 'New pickup request'}</h2>
          <p>{item.locality || item.zone}</p>
          <Countdown until={item.expiresAt} serverNow={serverNow} />
        </div>
        <button
          type="button"
          className="offer__dismiss"
          aria-label="Hide request popup"
          disabled={busy}
          onClick={() => onDismiss(item.id)}
        >
          Later
        </button>
      </div>

      <div className="offer__body">
        <dl className="offer__details">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {totalCount > 1 && (
          <Link to="/requests" className="offer__more">
            View all {totalCount} requests in zone →
          </Link>
        )}
      </div>

      <div className="offer__actions">
        <button type="button" className="button button--outline" disabled={busy} onClick={handleDecline}>
          Decline
        </button>
        <button type="button" className="button button--blue" disabled={busy} onClick={handleAccept}>
          Accept{item.estimatedEarning != null ? ` · ${formatRupees(item.estimatedEarning)}` : ''}
        </button>
      </div>
    </section>
  )
}
