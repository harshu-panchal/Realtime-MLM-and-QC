import { useCallback, useEffect, useState } from 'react'
import { Wallet, ClipboardCheck, IndianRupee, Percent, Receipt } from 'lucide-react'
import { payWithRazorpay } from '../laundry-app/api/razorpay.js'

const rupees = (amount) => `₹${amount.toLocaleString('en-IN')}`

export default function Earnings({ request, shop }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setData(await request('/earnings'))
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }, [request])

  useEffect(() => {
    load()
  }, [load])

  if (!data) return <p className={error ? 'ls-alert' : 'ls-muted'}>{error || 'Loading…'}</p>
  const { owed, payoutRequest, lifetime } = data

  return (
    <>
      {error && <p className="ls-alert">{error}</p>}
      <section className="ls-hero">
        <span>{owed.amount < 0 ? 'You owe Realtime' : 'To be requested from admin'}</span>
        <strong>{rupees(Math.abs(owed.amount))}</strong>
        {owed.cash > 0 && <span>After {rupees(owed.cash)} cash you collected</span>}
        <span>{owed.orders} delivered orders awaiting payout</span>
      </section>

      <RequestPayout request={request} owed={owed} payoutRequest={payoutRequest} onRequested={load} />

      {lifetime && (
        <>
          <h2 className="ls-section-title">Your earnings</h2>
          <div className="ls-stats ls-stats--three">
            <div className="ls-card ls-stat">
              <span className="ls-icon">
                <ClipboardCheck size={16} />
              </span>
              <div className="ls-stat__body">
                <span className="ls-muted">Bookings completed</span>
                <strong>{lifetime.orders}</strong>
              </div>
            </div>
            <div className="ls-card ls-stat">
              <span className="ls-icon ls-icon--green">
                <IndianRupee size={16} />
              </span>
              <div className="ls-stat__body">
                <span className="ls-muted">Total earned</span>
                <strong>{rupees(lifetime.earned)}</strong>
              </div>
            </div>
            <div className="ls-card ls-stat">
              <span className="ls-icon ls-icon--amber">
                <Percent size={16} />
              </span>
              <div className="ls-stat__body">
                <span className="ls-muted">Commission paid</span>
                <strong>{rupees(lifetime.commissionPaid)}</strong>
              </div>
            </div>
          </div>
        </>
      )}

      <h2 className="ls-section-title">Pending payout breakdown</h2>
      <div className="ls-stats">
        <div className="ls-card ls-stat">
          <span className="ls-icon">
            <Receipt size={16} />
          </span>
          <div className="ls-stat__body">
            <span className="ls-muted">Item total</span>
            <strong>{rupees(owed.gross)}</strong>
          </div>
        </div>
        <div className="ls-card ls-stat">
          <span className="ls-icon ls-icon--amber">
            <Percent size={16} />
          </span>
          <div className="ls-stat__body">
            <span className="ls-muted">Commission{owed.commissionGst > 0 && ' + GST'}</span>
            <strong>{rupees(Math.round((owed.commission + owed.commissionGst) * 100) / 100)}</strong>
          </div>
        </div>
      </div>

      <HandoverToAdmin request={request} shop={shop} wallet={data.wallet} onPaid={load} />

      <DriverPayouts request={request} driverPayouts={data.driverPayouts} onConfirmed={load} />

      {data.orders.length > 0 && (
        <section className="ls-card">
          <h2>Unpaid orders</h2>
          {data.orders.map((order) => (
            <div key={order.code} className="ls-line ls-divided">
              <span>
                <strong>#{order.code}</strong>
                <span className="ls-muted"> · {order.rate}% commission</span>
              </span>
              <strong>{rupees(order.net)}</strong>
            </div>
          ))}
        </section>
      )}

      <section className="ls-card">
        <h2>Past payments</h2>
        {data.payouts.length === 0 && (
          <div className="ls-empty">
            <span className="ls-empty__icon">
              <Wallet size={24} />
            </span>
            <p>No payments yet.</p>
          </div>
        )}
        {data.payouts.map((p) => (
          <div key={p.id} className="ls-line ls-divided">
            <span>
              {new Date(p.at).toLocaleDateString('en-IN')} · {p.orders} orders
              <br />
              <span className="ls-muted">Ref: {p.reference}</span>
            </span>
            <strong>
                {rupees(Math.abs(p.amount))}
                {p.amount < 0 && ' paid by you'}
              </strong>
          </div>
        ))}
      </section>
    </>
  )
}

/** The shop's self-service ask to be paid what the platform owes it; the admin
 * reviews and pays it outside this app. */
function RequestPayout({ request, owed, payoutRequest, onRequested }) {
  const [requesting, setRequesting] = useState(false)
  const [error, setError] = useState('')

  const requestPayout = async () => {
    setRequesting(true)
    setError('')
    try {
      await request('/earnings/payout', { method: 'POST' })
      await onRequested()
    } catch (err) {
      setError(err.message)
    } finally {
      setRequesting(false)
    }
  }

  if (payoutRequest) {
    return (
      <p className="ls-info">
        Payout request of {rupees(payoutRequest.amount)} sent
        {owed.amount > 0 && owed.amount !== payoutRequest.amount
          ? ` (current unpaid balance ${rupees(owed.amount)} will be settled)`
          : ''}{' '}
        — waiting for the office to approve it.
      </p>
    )
  }
  if (owed.amount <= 0) return null
  return (
    <>
      {error && <p className="ls-alert">{error}</p>}
      <button type="button" className="ls-primary" disabled={requesting} onClick={requestPayout}>
        Request payout of {rupees(owed.amount)}
      </button>
    </>
  )
}

