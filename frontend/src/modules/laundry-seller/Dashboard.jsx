import { useCallback, useEffect, useState } from 'react'
import ShopForm from './ShopForm.jsx'
import Documents from './Documents.jsx'
import Earnings from './Earnings.jsx'

const TABS = [
  ['catalog', 'Categories'],
  ['orders', 'Orders'],
  ['earnings', 'Earnings'],
  ['shop', 'Shop'],
]

export default function Dashboard({ data, act, request }) {
  const [tab, setTab] = useState('catalog')
  const { shop, pricingModels, serviceTypes } = data

  return (
    <>
      <nav className="ls-tabs">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === 'catalog' && (
        <Catalog shop={shop} pricingModels={pricingModels} serviceTypes={serviceTypes} act={act} />
      )}
      {tab === 'orders' && <Orders request={request} />}
      {tab === 'earnings' && <Earnings shop={shop} act={act} request={request} />}
      {tab === 'shop' && (
        <>
          <section className="ls-card ls-line">
            <div>
              <strong>{shop.open ? 'Taking orders' : 'Closed'}</strong>
              <p className="ls-muted">
                {shop.open ? 'Customers in your zone can book you.' : 'Customers do not see your shop.'}
              </p>
            </div>
            <button
              type="button"
              className="ls-soft"
              onClick={() => act('/me/open', { method: 'PATCH', body: { open: !shop.open } })}
            >
              {shop.open ? 'Close shop' : 'Open shop'}
            </button>
          </section>
          <p className="ls-muted">Changing the shop name or location sends it for approval again.</p>
          <ShopForm shop={shop} act={act} />
          <Documents shop={shop} act={act} />
        </>
      )}
    </>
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

  const addCategory = async (event) => {
    event.preventDefault()
    if (await act('/categories', { method: 'POST', body: { name, type } })) {
      setName('')
      setType('')
    }
  }

  return (
    <>
      <form className="ls-card ls-form" onSubmit={addCategory}>
        <input
          required
          minLength={2}
          maxLength={40}
          aria-label="New category name"
          placeholder="New category, e.g. Dry clean"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <TypeSelect serviceTypes={serviceTypes} value={type} onChange={(e) => setType(e.target.value)} />
        <p className="ls-muted">Offers for this service type apply to the category.</p>
        <button type="submit" className="ls-primary">
          Add category
        </button>
      </form>
      {shop.categories.length === 0 && (
        <p className="ls-muted">Add a category and its items. Customers see your shop once it has an item on sale.</p>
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
        <h2>{category.name}</h2>
        <button
          type="button"
          className="ls-link ls-danger"
          onClick={() => {
            if (window.confirm(`Remove ${category.name} and its items?`)) act(path, { method: 'DELETE' })
          }}
        >
          Remove
        </button>
      </div>
      <TypeSelect
        serviceTypes={serviceTypes}
        value={category.type}
        onChange={(e) => act(path, { method: 'PATCH', body: { type: e.target.value } })}
      />
      <ul>
        {category.items.map((entry) => (
          <li key={entry.id} className="ls-line">
            <div>
              <strong>{entry.name}</strong>
              <p className="ls-muted">
                ₹{entry.price} · {pricingModels[entry.pricingModel]}
                {!entry.available && ' · Not on sale'}
              </p>
            </div>
            <div className="ls-actions">
              <button type="button" className="ls-link" onClick={() => editPrice(entry)}>
                Price
              </button>
              <button
                type="button"
                className="ls-link"
                onClick={() =>
                  act(`${path}/items/${entry.id}`, { method: 'PATCH', body: { available: !entry.available } })
                }
              >
                {entry.available ? 'Pause' : 'Resume'}
              </button>
              <button
                type="button"
                className="ls-link ls-danger"
                onClick={() => act(`${path}/items/${entry.id}`, { method: 'DELETE' })}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      <form className="ls-form" onSubmit={addItem}>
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
        <button type="submit" className="ls-soft">
          Add item
        </button>
      </form>
    </section>
  )
}

function Orders({ request }) {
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
  return (
    <>
      {error && <p className="ls-error">{error}</p>}
      {!orders && !error && <p className="ls-muted">Loading…</p>}
      {orders?.length === 0 && <p className="ls-muted">No orders yet.</p>}
      {orders?.map((order) => (
        <section key={order.code} className="ls-card">
          <div className="ls-line">
            <h2>#{order.code}</h2>
            <strong>₹{order.subtotal}</strong>
          </div>
          <p>
            {order.status} · {order.customerName}
          </p>
          <p>{order.items.map((i) => `${i.qty} × ${i.name}`).join(', ')}</p>
          <p className="ls-muted">
            Pickup {order.pickupDay} · Delivery {order.deliveryDay}
          </p>
          {order.instructions && <p className="ls-muted">“{order.instructions}”</p>}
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
