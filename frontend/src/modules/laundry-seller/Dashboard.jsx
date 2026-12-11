import { useCallback, useEffect, useState } from 'react'
import { ClipboardList, LayoutGrid, Pause, Pencil, Play, Plus, Shirt, Truck, UserRound, Wallet, X } from 'lucide-react'
import Earnings from './Earnings.jsx'
import Profile from './Profile.jsx'
import Avatar from './Avatar.jsx'
import ServiceForm from './ServiceForm.jsx'
import Orders from './Orders.jsx'
import Drivers from './Drivers.jsx'
import SellerNotifications from './SellerNotifications.jsx'
import useOrders from './useOrders.js'

const TABS = [
  ['services', 'Services', LayoutGrid],
  ['orders', 'Orders', ClipboardList],
  ['drivers', 'Drivers', Truck],
  ['earnings', 'Earnings', Wallet],
  ['profile', 'Profile', UserRound],
]

export default function Dashboard({ data, act, request, error, onLogout }) {
  const { shop } = data
  const [services, setServices] = useState([])
  const [legacyCategories, setLegacyCategories] = useState(() => shop.categories ?? [])
  const [loadingServices, setLoadingServices] = useState(true)
  const [servicesError, setServicesError] = useState('')
  const [tab, setTab] = useState(() =>
    shop.categories.some((c) => c.items.some((i) => i.available)) ? 'orders' : 'services',
  )
  const orders = useOrders(request, tab === 'orders')

  const refreshServices = useCallback(async () => {
    setServicesError('')
    try {
      const res = await request('/services')
      setServices(res?.services ?? [])
      if (res?.legacyCategories) setLegacyCategories(res.legacyCategories)
    } catch (err) {
      setServicesError(err.message)
    } finally {
      setLoadingServices(false)
    }
  }, [request])

  useEffect(() => {
    refreshServices()
  }, [refreshServices])

  return (
    <div className="ls-shell">
      <header className="ls-topbar">
        <div className="ls-topbar__in">
          <button type="button" aria-label="Open profile" onClick={() => setTab('profile')}>
            <Avatar shop={shop} />
          </button>
          <div className="ls-topbar__name">
            <h1>{shop.name}</h1>
            <p>{shop.zone ? `Zone: ${shop.zone}` : shop.phone}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={shop.open}
            aria-label={shop.open ? 'Shop is open, tap to close' : 'Shop is closed, tap to open'}
            className="ls-topbar__toggle"
            onClick={() => act('/me/open', { method: 'PATCH', body: { open: !shop.open } })}
          >
            <span className={`ls-badge ls-badge--${shop.open ? 'green' : 'grey'}`}>
              {shop.open ? 'Open' : 'Closed'}
            </span>
            <span className="ls-switch ls-switch--light" aria-hidden="true" />
          </button>
          <SellerNotifications request={request} onOpenOrders={() => setTab('orders')} />
        </div>
      </header>

      <nav className="ls-nav" aria-label="Sections">
        {/* The two variables tell the CSS where to slide the notch and circle. */}
        <div
          className="ls-nav__bar"
          style={{ '--tabs': TABS.length, '--active': TABS.findIndex(([id]) => id === tab) }}
        >
          <span className="ls-nav__cursor" aria-hidden="true">
            <svg className="ls-nav__notch" width="78" height="28" viewBox="0 0 78 28">
              <path d="M0 0H78V.5C70 .5 65.5 4 64 9.5C61 20 51.5 27.5 39 27.5S17 20 14 9.5C12.5 4 8 .5 0 .5Z" />
              <path d="M0 .5C8 .5 12.5 4 14 9.5C17 20 26.5 27.5 39 27.5S61 20 64 9.5C65.5 4 70 .5 78 .5" />
            </svg>
            <span className="ls-nav__bubble" />
          </span>
          {TABS.map(([id, label, Icon]) => (
            <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
              <span className="ls-nav__icon">
                <Icon size={24} strokeWidth={1.8} />
              </span>
              {label}
              {id === 'orders' && orders.unseen > 0 && <b className="ls-count">{orders.unseen}</b>}
            </button>
          ))}
        </div>
      </nav>

      <main className="ls-page">
        {error && (
          <p className="ls-alert" role="alert">
            {error}
          </p>
        )}
        {tab === 'services' && (
          <ServicesCatalog
            services={services}
            legacyCategories={legacyCategories}
            loading={loadingServices}
            error={servicesError}
            onReload={refreshServices}
            onServicesChange={setServices}
            request={request}
          />
        )}
        {orders.unseen > 0 && tab !== 'orders' && (
          <button type="button" className="ls-info ls-newbar" onClick={() => setTab('orders')}>
            {orders.unseen} new {orders.unseen === 1 ? 'order' : 'orders'}. Tap to view.
          </button>
        )}
        {tab !== 'orders' &&
          (() => {
            // null until the first load (or while it keeps failing): nothing to count yet.
            const loaded = orders.orders ?? []
            const pendingRequests = loaded.filter((o) => o.pendingChange?.canDecide).length
            const awaitAccept = loaded.filter(
              (o) => o.status !== 'Cancelled' && !o.legacy && !o.accepted && o.stage === 0,
            ).length
            return (
              <>
                {pendingRequests > 0 && (
                  <button type="button" className="ls-note ls-newbar" onClick={() => setTab('orders')}>
                    {pendingRequests} customer change {pendingRequests === 1 ? 'request' : 'requests'} waiting for reply.
                    Tap to review.
                  </button>
                )}
                {awaitAccept > 0 && orders.unseen === 0 && (
                  <button type="button" className="ls-info ls-newbar" onClick={() => setTab('orders')}>
                    {awaitAccept} {awaitAccept === 1 ? 'booking awaits' : 'bookings await'} acceptance. Tap to confirm.
                  </button>
                )}
              </>
            )
          })()}
        {tab === 'orders' && (
          <Orders request={request} {...orders} commissionHold={shop.commissionHold} onGoToEarnings={() => setTab('earnings')} />
        )}
        {tab === 'drivers' && <Drivers request={request} />}
        {tab === 'earnings' && <Earnings request={request} shop={shop} />}
        {tab === 'profile' && <Profile shop={shop} act={act} request={request} onLogout={onLogout} />}
      </main>
    </div>
  )
}

