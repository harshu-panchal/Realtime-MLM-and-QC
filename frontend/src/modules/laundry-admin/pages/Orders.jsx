import { useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useDebounced, useResource } from '../hooks/hooks.js'
import { dateTime, formatRupees, METHODS, orderBadge, todayKey } from '../utils/utils.js'
import OrderPanel from '../components/OrderPanel.jsx'
import { Badge, Chips, LoadState, PageHeader, Stale, Table } from '../components/ui.jsx'

const FILTERS = [
  ['all', 'All'],
  ['needs-driver', 'Needs driver'],
  ['in-progress', 'In progress'],
  ['out-for-delivery', 'Out for delivery'],
  ['delivered', 'Delivered'],
  ['outside-zone', 'Outside zones'],
]

/** True once the day of the next hand-over has passed. */
function isLate({ cancelled, stage, pickupDay, deliveryDay }) {
  if (cancelled || stage === 6) return false
  const due = stage < 2 ? pickupDay : deliveryDay
  return Boolean(due) && due < todayKey()
}

export default function Orders() {
  const { query, navigate } = useRouter()
  const filter = query.get('filter') ?? 'all'
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(25)
  const q = useDebounced(search.trim())

  const params = new URLSearchParams({ filter, q, limit })
  const { data, error, reload } = useResource(`/orders?${params}`, { interval: 15_000 })
  const selected = query.get('order')

  const go = (next) => {
    const url = new URLSearchParams({ filter, ...next })
    navigate(`/orders?${url}`, { replace: true })
  }

  // Reached from the dashboard, so it only shows while it is in use.
  const filters = filter === 'refunds' ? [...FILTERS, ['refunds', 'Refund requests']] : FILTERS

  return (
    <>
      <PageHeader title="Orders">
        <input
          type="search"
          className="search"
          aria-label="Search orders"
          placeholder="Search order, customer or phone"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            if (query.get('order')) go({})
          }}
        />
      </PageHeader>
      <Chips
        label="Filter orders"
        options={filters}
        value={filter}
        onChange={(id) => {
          setLimit(25)
          navigate(`/orders?filter=${id}`, { replace: true })
        }}
      />

      {!data ? (
        <LoadState error={error} onRetry={reload} />
      ) : (
        <>
          <div className="orders-list">
            <Stale error={error} />
            <Table
              columns={['Order', 'Date', 'Customer', 'Zone', 'Amount', 'Payment', 'Status', 'Driver', 'Details']}
              empty="No orders match."
            >
              {data.orders.map((order) => {
                const badge = orderBadge(order)
                // Booked or ready, with nobody to make the trip.
                const needsDriver =
                  !order.cancelled && (order.stage === 0 || order.stage === 4) && !order.driverName
                return (
                  <tr
                    key={order.code}
                    className={order.code === selected ? 'is-selected' : undefined}
                  >
                    <td className="strong">#{order.code}</td>
                    <td>{order.placedAt ? dateTime(order.placedAt) : '–'}</td>
                    <td>{order.customerName}</td>
                    <td>
                      {order.outsideZone ? <Badge tone="amber">Outside</Badge> : order.zone || '–'}
                    </td>
                    <td className="strong">{formatRupees(order.total)}</td>
                    <td>{METHODS[order.method]}</td>
                    <td>
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                      {isLate(order) && <Badge tone="red">Late</Badge>}
                    </td>
                    <td>{order.driverName || 'Unassigned'}</td>
                    <td>
                      <button
                        type="button"
                        className="button button--blue button--small"
                        aria-label={`${needsDriver ? 'Assign a driver to' : 'View'} order ${order.code}`}
                        onClick={() => go({ order: order.code })}
                      >
                        {needsDriver ? 'Assign driver' : 'View'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </Table>
            {data.total > data.orders.length && (
              <div className="more">
                <span>
                  Showing {data.orders.length} of {data.total}
                </span>
                {limit < 200 && (
                  <button type="button" className="button button--outline" onClick={() => setLimit(limit + 25)}>
                    Show more
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}
      {selected && <OrderPanel key={selected} code={selected} onChange={reload} onClose={() => go({})} />}
    </>
  )
}
