import { useEffect, useState } from 'react'
import { Link, useRouter } from '../routes/router.jsx'
import { useSession } from '../context/session.jsx'
import { useResource } from '../hooks/useResource.js'
import {
  clockTime,
  dayKey,
  formatRupees,
  historyDetail,
  jobTitle,
  jobWindow,
  plural,
} from '../utils/utils.js'
import { toFormData } from '../api/api.js'
import Header from '../components/Header.jsx'
import Icon from '../components/Icon.jsx'
import LoadState from '../components/LoadState.jsx'
import OrderLocationMap from '../components/OrderLocationMap.jsx'
import PayBreakdown from '../components/PayBreakdown.jsx'
import PhotoPicker from '../components/PhotoPicker.jsx'
import Sheet from '../components/Sheet.jsx'
import AddExtraItemsSheet from '../components/AddExtraItemsSheet.jsx'
import Step from '../components/Step.jsx'
import Stepper from '../components/Stepper.jsx'
import { useToast } from '../components/Toast.jsx'

const CASH_OPTIONS = [
  { id: 'collected', label: 'Collected' },
  { id: 'partial', label: 'Partial' },
  { id: 'not_paid', label: 'Not paid' },
]

const GIVE_BACK_REASONS = ['Vehicle problem', 'Not feeling well', 'Emergency', 'Cannot reach in time']
const MISSED_REASONS = ['Customer unavailable', 'Wrong address', 'Customer asked to reschedule']

