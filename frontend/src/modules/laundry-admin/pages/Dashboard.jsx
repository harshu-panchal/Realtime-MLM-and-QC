import { Link, useRouter } from '../routes/router.jsx'
import { useResource } from '../hooks/hooks.js'
import { formatNumber, formatRupees, longDay, plural } from '../utils/utils.js'
import Icon from '../components/Icon.jsx'
import OrdersChart from '../components/OrdersChart.jsx'
import { LoadState, PageHeader, Stale, Stats } from '../components/ui.jsx'

const PERIODS = {
  today: { label: 'Today', suffix: 'today', versus: 'yesterday', joined: 'today' },
  week: { label: 'Last 7 days', suffix: ', last 7 days', versus: 'previous 7 days', joined: 'in 7 days' },
  month: { label: 'This month', suffix: 'this month', versus: 'last month', joined: 'this month' },
}

const heading = (word, suffix) => `${word}${suffix.startsWith(',') ? '' : ' '}${suffix}`

export default function Dashboard() {
  const { query, navigate } = useRouter()
  const period = PERIODS[query.get('period')] ? query.get('period') : 'today'
  const { data, error, reload } = useResource(`/dashboard?period=${period}`, { interval: 15_000 })

  if (!data) return <LoadState error={error} onRetry={reload} />

  // Labels follow the data on screen while a new period is loading.
  const text = PERIODS[data.period]
  const { orders, revenue, customers, drivers, commissions, attention, week, stages } = data
  const change = orders.count - orders.previous

  const tiles = [
    ['amber', 'orders', attention.unassigned, 'Order', 'without a driver', '/orders?filter=needs-driver'],
    ['blue', 'drivers', attention.pendingDrivers, 'Driver', 'to verify', '/drivers'],
    ['green', 'finance', attention.withdrawals, 'Withdrawal request', '', '/finance?tab=withdrawals'],
    ['red', 'refund', attention.refunds, 'Refund request', '', '/orders?filter=refunds'],
  ]

  return (
    <>
      <PageHeader title="Dashboard" subtitle={longDay(data.today)}>
        <label className="period">
          Period
          <select
            value={period}
            onChange={(e) => navigate(`/dashboard?period=${e.target.value}`, { replace: true })}
          >
            {Object.entries(PERIODS).map(([id, { label }]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </PageHeader>
      <Stale error={error} />

      <Stats
        items={[
          {
            icon: 'orders',
            label: heading('Orders', text.suffix),
            value: formatNumber(orders.count),
            note: `${change >= 0 ? '▲' : '▼'} ${formatNumber(Math.abs(change))} vs ${text.versus}`,
            noteTone: change >= 0 ? 'is-up' : 'is-down',
          },
          {
            icon: 'rupee',
            label: heading('Revenue', text.suffix),
            value: formatRupees(revenue.total),
            note: `Online ${formatRupees(revenue.online)} · COD ${formatRupees(revenue.cod)}`,
          },
          {
            icon: 'customers',
            label: 'Customers',
            value: formatNumber(customers.total),
            note: `${formatNumber(customers.joined)} joined ${text.joined}`,
          },
          {
            icon: 'drivers',
            label: 'Drivers online',
            value: drivers.online,
            suffix: `of ${drivers.total}`,
            note: `${drivers.free} free right now`,
          },
          {
            icon: 'referrals',
            label: 'Commissions this month',
            value: formatRupees(commissions.month),
            note: plural(commissions.referrals, 'new referral'),
          },
        ]}
      />

      {data.urgent?.length > 0 && (
        <section className="card block urgent" role="alert">
          <h2>{plural(data.urgent.length, 'pickup')} due without a driver</h2>
          <p className="hint">No driver has accepted and the pickup time is near or past. Assign one now.</p>
          <div>
            {data.urgent.map((code) => (
              <Link key={code} to={`/orders?order=${code}`} className="link">
                #{code} ›
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="card attention">
        <h2>Needs your attention</h2>
        <div>
          {tiles.map(([tone, icon, count, noun, rest, to]) => (
            <Link key={noun} to={to} className={`attention__tile attention__tile--${tone}`}>
              <Icon name={icon} size={26} />
              <strong>{count}</strong>
              <span>
                {[count === 1 ? noun : `${noun}s`, rest].filter(Boolean).join(' ')}
                {/* A non-breaking space keeps the arrow with the last word. */}
                {' ›'}
              </span>
            </Link>
          ))}
        </div>
      </section>

      <div className="dashboard-grid">
        <OrdersChart days={week} />
        <section className="card stage-list">
          <h2>
            {data.period === 'today' ? 'Today’s orders by status' : `Orders by status, ${text.label.toLowerCase()}`}
          </h2>
          <ul>
            {stages.map(({ stage, label, count }) => (
              <li key={stage}>
                <span>{label}</span>
                <strong>{formatNumber(count)}</strong>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  )
}
