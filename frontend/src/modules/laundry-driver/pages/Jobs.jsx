import { useCallback, useEffect, useState } from 'react'
import { Link, useRouter } from '../routes/router.jsx'
import { useDriverLocation } from '../context/location.jsx'
import { useZoneRequests } from '../context/requests.jsx'
import { useSession } from '../context/session.jsx'
import { useResource } from '../hooks/useResource.js'
import { buildOrderMapData, destinationOf, formatRupees, jobWindow, longDate, plural, toCoord } from '../utils/utils.js'
import { STATE_TEXT, approvedAlerts } from '../utils/verification.js'
import CountUp from '../components/CountUp.jsx'
import LiveMap from '../components/LiveMap.jsx'
import LiveStatus from '../components/LiveStatus.jsx'
import Icon from '../components/Icon.jsx'
import LoadState from '../components/LoadState.jsx'
import OfferSheet from '../components/OfferSheet.jsx'
import OrderLocationMap from '../components/OrderLocationMap.jsx'
import SellerInviteCard from '../components/SellerInviteCard.jsx'
import VanArt from '../components/VanArt.jsx'
import ZoneRequestSheet from '../components/ZoneRequestSheet.jsx'
import { useToast } from '../components/Toast.jsx'

const REFRESH_MS = 10_000

export default function Jobs() {
  const { driver } = useSession()
  const profile = useResource('/me')

  if (driver?.status === 'approved') return <Dashboard />
  if (driver) return <AwaitingApproval driver={driver} />
  return (
    <main className="screen">
      <LoadState error={profile.error} onRetry={profile.reload} />
    </main>
  )
}

const firstName = (name) => name.split(' ')[0]

function useInviteAction(afterAnswer) {
  const { respondToInvite } = useZoneRequests() ?? {}
  const showToast = useToast()
  const [busyId, setBusyId] = useState('')

  const answerInvite = async (invite, accept) => {
    if (!respondToInvite) return
    setBusyId(invite.id)
    try {
      await respondToInvite(invite.id, accept)
      showToast(accept ? `You work for ${invite.shopName}` : 'Invitation declined')
      await afterAnswer?.()
    } catch (err) {
      showToast(err.message)
    } finally {
      setBusyId('')
    }
  }

  return { busyId, answerInvite }
}

function AwaitingApproval({ driver }) {
  // Keeps checking, so the jobs appear as soon as an admin approves.
  useResource('/me', { interval: REFRESH_MS })
  const { invitations } = useZoneRequests() ?? { invitations: [] }
  const { busyId: busyInviteId, answerInvite } = useInviteAction()
  const { state, note } = driver.verification
  const status = STATE_TEXT[state]

  return (
    <main className="screen">
      <div className="screen__scroll">
        <header className="hero">
          <h1>Hi, {firstName(driver.name)}</h1>
          <p>{state === 'rejected' ? 'Your application' : 'Almost ready to drive'}</p>
        </header>
        <div className="jobs__content">
          {invitations.map((invite) => (
            <SellerInviteCard
              key={invite.id}
              invite={invite}
              busy={busyInviteId === invite.id}
              onAnswer={answerInvite}
            />
          ))}
          <div className="art-panel">
            <VanArt className="art-panel__art" />
            <h2>{status.title}</h2>
            {note && <p className="art-panel__note">{note}</p>}
            <p>{status.text}</p>
            <Link to="/verification" className="button button--primary">
              {status.action}
            </Link>
          </div>
        </div>
      </div>
    </main>
  )
}