export default function JobDetail({ jobId }) {
  // Refreshes so the customer's live position keeps moving.
  const { data, error, reload } = useResource(`/jobs/${jobId}`, { interval: 10_000 })

  if (!data) {
    return (
      <main className="screen">
        <Header title="Job" />
        <LoadState error={error} onRetry={reload} />
      </main>
    )
  }

  const { job } = data
  const today = dayKey(Date.now())
  let subtitle = jobWindow(job, today)
  if (job.day === today) {
    subtitle = job.type === 'pickup' ? `Today, ${job.slotLabel}` : `Due by ${clockTime(job.dueAt)}`
  }

  return (
    <main className="screen">
      <Header title={jobTitle(job)} subtitle={`${job.tripLabel ? `${job.tripLabel} · #${job.orderId} · ` : ''}${subtitle}`} />
      {job.status === 'assigned' ? (
        <JobForm
          job={job}
          customerLive={data.customerLive}
          items={data.items}
          canAddOns={data.canAddOns}
          cashDue={data.cashDue}
          total={data.total}
          addOns={data.addOns}
          onReload={reload}
        />
      ) : (
        <div className="screen__scroll job-detail">
          <TripMap job={job} customerLive={data.customerLive} />
          <RouteStops job={job} stops={job.routeStops} />
          <div className="card">
            <h2 className="card__title">
              {job.status === 'offered' ? 'Waiting for your answer' : `Job ${job.status}`}
            </h2>
            <p className="card__text">{closedNote(job, today)}</p>
          </div>
          <BookedItems items={data.items} />
          {['offered', 'done'].includes(job.status) && (
            <section className="card earning">
              <h2>{job.status === 'done' ? 'You earned' : 'You will earn'}</h2>
              <PayBreakdown pay={job.pay} />
              {job.status === 'done' && (
                <p className="earning__note">{job.paidOut ? 'Paid to you' : 'Waiting to be paid'}</p>
              )}
            </section>
          )}
        </div>
      )}
    </main>
  )
}

/** The other bookings in the same bulk-assigned run, in route order, so the
 * driver sees the whole run and not just this one stop. */
function RouteStops({ job, stops }) {
  if (!job.route || !stops?.length) return null
  return (
    <section className="card">
      <div className="card__title" style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>This run · {stops.length} bookings</span>
        <span className="badge">Stop {job.route.seq} of {job.route.total}</span>
      </div>
      <ul>
        {stops.map((s) => (
          <li key={s.code} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0' }}>
            <span>
              {s.current ? <strong>#{s.code} · this one</strong> : `#${s.code}`}
              {s.pieces ? ` · ${plural(s.pieces, 'piece')}` : ''}
            </span>
            <span className="card__text">{s.status === 'done' ? 'Done' : s.address}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function closedNote(job, today) {
  if (job.status === 'cancelled') return 'The office removed this job. You do not need to do it.'
  return job.closedAt ? historyDetail(job, today) : 'Accept or decline it from the Jobs screen.'
}

/** Shows the pickup or delivery location pins (Customer, Shop, and Driver) with fallback maps. */
function TripMap({ job, customerLive }) {
  return <OrderLocationMap job={job} customerLive={customerLive} showNavigateLink={false} />
}

function ContactCard({ job, customerLive }) {
  const { customer } = job
  const detail =
    job.type === 'pickup'
      ? customer.note && `"${customer.note}"`
      : `${plural(job.bags, 'bag')}, ${plural(job.pieces, 'piece')}`

  return (
    <section className="card contact">
      <div className="contact__who">
        <Icon name="pin" />
        <div>
          <h2>{customer.name}</h2>
          <p>
            {customer.address}
            {detail && ` · ${detail}`}
          </p>
        </div>
      </div>
      <div className="contact__actions">
        <Link className="button button--blue" to={`/jobs/${job.id}/navigate`}>
          <Icon name="navigate" size={18} />
          Navigate
        </Link>
        <a className="button button--soft" href={`tel:${customer.phone}`}>
          <Icon name="phone" size={18} />
          Call customer
        </a>
      </div>
      {job.shop && (
        <p className="card__text">
          {job.type === 'pickup' ? 'Take the clothes to' : 'Collect the clothes from'}{' '}
          <Link to={`/jobs/${job.id}/navigate?to=shop`}>
            {job.shop.name}, {job.shop.address}
          </Link>
          {job.shop.phone && (
            <>
              {' · '}
              <a href={`tel:${job.shop.phone}`}>Call shop</a>
            </>
          )}
        </p>
      )}
    </section>
  )
}

/** What the customer ordered, with optional arrival add-on trigger. */
function BookedItems({ items, canAddOns, onOpenAddOns, total, cashDue, addOns }) {
  if (!items?.length) return null
  return (
    <section className="card booked">
      <div className="booked__head">
        <h2>Booked by customer</h2>
        {total > 0 && (
          <span className="booked__meta">
            Total {formatRupees(total)}
            {cashDue > 0 ? ` · Collect at delivery: ${formatRupees(cashDue)}` : ''}
          </span>
        )}
      </div>
      <ul>
        {items.map((item, i) => (
          <li key={i}>
            <span>{item.name}</span>
            <strong>× {item.qty}</strong>
          </li>
        ))}
      </ul>
      {addOns?.length > 0 && (
        <p className="card__text" style={{ marginTop: 8 }}>
          Includes {addOns.reduce((s, a) => s + (a.qty ?? 0), 0)} add-on item(s) added at pickup.
        </p>
      )}
      {canAddOns && (
        <button type="button" className="button button--soft" style={{ marginTop: 10, width: '100%' }} onClick={onOpenAddOns}>
          + Add extra laundry items
        </button>
      )}
    </section>
  )
}

function JobForm({ job, customerLive, items, canAddOns, cashDue, total, addOns, onReload }) {
  const isPickup = job.type === 'pickup'
  const isCod = !isPickup && job.payment.method === 'cod'
  const { navigate } = useRouter()
  const { request } = useSession()
  const showToast = useToast()

  const [count, setCount] = useState({ bags: job.bags, pieces: job.pieces, weightKg: job.weightKg })

  useEffect(() => {
    setCount((prev) => ({ ...prev, pieces: Math.max(prev.pieces ?? 0, job.pieces ?? 0) }))
  }, [job.pieces])
  const [cashStatus, setCashStatus] = useState('collected')
  const [partial, setPartial] = useState('')
  const [photo, setPhoto] = useState(null)
  const [otp, setOtp] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [stepBusy, setStepBusy] = useState('')
  const [addingItems, setAddingItems] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [givingBack, setGivingBack] = useState(false)

  const moveTrip = async (status, label) => {
    if (stepBusy) return
    setStepBusy(status)
    setError('')
    try {
      await request(`/jobs/${job.id}/trip`, { method: 'POST', body: { status } })
      showToast(label || 'Status updated')
      await onReload?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setStepBusy('')
    }
  }

  // Any edit clears the last error message.
  const edit = (setter) => (value) => {
    setter(value)
    setError('')
  }

  const partialAmount = Number(partial)
  const partialInvalid =
    isCod && cashStatus === 'partial' && !(partialAmount > 0 && partialAmount < job.payment.amount)

  // The button label always says what is still missing.
  let blocker = ''
  if (otp.length < 4) blocker = `Enter OTP to ${isPickup ? 'confirm' : 'complete'}`
  else if (partialInvalid) blocker = 'Enter the cash received'
  else if (!photo) blocker = `Take ${job.type} photo first`

  const finish = (message) => {
    showToast(message)
    navigate(`/jobs?tab=${isPickup ? 'pickups' : 'deliveries'}`, {
      replace: true,
      transition: 'back',
    })
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (blocker || busy) return
    setBusy(true)
    setError('')
    let details = {}
    if (isPickup) details = count
    else if (isCod) {
      details = { cashStatus, ...(cashStatus === 'partial' && { collected: partialAmount }) }
    }

    try {
      await request(`/jobs/${job.id}/complete`, {
        method: 'POST',
        body: toFormData({ ...details, otp, photo }),
      })
      finish(isPickup ? 'Pickup confirmed' : 'Delivery completed')
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const giveBack = async (reason) => {
    try {
      await request(`/jobs/${job.id}/cancel`, { method: 'POST', body: { reason } })
      setGivingBack(false)
      finish('The booking went back to the shop')
    } catch (err) {
      setGivingBack(false)
      setError(err.message)
    }
  }

  const reportMissed = async (reason) => {
    try {
      await request(`/jobs/${job.id}/missed`, { method: 'POST', body: { reason } })
      setReporting(false)
      finish('Marked as missed')
    } catch (err) {
      setReporting(false)
      setError(err.message)
    }
  }

  const stepper = (key, label, min, max) => (
    <Stepper
      label={label}
      value={count[key]}
      min={min}
      max={max}
      onChange={(value) => edit(setCount)({ ...count, [key]: value })}
    />
  )

  // Prepaid deliveries have no cash step, so the numbering shifts up.
  const photoStep = isPickup || isCod ? 2 : 1

  return (
    <>
      <form className="screen__form" onSubmit={handleSubmit} noValidate>
        <div className="screen__scroll job-detail stagger">
          <TripMap job={job} customerLive={customerLive} />
          <RouteStops job={job} stops={job.routeStops} />
          {job.trip?.steps?.length > 0 && (
            <section className="card trip-steps">
              <div className="trip-steps__head">
                <strong>Trip status</strong>
                <span className="badge">{job.trip.label}</span>
              </div>
              <div className="trip-steps__actions">
                {job.trip.steps.map((s) => (
                  <button
                    key={s.status}
                    type="button"
                    className={`button ${s.status.startsWith('arrived_') ? 'button--primary' : 'button--soft'}`}
                    disabled={Boolean(stepBusy)}
                    onClick={() => moveTrip(s.status, s.label)}
                  >
                    {stepBusy === s.status ? 'Updating…' : s.status === 'arrived_at_pickup' ? 'Mark arrived at customer' : s.label}
                  </button>
                ))}
              </div>
            </section>
          )}
          <ContactCard job={job} customerLive={customerLive} />
          <BookedItems
            items={items}
            canAddOns={canAddOns}
            total={total}
            cashDue={cashDue}
            addOns={addOns}
            onOpenAddOns={() => setAddingItems(true)}
          />

          {isPickup && (
            <section className="card counts">
              <h2>
                <Step number={1}>Count the clothes</Step>
              </h2>
              {stepper('bags', 'Bags', 1, 50)}
              {stepper('pieces', 'Pieces', 1, 500)}
              {stepper('weightKg', 'Weight (kg)', 0, 200)}
            </section>
          )}

          {isCod && (
            <section className="cash">
              <div className="cash__top">
                <h2>
                  <Step number={1} id="cash-title">
                    Collect cash
                  </Step>
                </h2>
                <strong>{formatRupees(job.payment.amount)}</strong>
              </div>
              <div className="cash__options" role="group" aria-labelledby="cash-title">
                {CASH_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={cashStatus === option.id}
                    onClick={() => edit(setCashStatus)(option.id)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {cashStatus === 'partial' && (
                <label className="field cash__partial">
                  Cash received (₹)
                  <input
                    inputMode="numeric"
                    maxLength={6}
                    placeholder={`Less than ${job.payment.amount}`}
                    value={partial}
                    onChange={(e) => edit(setPartial)(e.target.value.replace(/\D/g, ''))}
                  />
                </label>
              )}
            </section>
          )}

          {!isPickup && !isCod && (
            <p className="banner prepaid">
              <Icon name="check" size={18} strokeWidth={2.8} />
              Already paid. Do not collect cash.
            </p>
          )}

          <PhotoPicker
            step={photoStep}
            label={`Take ${job.type} photo`}
            photo={photo}
            onSelect={edit(setPhoto)}
          />

          <label className="otp">
            <Step number={photoStep + 1} done={otp.length === 4}>
              {isPickup ? 'Ask customer for pickup OTP' : 'Enter delivery OTP'}
            </Step>
            <input
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              placeholder="0000"
              value={otp}
              onChange={(e) => edit(setOtp)(e.target.value.replace(/\D/g, ''))}
            />
          </label>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <section className="card earning">
            <h2>Your earning for this trip</h2>
            <PayBreakdown pay={job.pay} />
          </section>

          <button type="button" className="text-button report" onClick={() => setReporting(true)}>
            Could not {isPickup ? 'pick up' : 'deliver'}?
          </button>
          {(isPickup || job.trip?.status === 'accepted' || job.trip?.status === 'heading_to_pickup' || job.trip?.status === 'arrived_at_pickup') && (
            <button type="button" className="text-button report" onClick={() => setGivingBack(true)}>
              Cannot do this {isPickup ? 'pickup' : 'return delivery'}? Give it back
            </button>
          )}
        </div>

        <footer className="screen__footer">
          <button
            type="submit"
            className="button button--primary button--large"
            disabled={Boolean(blocker) || busy}
          >
            {busy ? (
              <span className="spinner" aria-label="Please wait" />
            ) : (
              blocker || (isPickup ? 'Confirm pickup' : 'Complete delivery')
            )}
          </button>
        </footer>
      </form>

      <Sheet open={addingItems} title="Add extra laundry items" onClose={() => setAddingItems(false)}>
        {addingItems && (
          <AddExtraItemsSheet
            jobId={job.id}
            onDone={async (res) => {
              setAddingItems(false)
              if (res?.pieces) {
                setCount((prev) => ({ ...prev, pieces: Math.max(prev.pieces ?? 0, res.pieces) }))
              }
              await onReload?.()
            }}
          />
        )}
      </Sheet>

      <Sheet open={givingBack} title={isPickup ? 'Give this pickup back' : 'Give this return delivery back'} onClose={() => setGivingBack(false)}>
        <p>The shop will find another driver. You can give back only a few bookings a day.</p>
        <div className="choices">
          {GIVE_BACK_REASONS.map((reason) => (
            <button key={reason} type="button" className="button button--outline" onClick={() => giveBack(reason)}>
              {reason}
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet open={reporting} title="Mark as missed" onClose={() => setReporting(false)}>
        <div className="choices">
          {MISSED_REASONS.map((reason) => (
            <button
              key={reason}
              type="button"
              className="button button--outline"
              onClick={() => reportMissed(reason)}
            >
              {reason}
            </button>
          ))}
        </div>
      </Sheet>
    </>
  )
}
