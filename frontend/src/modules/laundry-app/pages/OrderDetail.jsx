import { useEffect, useRef, useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useStore } from '../context/store.jsx'
import { useBookAgain } from '../hooks/useBookAgain.js'
import { useResource } from '../hooks/useResource.js'
import { PAYMENT_METHODS, STAGES } from '../data/data.js'
import { formatRupees, initials, longDate, momentOf, orderStatus } from '../utils/utils.js'
import Bill from '../components/Bill.jsx'
import Celebration from '../components/Celebration.jsx'
import FlowHeader from '../components/FlowHeader.jsx'
import Icon from '../components/Icon.jsx'
import LoadState from '../components/LoadState.jsx'
import Sheet from '../components/Sheet.jsx'
import Tracking from '../components/Tracking.jsx'
import ShopPlace from '../components/ShopPlace.jsx'
import ChangeLegSheet from '../components/ChangeLegSheet.jsx'
import ReturnChoiceSheet from '../components/ReturnChoiceSheet.jsx'
import AddOnItemsSheet from '../components/AddOnItemsSheet.jsx'
import { useToast } from '../components/Toast.jsx'

const OTP_TEXT = {
  pickup: ['Pickup OTP', 'Share it when the driver collects your clothes'],
  dropoff: ['Receive OTP', 'Share it at the shop counter so the shop can confirm it received your clothes'],
  collection: ['Drop-off OTP', 'Share it at the shop counter when the shop hands your clothes back'],
  delivery: ['Delivery OTP', 'Share only after you receive your clothes'],
}

const METHOD_TEXT = {
  SELF_DROP_OFF: 'You drop off at the shop',
  SELLER_PICKUP: 'Picked up from your address',
  SELF_COLLECTION: 'You collect from the shop',
  SELLER_DELIVERY: 'Delivered to your address',
}

