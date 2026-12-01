import { useResource } from '../../hooks/hooks.js'
import { formatNumber, formatRupees, shortDate } from '../../utils/utils.js'
import { Badge, LoadState, Stale, Stats, Table } from '../ui.jsx'
import { OFFER_TYPE_LABELS } from './offerConstants.js'

export default function OffersDashboard({ onNavigateTab }) {
  const { data, error, reload } = useResource('/offers/analytics', { interval: 20_000 })

  if (!data) return <LoadState error={error} onRetry={reload} />

  const { overview, mostUsedCoupons, serviceAnalytics, recentAuditLogs } = data

  return (
    <>
      <Stale error={error} />
      <Stats
        items={[
          { icon: 'offers', label: 'Total offers', value: formatNumber(overview.totalOffers), note: `${overview.inactiveOffers} paused · ${overview.archivedOffers} archived` },
          { icon: 'orders', label: 'Active offers', value: formatNumber(overview.activeOffers), noteTone: 'is-up', note: 'Live for customers' },
          { icon: 'live', label: 'Scheduled offers', value: formatNumber(overview.scheduledOffers), note: 'Upcoming campaigns' },
          { icon: 'refund', label: 'Expired offers', value: formatNumber(overview.expiredOffers), note: 'Ended by validity window' },
          { icon: 'customers', label: 'Total redemptions', value: formatNumber(overview.totalRedemptions), note: `Avg ${formatRupees(overview.averageDiscount)} saved` },
          { icon: 'rupee', label: 'Total discount given', value: formatRupees(overview.totalDiscountAmount), note: `On ${formatRupees(overview.totalDiscountedOrderRevenue)} orders` },
        ]}
      />

      <div className="offer-dash-grid">
        <section className="card block">
          <div className="card__head">
            <div>
              <h2>Most-used coupons</h2>
              <p className="hint">Top performing codes and automatic offers by redemptions.</p>
            </div>
            <button type="button" className="button button--soft button--small" onClick={() => onNavigateTab('all')}>
              All offers
            </button>
          </div>
          <div className="offer-table-wrap">
            <Table columns={['Coupon / Offer', 'Type', 'Redemptions', 'Total discount']} empty="No coupon redemptions yet.">
              {mostUsedCoupons.map((row) => (
                <tr key={row.offerId}>
                  <td>
                    <span className="code">{row.code}</span>
                    <div className="hint">{row.name}</div>
                  </td>
                  <td>
                    <Badge tone="blue">{OFFER_TYPE_LABELS[row.offerType] || row.offerType}</Badge>
                  </td>
                  <td className="strong">{formatNumber(row.redemptions)}</td>
                  <td className="strong">{formatRupees(row.discountAmount)}</td>
                </tr>
              ))}
            </Table>
          </div>
        </section>

        <section className="card block">
          <div className="card__head">
            <div>
              <h2>Service-wise discount analytics</h2>
              <p className="hint">Discounts allocated strictly across eligible laundry services.</p>
            </div>
            <button
              type="button"
              className="button button--soft button--small"
              onClick={() => onNavigateTab('service-specific')}
            >
              Service offers
            </button>
          </div>
          <div className="offer-table-wrap">
            <Table
              columns={['Service', 'Category', 'Orders', 'Eligible sales', 'Discount']}
              empty="No discounted service bookings yet."
            >
              {serviceAnalytics.slice(0, 10).map((row) => (
                <tr key={row.serviceId || row.name}>
                  <td className="strong">{row.name}</td>
                  <td>{row.categoryLabel}</td>
                  <td>{formatNumber(row.orders)}</td>
                  <td>{formatRupees(row.grossRevenue)}</td>
                  <td className="strong">{formatRupees(row.discountAmount)}</td>
                </tr>
              ))}
            </Table>
          </div>
        </section>
      </div>

      {recentAuditLogs?.length > 0 && (
        <section className="card block" style={{ marginTop: 20 }}>
          <div className="card__head">
            <div>
              <h2>Recent offer activity</h2>
              <p className="hint">Audit trail for offer updates, reservations, confirmations and reversals.</p>
            </div>
            <button
              type="button"
              className="button button--outline button--small"
              onClick={() => onNavigateTab('redemptions')}
            >
              View redemptions
            </button>
          </div>
          <ul className="list">
            {recentAuditLogs.slice(0, 8).map((log) => (
              <li key={log._id}>
                <div>
                  <strong>{log.action.replace(/_/g, ' ')}</strong>
                  <p>
                    {[log.offerCode, log.orderCode && `#${log.orderCode}`, log.actorLabel].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <span className="hint">{shortDate(log.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
