import { useAuth } from '@core/context/AuthContext'
import { Redirect, useRouter } from './routes/router.jsx'
import { StoreProvider, useStore } from './context/store.jsx'
import { ToastProvider } from './components/Toast.jsx'
import TabBar, { TABS } from './components/TabBar.jsx'
import LoadState from './components/LoadState.jsx'
import DeliveredNotice from './components/DeliveredNotice.jsx'
import ReturnChoiceNotice from './components/ReturnChoiceNotice.jsx'
import Shops from './pages/Shops.jsx'
import Home from './pages/Home.jsx'
import Items from './pages/Items.jsx'
import Location from './pages/Location.jsx'
import Schedule from './pages/Schedule.jsx'
import Review from './pages/Review.jsx'
import Orders from './pages/Orders.jsx'
import OrderDetail from './pages/OrderDetail.jsx'
import Invoice from './pages/Invoice.jsx'
import Wallet from './pages/Wallet.jsx'
import Account from './pages/Account.jsx'
import Offers from './pages/Offers.jsx'
import Support from './pages/Support.jsx'
import Notifications from './pages/Notifications.jsx'
import './styles/laundry.css'

const ROUTES = {
  '/shops': Shops,
  '/home': Home,
  '/items': Items,
  '/location': Location,
  '/schedule': Schedule,
  '/review': Review,
  '/orders': Orders,
  '/wallet': Wallet,
  '/account': Account,
  '/offers': Offers,
  '/support': Support,
  '/notifications': Notifications,
}

function Screens() {
  const { pathname, exit } = useRouter()
  const { customer, catalog, error, reload } = useStore()
  const { logout } = useAuth()

  const [, orderId, invoice] = pathname.match(/^\/orders\/([\w-]+)(\/invoice)?$/) ?? []
  const detail = orderId ? (invoice ? Invoice : OrderDetail) : null
  const Page = detail ?? ROUTES[pathname]
  // Laundry opens on the list of shops.
  if (!Page) return <Redirect to={pathname === '/' ? '/shops' : '/home'} />

  // Screens wait for the profile and price list.
  if (!(customer && catalog)) {
    return (
      <div className="app">
        <main className="screen">
          <LoadState error={error} onRetry={reload} />
          {error?.status === 403 && /log in again/i.test(error.message) && (
            <button type="button" className="primary-button" onClick={logout}>
              Log in again
            </button>
          )}
          {error && (
            <button type="button" className="logout" onClick={exit}>
              Back to shop
            </button>
          )}
        </main>
      </div>
    )
  }

  // Never on Home, nor while the customer is in the middle of booking.
  const quiet = ['/home', '/items', '/schedule', '/review'].includes(pathname)
  // Ask the return-choice question on Home and account/order screens, just not mid-booking.
  const hideChoicePopup = ['/items', '/schedule', '/review', '/location'].includes(pathname)

  return (
    <div className="app">
      {!quiet && <DeliveredNotice />}
      {!hideChoicePopup && <ReturnChoiceNotice />}
      <Page key={pathname} orderId={orderId} />
      {TABS.some((tab) => tab.path === pathname) && <TabBar />}
    </div>
  )
}

/** The laundry customer app, shown under /laundry. */
export default function LaundryApp() {
  return (
    // data-lenis-prevent: the screens scroll themselves.
    <div className="laundry-app" data-lenis-prevent>
      <StoreProvider>
        <ToastProvider>
          <Screens />
        </ToastProvider>
      </StoreProvider>
    </div>
  )
}
