import { useState } from 'react'
import { ClipboardList } from 'lucide-react'
import Dialog from './Dialog.jsx'
import Assignment from './Assignment.jsx'

const PICKED_UP = 2
const DELIVERED = 6
const REJECT_REASONS = ['Shop is too busy', 'We do not clean these items', 'Shop is closed that day']

const isDone = (order) => order.status === 'Cancelled' || order.stage === DELIVERED

const dayLabel = (day) =>
  day ? new Date(`${day}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '–'

const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())

/** The day the next hand-over is due: pickup first, then delivery. */
const dueDay = (order) => (order.stage < PICKED_UP ? order.pickupDay : order.deliveryDay) ?? '9999-99-99'

function dueBadge(order) {
  if (isDone(order)) return null
  const day = dueDay(order)
  const today = todayKey()
  const what = order.stage < PICKED_UP ? 'Pickup' : 'Delivery'
  if (day < today) return { tone: 'red', label: `${what} late` }
  if (day === today) return { tone: 'amber', label: `${what} today` }
  return null
}

export default function Orders({ request, orders, error, load }) {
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
    if (action.needsOtp) return setAsking({ type: 'otp', order, action })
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
          <ClipboardList size={32} />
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
                  {order.status}
                </span>
              </div>
            </div>
            {order.status !== 'Cancelled' && (
              <div className="ls-progress" aria-hidden="true">
                {Array.from({ length: DELIVERED + 1 }, (_, i) => (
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
            <div className="ls-line ls-divided">
              <span className="ls-muted">
                Pickup {dayLabel(order.pickupDay)} · Delivery {dayLabel(order.deliveryDay)}
              </span>
              <strong>₹{order.subtotal}</strong>
            </div>
            {!isDone(order) && (
              <p className="ls-muted">
                {order.cashToCollect > 0 ? `Cash on delivery: ₹${order.cashToCollect}` : 'Already paid'}
              </p>
            )}
            {order.address && (
              <p className="ls-muted">
                {order.address} · <a className="ls-link" href={`tel:${order.phone}`}>Call {order.phone}</a>
              </p>
            )}
            {order.assignment && !isDone(order) && order.stage < PICKED_UP && (
              <Assignment request={request} order={order} onChange={load} />
            )}
            {failed?.code === order.code && (
              <p className="ls-alert" role="alert">
                {failed.message}
              </p>
            )}
            {order.actions.map((action) => (
              <button
                key={action.step}
                type="button"
                className="ls-primary"
                disabled={busy === order.code}
                onClick={() => advance(order, action)}
              >
                {action.label}
              </button>
            ))}
            {order.canReject && (
              <button type="button" className="ls-ghost ls-reject" onClick={() => setAsking({ type: 'reject', order })}>
                Reject order
              </button>
            )}
          </section>
        )
      })}
      {asking?.type === 'otp' && <OtpDialog {...asking} send={send} onClose={() => setAsking(null)} />}
      {asking?.type === 'reject' && <RejectDialog {...asking} send={send} onClose={() => setAsking(null)} />}
    </>
  )
}

function OtpDialog({ order, action, send, onClose }) {
  const [otp, setOtp] = useState('')
  const cash = action.step === 'deliver' && order.cashToCollect > 0

  return (
    <Dialog
      title={`${action.label} · #${order.code}`}
      message="Ask the customer for the 4-digit OTP shown in their app."
      submitLabel="Confirm"
      disabled={otp.length < 4}
      onSubmit={() => send(order, 'advance', { step: action.step, otp })}
      onClose={onClose}
    >
      {cash && <p className="ls-note">Collect ₹{order.cashToCollect} in cash first.</p>}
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
