import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { api } from './api.js'
import PrivacyPolicy from './PrivacyPolicy.jsx'
import { useLaundryPush, removeLaundryPush } from '@core/firebase/useLaundryPush'
import Auth from './Auth.jsx'
import Onboarding from './Onboarding.jsx'
import Dashboard from './Dashboard.jsx'
import './seller.css'

const TOKEN_KEY = 'laundry-seller-token'

// Storage can be blocked; the session then lasts until the page is closed.
function readToken() {
  try {
    return window.localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

function writeToken(token) {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token)
    else window.localStorage.removeItem(TOKEN_KEY)
  } catch {
    // Ignored, see above.
  }
}

function extractCommissionHold(response) {
  if (typeof response?.commissionHold === 'boolean') return response.commissionHold
  if (typeof response?.wallet?.commissionHold === 'boolean') return response.wallet.commissionHold
  return null
}

/** The laundry shop owner's app, shown under /laundaryseller. It has its own login. */
export default function SellerApp() {
  const [token, setToken] = useState(readToken)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const running = useRef(false)
  const { pathname } = useLocation()
  const navigate = useNavigate()
  // /laundaryseller/privacy: the privacy policy as its own page, open signed in or out.
  const privacyBase = pathname.match(/^(.*)\/privacy\/?$/)?.[1]

  const signOut = useCallback(() => {
    writeToken(null)
    setToken(null)
    setData(null)
    setError('')
  }, [])

  /** An API call as the signed-in shop. Responses with the shop update the screen. */
  const request = useCallback(
    async (path, options) => {
      try {
        const response = await api(path, { ...options, token })
        // Only full shop payloads carry `shop.status`; sub-endpoints like /logistics also return a summary `shop` object.
        if (response?.shop?.status) {
          setData(response)
        } else {
          const hold = extractCommissionHold(response)
          if (hold !== null) {
            setData((prev) =>
              prev?.shop && prev.shop.commissionHold !== hold
                ? { ...prev, shop: { ...prev.shop, commissionHold: hold } }
                : prev,
            )
          }
        }
        return response
      } catch (err) {
        if (err.status === 401) signOut()
        throw err
      }
    },
    [token, signOut],
  )

  /** A change made from a button or form: one at a time, with its error shown. */
  const act = useCallback(
    async (path, options) => {
      if (running.current) return false
      running.current = true
      setError('')
      try {
        await request(path, options)
        return true
      } catch (err) {
        setError(err.message)
        return false
      } finally {
        running.current = false
      }
    },
    [request],
  )

  const reload = useCallback(() => {
    setError('')
    request('/me').catch((err) => setError(err.message))
  }, [request])

  useEffect(() => {
    if (token) reload()
  }, [token, reload])

  const signedIn = (response) => {
    writeToken(response.token)
    setToken(response.token)
    setData(response)
  }

  const logout = async () => {
    await removeLaundryPush('seller', request)
    await request('/auth/logout', { method: 'POST' }).catch(() => {})
    signOut()
  }

  useLaundryPush('seller', token ? request : null)

  const shop = data?.shop

  const leavePrivacy = () => {
    // Back to where the link was opened from (the profile), else the app's start.
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate(privacyBase || '/laundaryseller', { replace: true })
  }

  let body
  if (privacyBase !== undefined) {
    body = (
      <div className="ls-shell ls-legal">
        <header className="ls-topbar">
          <div className="ls-topbar__in">
            <button type="button" className="ls-topbar__action" aria-label="Back" onClick={leavePrivacy}>
              <ChevronLeft size={20} />
            </button>
            <div className="ls-topbar__name">
              <h1>Privacy Policy</h1>
              <p>Realtime Laundry Seller</p>
            </div>
          </div>
        </header>
        <main className="ls-page">
          <PrivacyPolicy />
        </main>
      </div>
    )
  } else if (!token) body = <Auth onSignedIn={signedIn} />
  else if (!shop) {
    body = (
      <main className="ls-center">
        {!error && <span className="ls-spinner" role="status" aria-label="Loading" />}
        {error && (
          <>
            <p>{error}</p>
            <button type="button" className="ls-primary" onClick={reload}>
              Try again
            </button>
          </>
        )}
      </main>
    )
  } else if (shop.status === 'approved') {
    body = <Dashboard data={data} act={act} request={request} error={error} onLogout={logout} />
  } else {
    body = <Onboarding shop={shop} act={act} error={error} onReload={reload} onLogout={logout} />
  }

  // data-lenis-prevent: the screens scroll themselves.
  return (
    <div className="laundry-seller" data-lenis-prevent>
      {body}
    </div>
  )
}