function Dashboard() {
  const { query, navigate } = useRouter()
  const { request } = useSession()
  const { data, error, reload } = useResource('/jobs/dashboard', { interval: REFRESH_MS })
  const {
    requests: zoneRequests,
    invitations,
    serverNow,
    reload: reloadRequests,
  } = useZoneRequests() ?? {
    requests: [],
    invitations: [],
    serverNow: null,
    reload: () => {},
  }
  const showToast = useToast()
  const [busy, setBusy] = useState(false)
  const [busyStopId, setBusyStopId] = useState('')
  const { busyId: busyInviteId, answerInvite } = useInviteAction(reload)
  const [dismissedIds, setDismissedIds] = useState(() => new Set())

  if (!data) {
    return (
      <main className="screen">
        <LoadState error={error} onRetry={reload} />
      </main>
    )
  }

  const { driver, today, stats, offer, pickups, deliveries } = data
  const visibleZoneRequest = !offer ? zoneRequests.find((item) => !dismissedIds.has(item.id)) : null
  const tab = query.get('tab') === 'deliveries' ? 'deliveries' : 'pickups'
  const jobs = tab === 'pickups' ? pickups : deliveries

  /** Runs an action, then refreshes the screen whether or not it worked. */
  const run = async (action, message) => {
    setBusy(true)
    try {
      await action()
      if (message) showToast(message)
    } catch (err) {
      showToast(err.message)
    }
    await reload()
    setBusy(false)
  }

  const toggleOnline = () =>
    run(
      async () => {
        await request('/me/online', { method: 'PATCH', body: { online: !driver.online } })
        await reloadRequests()
      },
      driver.online ? 'You are offline' : 'You are online',
    )

  const decline = () =>
    run(() => request(`/jobs/${offer.id}/decline`, { method: 'POST' }), 'Request declined')

  // Opens the order once it is the driver's; a failed accept stays here.
  const accept = () =>
    run(async () => {
      await request(`/jobs/${offer.id}/accept`, { method: 'POST' })
      navigate(`/jobs/${offer.id}`)
    }, 'Added to your jobs')

  // Accepts or declines another stop of the same run, shown alongside the
  // current offer, without opening it or touching the main offer's state.
  const actOnStop = async (jobId, action) => {
    setBusyStopId(jobId)
    try {
      await request(`/jobs/${jobId}/${action}`, { method: 'POST' })
      showToast(action === 'accept' ? 'Added to your jobs' : 'Request declined')
    } catch (err) {
      showToast(err.message)
    }
    await reload()
    setBusyStopId('')
  }

  return (
    <main className="screen">
      <div className="screen__scroll">
        <header className="hero">
          <div className="hero__top">
            <div>
              <h1>Hi, {firstName(driver.name)}</h1>
              <p>{longDate(today)}</p>
            </div>
            <button
              type="button"
              className="online"
              aria-pressed={driver.online}
              disabled={busy}
              onClick={toggleOnline}
            >
              <span className="online__label">{driver.online ? 'Online' : 'Offline'}</span>
              <span className="online__track" />
            </button>
          </div>
          <dl className="stat-card">
            {[
              ['Assigned', stats.assigned],
              ['Pending', stats.pending],
              ['Done', stats.done],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <CountUp value={value} />
                </dd>
              </div>
            ))}
          </dl>
        </header>

        <div className="jobs__content">
          {error && (
            <p className="form-error" role="alert">
              Could not refresh. {error.message}
            </p>
          )}

          <LiveStatus />

          <OnboardingFeeCard driver={driver} request={request} onPaid={reload} />

          {invitations.map((invite) => (
            <SellerInviteCard
              key={invite.id}
              invite={invite}
              busy={busyInviteId === invite.id}
              onAnswer={answerInvite}
            />
          ))}

          {approvedAlerts(driver).map((alert) => (
            <Link
              key={alert.text}
              to="/verification"
              className={`status status--${alert.tone} status--compact`}
            >
              {alert.text}
            </Link>
          ))}

          {!driver.online && !driver.licence.expired && (
            <p className="banner">You are offline. Go online to receive new requests.</p>
          )}

          {driver.online && zoneRequests.length > 0 && !visibleZoneRequest && (
            <Link to="/requests" className="zone-banner">
              <strong>
                {zoneRequests.length} {zoneRequests.length === 1 ? 'zone request' : 'zone requests'} waiting
              </strong>
              <span>Tap to view and accept →</span>
            </Link>
          )}

          <div className="segmented" data-tab={tab}>
            {[
              ['pickups', 'Pickups', pickups.length],
              ['deliveries', 'Deliveries', deliveries.length],
            ].map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                aria-pressed={tab === id}
                onClick={() => navigate(`/jobs?tab=${id}`, { replace: true, transition: 'none' })}
              >
                {label} ({count})
              </button>
            ))}
          </div>

          {jobs.length === 0 ? (
            <div key={tab} className="art-panel">
              <VanArt className="art-panel__art" />
              <p>No pending {tab} right now.</p>
            </div>
          ) : (
            <>
              <JobsOverviewMap jobs={jobs} tab={tab} />
              <ul key={tab} className="job-list stagger">
                {jobs.map((job) => (
                  <JobCard key={job.id} job={job} today={today} />
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      {offer ? (
        // Keyed by job, so each new request animates in.
        <OfferSheet
          key={offer.id}
          offer={offer}
          today={today}
          busy={busy}
          onAccept={accept}
          onDecline={decline}
          onAcceptStop={(jobId) => actOnStop(jobId, 'accept')}
          onDeclineStop={(jobId) => actOnStop(jobId, 'decline')}
          busyStopId={busyStopId}
        />
      ) : (
        visibleZoneRequest && (
          <ZoneRequestSheet
            key={visibleZoneRequest.id}
            item={visibleZoneRequest}
            totalCount={zoneRequests.length}
            serverNow={serverNow}
            onAccepted={reload}
            onDismiss={(id) => setDismissedIds((prev) => new Set([...prev, id]))}
          />
        )
      )}
    </main>
  )
}

/** A one-time fee an admin may charge on approval, paid by bank transfer and
 * verified by admin before the driver can go online. Nothing renders once it
 * is paid or the driver was exempted (no fee was configured when approved). */
function OnboardingFeeCard({ driver, request, onPaid }) {
  if (driver.onboardingPayment?.status !== 'due') return null
  const amount = driver.onboardingPayment.amount

  return (
    <div className="status status--red onboarding-fee">
      <div>
        <strong>Onboarding fee of {formatRupees(amount)} is due</strong>
        <p>Pay it once, by bank transfer, to go online and start taking jobs.</p>
      </div>
      <AddMoney amount={amount} request={request} onDone={onPaid} />
    </div>
  )
}

/**
 * Pays the onboarding fee by bank transfer: the driver transfers the amount
 * to the company account, then submits the amount and UTR here for admin to
 * verify against the bank statement before it clears the fee.
 */
function AddMoney({ amount, request, onDone }) {
  const [open, setOpen] = useState(false)
  const [settings, setSettings] = useState(null)
  const [deposits, setDeposits] = useState(null)
  const [utr, setUtr] = useState('')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    request('/me/onboarding-fee/deposits/settings').then(setSettings).catch(() => setSettings(null))
    request('/me/onboarding-fee/deposits').then(setDeposits).catch(() => setDeposits(null))
  }, [request])

  useEffect(() => {
    if (open) load()
  }, [open, load])

  const submit = async (event) => {
    event.preventDefault()
    if (!file) return setError('Attach the payment receipt')
    setBusy(true)
    setError('')
    try {
      const body = new FormData()
      body.append('amount', amount)
      body.append('utr', utr)
      body.append('file', file)
      await request('/me/onboarding-fee/deposits', { method: 'POST', body })
      setUtr('')
      setFile(null)
      await load()
      await onDone()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const statusLabel = { pending: 'Pending verification', approved: 'Credited', rejected: 'Rejected' }

  if (!open) {
    return (
      <button type="button" className="button button--primary" onClick={() => setOpen(true)}>
        Add Money
      </button>
    )
  }

  return (
    <form className="onboarding-fee__form" onSubmit={submit}>
      {deposits?.pendingCount > 0 && (
        <p className="form-hint">
          {formatRupees(deposits.pendingAmount)} waiting for admin verification ({deposits.pendingCount} request
          {deposits.pendingCount > 1 ? 's' : ''})
        </p>
      )}

      {!settings ? (
        <p className="form-hint">Loading bank details…</p>
      ) : !settings.hasCompanyBank ? (
        <p className="form-error">Company bank details are not available yet. Please try again later.</p>
      ) : (
        <>
          <div className="onboarding-fee__bank">
            {settings.companyBank.accountHolderName && <strong>{settings.companyBank.accountHolderName}</strong>}
            {settings.companyBank.bankName && <span>{settings.companyBank.bankName}</span>}
            {settings.companyBank.accountNumber && (
              <span>
                A/C {settings.companyBank.accountNumber} · IFSC {settings.companyBank.ifsc}
              </span>
            )}
            {settings.companyBank.upiId && <span>UPI {settings.companyBank.upiId}</span>}
          </div>
          <p className="form-hint">Transfer {formatRupees(amount)}, then submit the details below.</p>
          <label className="field">
            UTR / Transaction ID
            <input
              required
              minLength={6}
              maxLength={30}
              value={utr}
              onChange={(event) => setUtr(event.target.value.toUpperCase())}
              placeholder="From your bank / UPI app"
            />
          </label>
          <label className="field">
            Payment receipt
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
        </>
      )}

      {error && <p className="form-error">{error}</p>}

      {deposits?.items?.length > 0 && (
        <ul className="onboarding-fee__history">
          {deposits.items.map((d) => (
            <li key={d.id}>
              <span>
                {formatRupees(d.amount)} · UTR {d.utr}
              </span>
              <span>{statusLabel[d.status]}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="onboarding-fee__actions">
        <button type="button" className="button button--outline" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button type="submit" className="button button--primary" disabled={busy || !settings?.hasCompanyBank}>
          {busy ? 'Submitting…' : 'Submit'}
        </button>
      </div>
    </form>
  )
}

function JobsOverviewMap({ jobs, tab }) {
  const { position } = useDriverLocation() ?? {}
  const [open, setOpen] = useState(true)

  const markers = []
  const routes = []
  const seenShops = new Set()

  jobs.forEach((job, idx) => {
    const data = buildOrderMapData(job, { driverPosition: position })
    if (data.custPoint) {
      markers.push({
        id: `c-${job.id}`,
        position: data.custPoint,
        kind: 'customer',
        label: jobs.length > 1 ? String(idx + 1) : 'C',
        title: `#${job.orderId} · ${job.customer.name} · ${destinationOf(job.customer)}`,
      })
    }
    if (data.shopPoint) {
      const shopKey = `${data.shopPoint.lat.toFixed(5)},${data.shopPoint.lng.toFixed(5)}`
      if (!seenShops.has(shopKey)) {
        seenShops.add(shopKey)
        markers.push({
          id: `s-${shopKey}`,
          position: data.shopPoint,
          kind: 'shop',
          label: 'S',
          title: job.shop?.name || 'Shop',
        })
      }
    }
    if (data.custPoint && data.shopPoint) {
      routes.push({
        id: `leg-${job.id}`,
        points: job.type === 'pickup' ? [data.custPoint, data.shopPoint] : [data.shopPoint, data.custPoint],
        color: '#0a55f0',
        weight: 3,
        dashed: true,
      })
    }
  })

  const driverPoint = toCoord(position)
  if (driverPoint) {
    markers.push({
      id: 'driver-me',
      position: driverPoint,
      kind: 'driver',
      label: 'You',
      title: 'Your current location',
    })
  }

  const hasOrderPins = markers.some((m) => m.kind !== 'driver')
  if (!hasOrderPins) return null

  return (
    <section className="card jobs-map">
      <div className="jobs-map__head">
        <strong>
          {tab === 'pickups' ? 'Pickup map' : 'Delivery map'} ({jobs.length})
        </strong>
        <button type="button" className="jobs-map__toggle" onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide map' : 'Show map'}
        </button>
      </div>
      {open && (
        <>
          <LiveMap className="live-map--compact" markers={markers} routes={routes} />
          <div className="location-card__legend">
            <span>
              <i className="location-dot location-dot--customer" /> Customer
            </span>
            {seenShops.size > 0 && (
              <span>
                <i className="location-dot location-dot--shop" /> Shop
              </span>
            )}
            {driverPoint && (
              <span>
                <i className="location-dot location-dot--driver" /> You
              </span>
            )}
          </div>
        </>
      )}
    </section>
  )
}

function JobCard({ job, today }) {
  const { customer, shop, distanceKm, payment } = job
  const [showMap, setShowMap] = useState(false)
  const late = new Date(job.dueAt) < new Date()
  const fullAddress = destinationOf(customer) || customer.area

  const summary =
    job.type === 'pickup'
      ? `${job.service} · about ${plural(job.pieces, 'piece')}`
      : `${plural(job.pieces, 'piece')} · ${
          payment.method === 'cod' ? `COD ${formatRupees(payment.amount)}` : 'Paid'
        }`

  return (
    <li>
      <Link to={`/jobs/${job.id}`} className="job">
        <span className="job__icon">
          <Icon name={job.type === 'pickup' ? 'box' : 'truck'} />
        </span>
        <span className="job__info">
          <span className="job__top">
            <span className={late ? 'badge badge--late' : 'badge'}>
              {late && 'Late · '}
              {jobWindow(job, today)}
            </span>
            {job.route && <span className="badge">Stop {job.route.seq}/{job.route.total}</span>}
            <span className="job__id">#{job.orderId}</span>
          </span>
          <strong>{customer.name}</strong>
          <span className="job__area">
            {fullAddress}
            {shop?.name ? ` · ${job.type === 'pickup' ? 'To' : 'From'} ${shop.name}` : ''}
            {distanceKm != null && ` · ${distanceKm} km`}
          </span>
          <span className="job__summary">{summary}</span>
        </span>
        <Icon name="chevron" size={18} strokeWidth={2.4} />
      </Link>
      <div className="job__quick">
        <button
          type="button"
          className={showMap ? 'is-active' : ''}
          aria-expanded={showMap}
          onClick={() => setShowMap((v) => !v)}
        >
          <Icon name="pin" size={16} />
          {showMap ? 'Hide map' : 'Map'}
        </button>
        <Link to={`/jobs/${job.id}/navigate`}>
          <Icon name="navigate" size={16} />
          Navigate
        </Link>
        <a href={`tel:${customer.phone}`}>
          <Icon name="phone" size={16} />
          Call
        </a>
      </div>
      {showMap && (
        <div className="job__map-drawer">
          <OrderLocationMap job={job} compact showNavigateLink={false} />
        </div>
      )}
    </li>
  )
}
