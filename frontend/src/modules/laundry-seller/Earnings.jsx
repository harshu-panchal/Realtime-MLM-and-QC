import { useCallback, useEffect, useState } from 'react'
import { Wallet } from 'lucide-react'

const rupees = (amount) => `₹${amount.toLocaleString('en-IN')}`

export default function Earnings({ request }) {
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
  const { owed } = data

  return (
    <>
      {error && <p className="ls-alert">{error}</p>}
      <section className="ls-hero">
        <span>{owed.amount < 0 ? 'You owe Realtime' : 'To be paid to you'}</span>
        <strong>{rupees(Math.abs(owed.amount))}</strong>
        {owed.cash > 0 && <span>After {rupees(owed.cash)} cash you collected</span>}
        <span>{owed.orders} delivered orders</span>
      </section>
      <div className="ls-stats">
        <div className="ls-card">
          <span className="ls-muted">Item total</span>
          <strong>{rupees(owed.gross)}</strong>
        </div>
        <div className="ls-card">
          <span className="ls-muted">Commission{owed.commissionGst > 0 && ' + GST'}</span>
          <strong>{rupees(Math.round((owed.commission + owed.commissionGst) * 100) / 100)}</strong>
        </div>
      </div>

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
            <Wallet size={28} />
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
