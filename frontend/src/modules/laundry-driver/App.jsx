import { Redirect, useRouter } from './routes/router.jsx'
import { useSession } from './context/session.jsx'
import TabBar, { TAB_PATHS } from './components/TabBar.jsx'
import Login from './pages/Login.jsx'
import Register from './pages/Register.jsx'
import Jobs from './pages/Jobs.jsx'
import JobDetail from './pages/JobDetail.jsx'
import Navigate from './pages/Navigate.jsx'
import Requests from './pages/Requests.jsx'
import History from './pages/History.jsx'
import Profile from './pages/Profile.jsx'
import Verification from './pages/Verification.jsx'
import VerificationStep from './pages/VerificationStep.jsx'
import Support from './pages/Support.jsx'
import Privacy from './pages/Privacy.jsx'

const PUBLIC_ROUTES = { '/': Login, '/register': Register }
const PRIVATE_ROUTES = {
  '/jobs': Jobs,
  '/requests': Requests,
  '/history': History,
  '/profile': Profile,
  '/verification': Verification,
  '/support': Support,
}
// Open signed in or out, so /driver/privacy (or /driver/policy) works as a plain link (Play Store, website).
const OPEN_ROUTES = { '/privacy': Privacy, '/policy': Privacy }

export default function App() {
  const { pathname, query } = useRouter()
  const { token } = useSession()

  const jobId = pathname.match(/^\/jobs\/([\w-]+)$/)?.[1]
  const navId = pathname.match(/^\/jobs\/([\w-]+)\/navigate$/)?.[1]
  const stepId = pathname.match(/^\/verification\/([\w-]+)$/)?.[1]
  // A push opens /requests/<id>; the list shows it, or says it is gone.
  const requestOpen = /^\/requests\/[\w-]+$/.test(pathname)
  const detail = requestOpen ? Requests : navId ? Navigate : jobId ? JobDetail : stepId ? VerificationStep : null
  const Page = detail ?? PRIVATE_ROUTES[pathname] ?? PUBLIC_ROUTES[pathname] ?? OPEN_ROUTES[pathname]

  if (!Page) return <Redirect to={token ? '/jobs' : '/'} />
  const isPublic = pathname in PUBLIC_ROUTES
  const isOpen = pathname in OPEN_ROUTES
  if (token && isPublic) return <Redirect to="/jobs" />
  if (!token && !isPublic && !isOpen) return <Redirect to="/" />

  return (
    // The policy is a web page too: full width on a computer, phone width elsewhere in the app.
    <div className={isOpen ? 'app app--wide' : 'app'}>
      <Page key={pathname} jobId={navId ?? jobId} stepId={stepId} toShop={query.get('to') === 'shop'} />
      {TAB_PATHS.includes(pathname) && <TabBar />}
    </div>
  )
}