/** What the customer should expect now, for a booking where they chose how the clothes travel. */
function nextStepFor(order) {
  const when = (leg) => (leg.day ? ` on ${longDate(leg.day)}${leg.slotLabel ? `, ${leg.slotLabel}` : ''}` : '')
  const back = order.returnLeg
  const returnText =
    back.method === 'SELF_COLLECTION' ? ` Collect from the shop${when(back)}.` : ` Expected delivery${when(back)}.`
  switch (order.statusKey) {
    case 'AWAITING_DROP_OFF':
      return order.pickupLeg.missedAt
        ? 'Your drop-off time has passed. Bring your clothes in soon, or change to a pickup.'
        : `Bring your clothes to the shop${when(order.pickupLeg)} and share your Receive OTP.`
    case 'PICKUP_DRIVER_PENDING':
    case 'BOOKING_CONFIRMED':
      return `The shop is arranging a driver. Keep your clothes ready${when(order.pickupLeg)}.`
    case 'PICKUP_DRIVER_ASSIGNED':
      return 'Your pickup driver is assigned. Share the pickup OTP only when you hand over your clothes.'
    case 'PICKUP_IN_PROGRESS':
      return `Your clothes are on the way to the shop.${returnText}`
    case 'RECEIVED_AT_STORE':
    case 'PROCESSING':
    case 'QUALITY_CHECK':
      return `The shop has your clothes.${returnText}`
    case 'RETURN_CHOICE_PENDING':
      return 'Your clothes are ready! Choose whether you want a driver to deliver them or to collect from the shop.'
    case 'READY_FOR_COLLECTION':
      return 'Your clothes are ready. Visit the shop and share your Drop-off OTP.'
    case 'READY_FOR_DELIVERY':
    case 'RETURN_DRIVER_PENDING':
    case 'RETURN_DRIVER_ASSIGNED':
      return 'Your clothes are ready. The shop is sending them with a driver.'
    case 'OUT_FOR_DELIVERY':
      return 'Your clothes are on the way. Keep the delivery OTP handy.'
    default:
      return null
  }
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
  const [changing, setChanging] = useState(null) // 'pickup' | 'return'
  const [choosingReturn, setChoosingReturn] = useState(false)
  const [addingOn, setAddingOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const chose = !order.legacy && Boolean(order.pickupLeg)
  const step = chose ? nextStepFor(order) : nextStep(order)
  const driverLeg =
    (order.stage < 2 && order.pickupMethod === 'SELLER_PICKUP') ||
    (order.stage >= 4 && !order.awaitingReturnChoice && order.returnMethod === 'SELLER_DELIVERY')
  const pending = order.pendingChange

  useEffect(() => {
    const sync = () => reload()
    window.addEventListener('laundry:orders-updated', sync)
    return () => window.removeEventListener('laundry:orders-updated', sync)
  }, [reload])

  const isActive = order.status === 'active'
  const isCancelled = order.status === 'cancelled'
  const wasActiveRef = useRef(isActive)
  const completedRedirectedRef = useRef(false)

  useEffect(() => {
    if (isActive) wasActiveRef.current = true
  }, [isActive])

  useEffect(() => {
    // Only auto-redirect if the customer was tracking a live order that just finished.
    if (wasActiveRef.current && !completedRedirectedRef.current && order.statusKey === 'COMPLETED') {
      completedRedirectedRef.current = true
      showToast(`Order #${order.code} completed`)
      const timer = setTimeout(() => navigate('/home', { replace: true }), 1200)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [order.statusKey, order.code, navigate, showToast])

  /** Sends a change, then shows the order as the server has it now. */
  const change = async (path, body, message) => {
    setBusy(true)
    let ok = false
    try {
      await request(`/orders/${order.code}/${path}`, { method: 'POST', body })
      showToast(message)
      setSheetOpen(false)
      ok = true
    } catch (err) {
      showToast(err.message)
    }
    await reload()
    setBusy(false)
    return ok
  }

  const confirmReceipt = async () => {
    const ok = await change('confirm-receipt', {}, 'Thanks for confirming')
    if (ok) navigate('/home', { replace: true })
  }

  return (
    <main className="screen">
      <FlowHeader
        title={`Order #${order.code}`}
        subtitle={`${formatRupees(order.bill.total)} · ${PAYMENT_METHODS[order.payment].short}${order.paid && order.payment === 'cod' ? ' (Paid)' : ''}`}
        fallback="/orders"
        onBack={onBack}
      />

      <div className="screen__scroll">
        {isActive && step && (
          <p className="next-step">
            <strong>What happens next</strong>
            {step}
          </p>
        )}
        {!isActive && !isCancelled && (
          <p className="next-step next-step--done">
            <strong>{orderStatus(order).label}</strong>
            {order.returnMethod === 'SELF_COLLECTION'
              ? `Collected from ${order.shop?.name || 'the shop'}.`
              : 'Delivered to your address.'}
          </p>
        )}

        {isActive && order.awaitingReturnChoice && (
          <section className="card change-card" role="status">
            <h2>Choose how to get your clothes</h2>
            <p>Your laundry is ready. Do you want a driver to drop it off, or will you collect it from the shop?</p>
            <button type="button" className="primary-button" onClick={() => setChoosingReturn(true)}>
              Choose delivery or collection
            </button>
          </section>
        )}

        {isActive && pending && (
          <section className="card change-card" role="status">
            {pending.requestedBy === 'seller' ? (
              <>
                <h2>The shop asks to change your booking</h2>
                <p>
                  {pending.leg === 'pickup' ? 'Clothes in' : 'Clothes back'}: {pending.fromLabel} → {pending.toLabel}
                  {pending.amount ? ` · ${pending.amount > 0 ? 'costs' : 'you get back'} ${formatRupees(Math.abs(pending.amount))}` : ''}
                </p>
                {pending.reason && <p className="muted">“{pending.reason}”</p>}
                <div className="order-actions">
                  <button type="button" className="outline-button" disabled={busy} onClick={() => change(`changes/${pending.id}/reject`, {}, 'You kept your booking as it was')}>
                    Keep mine
                  </button>
                  <button type="button" className="soft-button" disabled={busy} onClick={() => change(`changes/${pending.id}/approve`, {}, 'Booking updated')}>
                    Approve
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2>Waiting for the shop</h2>
                <p>
                  You asked: {pending.leg === 'pickup' ? 'clothes in' : 'clothes back'} by {pending.toLabel}.
                </p>
                <button type="button" className="text-button" disabled={busy} onClick={() => change(`changes/${pending.id}/withdraw`, {}, 'Request withdrawn')}>
                  Withdraw request
                </button>
              </>
            )}
          </section>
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

        {isActive && order.canAddOnItems && (
          <section className="card change-card" role="status">
            <h2>Driver arrived · Add more clothes?</h2>
            <p>
              Want to give more laundry items now? Add them here and the extra amount will be settled on delivery.
            </p>
            <button type="button" className="soft-button" onClick={() => setAddingOn(true)}>
              + Add more laundry items
            </button>
          </section>
        )}

        {chose && (
          <section className="card legs">
            {[
              ['Clothes in', order.pickupLeg, 'pickup', order.canChangePickup],
              ['Clothes back', order.returnLeg, 'return', order.canChangeReturn],
            ].map(([title, leg, key, canChange]) => (
              <div key={key} className="legs__row">
                <div>
                  <small>{title}</small>
                  <strong>{METHOD_TEXT[leg.method]}</strong>
                  <p className="muted">
                    {leg.day ? `${longDate(leg.day)}${leg.slotLabel ? `, ${leg.slotLabel}` : ''}` : ''}
                    {leg.self ? '' : leg.address ? ` · ${leg.address}` : ''}
                    {leg.fee > 0 ? ` · ${formatRupees(leg.fee)}` : ''}
                  </p>
                </div>
                {isActive && canChange && !pending && (
                  <button type="button" className="text-button" onClick={() => setChanging(key)}>
                    Change
                  </button>
                )}
              </div>
            ))}
          </section>
        )}

        {isActive && chose && (order.pickupLeg.self || order.returnLeg.self) && order.shop && (
          <>
            {order.shopNow?.moved && <p className="note note--warn">The shop has moved since you booked. Go to the new address below.</p>}
            {order.shopNow && !order.shopNow.open && <p className="note note--warn">The shop is closed right now. Check before you go.</p>}
            <ShopPlace
              name={order.shop.name}
              address={order.shopNow?.address ?? order.pickupLeg.shopAddress ?? order.returnLeg.shopAddress}
              location={order.shopNow?.location ?? order.pickupLeg.shopLocation ?? order.returnLeg.shopLocation}
              hours={order.shopNow?.hours}
              showMap={false}
            />
          </>
        )}

        {isActive && order.cashDue > 0 && (
          <p className="note">
            Pay {formatRupees(order.cashDue)} at{' '}
            {order.awaitingReturnChoice
              ? 'delivery or shop collection.'
              : order.returnMethod === 'SELF_COLLECTION'
                ? 'the shop when you collect.'
                : 'delivery.'}
          </p>
        )}

        {order.canConfirmReceipt && (
          <button type="button" className="primary-button" disabled={busy} onClick={confirmReceipt}>
            I have my clothes
          </button>
        )}

        {isActive && (!chose || driverLeg) && (
          <section className="card partner">
            <span className="avatar">{order.driverName ? initials(order.driverName) : '…'}</span>
            <div>
              <h2>{order.driverName || 'Assigning a partner'}</h2>
              <p>Your delivery partner</p>
            </div>
          </section>
        )}

        {!isCancelled && chose && (
          <ol className="card timeline">
            {order.timeline.map((s, i) => {
              const done = s.done
              // The step the order is at now is the last one reached; later steps
              // stay grey until the shop or driver actually does them.
              const current = done && !order.timeline[i + 1]?.done
              return (
                <li
                  key={s.key}
                  className={current ? 'is-done is-latest' : done ? 'is-done' : undefined}
                  aria-current={current ? 'step' : undefined}
                >
                  <span className="timeline__dot">{done && <Icon name="check" size={14} strokeWidth={3.2} />}</span>
                  <span>{s.label}</span>
                  <time>{s.at ? momentOf(s.at) : ''}</time>
                </li>
              )
            })}
          </ol>
        )}

        {!isCancelled && !chose && (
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
        {(!chose || order.pickupMethod === 'SELLER_PICKUP') && (
          <p className="muted invoice__note">
            Pickup from {order.address}, {order.area}
          </p>
        )}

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
        open={Boolean(addingOn && order.canAddOnItems)}
        title="Add extra laundry items"
        onClose={() => setAddingOn(false)}
      >
        {addingOn && order.canAddOnItems && (
          <AddOnItemsSheet
            orderCode={order.code}
            paymentMethod={order.payment}
            onDone={async () => {
              setAddingOn(false)
              await reload()
            }}
          />
        )}
      </Sheet>

      <Sheet
        open={Boolean(choosingReturn && order.awaitingReturnChoice)}
        title="Clothes are ready!"
        onClose={() => setChoosingReturn(false)}
      >
        {choosingReturn && order.awaitingReturnChoice && (
          <ReturnChoiceSheet
            orderCode={order.code}
            onDone={async () => {
              setChoosingReturn(false)
              await reload()
            }}
          />
        )}
      </Sheet>

      <Sheet
        open={changing !== null}
        title={changing === 'pickup' ? 'Change how your clothes reach the shop' : 'Change how you get your clothes back'}
        onClose={() => setChanging(null)}
      >
        {changing && (
          <ChangeLegSheet
            order={order}
            leg={changing}
            onDone={async (message) => {
              setChanging(null)
              showToast(message)
              await reload()
            }}
          />
        )}
      </Sheet>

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
