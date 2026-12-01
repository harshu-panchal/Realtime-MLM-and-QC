import { useState } from 'react'
import { useDebounced, useDownload, useResource } from '../../hooks/hooks.js'
import { dateTime, formatNumber, formatRupees } from '../../utils/utils.js'
import { Badge, LoadState, Stale, Table } from '../ui.jsx'
import { REDEMPTION_BADGES } from './offerConstants.js'

export default function RedemptionHistory() {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const download = useDownload()

  const q = useDebounced(search.trim())
  const params = new URLSearchParams({
    page: String(page),
    limit: '25',
    ...(q ? { q } : {}),
    ...(status !== 'all' ? { status } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  })

  const { data, error, reload } = useResource(`/offers/redemptions?${params}`)

  if (!data) return <LoadState error={error} onRetry={reload} />

  return (
    <>
      <Stale error={error} />

      <div className="card block offer-filters">
        <div className="offer-filters__row">
          <input
            type="search"
            className="search"
            placeholder="Search coupon code, order # or customer"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
          <select
            aria-label="Filter redemption status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value)
              setPage(1)
            }}
          >
            <option value="all">All statuses</option>
            <option value="redeemed">Redeemed</option>
            <option value="reserved">Reserved</option>
            <option value="released">Released (Failed)</option>
            <option value="expired">Expired</option>
            <option value="reversed">Reversed (Cancelled)</option>
          </select>
          <input
            type="date"
            aria-label="From date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value)
              setPage(1)
            }}
          />
          <input
            type="date"
            aria-label="To date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value)
              setPage(1)
            }}
          />
          <button
            type="button"
            className="button button--outline"
            onClick={() => download(`/offers/analytics/export?${params}`, 'freshfold-offer-redemptions.csv')}
          >
            Export CSV
          </button>
        </div>
      </div>

      <Table
        columns={['Date', 'Order', 'Customer', 'Coupon / Offer', 'Subtotal', 'Eligible', 'Discount', 'Payment', 'Status']}
        empty="No redemption history records found."
      >
        {data.redemptions.map((row) => {
          const badge = REDEMPTION_BADGES[row.status] ?? { label: row.status, tone: 'grey' }
          return (
            <tr key={row.id}>
              <td>{dateTime(row.redeemedAt || row.reservedAt || row.createdAt)}</td>
              <td className="strong">{row.orderCode ? `#${row.orderCode}` : 'Pending'}</td>
              <td>
                <div className="strong">{row.customerName}</div>
                {row.customerPhone && <div className="hint">{row.customerPhone}</div>}
              </td>
              <td>
                <div className="code">{row.offerCode || 'AUTO'}</div>
                <div className="hint">{row.offerName}</div>
              </td>
              <td>{formatRupees(row.originalSubtotal)}</td>
              <td>{formatRupees(row.eligibleAmount)}</td>
              <td className="strong is-up">−{formatRupees(row.discountAmount)}</td>
              <td>{row.paymentMethod.toUpperCase()}</td>
              <td>
                <Badge tone={badge.tone}>{badge.label}</Badge>
                {row.reversalReason && <div className="hint">{row.reversalReason}</div>}
              </td>
            </tr>
          )
        })}
      </Table>

      {data.total > 0 && (
        <div className="more">
          <span>
            Showing {data.redemptions.length} of {formatNumber(data.total)} records
          </span>
          <div className="row-actions">
            <button
              type="button"
              className="button button--outline button--small"
              disabled={data.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="button button--outline button--small"
              disabled={data.page >= data.pages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </>
  )
}
