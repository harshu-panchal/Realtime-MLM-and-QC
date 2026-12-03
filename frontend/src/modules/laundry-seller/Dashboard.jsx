import { useCallback, useEffect, useState } from 'react'
import { ClipboardList, LayoutGrid, Pause, Pencil, Play, Plus, Shirt, Trash2, UserRound, Wallet, X } from 'lucide-react'
import Earnings from './Earnings.jsx'
import Profile from './Profile.jsx'
import Avatar from './Avatar.jsx'

const TABS = [
  ['catalog', 'Categories', LayoutGrid],
  ['orders', 'Orders', ClipboardList],
  ['earnings', 'Earnings', Wallet],
  ['profile', 'Profile', UserRound],
]

export default function Dashboard({ data, act, request, error, onLogout }) {
  const [tab, setTab] = useState('catalog')
  const { shop, pricingModels, serviceTypes } = data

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
          <span className={`ls-badge ls-badge--${shop.open ? 'green' : 'grey'}`}>{shop.open ? 'Open' : 'Closed'}</span>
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
        {tab === 'catalog' && (
          <Catalog shop={shop} pricingModels={pricingModels} serviceTypes={serviceTypes} act={act} />
        )}
        {tab === 'orders' && <Orders request={request} />}
        {tab === 'earnings' && <Earnings request={request} />}
        {tab === 'profile' && <Profile shop={shop} act={act} onLogout={onLogout} />}
      </main>
    </div>
  )
}

