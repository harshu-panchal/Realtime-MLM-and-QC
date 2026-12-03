import { useEffect, useRef, useState } from 'react'
import { Link, useRouter } from '../routes/router.jsx'
import { useArea, useDefaultAddress, useStore } from '../context/store.jsx'
import { CATEGORIES } from '../data/data.js'
import { formatRupees, priceCart } from '../utils/utils.js'
import FlowHeader from '../components/FlowHeader.jsx'
import Icon from '../components/Icon.jsx'
import { useToast } from '../components/Toast.jsx'

export default function Items() {
  const { navigate } = useRouter()
  const { booking, catalog, customer, actions, reload, request } = useStore()
  const showToast = useToast()
  const defaultAddress = useDefaultAddress()
  const area = useArea(
    customer.addresses.find((a) => a.id === booking.addressId) ?? defaultAddress,
  )
  const activeChip = useRef(null)
  const [categoryOffers, setCategoryOffers] = useState([])

  // Fetches the latest prices each time the list is opened.
  useEffect(() => {
    reload()
  }, [reload])

  const sold = (catalog.shopCategories ?? CATEGORIES).filter((c) =>
    catalog.services.some((s) => s.category === c.id),
  )
  // The list for a newly chosen shop is still on its way.
  const switching = (catalog.shop?.id ?? null) !== (booking.shopId ?? null)
  const category = sold.find((c) => c.id === booking.category) ?? sold[0]
  const { count, subtotal } = priceCart(booking.cart, catalog.services)
  const short = area.minOrder - subtotal

  useEffect(() => {
    activeChip.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [category?.id])

  // Fetch only offers relevant to the currently selected laundry service category.
  useEffect(() => {
    if (!category?.id) return
    let cancelled = false
    // A shop's category is matched to offers by its service type.
    request(`/offers/available?category=${encodeURIComponent(category.type ?? category.id)}&onlyRelevant=true`)
      .then((res) => {
        if (cancelled) return
        const all = [...(res?.applicable ?? []), ...(res?.nonApplicable ?? [])]
        // Prefer service-specific offers for this category; fallback to global offers matching it.
        const specific = all.filter((o) => !o.applyToAllServices)
        setCategoryOffers(specific.length ? specific : all)
      })
      .catch(() => {
        if (!cancelled) setCategoryOffers([])
      })
    return () => {
      cancelled = true
    }
  }, [category?.id, category?.type, request])

  return (
    <main className="screen">
      <FlowHeader title="Choose items" subtitle={catalog.shop?.name} step={1} fallback="/home" />

      <div className="chips" role="group" aria-label="Service type">
        {sold.map((c) => (
          <button
            key={c.id}
            ref={c.id === category.id ? activeChip : null}
            type="button"
            aria-pressed={c.id === category.id}
            onClick={() => actions.setBooking({ category: c.id })}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="screen__scroll">
        {switching ? (
          <p className="muted">Loading the price list…</p>
        ) : !category ? (
          <div className="empty">
            <p>No services are available right now. Please check back soon.</p>
          </div>
        ) : (
          <>
            {category.note && <p className="muted items__note">{category.note}</p>}
            {categoryOffers.length > 0 && (
              <section className="service-offers" aria-label={`Offers for ${category.label}`}>
                <div className="service-offers__head">
                  <span>
                    <Icon name="tag" size={14} /> Offers for {category.label}
                  </span>
                  <Link to="/offers">View all ›</Link>
                </div>
                <div className="service-offers__track">
                  {categoryOffers.map((offer) => {
                    const selected = Boolean(offer.code && booking.couponCode === offer.code)
                    return (
                      <button
                        key={offer.id}
                        type="button"
                        className={`service-offer-pill${selected ? ' is-selected' : ''}`}
                        onClick={() => {
                          if (offer.code) {
                            actions.setBooking({ couponCode: offer.code, removeOffer: false })
                            showToast(`Coupon ${offer.code} selected for checkout`)
                          } else {
                            actions.setBooking({ couponCode: '', removeOffer: false })
                            showToast(`${offer.name} auto-applies at checkout`)
                          }
                        }}
                      >
                        <strong>{offer.code || 'AUTO'}</strong>
                        <span>
                          {offer.discountType === 'flat'
                            ? `₹${offer.value} off`
                            : offer.discountType === 'buy_x_get_y'
                              ? `Buy ${offer.buyXGetY?.buyQty} Get ${offer.buyXGetY?.getQty}`
                              : `${offer.value}% off`}
                          {offer.maxDiscount ? ` (max ₹${offer.maxDiscount})` : ''}
                        </span>
                        <small>{selected ? 'Selected ✓' : 'Tap to apply'}</small>
                      </button>
                    )
                  })}
                </div>
              </section>
            )}
            <ul className="items" key={category.id}>
              {catalog.services
                .filter((item) => item.category === category.id)
                .map((item) => {
                  const qty = booking.cart[item.id] ?? 0
                  return (
                    <li key={item.id} className="card item">
                      <div>
                        <h2>{item.name}</h2>
                        <p className="item__price">
                          <strong>{formatRupees(item.price)}</strong> / {item.unit}
                        </p>
                      </div>
                      {qty > 0 ? (
                        <div className="stepper">
                          <button
                            type="button"
                            aria-label={`Remove one ${item.name}`}
                            onClick={() => actions.setQuantity(item.id, qty - 1)}
                          >
                            −
                          </button>
                          <output aria-label={`${item.name} quantity`}>{qty}</output>
                          <button
                            type="button"
                            aria-label={`Add one ${item.name}`}
                            onClick={() => actions.setQuantity(item.id, qty + 1)}
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="item__add"
                          aria-label={`Add ${item.name}`}
                          onClick={() => actions.setQuantity(item.id, 1)}
                        >
                          Add
                        </button>
                      )}
                    </li>
                  )
                })}
            </ul>
          </>
        )}
      </div>

      <footer className="screen__footer">
        <button
          type="button"
          className="primary-button cart-bar"
          disabled={count === 0 || short > 0}
          onClick={() => navigate('/schedule')}
        >
          {count === 0 ? (
            'Add items to continue'
          ) : short > 0 ? (
            `Add ${formatRupees(short)} more to continue`
          ) : (
            <>
              <span>
                <small>
                  {count} {count === 1 ? 'item' : 'items'} selected
                </small>
                {formatRupees(subtotal)}
              </span>
              <span>Schedule pickup ›</span>
            </>
          )}
        </button>
      </footer>
    </main>
  )
}
