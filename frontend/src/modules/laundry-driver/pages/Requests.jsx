import { useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useSession } from '../context/session.jsx'
import { useResource } from '../hooks/useResource.js'
import { formatRupees, jobWindow } from '../utils/utils.js'
import Countdown from '../components/Countdown.jsx'
import LoadState from '../components/LoadState.jsx'
import { useToast } from '../components/Toast.jsx'

const REFRESH_MS = 5000

/**
 * Pickups and return deliveries shops in your zone are asking drivers for, and invitations from shops.
 * The server decides who gets a booking; this screen only sends the answer.
 */
export default function Requests() {
  const { driver, request } = useSession()
  const requests = useResource('/requests', { interval: REFRESH_MS })
  const sellers = useResource('/sellers', { interval: 20000 })
  const { navigate } = useRouter()
  const showToast = useToast()
  const [busy, setBusy] = useState('')

  const run = async (key, action, message) => {
    setBusy(key)
    try {
      await action()
      if (message) showToast(message)
    } catch (err) {
      // "Already assigned to another driver" and similar, shown as the server wrote them.
      showToast(err.message)
    }
    await Promise.all([requests.reload(), sellers.reload()])
    setBusy('')
  }

  const accept = (item) =>
    run(
      item.id,
      async () => {
        const { job } = await request(`/requests/${item.id}/accept`, { method: 'POST' })
        navigate(`/jobs/${job.id}`)
      },
      'Booking is yours',
    )

  if (driver?.status !== 'approved') {
    return (
      <main className="screen">
        <div className="screen__scroll">
          <h1 className="page-title">New requests</h1>
          <p className="banner">Requests appear after an admin approves your documents.</p>
        </div>
      </main>
    )
  }

  const list = requests.data?.requests
  const invitations = sellers.data?.invitations ?? []
  const mine = sellers.data?.sellers ?? []

  return (
    <main className="screen">
      <div className="screen__scroll stagger">
        <h1 className="page-title">New requests</h1>

        {invitations.map((invite) => (
          <section key={invite.id} className="card req">
            <h2>{invite.shopName} invited you</h2>
            <p>Work as their driver. They can assign their pickups to you.</p>
            {invite.shopAddress && <p>{invite.shopAddress}</p>}
            <div className="req__actions">
              <button
                type="button"
                className="button button--outline"
                disabled={busy === invite.id}
                onClick={() => run(invite.id, () => request(`/sellers/${invite.id}/decline`, { method: 'POST' }), 'Invitation declined')}
              >
                Decline
              </button>
              <button
                type="button"
                className="button button--primary"
                disabled={busy === invite.id}
                onClick={() => run(invite.id, () => request(`/sellers/${invite.id}/accept`, { method: 'POST' }), `You work for ${invite.shopName}`)}
              >
                Accept
              </button>
            </div>
          </section>
        ))}

        {!list && <LoadState error={requests.error} onRetry={requests.reload} />}
                {list?.length === 0 && <p className="banner">No requests right now. Stay online on the Jobs screen and new pickups and return deliveries in your zone show up here.</p>}

        {list?.map((item) => (
          <section key={item.id} className="card req">
            <h2>
              {item.tripType === 'RETURN' ? 'Return delivery to' : 'Pickup in'} {item.locality || item.zone}
            </h2>
            <p>
              {jobWindow({
                day: item.pickup.day,
                slotLabel: item.pickup.slotLabel,
                type: item.tripType === 'RETURN' ? 'delivery' : 'pickup',
              })}
              {item.distanceKm != null && ` · ${item.distanceKm} km away`}
            </p>
            <p>Zone: {item.zone} · Booking #{item.booking}</p>
            {item.estimatedEarning != null && <strong className="req__pay">About {formatRupees(item.estimatedEarning)}</strong>}
            <Countdown until={item.expiresAt} />
            <div className="req__actions">
              <button
                type="button"
                className="button button--outline"
                disabled={busy === item.id}
                onClick={() => run(item.id, () => request(`/requests/${item.id}/reject`, { method: 'POST' }), 'Request declined')}
              >
                Decline
              </button>
              <button type="button" className="button button--primary" disabled={busy === item.id} onClick={() => accept(item)}>
                Accept
              </button>
            </div>
          </section>
        ))}

        {mine.length > 0 && (
          <section className="card req">
            <h2>Shops you work for</h2>
            {mine.map((seller) => (
              <div key={seller.id} className="req__shop">
                <span>{seller.shopName}</span>
                <button
                  type="button"
                  className="button button--soft"
                  disabled={busy === seller.id}
                  onClick={() => run(seller.id, () => request(`/sellers/${seller.id}`, { method: 'DELETE' }), 'You left this shop')}
                >
                  Leave
                </button>
              </div>
            ))}
          </section>
        )}
      </div>
    </main>
  )
}
