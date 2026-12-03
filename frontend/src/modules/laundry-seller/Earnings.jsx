import { useCallback, useEffect, useState } from 'react'

const rupees = (amount) => `₹${amount.toLocaleString('en-IN')}`

export default function Earnings({ shop, act, request }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [payTo, setPayTo] = useState(shop.payTo ?? { method: 'upi', account: '' })
  const [saved, setSaved] = useState(false)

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

  const change = (patch) => {
    setPayTo((p) => ({ ...p, ...patch }))
    setSaved(false)
  }

  const save = async (event) => {
    event.preventDefault()
    setSaved(await act('/me/payto', { method: 'PUT', body: payTo }))
  }

  return (
    <>
      {error && <p className="ls-error">{error}</p>}
      {data && (
        <section className="ls-card">
          <h2>To be paid to you: {rupees(data.owed.amount)}</h2>
          <p className="ls-muted">
            {data.owed.orders} delivered orders · items {rupees(data.owed.gross)} · commission{' '}
            {rupees(data.owed.commission)}
            {data.owed.commissionGst > 0 && ` · GST on commission ${rupees(data.owed.commissionGst)}`}
          </p>
          {data.orders.map((order) => (
            <div key={order.code} className="ls-line">
              <span>
                #{order.code} <span className="ls-muted">({order.rate}% commission)</span>
              </span>
              <strong>{rupees(order.net)}</strong>
            </div>
          ))}
        </section>
      )}
      <form className="ls-card ls-form" onSubmit={save}>
        <h2>Where to pay you</h2>
        <select aria-label="Payment method" value={payTo.method} onChange={(e) => change({ method: e.target.value })}>
          <option value="upi">UPI</option>
          <option value="bank">Bank account</option>
        </select>
        <input
          required
          minLength={5}
          maxLength={100}
          aria-label="Account"
          placeholder={payTo.method === 'upi' ? 'UPI ID' : 'Account number and IFSC'}
          value={payTo.account}
          onChange={(e) => change({ account: e.target.value })}
        />
        <button type="submit" className="ls-primary">
          {saved ? 'Saved' : 'Save'}
        </button>
      </form>
      {data?.payouts.length > 0 && (
        <section className="ls-card">
          <h2>Past payments</h2>
          {data.payouts.map((p) => (
            <div key={p.id} className="ls-line">
              <span>
                {new Date(p.at).toLocaleDateString('en-IN')} · {p.orders} orders
                <br />
                <span className="ls-muted">Ref: {p.reference}</span>
              </span>
              <strong>{rupees(p.amount)}</strong>
            </div>
          ))}
        </section>
      )}
    </>
  )
}
