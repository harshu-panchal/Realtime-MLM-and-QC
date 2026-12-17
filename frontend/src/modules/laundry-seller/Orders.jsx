import { useEffect, useRef, useState } from 'react'
import { ClipboardList } from 'lucide-react'
import Dialog from './Dialog.jsx'
import Assignment from './Assignment.jsx'
import Select from './Select.jsx'

const PICKED_UP = 2
const READY = 4
const DELIVERED = 6
const SELF = ['SELF_DROP_OFF', 'SELF_COLLECTION']
const METHOD_LABELS = {
  SELF_DROP_OFF: 'Customer self drop-off',
  SELLER_PICKUP: 'Seller pickup',
  SELF_COLLECTION: 'Customer self collection',
  SELLER_DELIVERY: 'Seller delivery',
}
const LEG_STATUS = {
  AWAITING_DROP_OFF: 'Waiting for drop-off',
  NOT_DROPPED_OFF: 'Drop-off missed',
  AWAITING_DRIVER: 'Driver to be assigned',
  DRIVER_ASSIGNED: 'Driver assigned',
  PICKED_UP: 'With the driver',
  RECEIVED: 'Received',
  PENDING: 'After processing',
  AWAITING_CHOICE: 'Awaiting customer choice',
  READY_FOR_COLLECTION: 'Ready for collection',
  UNCOLLECTED: 'Not collected yet',
  COLLECTED: 'Collected',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
}
const REJECT_REASONS = ['Shop is too busy', 'We do not clean these items', 'Shop is closed that day']
const BULK_OK = ['AWAITING_ESTIMATE', 'PERSONAL_WINDOW', 'PERSONAL_ASSIGNMENT_EXPIRED', 'BROADCAST_FAILED']
const BULK_LEGS = {
  pickup: {
    label: 'pickup',
    noun: 'pickups',
    eligible: (order) =>
      Boolean(order.assignment) && !isDone(order) && order.stage < PICKED_UP && BULK_OK.includes(order.assignment.state),
  },
  delivery: {
    label: 'return delivery',
    noun: 'return deliveries',
    eligible: (order) =>
      Boolean(order.returnAssignment) &&
      !order.awaitingReturnChoice &&
      !isDone(order) &&
      order.stage === READY &&
      BULK_OK.includes(order.returnAssignment.state),
  },
}
const isBulkEligible = (order, leg = 'pickup') => BULK_LEGS[leg].eligible(order)

const isDone = (order) =>
  order.status === 'Cancelled' ||
  (order.stage === DELIVERED && (order.legacy || order.customerConfirmed || !order.actions?.length))

