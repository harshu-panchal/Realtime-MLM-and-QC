import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api.js'
import ShopForm from './ShopForm.jsx'
import Dashboard from './Dashboard.jsx'
import Documents from './Documents.jsx'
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

const STATUS_TEXT = {
  pending: ['Waiting for approval', 'The admin is checking your shop. You can add categories once it is approved.'],
  rejected: ['Not approved', 'Correct the details below and send them again.'],
  blocked: ['Shop blocked', 'Customers cannot see your shop. Contact support.'],
}

function Auth({ onSignedIn }) {
  const [register, setRegister] = useState(false)
  const [form, setForm] = useState({ ownerName: '', phone: '', otp: '' })
  const [sent, setSent] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const bind = (name) => ({
    value: form[name],
    onChange: (e) => {
      setForm((f) => ({ ...f, [name]: e.target.value }))
      setMessage('')
    },
  })

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    try {
      if (!sent) {
        const data = await api('/auth/otp', { method: 'POST', body: { phone: form.phone } })
        setSent(true)
        if (data.demoOtp) setMessage(`Demo OTP: ${data.demoOtp}`)
      } else {
        const data = await api(register ? '/auth/register' : '/auth/login', { method: 'POST', body: form })
        onSignedIn(data)
        return
      }
    } catch (err) {
      setMessage(err.message)
    }
    setBusy(false)
  }

  return (
    <main className="ls-page">
      <h1>Laundry seller</h1>
      <p className="ls-muted">{register ? 'Register your laundry shop.' : 'Log in to your shop.'}</p>
      <form className="ls-card ls-form" onSubmit={submit}>
        {register && (
          <label>
            Your name
            <input required minLength={2} maxLength={60} {...bind('ownerName')} />
          </label>
        )}
        <label>
          Mobile number
          <input required type="tel" inputMode="numeric" maxLength={14} {...bind('phone')} />
        </label>
        {sent && (
          <label>
            4-digit OTP
            <input required autoFocus inputMode="numeric" pattern="\d{4}" maxLength={4} {...bind('otp')} />
          </label>
        )}
        {message && <p role="status">{message}</p>}
        <button type="submit" className="ls-primary" disabled={busy}>
          {!sent ? 'Send OTP' : register ? 'Register' : 'Log in'}
        </button>
      </form>
      <button
        type="button"
        className="ls-link"
        onClick={() => {
          setRegister(!register)
          setSent(false)
          setMessage('')
          setForm((f) => ({ ...f, otp: '' }))
        }}
      >
        {register ? 'Already registered? Log in' : 'New shop? Register'}
      </button>
    </main>
  )
}

/** The laundry shop owner's app, shown under /laundaryseller. It has its own login. */
export default function SellerApp() {
  const [token, setToken] = useState(readToken)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const running = useRef(false)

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
        if (response?.shop) setData(response)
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
    await request('/auth/logout', { method: 'POST' }).catch(() => {})
    signOut()
  }

  const shop = data?.shop
  const [title, note] = STATUS_TEXT[shop?.status] ?? []

  let body
  if (!token) body = <Auth onSignedIn={signedIn} />
  else if (!shop) {
    body = (
      <main className="ls-page">
        <p>{error || 'Loading…'}</p>
        {error && (
          <button type="button" className="ls-primary" onClick={reload}>
            Try again
          </button>
        )}
      </main>
    )
  } else if (shop.status === 'approved') {
    body = <Dashboard data={data} act={act} request={request} error={error} onLogout={logout} />
  } else {
    body = (
      <main className="ls-page">
        <header className="ls-header">
          <div>
            <h1>{shop.name || 'Your laundry shop'}</h1>
            <p className="ls-muted">{shop.zone ? `Zone: ${shop.zone}` : shop.phone}</p>
          </div>
          <button type="button" className="ls-link" onClick={logout}>
            Log out
          </button>
        </header>
        {error && (
          <p className="ls-error" role="alert">
            {error}
          </p>
        )}
        {title && (
          <section className="ls-card">
            <h2>{title}</h2>
            <p>{note}</p>
            {shop.note && <p className="ls-error">Reason: {shop.note}</p>}
            {shop.status !== 'blocked' && (
              <button type="button" className="ls-link" onClick={reload}>
                Check again
              </button>
            )}
          </section>
        )}
        {shop.status !== 'blocked' && (
          <>
            <Documents shop={shop} act={act} />
            <ShopForm shop={shop} act={act} />
          </>
        )}
      </main>
    )
  }

  // data-lenis-prevent: the screens scroll themselves.
  return (
    <div className="laundry-seller" data-lenis-prevent>
      {body}
    </div>
  )
}
