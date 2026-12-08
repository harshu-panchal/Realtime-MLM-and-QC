import { useState } from 'react'
import { Link, useRouter } from '../routes/router.jsx'
import { useDefaultAddress, useStore } from '../context/store.jsx'
import { useResource } from '../hooks/useResource.js'
import { STAGES } from '../data/data.js'
import { formatRupees, priceCart, shareInvite, shortDate } from '../utils/utils.js'
import Banners from '../components/Banners.jsx'
import Basket from '../components/Basket.jsx'
import Icon from '../components/Icon.jsx'
import WithdrawSheet from '../components/WithdrawSheet.jsx'
import { useToast } from '../components/Toast.jsx'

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
  const referrals = useResource('/referrals')
  const offersRes = useResource('/offers/available')
  const address = useDefaultAddress()

  const showToast = useToast()
  const [withdrawing, setWithdrawing] = useState(false)

  const active = orders.data?.orders.filter((o) => o.status === 'active') ?? []
  const order = active[0]
  const basket = priceCart(booking.cart, catalog.services)
  const money = wallet.data?.wallet
  const team = referrals.data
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
              <p>{address ? `Pickup from ${address.label}, ${address.area}` : 'Book your first pickup'}</p>
            </div>
            <button
              type="button"
              className="home__bell"
              aria-label="Account and updates"
              onClick={() => navigate('/account', { transition: 'fade' })}
            >
              <Icon name="bell" />
            </button>
          </header>

          {order ? (
            <Link to={`/orders/${order.code}`} className="order-banner">
              <span className="order-banner__info">
                <span className="order-banner__top">
                  <span>Order #{order.code}</span>
                  <span>Track ›</span>
                </span>
                <strong>
                  {STAGES[order.stage]}
                  {order.deliveryDay && `, delivery on ${shortDate(order.deliveryDay)}`}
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
              <Icon name={service.icon} size={26} />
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
          <section className="card home__stat">
            <p>Wallet balance</p>
            <strong>{money ? formatRupees(money.balance) : '–'}</strong>
            <button
              type="button"
              className="text-button"
              disabled={!money}
              onClick={() => setWithdrawing(true)}
            >
              Withdraw ›
            </button>
          </section>
          <section className="card home__stat home__stat--earned">
            <p>Earned this month</p>
            <strong>{team ? formatRupees(team.monthEarned) : '–'}</strong>
            <Link to="/refer" transition="fade">
              Team of {team?.team.length ?? 0} ›
            </Link>
          </section>
        </div>

        <section className="invite">
          <div>
            <h2>Invite friends, earn rewards</h2>
            <p>
              Your code: <strong>{customer.referralCode}</strong>
            </p>
          </div>
          <button type="button" onClick={() => shareInvite(customer.referralCode, showToast)}>
            Share
          </button>
        </section>

        <button type="button" className="primary-button home__cta" onClick={() => navigate('/items')}>
          Schedule a pickup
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