const dayLabel = (day) =>
  day ? new Date(`${day}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '–'

/**
 * Single sequential button per step:
 * Confirm booking -> Receive clothes (OTP) -> Laundry processing
 * -> Ready for collection/delivery -> Hand over to customer (OTP) -> Mark as completed.
 */
function primaryAction(order) {
  const actions = order.actions ?? []
  if (!actions.length) return null
  return (
    actions.find((a) => a.step === 'accept') ??
    actions.find((a) => a.step === 'readyCollect' || a.step === 'ready') ??
    actions.find((a) => a.step !== 'dispatch' && a.step !== 'cancelDispatch') ??
    null
  )
}

const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())

/** The day the next hand-over is due: pickup first, then delivery. */
const dueDay = (order) => (order.stage < PICKED_UP ? order.pickupDay : order.deliveryDay) ?? '9999-99-99'

const isNewOrder = (order) => !order.legacy && !order.accepted && order.stage === 0

const isRegularOrder = (order) => Boolean(order.isRegularDaily || order.batchId)

const isFutureScheduled = (order, today) =>
  order.stage < PICKED_UP && Boolean(order.pickupDay) && order.pickupDay > today

/** Keep immediate bookings (and Day 1 of a new multi-day batch) in Current & New until accepted. */
const isCurrentOrder = (order, today) =>
  !isFutureScheduled(order, today) || (isNewOrder(order) && (!order.batchIndex || order.batchIndex === 1))

function compareCurrent(a, b) {
  const newDiff = Number(isNewOrder(b)) - Number(isNewOrder(a))
  if (newDiff !== 0) return newDiff
  const dayDiff = dueDay(a).localeCompare(dueDay(b))
  if (dayDiff !== 0) return dayDiff
  if (a.batchId && a.batchId === b.batchId) return (a.batchIndex ?? 0) - (b.batchIndex ?? 0)
  return String(b.placedAt ?? '').localeCompare(String(a.placedAt ?? ''))
}

function compareScheduled(a, b) {
  const dayDiff = dueDay(a).localeCompare(dueDay(b))
  if (dayDiff !== 0) return dayDiff
  if (a.batchId && a.batchId === b.batchId) return (a.batchIndex ?? 0) - (b.batchIndex ?? 0)
  return String(a.placedAt ?? '').localeCompare(String(b.placedAt ?? ''))
}

function dueBadge(order) {
  if (isDone(order) || order.stage >= DELIVERED) return null
  const day = dueDay(order)
  const today = todayKey()
  const first = order.pickupMethod === 'SELF_DROP_OFF' ? 'Drop-off' : 'Pickup'
  const back = order.returnMethod === 'SELF_COLLECTION' ? 'Collection' : 'Delivery'
  const what = order.stage < PICKED_UP ? first : back
  if (day < today) return { tone: 'red', label: `${what} late` }
  if (day === today) return { tone: 'amber', label: `${what} today` }
  if (order.stage < PICKED_UP && day !== '9999-99-99') return { tone: 'grey', label: `${what} ${dayLabel(day)}` }
  return null
}

const FILTER_OPTIONS = [
  ['all', 'All'],
  ['current', 'Current & New'],
  ['regular', 'Regular / Daily'],
  ['upcoming', 'Upcoming'],
]

const FILTER_EMPTY = {
  all: 'No active orders right now.',
  current: 'No current or new bookings right now.',
  regular: 'No Regular or Daily bookings active right now.',
  upcoming: 'No bookings scheduled for upcoming days.',
}

export default function Orders({ request, orders, error, load, commissionHold, onGoToEarnings }) {
  const [done, setDone] = useState(false)
  const [view, setView] = useState('all')
  const [permission, setPermission] = useState(() => window.Notification?.permission)
  // The step or rejection waiting on the owner, as { type, order, action }.
  const [asking, setAsking] = useState(null)
  const [busy, setBusy] = useState('')
  const [failed, setFailed] = useState(null)
  const [bulkMode, setBulkMode] = useState(false)
  const [bulkLeg, setBulkLeg] = useState('pickup')
  const [selected, setSelected] = useState(() => new Set())
  const [bulkAssigning, setBulkAssigning] = useState(false)

  const startBulkMode = (leg) => {
    setBulkLeg(leg)
    setBulkMode(true)
  }

  const toggleSelected = (code) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(code)) next.delete(code)
      else next.add(code)
      return next
    })

  const exitBulkMode = () => {
    setBulkMode(false)
    setSelected(new Set())
  }

  const send = async (order, action, body) => {
    try {
      await request(`/orders/${order.code}/${action}`, { method: 'POST', body })
    } finally {
      load()
    }
  }

  const advance = async (order, action) => {
    setFailed(null)
    if (action.needsOtp || action.needsPieces) return setAsking({ type: 'otp', order, action })
    setBusy(order.code)
    try {
      await send(order, 'advance', { step: action.step })
    } catch (err) {
      setFailed({ code: order.code, message: err.message })
    }
    setBusy('')
    return undefined
  }

  const today = todayKey()
  const activeOrders = orders ? orders.filter((order) => !isDone(order)) : null
  const completedOrders = orders ? orders.filter((order) => isDone(order)) : null
  const currentOrders = activeOrders ? activeOrders.filter((o) => isCurrentOrder(o, today)).sort(compareCurrent) : []
  const scheduledOrders = activeOrders ? activeOrders.filter((o) => !isCurrentOrder(o, today)).sort(compareScheduled) : []
  const regularOrders = activeOrders ? activeOrders.filter(isRegularOrder).sort(compareScheduled) : []
  const upcomingOrders = activeOrders ? activeOrders.filter((o) => isFutureScheduled(o, today)).sort(compareScheduled) : []
  const filteredActive =
    view === 'current' ? currentOrders : view === 'regular' ? regularOrders : view === 'upcoming' ? upcomingOrders : activeOrders

  const renderOrderCard = (order) => {
    const due = dueBadge(order)
    const isNew = !isDone(order) && isNewOrder(order)
    const isRegular = isRegularOrder(order)
    const isUpcoming = !isDone(order) && isFutureScheduled(order, today)
    const isFollowUpDay = Boolean(order.batchId && (order.batchIndex ?? 1) > 1 && isUpcoming)
    const cardTone = isNew && !isFollowUpDay ? 'ls-card--new' : isUpcoming ? 'ls-card--scheduled' : ''
    const scheduleLabel =
      order.batchId && order.batchTotal
        ? `${isRegular ? 'Regular · ' : ''}Day ${order.batchIndex} of ${order.batchTotal}`
        : isRegular
          ? 'Regular / Daily'
          : ''
    const bulkEligible = isBulkEligible(order, bulkLeg)
    return (
      <section key={order.code} className={`ls-card ${cardTone}`.trim()}>
        <div className="ls-line ls-card__head">
          {bulkMode && (
            <input
              type="checkbox"
              className="ls-checkbox"
              aria-label={`Select #${order.code} for bulk assign`}
              disabled={!bulkEligible}
              checked={selected.has(order.code)}
              onChange={() => toggleSelected(order.code)}
            />
          )}
          <div className="ls-card__id">
            <div className="ls-card__code">
              <h2>#{order.code}</h2>
              {isNew && <span className="ls-badge ls-badge--blue">New</span>}
            </div>
            <span className="ls-muted">{order.customerName}</span>
          </div>
          <div className="ls-badges">
            {due && <span className={`ls-badge ls-badge--${due.tone}`}>{due.label}</span>}
            <span className={`ls-badge ls-badge--${order.status === 'Cancelled' ? 'red' : order.stage === DELIVERED ? 'green' : 'blue'}`}>
              {order.statusLabel ?? order.status}
            </span>
          </div>
        </div>
        {scheduleLabel && (
          <div className="ls-card__tags">
            <span className="ls-badge ls-badge--violet">{scheduleLabel}</span>
          </div>
        )}
            {order.status !== 'Cancelled' && (
              <div className="ls-progress" aria-hidden="true">
                {order.timeline?.length
                  ? order.timeline.map((step) => <span key={step.key} className={step.done ? 'is-done' : undefined} />)
                  : Array.from({ length: DELIVERED + 1 }, (_, i) => (
                      <span key={i} className={i <= order.stage ? 'is-done' : undefined} />
                    ))}
              </div>
            )}
            <ul className="ls-lines">
              {order.items.map((item) => (
                <li key={item.name} className="ls-line">
                  <span>{item.name}</span>
                  <span className="ls-muted">× {item.qty}</span>
                </li>
              ))}
            </ul>
            {order.instructions && <p className="ls-note">“{order.instructions}”</p>}
            {(() => {
              const selfPickup = order.pickupMethod === 'SELF_DROP_OFF'
              const selfReturn = order.returnMethod === 'SELF_COLLECTION'
              const anyCourier = !selfPickup || !selfReturn
              const deliveryAddr = selfPickup && !selfReturn ? order.returnLeg?.address || order.address : order.address
              return (
                <>
                  {!isDone(order) && !order.legacy && order.stage === 0 && (
                    <p className={order.accepted || isFollowUpDay ? 'ls-muted' : 'ls-note'}>
                      {order.accepted
                        ? selfPickup
                          ? 'Booking accepted · Waiting for customer drop-off'
                          : 'Booking accepted · Assign pickup driver'
                        : isFollowUpDay
                          ? 'Scheduled day · Accept to confirm pickup slot'
                          : 'New booking · Accept to confirm with customer'}
                    </p>
                  )}
                  <div className="ls-line ls-divided">
                    <span className="ls-muted">
                      {selfPickup ? 'Drop-off' : 'Pickup'} {dayLabel(order.pickupDay)} ·{' '}
                      {selfReturn ? 'Collection' : 'Delivery'} {dayLabel(order.deliveryDay)}
                    </span>
                    <strong>₹{order.subtotal}</strong>
                  </div>
                  {!isDone(order) && (
                    <p className="ls-muted">
                      {order.cashToCollect > 0
                        ? `${selfReturn ? 'Collect at counter' : 'Cash on delivery'}: ₹${order.cashToCollect}`
                        : 'Already paid'}
                    </p>
                  )}
                  {order.pickupLeg && <Legs order={order} />}
                  {((anyCourier && deliveryAddr) || order.phone) && (
                    <p className="ls-muted">
                      {anyCourier && deliveryAddr
                        ? `${selfPickup && !selfReturn ? `Deliver to ${deliveryAddr}` : deliveryAddr}${order.phone ? ' · ' : ''}`
                        : ''}
                      {order.phone && (
                        <a className="ls-link" href={`tel:${order.phone}`}>
                          Call {order.phone}
                        </a>
                      )}
                    </p>
                  )}
                </>
              )
            })()}
            {order.assignment && !isDone(order) && order.stage < PICKED_UP && (
              <Assignment request={request} order={order} onChange={load} />
            )}
            {order.returnAssignment && !order.awaitingReturnChoice && !isDone(order) && order.stage === READY && (
              <Assignment request={request} order={order} onChange={load} leg="delivery" />
            )}
            {order.awaitingReturnChoice && !isDone(order) && (
              <p className="ls-note" role="status">
                Laundry completed · Waiting for customer to choose driver delivery or self-collection.
              </p>
            )}
            {order.pendingChange && (
              <PendingChange order={order} change={order.pendingChange} send={send} />
            )}
            {failed?.code === order.code && (
              <p className="ls-alert" role="alert">
                {failed.message}
              </p>
            )}
            {(() => {
              const action = primaryAction(order)
              const dispatchAction = order.actions?.find((a) => a.step === 'dispatch')
              const cancelDispatchAction = order.actions?.find((a) => a.step === 'cancelDispatch')
              const blocked = action?.step === 'accept' && commissionHold
              const canPropose =
                !isDone(order) && order.stage < DELIVERED && !order.pendingChange && !order.legacy && !order.awaitingReturnChoice
              const hasSecondary = Boolean(dispatchAction || cancelDispatchAction || canPropose || order.canReject)
              return (
                <>
                  {blocked && (
                    <p className="ls-alert" role="alert">
                      Please pay the admin to accept this booking.{' '}
                      <button type="button" className="ls-link" onClick={onGoToEarnings}>
                        Pay now
                      </button>
                    </p>
                  )}
                  {action && (
                    <button
                      type="button"
                      className="ls-primary"
                      disabled={busy === order.code || blocked}
                      onClick={() => advance(order, action)}
                    >
                      {action.label}
                    </button>
                  )}
                  {hasSecondary && (
                    <div className="ls-card__secondary">
                      {dispatchAction && (
                        <button
                          type="button"
                          className="ls-ghost"
                          disabled={busy === order.code}
                          onClick={() => setAsking({ type: 'dispatch', order, action: dispatchAction })}
                        >
                          {dispatchAction.label}
                        </button>
                      )}
                      {cancelDispatchAction && (
                        <button
                          type="button"
                          className="ls-ghost"
                          disabled={busy === order.code}
                          onClick={() => advance(order, cancelDispatchAction)}
                        >
                          {cancelDispatchAction.label}
                        </button>
                      )}
                      {canPropose && (
                        <button type="button" className="ls-ghost" onClick={() => setAsking({ type: 'propose', order })}>
                          Offer another option
                        </button>
                      )}
                      {order.canReject && (
                        <button type="button" className="ls-ghost ls-reject" onClick={() => setAsking({ type: 'reject', order })}>
                          Reject order
                        </button>
                      )}
                    </div>
                  )}
                </>
              )
            })()}
      </section>
    )
  }

  return (
    <>
      {permission === 'default' && (
        <button
          type="button"
          className="ls-soft"
          onClick={async () => setPermission(await window.Notification.requestPermission())}
        >
          Turn on order notifications
        </button>
      )}
      <div className="ls-segment" role="group" aria-label="Orders">
        {[
          [false, 'Active'],
          [true, 'Completed'],
        ].map(([value, label]) => (
          <button key={label} type="button" aria-pressed={done === value} onClick={() => setDone(value)}>
            {label}
            {orders && ` (${orders.filter((o) => isDone(o) === value).length})`}
          </button>
        ))}
      </div>
      {!done && orders && (
        <div className="ls-bulk-bar">
          {!bulkMode ? (
            <>
              {orders.some((o) => isBulkEligible(o, 'pickup')) && (
                <button type="button" className="ls-ghost" onClick={() => startBulkMode('pickup')}>
                  Bulk assign pickups
                </button>
              )}
              {orders.some((o) => isBulkEligible(o, 'delivery')) && (
                <button type="button" className="ls-ghost" onClick={() => startBulkMode('delivery')}>
                  Bulk assign returns
                </button>
              )}
            </>
          ) : (
            <>
              <span className="ls-muted">
                {selected.size} selected · {BULK_LEGS[bulkLeg].noun}
              </span>
              <button type="button" className="ls-primary" disabled={selected.size === 0} onClick={() => setBulkAssigning(true)}>
                Assign to driver
              </button>
              <button type="button" className="ls-ghost" onClick={exitBulkMode}>
                Cancel
              </button>
            </>
          )}
        </div>
      )}
      {!done && orders && (
        <div className="ls-filter-rail" role="group" aria-label="Filter active orders">
          {FILTER_OPTIONS.map(([id, label]) => {
            const count =
              id === 'all'
                ? activeOrders.length
                : id === 'current'
                  ? currentOrders.length
                  : id === 'regular'
                    ? regularOrders.length
                    : upcomingOrders.length
            return (
              <button
                key={id}
                type="button"
                className={`ls-filter-chip ls-filter-chip--${id}`}
                aria-pressed={view === id}
                onClick={() => setView(id)}
              >
                <span>{label}</span>
                <span className="ls-filter-chip__count">{count}</span>
              </button>
            )
          })}
        </div>
      )}
      {error && <p className="ls-alert">{error}</p>}
      {!orders && !error && <span className="ls-spinner" role="status" aria-label="Loading" />}
      {!done && orders && filteredActive.length === 0 && (
        <div className="ls-card ls-empty">
          <span className="ls-empty__icon">
            <ClipboardList size={26} />
          </span>
          <p>{FILTER_EMPTY[view]}</p>
        </div>
      )}
      {done && completedOrders?.length === 0 && (
        <div className="ls-card ls-empty">
          <span className="ls-empty__icon">
            <ClipboardList size={26} />
          </span>
          <p>No completed orders yet.</p>
        </div>
      )}
      {!done && view === 'all' && orders && activeOrders.length > 0 && (
        <>
          {currentOrders.length > 0 && (
            <>
              <div className="ls-group-head">
                <div className="ls-group-head__title">
                  <span className="ls-dot ls-dot--blue" aria-hidden="true" />
                  <span>Current &amp; New</span>
                  <span className="ls-group-head__count">{currentOrders.length}</span>
                </div>
                <span className="ls-group-head__sub">New requests, today’s pickups &amp; in-shop</span>
              </div>
              {currentOrders.map(renderOrderCard)}
            </>
          )}
          {scheduledOrders.length > 0 && (
            <>
              <div className="ls-group-head ls-group-head--scheduled">
                <div className="ls-group-head__title">
                  <span className="ls-dot ls-dot--violet" aria-hidden="true" />
                  <span>Scheduled · Upcoming</span>
                  <span className="ls-group-head__count">{scheduledOrders.length}</span>
                </div>
                <span className="ls-group-head__sub">Future pickups &amp; regular multi-day slots</span>
              </div>
              {scheduledOrders.map(renderOrderCard)}
            </>
          )}
        </>
      )}
      {!done && view !== 'all' && filteredActive?.map(renderOrderCard)}
      {done && completedOrders?.map(renderOrderCard)}
      {asking?.type === 'otp' && <OtpDialog {...asking} send={send} onClose={() => setAsking(null)} />}
      {asking?.type === 'dispatch' && (
        <Dialog
          title={`Deliver #${asking.order.code} yourselves?`}
          message="Use this only if your shop is delivering directly instead of sending a driver. Pending driver requests will not go out."
          submitLabel="Yes, deliver ourselves"
          onSubmit={() => send(asking.order, 'advance', { step: 'dispatch' })}
          onClose={() => setAsking(null)}
        />
      )}
      {asking?.type === 'reject' && <RejectDialog {...asking} send={send} onClose={() => setAsking(null)} />}
      {asking?.type === 'propose' && <ProposeDialog {...asking} send={send} onClose={() => setAsking(null)} />}
      {bulkAssigning && (
        <BulkAssignDialog
          request={request}
          codes={[...selected]}
          leg={bulkLeg}
          onDone={() => {
            setBulkAssigning(false)
            exitBulkMode()
            load()
          }}
          onClose={() => setBulkAssigning(false)}
        />
      )}
    </>
  )
}

