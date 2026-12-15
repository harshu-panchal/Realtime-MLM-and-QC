import { useEffect, useState } from 'react'
import { customerApi } from '@modules/customer/services/customerApi'
import { Link, useRouter } from '../routes/router.jsx'
import { useStore } from '../context/store.jsx'
import { useResource } from '../hooks/useResource.js'
import { STAGES } from '../data/data.js'
import { formatRupees, priceCart, shortDate } from '../utils/utils.js'
import Banners from '../components/Banners.jsx'
import Basket from '../components/Basket.jsx'
import Icon from '../components/Icon.jsx'
import WithdrawSheet from '../components/WithdrawSheet.jsx'

// Icons for a shop's categories, by their service type. The categories
// themselves always come from the chosen shop.
const ICONS = {
  'wash-iron': 'washer',
  'dry-clean': 'hanger',
  ironing: 'iron',
  premium: 'star',
}

export default function Home() {
  const { navigate } = useRouter()
  const { customer, catalog, booking, actions } = useStore()
  // The chosen partner shop, once its price list has arrived.
  const shop = booking.shopId && catalog.shop?.id === booking.shopId ? catalog.shop : null
  const orders = useResource('/orders', { interval: 15_000 })
  const wallet = useResource('/wallet')
  const offersRes = useResource('/offers/available')

  const [withdrawing, setWithdrawing] = useState(false)
  const [mainBalance, setMainBalance] = useState(0)

  useEffect(() => {
    let active = true
    customerApi
      .getProfile()
      .then((res) => {
        if (!active) return
        const profile = res?.data?.result ?? res?.data?.data ?? res?.data
        setMainBalance(Number(profile?.walletBalance ?? 0))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const sync = () => orders.reload()
    window.addEventListener('laundry:orders-updated', sync)
    return () => window.removeEventListener('laundry:orders-updated', sync)
  }, [orders.reload])

  const active = orders.data?.orders.filter((o) => o.status === 'active') ?? []
  const order = active[0]
  const basket = priceCart(booking.cart, catalog.services)
  const money = wallet.data?.wallet
  const totalWalletBalance = money ? Number(money.balance || 0) + mainBalance : mainBalance
  const activeOffers = offersRes.data?.applicable ?? []

  // A shop has its own categories, so a general one is matched by service type.
  const book = (category) => {
    // Without a shop there are no categories to book from: choose a shop first.
    if (!shop) return navigate('/shops')
    const own = shop && catalog.shopCategories.find((c) => c.id === category || c.type === category)
    navigate('/items', { onUpdate: () => actions.setBooking({ category: shop ? (own?.id ?? null) : category }) })
  }
  const services = shop
    ? catalog.shopCategories.map((c) => ({
        label: c.label,
        icon: ICONS[c.type] ?? 'washer',
        image: c.imageUrl || '',
        category: c.id,
      }))
    : []

  return (
    <main className="screen home">
      <div className="screen__scroll">
        <div className="home__hero">
          <header className="home__header">
            <button type="button" className="home__bell home__back" aria-label="All laundry shops" onClick={() => navigate('/shops')}>
              <Icon name="back" />
            </button>
            <div>
              <h1>Hi, {customer.name.split(' ')[0]}</h1>
            </div>
            <div className="home__header-actions">
              <button
                type="button"
                className="home__bell"
                aria-label="Change pickup location"
                onClick={() => navigate('/location')}
              >
                <Icon name="pin" size={19} />
              </button>
              <button
                type="button"
                className="home__bell"
                aria-label="Account and updates"
                onClick={() => navigate('/account', { transition: 'fade' })}
              >
                <Icon name="bell" />
              </button>
            </div>
          </header>

          {order ? (
            <Link to={`/orders/${order.code}`} className="order-banner">
              <span className="order-banner__info">
                <span className="order-banner__top">
                  <span>Order #{order.code}</span>
                  <span>Track ›</span>
                </span>
                <strong>
                  {order.awaitingReturnChoice ? 'Ready · Choose delivery or collection' : STAGES[order.stage]}
                  {!order.awaitingReturnChoice && order.deliveryDay && `, delivery on ${shortDate(order.deliveryDay)}`}
                </strong>
                <span
                  className="order-banner__progress"
                  role="progressbar"
                  aria-label="Order progress"
                  aria-valuemin={0}
                  aria-valuemax={STAGES.length}
                  aria-valuenow={order.stage + 1}
                >
                  {STAGES.map((stage, i) => (
                    <span key={stage} className={i <= order.stage ? 'is-done' : undefined} />
                  ))}
                </span>
              </span>
              <Basket className="order-banner__art" />
            </Link>
          ) : (
            <Link to="/items" className="order-banner">
              <span className="order-banner__info">
                <span className="order-banner__top">
                  {orders.data ? 'No active orders' : 'Checking your orders'}
                </span>
                <strong>Book your next pickup ›</strong>
              </span>
              <Basket className="order-banner__art" />
            </Link>
          )}
        </div>

        {order?.awaitingReturnChoice && (
          <Link to={`/orders/${order.code}`} className="resume-card">
            <span>
              <strong>Clothes ready · Order #{order.code}</strong>
              <small>Choose driver delivery or collect from seller</small>
            </span>
            <span>Choose ›</span>
          </Link>
        )}

        {active.length > 1 && (
          <Link to="/orders" className="more-orders">
            +{active.length - 1} more active {active.length === 2 ? 'order' : 'orders'} ›
          </Link>
        )}

        {basket.count > 0 && (
          <Link to="/items" className="resume-card">
            <span>
              <strong>Finish your booking</strong>
              <small>
                {basket.count} {basket.count === 1 ? 'item' : 'items'} · {formatRupees(basket.subtotal)}
              </small>
            </span>
            <span>Continue ›</span>
          </Link>
        )}

        <div className="section-head">
          <h2>{shop ? shop.name : 'Book a service'}</h2>
          <button type="button" className="text-button" onClick={() => navigate('/shops')}>
            Change shop
          </button>
        </div>

        {!shop && (
          <button type="button" className="primary-button" onClick={() => navigate('/shops')}>
            Choose a laundry shop
          </button>
        )}

        <div className="services">
          {services.map((service) => (
            <button type="button" key={service.category} onClick={() => book(service.category)}>
              {service.image ? (
                <img className="services__image" src={service.image} alt="" />
              ) : (
                <Icon name={service.icon} size={26} />
              )}
              {service.label}
            </button>
          ))}
        </div>

        <Banners onSelect={book} />

        <Link to="/offers" className="offers-entry">
          <span className="offers-entry__icon">
            <Icon name="tag" size={20} />
          </span>
          <div>
            <strong>Offers &amp; Coupons</strong>
            <p>
              {activeOffers.length > 0
                ? `${activeOffers.length} active offer${activeOffers.length === 1 ? '' : 's'} available${activeOffers[0]?.code ? ` · Try ${activeOffers[0].code}` : ''}`
                : 'View promo codes & laundry deals'}
            </p>
          </div>
          <span className="offers-entry__cta">View ›</span>
        </Link>

        <div className="home__stats">
          <section
            className="card home__stat"
            role="button"
            tabIndex={0}
            onClick={() => navigate('/wallet')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                navigate('/wallet')
              }
            }}
            style={{ cursor: 'pointer' }}
          >
            <div>
              <p>Wallet balance</p>
              <strong>{money || mainBalance > 0 ? formatRupees(totalWalletBalance) : '–'}</strong>
            </div>
            <button
              type="button"
              className="text-button"
              disabled={!money}
              onClick={(e) => {
                e.stopPropagation()
                setWithdrawing(true)
              }}
            >
              Withdraw ›
            </button>
          </section>
        </div>

        <button type="button" className="primary-button home__cta" onClick={() => navigate('/items')}>
          Book laundry
        </button>
      </div>

      {money && (
        <WithdrawSheet
          open={withdrawing}
          wallet={money}
          onDone={wallet.reload}
          onClose={() => setWithdrawing(false)}
        />
      )}
    </main>
  )
}
