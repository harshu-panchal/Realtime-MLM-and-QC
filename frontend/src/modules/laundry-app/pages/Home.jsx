import { useState } from 'react'
import { Link, useRouter } from '../routes/router.jsx'
import { useDefaultAddress, useStore } from '../context/store.jsx'
import { useResource } from '../hooks/useResource.js'
import { STAGES } from '../data/data.js'
import { formatRupees, shareInvite, shortDate } from '../utils/utils.js'
import Banners from '../components/Banners.jsx'
import Basket from '../components/Basket.jsx'
import Icon from '../components/Icon.jsx'
import WithdrawSheet from '../components/WithdrawSheet.jsx'
import { useToast } from '../components/Toast.jsx'

const SERVICES = [
  { label: 'Wash', icon: 'washer', category: 'wash-iron' },
  { label: 'Dry clean', icon: 'hanger', category: 'dry-clean' },
  { label: 'Ironing', icon: 'iron', category: 'ironing' },
  { label: 'Premium', icon: 'star', category: 'premium' },
]

export default function Home() {
  const { navigate, exit } = useRouter()
  const { customer, actions } = useStore()
  const orders = useResource('/orders', { interval: 15_000 })
  const wallet = useResource('/wallet')
  const referrals = useResource('/referrals')
  const offersRes = useResource('/offers/available')
  const address = useDefaultAddress()
  const shops = useResource(`/shops?addressId=${address?.id ?? ''}`).data?.shops ?? []
  const showToast = useToast()
  const [withdrawing, setWithdrawing] = useState(false)

  const order = orders.data?.orders.find((o) => o.status === 'active')
  const money = wallet.data?.wallet
  const team = referrals.data
  const activeOffers = offersRes.data?.applicable ?? []

  // The general price list.
  const book = (category) =>
    navigate('/items', {
      onUpdate: () => {
        actions.chooseShop(null)
        actions.setBooking({ category })
      },
    })
  const bookShop = (shopId) => navigate('/items', { onUpdate: () => actions.chooseShop(shopId) })

  return (
    <main className="screen home">
      <div className="screen__scroll">
        <div className="home__hero">
          <header className="home__header">
            <button type="button" className="home__bell home__back" aria-label="Back to shop" onClick={exit}>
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

        <div className="section-head">
          <h2>Book a service</h2>
          <button type="button" className="text-button" onClick={() => book('wash-iron')}>
            Price list
          </button>
        </div>

        <div className="services">
          {SERVICES.map((service) => (
            <button type="button" key={service.label} onClick={() => book(service.category)}>
              <Icon name={service.icon} size={26} />
              {service.label}
            </button>
          ))}
        </div>

        {shops.length > 0 && (
          <>
            <div className="section-head">
              <h2>Laundry shops near you</h2>
            </div>
            <ul className="items">
              {shops.map((shop) => (
                <li key={shop.id} className="card item">
                  <div>
                    <h2>{shop.name}</h2>
                    <p className="item__price">{shop.categories.join(' · ')}</p>
                    <p className="muted">{shop.address}</p>
                  </div>
                  <button type="button" className="item__add" onClick={() => bookShop(shop.id)}>
                    View
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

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