/**
 * Either assigns many selected bookings' pickup to one of the shop's own
 * drivers at once, in route order out from the shop, or broadcasts each of
 * them to nearby independent drivers (each booking gets its own broadcast).
 */
function BulkAssignDialog({ request, codes, leg, onDone, onClose }) {
  const [mode, setMode] = useState('personal')
  const [drivers, setDrivers] = useState(null)
  const [linkId, setLinkId] = useState('')
  const [loadError, setLoadError] = useState('')
  const [result, setResult] = useState(null)
  // Set the instant assign() succeeds, before Dialog's own onClose fires, so that
  // auto-close is told apart from the Back button: the result screen takes over instead.
  const assignedRef = useRef(false)

  useEffect(() => {
    request('/drivers')
      .then(({ drivers: all }) => setDrivers((all ?? []).filter((d) => d.invitation === 'accepted')))
      .catch((err) => setLoadError(err.message))
  }, [request])

  const assign = async () => {
    const res =
      mode === 'personal'
        ? await request('/orders/assignment/bulk-personal', { method: 'POST', body: { codes, linkId, leg } })
        : await request('/orders/assignment/bulk-broadcast', { method: 'POST', body: { codes, leg } })
    assignedRef.current = true
    setResult(res)
  }

  if (result) {
    const ok = result.results.filter((r) => r.ok).length
    return (
      <Dialog title="Bulk assign" message="" submitLabel="Done" onSubmit={async () => {}} onClose={onDone}>
        <p className="ls-info">
          {ok} of {result.results.length} {mode === 'personal' ? 'assigned' : 'sent to nearby drivers'}.
        </p>
        {result.results
          .filter((r) => !r.ok)
          .map((r) => (
            <p key={r.code} className="ls-alert">
              #{r.code}: {r.error}
            </p>
          ))}
      </Dialog>
    )
  }

  return (
    <Dialog
      title={`${mode === 'personal' ? 'Assign' : 'Broadcast'} ${codes.length} ${
        codes.length === 1 ? 'booking' : 'bookings'
      } · ${BULK_LEGS[leg].label}`}
      message={
        mode === 'personal'
          ? 'Stops are ordered out from your shop automatically.'
          : 'Each booking is offered to nearby independent drivers on its own; the first to accept gets it.'
      }
      submitLabel={mode === 'personal' ? 'Assign' : 'Broadcast'}
      disabled={mode === 'personal' && !linkId}
      onSubmit={assign}
      onClose={() => {
        if (!assignedRef.current) onClose()
      }}
    >
      <div className="ls-bulk-mode" role="group" aria-label="Bulk assign mode">
        <button type="button" aria-pressed={mode === 'personal'} onClick={() => setMode('personal')}>
          My driver
        </button>
        <button type="button" aria-pressed={mode === 'broadcast'} onClick={() => setMode('broadcast')}>
          Nearby drivers
        </button>
      </div>
      {mode === 'personal' ? (
        <>
          {!drivers && !loadError && <span className="ls-spinner" role="status" aria-label="Loading" />}
          {drivers?.length === 0 && <p className="ls-muted">You have no drivers yet. Invite one in the Drivers tab.</p>}
          {drivers?.map((driver) => (
            <label key={driver.id} className="ls-line">
              <span>
                <input type="radio" name="bulk-driver" checked={linkId === driver.id} onChange={() => setLinkId(driver.id)} />{' '}
                {driver.name}
              </span>
              <span className="ls-muted">{driver.online ? 'online' : 'offline'}</span>
            </label>
          ))}
          {loadError && <p className="ls-alert">{loadError}</p>}
        </>
      ) : (
        <p className="ls-muted">
          Only bookings whose own-driver window has ended will go out now; the rest will show why they could not.
        </p>
      )}
    </Dialog>
  )
}

