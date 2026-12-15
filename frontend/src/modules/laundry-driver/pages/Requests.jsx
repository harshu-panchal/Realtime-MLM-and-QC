import { useEffect, useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useDriverLocation } from '../context/location.jsx'
import { useZoneRequests } from '../context/requests.jsx'
import { useSession } from '../context/session.jsx'
import { formatRupees, jobWindow, roadDistanceKm } from '../utils/utils.js'
import Countdown from '../components/Countdown.jsx'
import LiveStatus from '../components/LiveStatus.jsx'
import LoadState from '../components/LoadState.jsx'
import SellerInviteCard from '../components/SellerInviteCard.jsx'
import { useToast } from '../components/Toast.jsx'

/**
 * Pickups and return deliveries shops in your zone are asking drivers for, and invitations from shops.
 * Shop invitations remain accessible before admin document approval so a driver can accept right away.
 */
export default function Requests() {
  const { driver } = useSession()
  const { position } = useDriverLocation() ?? {}
  const {
    requests: list,
    invitations,
    sellers: mine,
    serverNow,
    error: requestsError,
    loaded,
    reload: reloadRequests,
    reloadSellers,
    acceptRequest,
    rejectRequest,
    respondToInvite,
    leaveSeller,
  } = useZoneRequests()
  const { navigate } = useRouter()
  const showToast = useToast()
  const [busy, setBusy] = useState('')

  useEffect(() => {
    Promise.resolve().then(() => {
      reloadRequests()
      reloadSellers()
    })
  }, [reloadRequests, reloadSellers])

  const run = async (key, action, message) => {
    setBusy(key)
    try {
      await action()
      if (message) showToast(message)
    } catch (err) {
      // "Already assigned to another driver" and similar, shown as the server wrote them.
      showToast(err.message)
    }
    await Promise.all([reloadRequests(), reloadSellers()])
    setBusy('')
  }

  const accept = (item) =>
    run(
      item.id,
      async () => {
        const { job } = await acceptRequest(item.id)
        navigate(`/jobs/${job.id}`)
      },
      'Booking is yours',
    )

  const answerInvite = (invite, accepted) =>
    run(
      invite.id,
      () => respondToInvite(invite.id, accepted),
      accepted ? `You work for ${invite.shopName}` : 'Invitation declined',
    )

  const approved = driver?.status === 'approved'

  return (
    <main className="screen">
      <div className="screen__scroll stagger">
        <h1 className="page-title">New requests</h1>

        {invitations.map((invite) => (
          <SellerInviteCard
            key={invite.id}
            invite={invite}
            busy={busy === invite.id}
            onAnswer={answerInvite}
          />
        ))}

        {!approved ? (
          <p className="banner">Zone pickup requests appear after an admin approves your documents.</p>
        ) : (
          <>
            <LiveStatus />

            {!driver.online && !driver.licence?.expired && (
              <p className="banner">You are offline. Switch Online on the Jobs screen to receive zone requests.</p>
            )}

            {!loaded && <LoadState error={requestsError} onRetry={reloadRequests} />}
            {loaded && requestsError && list.length === 0 && (
              <LoadState error={requestsError} onRetry={reloadRequests} />
            )}
            {loaded && !requestsError && list.length === 0 && driver.online && invitations.length === 0 && (
              <p className="banner">No requests right now. Stay online and new pickups and return deliveries in your zone show up here.</p>
            )}

            {list.map((item) => {
              const shopKm = roadDistanceKm(position, item.shopLocation) ?? item.shopDistanceKm
              const isReturn = item.tripType === 'RETURN'
              return (
                <section key={item.id} className="card req">
                  <h2>
                    {isReturn ? 'Return delivery to' : 'Pickup in'} {item.locality || item.zone}
                  </h2>
                  <p>
                    {jobWindow({
                      day: item.pickup?.day,
                      slotLabel: item.pickup?.slotLabel,
                      startAt: item.pickup?.startAt,
                      dueAt: item.pickup?.dueAt,
                      type: isReturn ? 'delivery' : 'pickup',
                    })}
                    {!isReturn && item.distanceKm != null && ` · Pickup ${item.distanceKm} km away`}
                  </p>
                  {(item.shopName || shopKm != null || item.tripDistanceKm != null) && (
                    <p>
                      {item.shopName ? `Shop: ${item.shopName}` : 'Shop'}
                      {shopKm != null && ` · ${shopKm} km away`}
                      {item.tripDistanceKm != null && ` · Trip ${item.tripDistanceKm} km`}
                    </p>
                  )}
                  <p>Zone: {item.zone} · Booking #{item.booking}</p>
                  {item.estimatedEarning != null && (
                    <strong className="req__pay">About {formatRupees(item.estimatedEarning)}</strong>
                  )}
                  <Countdown until={item.expiresAt} serverNow={serverNow} />
                  <div className="req__actions">
                    <button
                      type="button"
                      className="button button--outline"
                      disabled={busy === item.id}
                      onClick={() => run(item.id, () => rejectRequest(item.id), 'Request declined')}
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      className="button button--primary"
                      disabled={busy === item.id}
                      onClick={() => accept(item)}
                    >
                      Accept
                    </button>
                  </div>
                </section>
              )
            })}
          </>
        )}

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
                  onClick={() => run(seller.id, () => leaveSeller(seller.id), 'You left this shop')}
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
