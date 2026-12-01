import { useState } from 'react'
import { useResource } from '../hooks/hooks.js'
import { formatNumber, formatRupees, todayKey } from '../utils/utils.js'
import { LoadState, Stale } from './ui.jsx'

/** Sales, fees, GST and driver pay between two dates. */
export default function RevenueSummary() {
  const [to, setTo] = useState(todayKey)
  const [from, setFrom] = useState(() => `${todayKey().slice(0, 7)}-01`)
  const valid = from && to && from <= to
  const { data, error, reload, stale } = useResource(
    valid ? `/finance/summary?${new URLSearchParams({ from, to })}` : null,
    { interval: 30_000 },
  )

  return (
    <>
      <div className="range">
        <label className="field">
          From
          <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="field">
          To
          <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      {!data ? (
        <LoadState error={error} onRetry={reload} />
      ) : (
        <>
          <Stale error={error} />
          <div className="summary-grid" aria-busy={stale}>
            <Block
              title="Customer orders"
              note={`${formatNumber(data.orders.count)} delivered`}
              rows={[
                ['Service sales (after offers)', data.orders.serviceSales],
                ['Offers given', data.orders.discounts],
                ['Platform fees', data.orders.platformFees],
                ['Delivery fees', data.orders.deliveryFees],
                ['Billed to customers', data.orders.billed, true],
              ]}
            />
            <Block
              title="GST collected"
              note="Check with your accountant before filing"
              rows={[
                ['CGST on orders', data.orders.cgst],
                ['SGST on orders', data.orders.sgst],
                ['GST on driver commission', data.gst.onCommission],
                ['Total GST', data.gst.total, true],
              ]}
            />
            <Block
              title="Driver pay"
              note={`${formatNumber(data.drivers.trips)} trips completed`}
              rows={[
                ['Trip fees', data.drivers.gross],
                ['Commission earned', data.drivers.commission],
                ['GST on commission', data.drivers.commissionGst],
                ['Net due to drivers', data.drivers.net, true],
                ['Paid to drivers in this period', data.drivers.paidOut],
              ]}
            />
            <Block
              title="Other money out"
              rows={[
                ['Referral commission approved', data.referralCommission],
                ['Refunds to wallets', data.refunds],
              ]}
              note="Refunds do not create GST credit notes"
            />
          </div>
        </>
      )}
    </>
  )
}

function Block({ title, note, rows }) {
  return (
    <section className="card block">
      <h2>{title}</h2>
      {note && <p className="hint">{note}</p>}
      <dl className="bill">
        {rows.map(([label, amount, strong]) => (
          <div key={label} className={strong ? 'bill__total' : undefined}>
            <dt>{label}</dt>
            <dd>{formatRupees(amount)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
