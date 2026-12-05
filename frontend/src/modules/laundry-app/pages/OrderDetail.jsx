import { useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useStore } from '../context/store.jsx'
import { useBookAgain } from '../hooks/useBookAgain.js'
import { useResource } from '../hooks/useResource.js'
import { PAYMENT_METHODS, STAGES } from '../data/data.js'
import { formatRupees, initials, longDate, momentOf } from '../utils/utils.js'
import Bill from '../components/Bill.jsx'
import Celebration from '../components/Celebration.jsx'
import FlowHeader from '../components/FlowHeader.jsx'
import Icon from '../components/Icon.jsx'
import LoadState from '../components/LoadState.jsx'
import Sheet from '../components/Sheet.jsx'
import Tracking from '../components/Tracking.jsx'
import { useToast } from '../components/Toast.jsx'

const OTP_TEXT = {
  pickup: ['Pickup OTP', 'Share it when the driver collects your clothes'],
  delivery: ['Delivery OTP', 'Share only after you receive your clothes'],
}

/** What the customer should expect now, by stage. */
function nextStep(order) {
  const pickup = order.pickupDay ? ` on ${longDate(order.pickupDay)}` : ''
  const slot = order.slotLabel ? `, ${order.slotLabel}` : ''
  const delivery = order.deliveryDay ? ` Expected delivery: ${longDate(order.deliveryDay)}.` : ''
  return [
    `We are assigning a partner. Keep your clothes ready for pickup${pickup}${slot}.`,
    `Pickup is booked${pickup}${slot}. Share the pickup OTP only when you hand over your clothes.`,
    `Your clothes have been picked up.${delivery}`,
    `Your clothes are being cleaned.${delivery}`,
    `Your clothes are ready to be sent out.${delivery}`,
    'Your clothes are on the way. Keep the delivery OTP handy.',
  ][order.stage]
}

export default function OrderDetail({ orderId }) {
  const { query, navigate } = useRouter()
  const { data, error, reload } = useResource(`/orders/${orderId}`, { interval: 10_000 })
  // Right after ordering, "back" should leave the booking flow.
  const goToOrders = query.get('new')
    ? () => navigate('/orders', { replace: true, transition: 'back' })
    : undefined

  if (!data) {
    return (
      <main className="screen">
        <FlowHeader title={`Order #${orderId}`} fallback="/orders" onBack={goToOrders} />
        <LoadState error={error} onRetry={reload} />
      </main>
    )
  }
  return (
    <>
      <Order order={data.order} reload={reload} onBack={goToOrders} />
      {query.get('new') === '1' && data.order.status === 'active' && (
        <Celebration
          type="booked"
          order={data.order}
          onHome={() => navigate('/home', { replace: true })}
          // Still marked new, so "back" keeps leaving the booking flow.
          onView={() => navigate(`/orders/${orderId}?new=seen`, { replace: true })}
        />
      )}
    </>
  )
}

