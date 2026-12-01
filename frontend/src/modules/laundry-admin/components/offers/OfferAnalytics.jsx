import { useState } from 'react'
import { useDownload, useResource } from '../../hooks/hooks.js'
import { formatNumber, formatRupees, shortDate, todayKey } from '../../utils/utils.js'
import { Badge, LoadState, Stale, Stats, Table } from '../ui.jsx'
import { REDEMPTION_BADGES } from './offerConstants.js'

export default function OfferAnalytics() {
  const [from, setFrom] = useState(() => `${todayKey().slice(0, 7)}-01`)
  const [to, setTo] = useState(todayKey)
  const download = useDownload()
  const valid = from && to && from <= to
  const params = new URLSearchParams({ from, to })

  const { data, error, reload } = useResource(valid ? `/offers/analytics?${params}` : null)

  if (!data && valid) return <LoadState error={error} onRetry={reload} />

  const overview = data?.overview ?? {}
  const maxTrend = Math.max(...(data?.dailyTrend ?? []).map((d) => d.discount), 1)
  const discountRate =
    overview.totalDiscountedOrderRevenue > 0
      ? Math.round((overview.totalDiscountAmount / overview.totalDiscountedOrderRevenue) * 1000) / 10
      : 0

  return (
    <>
      <Stale error={error} />
      <div className="card block offer-filters" style={{ marginBottom: 20 }}>
        <div className="offer-filters__row">
          <label className="field">
            From
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="field">
            To
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
          <button
            type="button"
            className="button button--outline"
            disabled={!valid}
            onClick={() => download(`/offers/analytics/export?${params}`, `freshfold-offers-${from}-to-${to}.csv`)}
          >
            Download CSV report
          </button>
        </div>
      </div>

      {data && (
        <>
          <Stats
            items={[
              { label: 'Redeemed bookings', value: formatNumber(overview.totalRedemptions), note: 'Confirmed redemptions' },
              { label: 'Total discount given', value: formatRupees(overview.totalDiscountAmount), note: `${discountRate}% of discounted revenue` },
              { label: 'Discounted order sales', value: formatRupees(overview.totalDiscountedOrderRevenue), note: 'Gross subtotal before discount' },
              { label: 'Average discount', value: formatRupees(overview.averageDiscount), note: 'Per redeemed booking' },
            ]}
          />

          <div className="offer-dash-grid">
            <section className="card block">
              <h2>Daily discount trend</h2>
              <p className="hint">Total discount amount granted per day in the selected range.</p>
              {data.dailyTrend.length === 0 ? (
                <p className="empty">No redemptions in this date range.</p>
              ) : (
                <div className="offer-bars">
                  {data.dailyTrend.map((d) => (
                    <div key={d._id} className="offer-bar-row">
                      <span className="hint">{shortDate(d._id)}</span>
                      <div className="offer-bar-track">
                        <div
                          className="offer-bar-fill"
                          style={{ width: `${Math.max(4, Math.round((d.discount / maxTrend) * 100))}%` }}
                        />
                      </div>
                      <strong>{formatRupees(d.discount)}</strong>
                      <span className="hint">({d.redemptions})</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="card block">
              <h2>Redemption lifecycle &amp; Offer types</h2>
              <p className="hint">Breakdown across redemption statuses and promotional offer types.</p>
              <ul className="list">
                {data.statusBreakdown.map((row) => {
                  const badge = REDEMPTION_BADGES[row._id] ?? { label: row._id, tone: 'grey' }
                  return (
                    <li key={row._id}>
                      <div>
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                      </div>
                      <span>{formatNumber(row.count)} bookings</span>
                      <strong>{formatRupees(row.discount)}</strong>
                    </li>
                  )
                })}
              </ul>
              {data.offerTypeBreakdown.length > 0 && (
                <>
                  <h3 style={{ marginTop: 18, marginBottom: 8 }}>By offer type</h3>
                  <ul className="list">
                    {data.offerTypeBreakdown.map((t) => (
                      <li key={t.offerType}>
                        <div>{t.label}</div>
                        <span>{formatNumber(t.redemptions)} uses</span>
                        <strong>{formatRupees(t.discountAmount)}</strong>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </div>

          <h2 className="section-title" style={{ marginTop: 24 }}>
            Category-wise discount breakdown
          </h2>
          <Table
            columns={['Category', 'Redemptions', 'Eligible service value', 'Discount given']}
            empty="No category analytics in this period."
          >
            {data.categoryAnalytics.map((cat) => (
              <tr key={cat.category}>
                <td className="strong">{cat.label}</td>
                <td>{formatNumber(cat.redemptions)}</td>
                <td>{formatRupees(cat.eligibleRevenue)}</td>
                <td className="strong">{formatRupees(cat.discountAmount)}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </>
  )
}
