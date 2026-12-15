import { useCallback, useEffect, useState } from 'react'
import { Redirect, useRouter } from '../routes/router.jsx'
import { useArea, useStore } from '../context/store.jsx'
import { useResource } from '../hooks/useResource.js'
import { payWithRazorpay } from '../api/razorpay.js'
import { PAYMENT_METHODS } from '../data/data.js'
import { formatRupees, getSchedule, longDate, priceCart, turnaroundDays } from '../utils/utils.js'
import Bill from '../components/Bill.jsx'
import AreaNote from '../components/AreaNote.jsx'
import FlowHeader from '../components/FlowHeader.jsx'
import Icon from '../components/Icon.jsx'
import LoadState from '../components/LoadState.jsx'
import OfferCard from '../components/OfferCard.jsx'
import Sheet from '../components/Sheet.jsx'
import { useToast } from '../components/Toast.jsx'

export default function Review() {
  const { navigate } = useRouter()
  const { booking, catalog, customer, request, actions } = useStore()
  const showToast = useToast()
  const wallet = useResource('/wallet')

  // The server works out the bill, so offers, fees, GST and wallet split are always current.
  const [quote, setQuote] = useState({ data: null, error: null })
  const [offersState, setOffersState] = useState({ applicable: [], nonApplicable: [], loaded: false })
  const [offersSheet, setOffersSheet] = useState(false)
  const [couponInput, setCouponInput] = useState(booking.couponCode || '')
  const [couponError, setCouponError] = useState('')
  const [validatingCoupon, setValidatingCoupon] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [placed, setPlaced] = useState(false)
  const [error, setError] = useState('')
  const [gatewaySession, setGatewaySession] = useState(null)

  // Kept as it was on arrival: placing the order empties the basket.
  const [cart] = useState(() => priceCart(booking.cart, catalog.services))

  // True if the price list on screen was not the chosen shop's on arrival.
  const [wrongList] = useState(() => (catalog.shop?.id ?? null) !== (booking.shopId ?? null))

  const address = customer.addresses.find((a) => a.id === booking.addressId)
  const area = useArea(address)
  // A partner shop's booking carries the customer's two choices; a general one does not.
  const chosen = Boolean(booking.shopId && booking.pickupMethod && booking.returnMethod)
  const legs = chosen
    ? {
        pickupMethod: booking.pickupMethod,
        returnMethod: booking.returnMethod,
        ...(booking.returnMethod === 'SELLER_DELIVERY' && { returnAddressId: booking.returnAddressId || booking.addressId }),
      }
    : {}
  const pickupDays = booking.multiDay && booking.dates?.length ? booking.dates : booking.date ? [booking.date] : []
  const returnAddress = customer.addresses.find((a) => a.id === (booking.returnAddressId || booking.addressId))

  const balance = wallet.data?.wallet.balance ?? 0
  const allowedMethods = {
    online: true,
    cod: catalog.rules.codEnabled,
    wallet: balance > 0,
  }
  const selectedMethod = allowedMethods[booking.payment]
    ? booking.payment
    : allowedMethods.online
      ? 'online'
      : 'cod'

  const loadQuote = useCallback(async () => {
    setQuote((q) => ({ ...q, error: null }))
    try {
      const items = cart.lines.map(({ id, qty }) => ({ id, qty }))
      const body = {
        items,
        shopId: booking.shopId,
        addressId: booking.addressId,
        couponCode: booking.couponCode || '',
        removeOffer: Boolean(booking.removeOffer),
        useWallet: Boolean(booking.useWallet) || selectedMethod === 'wallet',
        payment: selectedMethod,
        ...legs,
        ...(pickupDays.length > 1 && { pickupDays }),
      }
      const data = await request('/quote', { method: 'POST', body })
      setQuote({ data, error: null })
      if (data.couponError) {
        setCouponError(data.couponError)
        actions.setBooking({ couponCode: '' })
      }
    } catch (err) {
      setQuote({ data: null, error: err })
    }
  }, [
    cart,
    booking.shopId,
    booking.addressId,
    booking.couponCode,
    booking.removeOffer,
    booking.useWallet,
    booking.pickupMethod,
    booking.returnMethod,
    booking.returnAddressId,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    pickupDays.join(','),
    selectedMethod,
    request,
    actions,
    // `legs` is rebuilt every render from the three booking fields above, which are listed instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ])

  const loadOffers = useCallback(async () => {
    if (!cart.count) return
    try {
      const params = new URLSearchParams({
        items: JSON.stringify(cart.lines.map(({ id, qty }) => ({ id, qty }))),
        ...(booking.addressId ? { addressId: booking.addressId } : {}),
        ...(booking.shopId ? { shopId: booking.shopId } : {}),
      })
      const res = await request(`/offers/available?${params}`)
      setOffersState({
        applicable: res.applicable ?? [],
        nonApplicable: res.nonApplicable ?? [],
        loaded: true,
      })
    } catch {
      // Non-blocking for checkout
    }
  }, [cart, booking.addressId, booking.shopId, request])

  useEffect(() => {
    if (!placed && cart.count && !wrongList && booking.addressId) {
      loadQuote()
      loadOffers()
    }
    // Only these decide whether to price again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, loadQuote, loadOffers])

  // Clearing the booking runs before RouterProvider commits /orders/:code; wait here instead of bouncing to /schedule -> /home.
  if (placed) {
    return (
      <main className="screen">
        <LoadState />
      </main>
    )
  }

  if (!cart.count) return <Redirect to="/home" />
  if (wrongList) return <Redirect to="/items" />

  const planned = getSchedule(booking, area.slots, turnaroundDays(booking.cart, catalog.services))
  // A shop booking's times were checked against the shop's own slots on the previous screen.
  const date = chosen ? booking.date : planned.date
  const slot = chosen ? (booking.slot && { id: booking.slot, label: booking.legs?.pickupSlotLabel ?? '' }) : planned.slot
  const deliveryDate = chosen ? booking.legs?.returnDate : planned.deliveryDate
  if (!address || !slot || (booking.shopId && !chosen)) return <Redirect to="/schedule" />

  const bill = quote.data?.bill
  const multiDay = quote.data?.multiDay
  const appliedOffer = quote.data?.offer
  const totalBeforeWallet = multiDay ? multiDay.totalAmount : bill?.total ?? 0
  const walletShort = !bill || balance < totalBeforeWallet
  const effectivePayment =
    selectedMethod === 'wallet' && walletShort
      ? allowedMethods.online
        ? 'online'
        : 'cod'
      : selectedMethod

  const applyCoupon = async (rawCode) => {
    const code = rawCode.trim().toUpperCase()
    if (!code) {
      setCouponError('Enter a coupon code')
      return
    }
    setValidatingCoupon(true)
    setCouponError('')
    try {
      const items = cart.lines.map(({ id, qty }) => ({ id, qty }))
      await request('/offers/validate', {
        method: 'POST',
        body: {
          couponCode: code,
          items,
          shopId: booking.shopId,
          addressId: address.id,
          useWallet: Boolean(booking.useWallet),
          payment: effectivePayment,
        },
      })
      setCouponInput(code)
      actions.setBooking({ couponCode: code, removeOffer: false })
      setOffersSheet(false)
      showToast(`Applied ${code}`)
    } catch (err) {
      setCouponError(err.message)
    } finally {
      setValidatingCoupon(false)
    }
  }

  const removeAppliedOffer = () => {
    setCouponInput('')
    setCouponError('')
    actions.setBooking({ couponCode: '', removeOffer: true })
  }

  const openOrder = (order, orders = null) => {
    setPlaced(true)
    if (orders?.length > 1) showToast(`${orders.length} bookings confirmed!`)
    navigate(`/orders/${order.code}?new=1`, { replace: true, onUpdate: actions.clearBooking })
  }

  const placeOrder = async () => {
    setPlacing(true)
    setError('')
    const selectedPickupDays = pickupDays.length ? pickupDays : [date]
    const payload = {
      items: cart.lines.map(({ id, qty }) => ({ id, qty })),
      shopId: booking.shopId,
      addressId: address.id,
      pickupDay: selectedPickupDays[0],
      ...(selectedPickupDays.length > 1 && { pickupDays: selectedPickupDays }),
      slot: slot.id,
      instructions: booking.instructions,
      payment: effectivePayment,
      ...legs,
      ...(chosen && { returnSlot: booking.returnSlot }),
      couponCode: appliedOffer?.code || booking.couponCode || '',
      removeOffer: Boolean(booking.removeOffer),
      useWallet: Boolean(booking.useWallet) || effectivePayment === 'wallet',
      expectedTotal: multiDay ? multiDay.finalPayable : bill.finalPayable ?? bill.total,
    }

    try {
      if (effectivePayment === 'online') {
        const res = await request('/payments/initiate', { method: 'POST', body: payload })
        if (res.completedImmediately && res.order) {
          openOrder(res.order, res.orders)
          return
        }
        // A real gateway opens its own window; without one the payment is simulated here.
        if (res.paymentSession.keyId) {
          await payOnline(res.paymentSession)
          return
        }
        setGatewaySession(res.paymentSession)
        setPlacing(false)
        return
      }

      const res = await request('/orders', { method: 'POST', body: payload })
      openOrder(res.order, res.orders)
    } catch (err) {
      setError(err.message)
      setPlacing(false)
      loadQuote()
      loadOffers()
      wallet.reload()
    }
  }

  const payOnline = async (session) => {
    const reference = { paymentSessionId: session.id, gatewayOrderId: session.gatewayOrderId }
    let paid = null
    try {
      paid = await payWithRazorpay(session, customer)
      if (paid) {
        const res = await request('/payments/verify', { method: 'POST', body: { ...reference, ...paid } })
        openOrder(res.order, res.orders)
        return
      }
      await request('/payments/fail', { method: 'POST', body: { ...reference, reason: 'Payment window closed' } })
      setError('Payment was cancelled. Nothing was charged.')
    } catch (err) {
      // Release the hold only if no money was taken.
      if (!paid) await request('/payments/fail', { method: 'POST', body: reference }).catch(() => {})
      setError(err.message)
    }
    setPlacing(false)
    loadQuote()
    loadOffers()
    wallet.reload()
  }

  const completeOnlinePayment = async () => {
    if (!gatewaySession) return
    setPlacing(true)
    setError('')
    try {
      const res = await request('/payments/verify', {
        method: 'POST',
        body: {
          paymentSessionId: gatewaySession.id,
          gatewayOrderId: gatewaySession.gatewayOrderId,
          gatewayPaymentId: gatewaySession.demoPaymentId,
          signature: gatewaySession.demoSignature,
        },
      })
      setGatewaySession(null)
      openOrder(res.order, res.orders)
    } catch (err) {
      setError(err.message)
      setPlacing(false)
      loadQuote()
      loadOffers()
      wallet.reload()
    }
  }

  const failOnlinePayment = async (reason) => {
    if (!gatewaySession) return
    setPlacing(true)
    try {
      await request('/payments/fail', {
        method: 'POST',
        body: {
          paymentSessionId: gatewaySession.id,
          gatewayOrderId: gatewaySession.gatewayOrderId,
          reason,
        },
      })
      setGatewaySession(null)
      setError('Payment failed or was cancelled. Any coupon hold and wallet balance have been released.')
    } catch (err) {
      setError(err.message)
    } finally {
      setPlacing(false)
      loadQuote()
      loadOffers()
      wallet.reload()
    }
  }

  const payAmount = multiDay ? multiDay.finalPayable : bill ? (bill.finalPayable ?? bill.total) : 0
  const displayDays = pickupDays.length > 1 ? pickupDays : [date]
  const collecting = booking.returnMethod === 'SELF_COLLECTION'
  const notes = {
    online: 'UPI, card or netbanking · Secure verification',
    cod: allowedMethods.cod
      ? collecting
        ? 'Pay at the shop when you collect'
        : 'Pay the driver when clothes arrive'
      : 'Not available right now',
    wallet: `Balance ${formatRupees(balance)}${bill && walletShort ? ' · Not enough for full total' : ''}`,
  }

  return (
    <main className="screen">
      <FlowHeader title="Review & pay" step={3} fallback="/schedule" />

      <div className="screen__scroll">
        {chosen ? (
          <section className="card summary">
            <h2>{booking.pickupMethod === 'SELF_DROP_OFF' ? 'You drop off at the shop' : 'We pick up from you'}</h2>
            <p>
              {displayDays.map(longDate).join(' · ')}, {slot.label} ·{' '}
              {booking.pickupMethod === 'SELF_DROP_OFF' ? catalog.shop?.address || catalog.shop?.name : `${address.label}, ${address.area}`}
            </p>
            <h2>{booking.returnMethod === 'SELF_COLLECTION' ? 'You collect from the shop' : 'We deliver to you'}</h2>
            <p>
              {displayDays.length > 1
                ? `Each returns after ${turnaroundDays(booking.cart, catalog.services)} day(s)`
                : deliveryDate
                  ? longDate(deliveryDate)
                  : ''}
              {booking.legs?.returnSlotLabel ? `, ${booking.legs.returnSlotLabel}` : ''} ·{' '}
              {booking.returnMethod === 'SELF_COLLECTION'
                ? catalog.shop?.address || catalog.shop?.name
                : `${returnAddress?.label}, ${returnAddress?.area}`}
            </p>
          </section>
        ) : (
          <section className="card summary">
            <h2>
              Pickup: {displayDays.map(longDate).join(' · ')}, {slot.label}
            </h2>
            <p>
              {displayDays.length > 1
                ? `${displayDays.length} bookings · `
                : `Delivery: ${longDate(deliveryDate)} · `}
              {address.label}, {address.area}
            </p>
          </section>
        )}

        {(!chosen || booking.pickupMethod === 'SELLER_PICKUP') && <AreaNote area={area} />}

        {/* Offers & Coupons Checkout Block */}
        <section className="card checkout-offer" aria-label="Offers and coupons">
          <div className="checkout-offer__head">
            <span className="checkout-offer__title">
              <Icon name="tag" size={17} /> Offers &amp; coupons
            </span>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                loadOffers()
                setOffersSheet(true)
              }}
            >
              View all ({offersState.applicable.length}) ›
            </button>
          </div>

          {appliedOffer ? (
            <div className="checkout-offer__applied">
              <div>
                <strong>
                  {appliedOffer.code || appliedOffer.name}
                  {appliedOffer.autoApplied ? ' (Auto-applied)' : ''}
                </strong>
                <p>
                  You save {formatRupees(appliedOffer.discount)} on eligible services (
                  {formatRupees(appliedOffer.eligibleAmount)})
                </p>
              </div>
              <button type="button" className="text-button" onClick={removeAppliedOffer} disabled={placing}>
                Remove
              </button>
            </div>
          ) : (
            <form
              className="coupon-bar coupon-bar--compact"
              onSubmit={(e) => {
                e.preventDefault()
                applyCoupon(couponInput)
              }}
            >
              <input
                type="text"
                maxLength={24}
                placeholder="Enter coupon code"
                value={couponInput}
                onChange={(e) => {
                  setCouponInput(e.target.value.toUpperCase())
                  setCouponError('')
                }}
              />
              <button type="submit" disabled={validatingCoupon || !couponInput.trim()}>
                {validatingCoupon ? 'Checking…' : 'Apply'}
              </button>
            </form>
          )}
          {couponError && (
            <p className="form__error" role="alert" style={{ marginTop: 6 }}>
              {couponError}
            </p>
          )}
        </section>

        {!bill ? (
          <>
            <LoadState error={quote.error} onRetry={loadQuote} />
            {quote.error && (
              <div className="form" style={{ gap: 8 }}>
                {booking.shopId && (
                  <button type="button" className="soft-button" onClick={() => navigate('/schedule')}>
                    Change pickup / drop-off
                  </button>
                )}
                <button type="button" className="outline-button" onClick={() => navigate('/items')}>
                  Review basket
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <Bill items={quote.data.items} bill={bill} />
            {multiDay && (
              <dl className="card bill">
                <div>
                  <dt>
                    {multiDay.count} scheduled days ({displayDays.map(longDate).join(', ')})
                  </dt>
                  <dd>{formatRupees(multiDay.totalAmount)}</dd>
                </div>
                {multiDay.totalWalletDeduction > 0 && (
                  <div className="bill__offer">
                    <dt>Total wallet deduction</dt>
                    <dd>− {formatRupees(multiDay.totalWalletDeduction)}</dd>
                  </div>
                )}
                <div className="bill__total">
                  <dt>Total payable ({multiDay.count} orders)</dt>
                  <dd>{formatRupees(multiDay.finalPayable)}</dd>
                </div>
              </dl>
            )}
          </>
        )}

        {/* Wallet Deduction Option for COD / Online */}
        {balance > 0 && effectivePayment !== 'wallet' && (
          <label className="card wallet-toggle">
            <input
              type="checkbox"
              checked={Boolean(booking.useWallet)}
              disabled={placing}
              onChange={(e) => actions.setBooking({ useWallet: e.target.checked })}
            />
            <div>
              <strong>Use wallet balance ({formatRupees(balance)} available)</strong>
              <small>
                {(multiDay ? multiDay.totalWalletDeduction : bill?.walletDeduction) > 0
                  ? `${formatRupees(multiDay ? multiDay.totalWalletDeduction : bill.walletDeduction)} will be deducted from your wallet`
                  : 'Apply wallet credit toward this booking'}
              </small>
            </div>
          </label>
        )}

        <fieldset className="payments" disabled={placing}>
          <legend className="section-title">Payment method</legend>
          {['online', 'cod', 'wallet'].map((id) => {
            const disabled =
              id === 'wallet' ? walletShort : !allowedMethods[id]
            return (
              <label key={id} className="payment">
                <input
                  type="radio"
                  name="payment"
                  value={id}
                  checked={effectivePayment === id}
                  disabled={disabled}
                  onChange={() => actions.setBooking({ payment: id })}
                />
                <span>
                  <strong>{PAYMENT_METHODS[id].label}</strong>
                  <small>{notes[id]}</small>
                </span>
              </label>
            )
          })}
        </fieldset>
        {error && (
          <p className="form__error" role="alert">
            {error}
          </p>
        )}
      </div>

      <footer className="screen__footer">
        <button
          type="button"
          className="primary-button"
          disabled={placing || !bill || !effectivePayment || (area.outside && !chosen)}
          onClick={placeOrder}
        >
          {placing ? (
            <>
              <span className="spinner" aria-hidden="true" /> Processing…
            </>
          ) : !bill ? (
            'Calculating…'
          ) : effectivePayment === 'online' ? (
            `Proceed to pay · ${formatRupees(payAmount)}`
          ) : (
            `Place ${multiDay ? `${multiDay.count} orders` : 'order'} · ${formatRupees(payAmount)}`
          )}
        </button>
      </footer>

      {/* Offer Picker Sheet */}
      <Sheet open={offersSheet} title="Available offers & coupons" onClose={() => setOffersSheet(false)}>
        <div className="form">
          <form
            className="coupon-bar coupon-bar--compact"
            onSubmit={(e) => {
              e.preventDefault()
              applyCoupon(couponInput)
            }}
          >
            <input
              type="text"
              maxLength={24}
              placeholder="Enter coupon code"
              value={couponInput}
              onChange={(e) => {
                setCouponInput(e.target.value.toUpperCase())
                setCouponError('')
              }}
            />
            <button type="submit" disabled={validatingCoupon || !couponInput.trim()}>
              {validatingCoupon ? 'Checking…' : 'Apply'}
            </button>
          </form>
          {couponError && (
            <p className="form__error" role="alert">
              {couponError}
            </p>
          )}

          {offersState.applicable.length > 0 && (
            <>
              <h3 className="section-title" style={{ marginTop: 4 }}>
                Applicable for this basket
              </h3>
              <div className="offers-list">
                {offersState.applicable.map((offer) => (
                  <OfferCard
                    key={offer.id}
                    offer={offer}
                    hasCart
                    isApplied={
                      appliedOffer?.id === offer.id ||
                      (Boolean(appliedOffer?.code) && appliedOffer.code === offer.code)
                    }
                    busy={validatingCoupon}
                    onApply={(chosen) =>
                      chosen.code
                        ? applyCoupon(chosen.code)
                        : (actions.setBooking({ couponCode: '', removeOffer: false }), setOffersSheet(false))
                    }
                    onRemove={() => {
                      removeAppliedOffer()
                      setOffersSheet(false)
                    }}
                  />
                ))}
              </div>
            </>
          )}

          {offersState.nonApplicable.length > 0 && (
            <>
              <h3 className="section-title">Not applicable yet</h3>
              <div className="offers-list">
                {offersState.nonApplicable.map((offer) => (
                  <OfferCard key={offer.id} offer={offer} hasCart />
                ))}
              </div>
            </>
          )}

          {offersState.loaded &&
            offersState.applicable.length === 0 &&
            offersState.nonApplicable.length === 0 && (
              <p className="muted">No active offers are available right now.</p>
            )}
        </div>
      </Sheet>

      {/* Online Payment Verification Sheet */}
      <Sheet
        open={Boolean(gatewaySession)}
        title="Complete online payment"
        onClose={() => !placing && failOnlinePayment('Payment modal closed')}
      >
        {gatewaySession && (
          <div className="gateway-sheet">
            <div className="card gateway-sheet__summary">
              <p className="muted">Gateway Reference: {gatewaySession.gatewayOrderId}</p>
              <strong>{formatRupees(gatewaySession.amount)}</strong>
              {gatewaySession.walletDeduction > 0 && (
                <p className="muted">
                  Includes {formatRupees(gatewaySession.walletDeduction)} wallet hold
                </p>
              )}
              {appliedOffer && (
                <p className="bill__offer">
                  Offer {appliedOffer.code || appliedOffer.name} reserved until payment completes
                </p>
              )}
            </div>
            <button
              type="button"
              className="primary-button"
              disabled={placing}
              onClick={completeOnlinePayment}
            >
              {placing ? 'Verifying payment…' : `Pay ${formatRupees(gatewaySession.amount)} now`}
            </button>
            <button
              type="button"
              className="outline-button"
              disabled={placing}
              onClick={() => failOnlinePayment('Customer simulated payment failure')}
            >
              Simulate failed / cancel payment
            </button>
          </div>
        )}
      </Sheet>
    </main>
  )
}