function Order({ order, reload, onBack }) {
  const { navigate } = useRouter()
  const { request } = useStore()
  const bookAgain = useBookAgain()
  const showToast = useToast()
  const [sheetOpen, setSheetOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const isActive = order.status === 'active'
  const isCancelled = order.status === 'cancelled'

  /** Sends a change, then shows the order as the server has it now. */
  const change = async (path, body, message) => {
    setBusy(true)
    try {
      await request(`/orders/${order.code}/${path}`, { method: 'POST', body })
      showToast(message)
      setSheetOpen(false)
    } catch (err) {
      showToast(err.message)
    }
    await reload()
    setBusy(false)
  }

  return (
    <main className="screen">
      <FlowHeader
        title={`Order #${order.code}`}
        subtitle={`${formatRupees(order.bill.total)} · ${PAYMENT_METHODS[order.payment].short}`}
        fallback="/orders"
        onBack={onBack}
      />

      <div className="screen__scroll">
        {isActive && nextStep(order) && (
          <p className="next-step">
            <strong>What happens next</strong>
            {nextStep(order)}
          </p>
        )}

        {order.otp && (
          <section className="otp-card">
            <div>
              <h2>{OTP_TEXT[order.otp.type][0]}</h2>
              <p>{OTP_TEXT[order.otp.type][1]}</p>
            </div>
            <strong>{order.otp.code}</strong>
          </section>
        )}

        {isCancelled && (
          <p className="banner banner--red">
            This order was cancelled.
            {order.cancelReason && ` The shop could not take it: ${order.cancelReason}.`}
            {order.refunded > 0 && ` ${formatRupees(order.refunded)} was added to your wallet.`}
          </p>
        )}
        {!isCancelled && order.refunded > 0 && (
          <p className="banner banner--green">
            {formatRupees(order.refunded)} was refunded to your wallet.
          </p>
        )}

        {isActive && order.outsideZone && (
          <p className="note note--warn">
            This address is outside our service areas. Our team will confirm your driver.
          </p>
        )}

        {isActive && <Tracking code={order.code} />}

        {isActive && (
          <section className="card partner">
            <span className="avatar">{order.driverName ? initials(order.driverName) : '…'}</span>
            <div>
              <h2>{order.driverName || 'Assigning a partner'}</h2>
              <p>Your delivery partner</p>
            </div>
          </section>
        )}

        {!isCancelled && (
          <ol className="card timeline">
            {STAGES.map((stage, i) => {
              const done = i < order.stage || order.status === 'delivered'
              const current = !done && i === order.stage
              // The shop's steps sit under the stage they happen in: 2 picked up, 4 ready.
              const shopStep =
                i === 2 && order.shopReceivedAt
                  ? `Received by shop · ${momentOf(order.shopReceivedAt)}`
                  : i === 4 && order.shopHandedAt && order.stage >= 4
                    ? `Handed to delivery driver · ${momentOf(order.shopHandedAt)}`
                    : null
              return (
                <li
                  key={stage}
                  className={done ? 'is-done' : current ? 'is-current' : undefined}
                  aria-current={current ? 'step' : undefined}
                >
                  <span className="timeline__dot">
                    {done && <Icon name="check" size={14} strokeWidth={3.2} />}
                  </span>
                  <span>
                    {stage}
                    {shopStep && (done || current) && <small className="timeline__note">{shopStep}</small>}
                  </span>
                  <time>{(done || current) && order.times[i] ? momentOf(order.times[i]) : ''}</time>
                </li>
              )
            })}
          </ol>
        )}

        <h2 className="section-title">Bill details</h2>
        {!order.items.length && (
          <p className="muted">
            {order.service}, {order.pieces} pieces
          </p>
        )}
        <Bill items={order.items} bill={order.bill} />
        <p className="muted invoice__note">
          Pickup from {order.address}, {order.area}
        </p>

        {order.hasInvoice && (
          <button
            type="button"
            className="outline-button invoice-link"
            onClick={() => navigate(`/orders/${order.code}/invoice`)}
          >
            View tax invoice
          </button>
        )}

        <div className="order-actions">
          <button type="button" className="soft-button" onClick={() => bookAgain(order)}>
            Book again
          </button>
          {(order.canCancel || order.canRequestRefund || order.refundRequested) && (
            <button
              type="button"
              className="outline-button"
              disabled={order.refundRequested}
              onClick={() => setSheetOpen(true)}
            >
              {order.refundRequested
                ? 'Refund requested'
                : order.canCancel
                  ? 'Cancel order'
                  : 'Ask for refund'}
            </button>
          )}
        </div>
        <button type="button" className="text-button order-help" onClick={() => navigate('/support')}>
          Need help with this order?
        </button>
      </div>

      <Sheet
        open={sheetOpen}
        title={order.canCancel ? 'Cancel order' : 'Request a refund'}
        onClose={() => setSheetOpen(false)}
      >
        {order.canCancel ? (
          <div className="form">
            <p className="form__hint">
              Cancel order #{order.code}?
              {(order.paid || order.bill.walletDeduction > 0) &&
                ` ${formatRupees(order.paid ? order.bill.total : order.bill.walletDeduction)} will go to your wallet.`}
            </p>
            <button
              type="button"
              className="primary-button primary-button--danger"
              disabled={busy}
              onClick={() => change('cancel', {}, 'Order cancelled')}
            >
              Cancel order
            </button>
          </div>
        ) : (
          <RefundForm
            busy={busy}
            onSubmit={(reason) => change('refund-request', { reason }, 'Refund request sent')}
          />
        )}
      </Sheet>
    </main>
  )
}

function RefundForm({ busy, onSubmit }) {
  const [reason, setReason] = useState('')

  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault()
        if (reason.trim()) onSubmit(reason.trim())
      }}
    >
      <p className="form__hint">
        This order can no longer be cancelled. Tell us what went wrong and we will review it.
      </p>
      <label>
        Reason
        <textarea rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <button type="submit" className="primary-button" disabled={busy || !reason.trim()}>
        Send request
      </button>
    </form>
  )
}
