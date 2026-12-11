import { Redirect, useRouter } from './routes/router.jsx'
import { ToastProvider } from './components/Toast.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Orders from './pages/Orders.jsx'
import Customers from './pages/Customers.jsx'
import Drivers from './pages/Drivers.jsx'
import DriverManagement from './pages/DriverManagement.jsx'
import AssignmentSettings from './pages/AssignmentSettings.jsx'
import LogisticsSettings from './pages/LogisticsSettings.jsx'
import Zones from './pages/Zones.jsx'
import Sellers from './pages/Sellers.jsx'
import Dispatch from './pages/Dispatch.jsx'
import Services from './pages/Services.jsx'
import CategoryManagement from './pages/CategoryManagement.jsx'
import SubcategoryManagement from './pages/SubcategoryManagement.jsx'
import Offers from './pages/Offers.jsx'
import Banners from './pages/Banners.jsx'
import Billing from './pages/Billing.jsx'
import Referrals from './pages/Referrals.jsx'
import Finance from './pages/Finance.jsx'
import Reports from './pages/Reports.jsx'
import TermsSupport from './pages/TermsSupport.jsx'
import './styles/laundry.css'

const ROUTES = {
  '/dashboard': Dashboard,
  '/orders': Orders,
  '/customers': Customers,
  '/drivers': Drivers,
  '/driver-management': DriverManagement,
  '/assignment-settings': AssignmentSettings,
  '/logistics-settings': LogisticsSettings,
  '/zones': Zones,
  '/sellers/applications': Sellers,
  '/sellers/all': Sellers,
  '/sellers/payouts': Sellers,
  '/live': Dispatch,
  '/categories': CategoryManagement,
  '/subcategories': SubcategoryManagement,
  '/services': Services,
  '/offers': Offers,
  '/banners': Banners,
  '/billing': Billing,
  '/referrals': Referrals,
  '/finance': Finance,
  '/reports': Reports,
  '/content': TermsSupport,
}

/** The laundry admin panel, shown inside the main admin under /admin/laundry. */
export default function LaundryAdmin() {
  const { pathname } = useRouter()
  const Page = ROUTES[pathname]
  if (!Page) return <Redirect to="/dashboard" />

  return (
    <div className="laundry-admin">
      <ToastProvider>
        <div className="page">
          <Page key={pathname} />
        </div>
      </ToastProvider>
    </div>
  )
}