/** How the clothes come in and go back, and where each leg has got to. */
function Legs({ order }) {
  const leg = (title, l) => (
    <div className="ls-leg">
      <strong>{title}</strong>
      <span>{METHOD_LABELS[l.method]}</span>
      <span className="ls-muted">
        {LEG_STATUS[l.status] ?? l.status}
        {l.slotLabel ? ` · ${dayLabel(l.day)} ${l.slotLabel}` : ''}
      </span>
      {!l.self && l.address && <span className="ls-muted">{l.address}</span>}
      {l.countedPieces ? <span className="ls-muted">{l.countedPieces} pieces counted</span> : null}
    </div>
  )
  return (
    <div className="ls-legs">
      {leg('Clothes in', order.pickupLeg)}
      {leg('Clothes back', order.returnLeg)}
    </div>
  )
}

/** A change the customer asked for, or one this shop proposed. Never applied without the other side. */
function PendingChange({ order, change, send }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const answer = async (what) => {
    setBusy(true)
    setError('')
    try {
      await send(order, `changes/${change.id}/${what}`, {})
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }
  const theirs = change.requestedBy === 'customer'
  const leg = change.leg === 'pickup' ? 'Clothes in' : 'Clothes back'
  return (
    <div className="ls-change" role="status">
      <strong>{theirs ? 'The customer asks to change this booking' : 'Waiting for the customer to answer your proposal'}</strong>
      <span>
        {leg}: {change.fromLabel} → {change.toLabel}
        {change.amount ? ` · ${change.amount > 0 ? 'customer pays' : 'customer gets back'} ₹${Math.abs(change.amount)}` : ''}
      </span>
      {change.reason && <span className="ls-muted">“{change.reason}”</span>}
      {error && <p className="ls-alert">{error}</p>}
      <div className="ls-row">
        {theirs ? (
          <>
            <button type="button" className="ls-ghost" disabled={busy} onClick={() => answer('reject')}>
              Reject
            </button>
            <button type="button" className="ls-primary" disabled={busy} onClick={() => answer('approve')}>
              Approve
            </button>
          </>
        ) : (
          <button type="button" className="ls-ghost" disabled={busy} onClick={() => answer('withdraw')}>
            Withdraw proposal
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * The shop offers the customer another way, e.g. when it can no longer deliver.
 * The customer must approve it; nothing changes until then.
 */
function ProposeDialog({ order, send, onClose }) {
  const pickupOpen = order.stage < PICKED_UP
  const [leg, setLeg] = useState(pickupOpen ? 'pickup' : 'return')
  const current = leg === 'pickup' ? order.pickupMethod : order.returnMethod
  const choices = leg === 'pickup' ? ['SELF_DROP_OFF', 'SELLER_PICKUP'] : ['SELF_COLLECTION', 'SELLER_DELIVERY']
  const [method, setMethod] = useState(choices.find((m) => m !== current))
  const [reason, setReason] = useState('')
  const legs = pickupOpen ? { pickup: 'Clothes in', return: 'Clothes back' } : { return: 'Clothes back' }
  return (
    <Dialog
      title={`Offer another option · #${order.code}`}
      message="The customer is asked to approve this. Nothing changes until they do."
      submitLabel="Send to customer"
      disabled={reason.trim().length < 3 || !method || method === current}
      onSubmit={() => send(order, 'changes', { leg, method, reason: reason.trim() })}
      onClose={onClose}
    >
      <div className="ls-field">
        Which part
        <Select
          label="Which part"
          options={legs}
          value={leg}
          onChange={(next) => {
            setLeg(next)
            const list = next === 'pickup' ? ['SELF_DROP_OFF', 'SELLER_PICKUP'] : ['SELF_COLLECTION', 'SELLER_DELIVERY']
            const now = next === 'pickup' ? order.pickupMethod : order.returnMethod
            setMethod(list.find((m) => m !== now))
          }}
        />
      </div>
      <p className="ls-muted">
        From {METHOD_LABELS[current]} to <strong>{METHOD_LABELS[method]}</strong>
        {SELF.includes(method) ? ' (the customer comes to the shop)' : ' (to the customer’s address)'}
      </p>
      <input maxLength={200} placeholder="Why? The customer sees this" aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
    </Dialog>
  )
}

const OTP_MESSAGES = {
  dropoff: 'Recheck the clothes below with the customer, then ask for the Receive OTP shown in their app.',
  handback: 'Ask the customer for the Drop-off OTP shown in their app before handing over the clothes.',
}

/** A hand-over: the customer's code where one is needed, and the pieces counted where asked. */
function OtpDialog({ order, action, send, onClose }) {
  const [otp, setOtp] = useState('')
  const piecesRequired = action.step === 'dropoff'
  const [pieces, setPieces] = useState(piecesRequired ? String(order.pieces ?? '') : '')
  const cash = ['deliver', 'handback'].includes(action.step) && order.cashToCollect > 0
  const piecesOk = piecesRequired ? Number(pieces) >= 1 : pieces === '' || Number(pieces) >= 1

  return (
    <Dialog
      title={`${action.label} · #${order.code}`}
      message={action.needsOtp ? (OTP_MESSAGES[action.step] ?? 'Ask the customer for the 4-digit OTP shown in their app.') : 'Count the pieces you received.'}
      submitLabel="Confirm"
      disabled={(action.needsOtp && otp.length < 4) || !piecesOk}
      onSubmit={() =>
        send(order, 'advance', {
          step: action.step,
          ...(action.needsOtp && { otp }),
          ...(pieces !== '' && { pieces: Number(pieces) }),
        })
      }
      onClose={onClose}
    >
      {cash && <p className="ls-note">Collect ₹{order.cashToCollect} in cash first.</p>}
      {piecesRequired && order.items?.length > 0 && (
        <ul className="ls-lines">
          {order.items.map((item) => (
            <li key={item.name} className="ls-line">
              <span>{item.name}</span>
              <span className="ls-muted">× {item.qty}</span>
            </li>
          ))}
        </ul>
      )}
      {action.needsPieces && !piecesRequired && (
        <input
          inputMode="numeric"
          type="number"
          min={1}
          max={500}
          placeholder={`Pieces received (booked: ${order.pieces})`}
          aria-label="Pieces received"
          value={pieces}
          onChange={(e) => setPieces(e.target.value.replace(/\D/g, ''))}
        />
      )}
      {action.needsOtp && (
        <input
          className="ls-otp"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          maxLength={4}
          placeholder="0000"
          aria-label="OTP"
          value={otp}
          onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
        />
      )}
    </Dialog>
  )
}

function RejectDialog({ order, send, onClose }) {
  const [reason, setReason] = useState('')

  return (
    <Dialog
      danger
      title={`Reject #${order.code}?`}
      message="The order is cancelled and the customer sees your reason."
      submitLabel="Reject order"
      disabled={reason.trim().length < 3}
      onSubmit={() => send(order, 'reject', { reason: reason.trim() })}
      onClose={onClose}
    >
      <div className="ls-reasons">
        {REJECT_REASONS.map((text) => (
          <button key={text} type="button" className="ls-soft" aria-pressed={reason === text} onClick={() => setReason(text)}>
            {text}
          </button>
        ))}
      </div>
      <input maxLength={200} placeholder="Or type a reason" aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
    </Dialog>
  )
}
