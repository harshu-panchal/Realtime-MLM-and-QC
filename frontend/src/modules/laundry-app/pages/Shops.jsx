import { useRouter } from '../routes/router.jsx'
import { useDefaultAddress, useStore } from '../context/store.jsx'
import { useResource } from '../hooks/useResource.js'
import { resolveApiBaseUrl } from '@core/api/resolveApiBaseUrl'
import Icon from '../components/Icon.jsx'
import LoadState from '../components/LoadState.jsx'

/** The first laundry screen: the shops near the customer. Picking one opens its home. */
export default function Shops() {
  const { navigate, exit } = useRouter()
  const { actions, locationState } = useStore()
  const address = useDefaultAddress()
  const { data, error, reload } = useResource(`/shops?addressId=${address?.id ?? ''}`)
  const finding = locationState.status === 'detecting'

  const open = (shopId) => navigate('/home', { onUpdate: () => actions.chooseShop(shopId) })

  return (
    <main className="screen">
      <header className="flow-header">
        <div className="flow-header__row">
          <button type="button" className="flow-header__back" aria-label="Back to shop" onClick={exit}>
            <Icon name="back" size={22} strokeWidth={2.4} />
          </button>
          <div className="flow-header__title">
            <h1>Laundry shops near you</h1>
            <p>
              {finding ? 'Finding your location…' : address ? `${address.label}, ${address.area}` : 'No address yet'}
            </p>
          </div>
        </div>
      </header>

      <div className="screen__scroll">
        {!data ? (
          <LoadState error={error} onRetry={reload} />
        ) : data.shops.length === 0 ? (
          <div className="empty">
            <p>{finding ? 'Looking for shops…' : 'No partner shops serve this address yet.'}</p>
            {/* Offered only where there is no shop to choose. */}
            {!finding && (
              <button type="button" className="outline-button" onClick={() => open(null)}>
                Use Realtime standard laundry
              </button>
            )}
          </div>
        ) : (
          <ul className="shop-list">
            {data.shops.map((shop) => (
              <li key={shop.id}>
                <button type="button" className="shop-card" onClick={() => open(shop.id)}>
                  {shop.photo ? (
                    <img className="shop-card__logo" src={`${resolveApiBaseUrl()}/laundry-seller${shop.photo}`} alt="" />
                  ) : (
                    <span className="shop-card__logo">{shop.name.charAt(0)}</span>
                  )}
                  <span className="shop-card__info">
                    <strong>{shop.name}</strong>
                    <span>{shop.categories.join(' · ')}</span>
                    <small>{shop.address}</small>
                  </span>
                  <span aria-hidden="true">›</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  )
}