function TypeSelect({ serviceTypes, ...props }) {
  return (
    <select required aria-label="Service type" {...props}>
      <option value="" disabled>
        Service type
      </option>
      {Object.entries(serviceTypes).map(([id, label]) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
  )
}

function Catalog({ shop, pricingModels, serviceTypes, act }) {
  const [name, setName] = useState('')
  const [type, setType] = useState('')
  const [adding, setAdding] = useState(false)

  const addCategory = async (event) => {
    event.preventDefault()
    if (await act('/categories', { method: 'POST', body: { name, type } })) {
      setName('')
      setType('')
      setAdding(false)
    }
  }

  const items = shop.categories.flatMap((c) => c.items)

  return (
    <>
      <div className="ls-stats ls-stats--three">
        {[
          ['Categories', shop.categories.length],
          ['Items', items.length],
          ['On sale', items.filter((i) => i.available).length],
        ].map(([label, value]) => (
          <div key={label} className="ls-card">
            <strong>{value}</strong>
            <span className="ls-muted">{label}</span>
          </div>
        ))}
      </div>

      <div className="ls-line">
        <h2>Your menu</h2>
        <button type="button" className={adding ? 'ls-soft' : 'ls-primary'} onClick={() => setAdding(!adding)}>
          {adding ? <X size={16} /> : <Plus size={16} />}
          {adding ? 'Cancel' : 'Category'}
        </button>
      </div>

      {adding && (
        <form className="ls-card ls-form" onSubmit={addCategory}>
          <label>
            Category name
            <input
              required
              autoFocus
              minLength={2}
              maxLength={40}
              placeholder="e.g. Curtains"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Service type
            <TypeSelect serviceTypes={serviceTypes} value={type} onChange={(e) => setType(e.target.value)} />
          </label>
          <p className="ls-muted">Offers for this service type apply to the category.</p>
          <button type="submit" className="ls-primary">
            Add category
          </button>
        </form>
      )}
      {shop.categories.length === 0 && (
        <div className="ls-card ls-empty">
          <Shirt size={32} />
          <p>Add a category and its items. Customers see your shop once it has an item on sale.</p>
        </div>
      )}
      {shop.categories.map((category) => (
        <Category
          key={category.id}
          category={category}
          pricingModels={pricingModels}
          serviceTypes={serviceTypes}
          act={act}
        />
      ))}
    </>
  )
}

const EMPTY_ITEM = { name: '', price: '', pricingModel: 'piece' }

function Category({ category, pricingModels, serviceTypes, act }) {
  const [item, setItem] = useState(EMPTY_ITEM)
  const [adding, setAdding] = useState(category.items.length === 0)
  const path = `/categories/${category.id}`
  const bind = (field) => ({
    value: item[field],
    onChange: (e) => setItem((i) => ({ ...i, [field]: e.target.value })),
  })

  const addItem = async (event) => {
    event.preventDefault()
    if (await act(`${path}/items`, { method: 'POST', body: item })) setItem(EMPTY_ITEM)
  }

  const editPrice = (entry) => {
    const price = window.prompt(`New price for ${entry.name} (₹)`, entry.price)
    if (price !== null) act(`${path}/items/${entry.id}`, { method: 'PATCH', body: { price } })
  }

  return (
    <section className="ls-card">
      <div className="ls-line">
        <div>
          <h2>{category.name}</h2>
          <span className="ls-muted">
            {category.items.length} {category.items.length === 1 ? 'item' : 'items'}
          </span>
        </div>
        <button
          type="button"
          className="ls-icon ls-icon--danger"
          aria-label={`Remove ${category.name}`}
          onClick={() => {
            if (window.confirm(`Remove ${category.name} and its items?`)) act(path, { method: 'DELETE' })
          }}
        >
          <Trash2 size={17} />
        </button>
      </div>
      <TypeSelect
        serviceTypes={serviceTypes}
        value={category.type}
        onChange={(e) => act(path, { method: 'PATCH', body: { type: e.target.value } })}
      />
      <ul>
        {category.items.map((entry) => (
          <li key={entry.id} className="ls-line ls-divided">
            <div>
              <strong>{entry.name}</strong>
              <p className="ls-muted">
                <span className="ls-price">₹{entry.price}</span> · {pricingModels[entry.pricingModel]}
              </p>
              {!entry.available && <span className="ls-badge ls-badge--grey">Not on sale</span>}
            </div>
            <div className="ls-actions">
              <button type="button" className="ls-icon" aria-label={`Change price of ${entry.name}`} onClick={() => editPrice(entry)}>
                <Pencil size={16} />
              </button>
              <button
                type="button"
                className="ls-icon"
                aria-label={`${entry.available ? 'Pause' : 'Resume'} ${entry.name}`}
                onClick={() =>
                  act(`${path}/items/${entry.id}`, { method: 'PATCH', body: { available: !entry.available } })
                }
              >
                {entry.available ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button
                type="button"
                className="ls-icon ls-icon--danger"
                aria-label={`Delete ${entry.name}`}
                onClick={() => {
                  if (window.confirm(`Delete ${entry.name}?`)) act(`${path}/items/${entry.id}`, { method: 'DELETE' })
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </li>
        ))}
      </ul>
      {adding ? (
        <form className="ls-form ls-additem" onSubmit={addItem}>
          <input required minLength={2} maxLength={60} aria-label="Item name" placeholder="Item name" {...bind('name')} />
          <div className="ls-row">
            <input required type="number" min={1} max={100000} step={1} aria-label="Price" placeholder="Price ₹" {...bind('price')} />
            <select aria-label="Pricing" {...bind('pricingModel')}>
              {Object.entries(pricingModels).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="ls-row">
            <button type="button" className="ls-ghost" onClick={() => setAdding(false)}>
              Close
            </button>
            <button type="submit" className="ls-primary">
              Add item
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="ls-soft" onClick={() => setAdding(true)}>
          <Plus size={16} /> Add item
        </button>
      )}
    </section>
  )
}

const dayLabel = (day) =>
  day ? new Date(`${day}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '–'

const DELIVERED = 6
const isDone = (order) => order.status === 'Cancelled' || order.stage === DELIVERED

function Orders({ request }) {
  const [done, setDone] = useState(false)
  const [state, setState] = useState({ orders: null, error: '' })

  const load = useCallback(async () => {
    try {
      const { orders } = await request('/orders')
      setState({ orders, error: '' })
    } catch (err) {
      setState((s) => ({ ...s, error: err.message }))
    }
  }, [request])

  const advance = async (order) => {
    try {
      await request(`/orders/${order.code}/advance`, { method: 'POST', body: { from: order.stage } })
    } catch (err) {
      window.alert(err.message)
    }
    load()
  }

  useEffect(() => {
    load()
    const timer = setInterval(load, 20_000)
    return () => clearInterval(timer)
  }, [load])

  const { orders, error } = state
  const shown = orders?.filter((order) => isDone(order) === done)
  return (
    <>
      <div className="ls-segment" role="group" aria-label="Orders">
        {[
          [false, 'Active'],
          [true, 'Completed'],
        ].map(([value, label]) => (
          <button key={label} type="button" aria-pressed={done === value} onClick={() => setDone(value)}>
            {label}
            {orders && ` (${orders.filter((o) => isDone(o) === value).length})`}
          </button>
        ))}
      </div>
      {error && <p className="ls-alert">{error}</p>}
      {!orders && !error && <span className="ls-spinner" role="status" aria-label="Loading" />}
      {shown?.length === 0 && (
        <div className="ls-card ls-empty">
          <ClipboardList size={32} />
          <p>{done ? 'No completed orders yet.' : 'No active orders right now.'}</p>
        </div>
      )}
      {shown?.map((order) => (
        <section key={order.code} className="ls-card">
          <div className="ls-line">
            <div>
              <h2>#{order.code}</h2>
              <span className="ls-muted">{order.customerName}</span>
            </div>
            <span className={`ls-badge ls-badge--${order.status === 'Cancelled' ? 'red' : order.stage === DELIVERED ? 'green' : 'blue'}`}>
              {order.status}
            </span>
          </div>
          {order.status !== 'Cancelled' && (
            <div className="ls-progress" aria-hidden="true">
              {Array.from({ length: DELIVERED + 1 }, (_, i) => (
                <span key={i} className={i <= order.stage ? 'is-done' : undefined} />
              ))}
            </div>
          )}
          <ul className="ls-lines">
            {order.items.map((item) => (
              <li key={item.name} className="ls-line">
                <span>{item.name}</span>
                <span className="ls-muted">× {item.qty}</span>
              </li>
            ))}
          </ul>
          {order.instructions && <p className="ls-note">“{order.instructions}”</p>}
          <div className="ls-line ls-divided">
            <span className="ls-muted">
              Pickup {dayLabel(order.pickupDay)} · Delivery {dayLabel(order.deliveryDay)}
            </span>
            <strong>₹{order.subtotal}</strong>
          </div>
          {order.next && (
            <button type="button" className="ls-primary" onClick={() => advance(order)}>
              {order.next}
            </button>
          )}
        </section>
      ))}
    </>
  )
}
