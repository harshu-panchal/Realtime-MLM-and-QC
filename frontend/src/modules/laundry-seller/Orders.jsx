import { useState } from 'react'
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

function dueBadge(order) {
  if (isDone(order) || order.stage >= DELIVERED) return null
  const day = dueDay(order)
  const today = todayKey()
  const first = order.pickupMethod === 'SELF_DROP_OFF' ? 'Drop-off' : 'Pickup'
  const back = order.returnMethod === 'SELF_COLLECTION' ? 'Collection' : 'Delivery'
  const what = order.stage < PICKED_UP ? first : back
  if (day < today) return { tone: 'red', label: `${what} late` }
  if (day === today) return { tone: 'amber', label: `${what} today` }
  return null
}

export default function Orders({ request, orders, error, load, commissionHold, onGoToEarnings }) {
  const [done, setDone] = useState(false)
  const [permission, setPermission] = useState(() => window.Notification?.permission)
  // The step or rejection waiting on the owner, as { type, order, action }.
  const [asking, setAsking] = useState(null)
  const [busy, setBusy] = useState('')
  const [failed, setFailed] = useState(null)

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

  // Active orders show the most urgent first.
  const shown = orders?.filter((order) => isDone(order) === done)
  if (shown && !done) shown.sort((a, b) => dueDay(a).localeCompare(dueDay(b)))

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
      {error && <p className="ls-alert">{error}</p>}
      {!orders && !error && <span className="ls-spinner" role="status" aria-label="Loading" />}
      {shown?.length === 0 && (
        <div className="ls-card ls-empty">
          <span className="ls-empty__icon">
            <ClipboardList size={26} />
          </span>
          <p>{done ? 'No completed orders yet.' : 'No active orders right now.'}</p>
        </div>
      )}
      {shown?.map((order) => {
        const due = dueBadge(order)
        return (
          <section key={order.code} className="ls-card">
            <div className="ls-line">
              <div>
                <h2>#{order.code}</h2>
                <span className="ls-muted">{order.customerName}</span>
              </div>
              <div className="ls-badges">
                {due && <span className={`ls-badge ls-badge--${due.tone}`}>{due.label}</span>}
                <span className={`ls-badge ls-badge--${order.status === 'Cancelled' ? 'red' : order.stage === DELIVERED ? 'green' : 'blue'}`}>
                  {order.statusLabel ?? order.status}
                </span>
              </div>
            </div>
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
                    <p className={order.accepted ? 'ls-muted' : 'ls-note'}>
                      {order.accepted
                        ? selfPickup
                          ? 'Booking accepted · Waiting for customer drop-off'
                          : 'Booking accepted · Assign pickup driver'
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
                </>
              )
            })()}
            {!isDone(order) && order.stage < DELIVERED && !order.pendingChange && !order.legacy && !order.awaitingReturnChoice && (
              <button type="button" className="ls-ghost" onClick={() => setAsking({ type: 'propose', order })}>
                Offer another option
              </button>
            )}
            {order.canReject && (
              <button type="button" className="ls-ghost ls-reject" onClick={() => setAsking({ type: 'reject', order })}>
                Reject order
              </button>
            )}
          </section>
        )
      })}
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
    </>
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
  dropoff: 'Count the clothes with the customer, then ask for the Receive OTP shown in their app.',
  handback: 'Ask the customer for the Drop-off OTP shown in their app before handing over the clothes.',
}

/** A hand-over: the customer's code where one is needed, and the pieces counted where asked. */
function OtpDialog({ order, action, send, onClose }) {
  const [otp, setOtp] = useState('')
  const [pieces, setPieces] = useState('')
  const cash = ['deliver', 'handback'].includes(action.step) && order.cashToCollect > 0
  const piecesRequired = action.step === 'dropoff'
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
      {action.needsPieces && (
        <input
          inputMode="numeric"
          type="number"
          min={1}
          max={500}
          placeholder={piecesRequired ? 'Pieces received' : `Pieces received (booked: ${order.pieces})`}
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