function ServicesCatalog({
  services,
  legacyCategories,
  loading,
  error,
  onReload,
  onServicesChange,
  request,
}) {
  // null | { mode: 'add' } | { mode: 'edit', service }
  const [formState, setFormState] = useState(null)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [togglingId, setTogglingId] = useState('')

  const categoriesUsed = [
    ...new Map(services.map((s) => [s.categoryId, { id: s.categoryId, name: s.categoryName }])).values(),
  ]
  const visible =
    categoryFilter === 'all' ? services : services.filter((s) => s.categoryId === categoryFilter)

  const handleSaved = (response, successText) => {
    if (response?.services) onServicesChange(response.services)
    else onReload()
    setFormState(null)
    setActionError('')
    setNotice(successText)
  }

  const toggleStatus = async (service) => {
    setTogglingId(service.id)
    setActionError('')
    setNotice('')
    const nextStatus = service.status === 'active' ? 'inactive' : 'active'
    try {
      const response = await request(`/services/${service.id}`, {
        method: 'PUT',
        body: { status: nextStatus },
      })
      if (response?.services) onServicesChange(response.services)
      else onReload()
      setNotice(`${service.itemName} ${nextStatus === 'active' ? 'activated' : 'paused'}`)
    } catch (err) {
      setActionError(err.message)
    } finally {
      setTogglingId('')
    }
  }

  return (
    <>
      <div className="ls-stats ls-stats--three">
        {[
          ['Services', services.length],
          ['Active', services.filter((s) => s.status === 'active').length],
          ['Categories', categoriesUsed.length],
        ].map(([label, value]) => (
          <div key={label} className="ls-card">
            <strong>{value}</strong>
            <span className="ls-muted">{label}</span>
          </div>
        ))}
      </div>

      <div className="ls-line">
        <h2>Your services</h2>
        <button
          type="button"
          className={formState ? 'ls-ghost' : 'ls-primary'}
          onClick={() => {
            setNotice('')
            setActionError('')
            setFormState(formState ? null : { mode: 'add' })
          }}
        >
          {formState ? <X size={16} /> : <Plus size={16} />}
          {formState ? 'Close' : 'Add Service'}
        </button>
      </div>

      {notice && (
        <p className="ls-success" role="status">
          {notice}
        </p>
      )}
      {(error || actionError) && (
        <p className="ls-alert" role="alert">
          {actionError || error}
        </p>
      )}

      {formState && (
        <ServiceForm
          key={formState.mode === 'edit' ? formState.service.id : 'new'}
          editing={formState.mode === 'edit' ? formState.service : null}
          request={request}
          onSaved={handleSaved}
          onCancel={() => setFormState(null)}
        />
      )}

      {categoriesUsed.length > 1 && (
        <div className="ls-chips" role="group" aria-label="Filter by category">
          <button
            type="button"
            aria-pressed={categoryFilter === 'all'}
            onClick={() => setCategoryFilter('all')}
          >
            All ({services.length})
          </button>
          {categoriesUsed.map((cat) => (
            <button
              key={cat.id}
              type="button"
              aria-pressed={categoryFilter === cat.id}
              onClick={() => setCategoryFilter(cat.id)}
            >
              {cat.name}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="ls-card ls-center">
          <span className="ls-spinner" role="status" aria-label="Loading services" />
        </div>
      ) : visible.length === 0 ? (
        <div className="ls-card ls-empty">
          <span className="ls-empty__icon">
            <Shirt size={26} />
          </span>
          <p>
            No services added yet. Tap <strong>Add Service</strong> and choose an admin-configured category
            and subcategory.
          </p>
        </div>
      ) : (
        <section className="ls-card">
          <ul>
            {visible.map((service, index) => {
              const parentDeactivated =
                service.categoryStatus !== 'active' || service.subcategoryStatus !== 'active'
              return (
                <li key={service.id} className={index > 0 ? 'ls-line ls-divided' : 'ls-line'}>
                  <div>
                    <strong>{service.itemName}</strong>
                    <p className="ls-muted">
                      <span className="ls-price">₹{service.price}</span> · {service.categoryName || 'Category'} →{' '}
                      {service.subcategoryName || 'Subcategory'}
                    </p>
                    <div className="ls-badges ls-badges--start">
                      {service.status !== 'active' && (
                        <span className="ls-badge ls-badge--grey">Paused</span>
                      )}
                      {parentDeactivated && (
                        <span className="ls-badge ls-badge--amber">
                          {service.categoryStatus !== 'active' ? 'Category Inactive' : 'Subcategory Inactive'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="ls-actions">
                    <button
                      type="button"
                      className="ls-icon"
                      aria-label={`Edit ${service.itemName}`}
                      onClick={() => {
                        setNotice('')
                        setActionError('')
                        setFormState({ mode: 'edit', service })
                      }}
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      type="button"
                      className="ls-icon"
                      disabled={togglingId === service.id}
                      aria-label={`${service.status === 'active' ? 'Pause' : 'Activate'} ${service.itemName}`}
                      onClick={() => toggleStatus(service)}
                    >
                      {service.status === 'active' ? <Pause size={16} /> : <Play size={16} />}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {legacyCategories.length > 0 && (
        <section className="ls-card">
          <div className="ls-line">
            <h2>Legacy Categories</h2>
            <span className="ls-badge ls-badge--grey">Read-only</span>
          </div>
          <p className="ls-muted">
            Existing items from your previous menu are preserved until migrated or replaced.
          </p>
          <ul>
            {legacyCategories.map((cat) => (
              <li key={cat.id} className="ls-divided">
                <strong>{cat.name}</strong>
                <p className="ls-muted">
                  {(cat.items ?? []).map((i) => `${i.name} (₹${i.price})`).join(', ') || 'No items'}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