/** What the shop must pay the admin directly, once cash it collected outweighs
 * what it is owed, and the threshold that blocks new bookings until it is paid. */
function HandoverToAdmin({ request, shop, wallet, onPaid }) {
  const [paying, setPaying] = useState(false)
  const [message, setMessage] = useState({ text: '', error: false })
  if (!wallet) return null
  const { outstandingCommission, threshold, commissionHold, commissionWarn, progressPercent, canPayOnline } = wallet

  const pay = async () => {
    setPaying(true)
    setMessage({ text: '', error: false })
    try {
      const init = await request('/earnings/pay/init', { method: 'POST' })
      let gatewayPaymentId = init.demoPaymentId
      let signature
      if (!gatewayPaymentId) {
        const result = await payWithRazorpay(
          { keyId: init.keyId, gatewayOrderId: init.gatewayOrderId },
          { name: shop.ownerName, phone: shop.phone },
        )
        if (!result) {
          setPaying(false)
          return
        }
        gatewayPaymentId = result.gatewayPaymentId
        signature = result.signature
      }
      await request('/earnings/pay/verify', {
        method: 'POST',
        body: { gatewayOrderId: init.gatewayOrderId, gatewayPaymentId, signature, expected: init.amount },
      })
      setMessage({ text: 'Payment received. Thank you.', error: false })
      await onPaid()
    } catch (err) {
      setMessage({ text: err.message, error: true })
    } finally {
      setPaying(false)
    }
  }

  return (
    <section className="ls-card">
      <h2>Handover to admin</h2>
      <p className="ls-muted">
        Cash you have collected for orders can outweigh what you are owed after commission. That difference is
        yours to hand over.
      </p>
      <strong style={outstandingCommission > 0 ? { color: '#b42318' } : undefined}>{rupees(outstandingCommission)}</strong>
      {threshold > 0 && (
        <>
          <div className="ls-handover-bar">
            <div className="ls-handover-bar__fill" style={{ width: `${progressPercent}%` }} />
          </div>
          <span className="ls-muted">
            {rupees(outstandingCommission)} of {rupees(threshold)} before new bookings are blocked
          </span>
        </>
      )}
      {commissionHold && (
        <p className="ls-alert">New bookings are blocked until this is paid.</p>
      )}
      {!commissionHold && commissionWarn && (
        <p className="ls-info">Settle this soon — new bookings will be blocked if it keeps growing.</p>
      )}
      {message.text && <p className={message.error ? 'ls-alert' : 'ls-info'}>{message.text}</p>}
      {outstandingCommission > 0 && (
        <button type="button" className="ls-primary" disabled={paying || !canPayOnline} onClick={pay}>
          {paying ? 'Processing…' : 'Pay to admin'}
        </button>
      )}
      {outstandingCommission > 0 && !canPayOnline && (
        <p className="ls-muted">Online payment is not available right now. Contact support to settle another way.</p>
      )}
    </section>
  )
}

/**
 * What this shop owes its own personal drivers for COD legs: the driver
 * already kept their fee out of the cash they collected and hands the rest
 * to the shop directly, outside the app. The shop confirms here once that
 * happens, per driver. An online leg never shows up here — it is paid
 * straight out of the shop's own payout, with no confirmation needed.
 */
function DriverPayouts({ request, driverPayouts, onConfirmed }) {
  const [confirmingId, setConfirmingId] = useState(null)
  const [error, setError] = useState('')
  if (!driverPayouts?.length) return null

  const confirm = async (driverId) => {
    setConfirmingId(driverId)
    setError('')
    try {
      await request(`/earnings/driver-payouts/${driverId}/confirm`, { method: 'POST' })
      await onConfirmed()
    } catch (err) {
      setError(err.message)
    } finally {
      setConfirmingId(null)
    }
  }

  return (
    <section className="ls-card">
      <h2>Owed to your drivers</h2>
      <p className="ls-muted">
        Cash-on-delivery orders: your driver keeps their own fee out of what they collect and hands you the rest.
        Confirm once you have it.
      </p>
      {error && <p className="ls-alert">{error}</p>}
      {driverPayouts.map((row) => (
        <div key={row.driver} className="ls-line ls-divided">
          <span>
            {row.legs} leg{row.legs === 1 ? '' : 's'} pending
          </span>
          <span>
            <strong>{rupees(row.amount)}</strong>{' '}
            <button
              type="button"
              className="ls-secondary"
              disabled={confirmingId === row.driver}
              onClick={() => confirm(row.driver)}
            >
              {confirmingId === row.driver ? 'Confirming…' : 'Received'}
            </button>
          </span>
        </div>
      ))}
    </section>
  )
}
