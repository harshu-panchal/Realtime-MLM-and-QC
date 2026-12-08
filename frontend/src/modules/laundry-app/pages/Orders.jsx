import { useRouter } from '../routes/router.jsx'
import { useResource } from '../hooks/useResource.js'
import { useBookAgain } from '../hooks/useBookAgain.js'
import { dayOf, formatRupees, orderStatus, orderTimingLabel } from '../utils/utils.js'
import LoadState from '../components/LoadState.jsx'

export default function Orders() {
  const { query, navigate } = useRouter()
  const bookAgain = useBookAgain()
  const { data, error, reload } = useResource('/orders', { interval: 15_000 })
  const tab = query.get('tab') === 'past' ? 'past' : 'active'
  const visible = data?.orders.filter((o) => (o.status === 'active') === (tab === 'active'))

  return (
    <main className="screen">
      <div className="screen__scroll">
        <h1 className="page-title">My orders</h1>

        <div className="segmented" role="group" aria-label="Order list">
          {['active', 'past'].map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() =>
                navigate(id === 'past' ? '/orders?tab=past' : '/orders', {
                  replace: true,
                  transition: 'none',
                })
              }
            >
              {id === 'active' ? 'Active' : 'Past'}
            </button>
          ))}
        </div>

        {!visible ? (
          <LoadState error={error} onRetry={reload} />
        ) : (
          <ul className="order-list" key={tab}>
            {visible.map((order) => {
              const status = orderStatus(order)
              const timing = orderTimingLabel(order)
              return (
                <li key={order.code} className="card order-card">
                  <div>
                    <h2>#{order.code}</h2>
                    <span className={`badge badge--${status.tone}`}>{status.label}</span>
                  </div>
                  <p>
                    {order.service} · {order.pieces} {order.pieces === 1 ? 'item' : 'items'} ·{' '}
                    {dayOf(order.placedAt)}
                  </p>
                  {timing && <p>{timing}</p>}
                  {order.pendingChange?.canDecide && (
                    <p className="badge badge--amber" style={{ alignSelf: 'flex-start' }}>
                      Shop proposed a change · Tap to reply
                    </p>
                  )}
                  <div>
                    <strong>{formatRupees(order.bill.total)}</strong>
                    {order.status !== 'active' && order.items.some((i) => i.id) && (
                      <button type="button" className="text-button" onClick={() => bookAgain(order)}>
                        Book again
                      </button>
                    )}
                    <button
                      type="button"
                      className="soft-button"
                      onClick={() => navigate(`/orders/${order.code}`)}
                    >
                      {order.status === 'active' ? 'Track order' : 'View details'}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {visible?.length === 0 && (
          <div className="empty">
            <p>No {tab} orders yet.</p>
            <button type="button" className="soft-button" onClick={() => navigate('/items')}>
              Book laundry
            </button>
          </div>
        )}
      </div>
    </main>
  )
}
