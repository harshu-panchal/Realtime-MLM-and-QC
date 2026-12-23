import { useRef, useState } from 'react'
import { api } from '../api/api.js'
import { useRouter } from '../routes/router.jsx'
import { useSession } from '../context/session.jsx'
import { isValidPhone, phoneDigits } from '../utils/utils.js'
import Logo from '../components/Logo.jsx'
import Icon from './Icon.jsx'
import OtpFields, { useOtpRequest } from './OtpFields.jsx'
import VanArt from './VanArt.jsx'
import { DriverAuthLegalBar } from './DriverPolicies.jsx'

const PHONE_KEY = 'freshfold-driver-phone'
const DEMO_PHONE = '9988776655'
// The mobile number box takes exactly 10 digits, nothing else.
const tenDigits = (value) => value.replace(/\D/g, '').slice(0, 10)

function lastPhone() {
  try {
    const saved = window.localStorage.getItem(PHONE_KEY)
    if (saved) return tenDigits(saved)
  } catch {
    // Storage can be blocked.
  }
  return import.meta.env.DEV ? DEMO_PHONE : ''
}

/** Login and registration share the hero and the phone + OTP form. */
export default function AuthScreen({ register = false }) {
  const { navigate, back } = useRouter()
  const { signIn } = useSession()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState(() => (register ? '' : lastPhone()))
  const [otp, setOtp] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  // A driver a shop created directly logs in with a password instead of an OTP.
  const [usePassword, setUsePassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const otpRef = useRef(null)
  const otpRequest = useOtpRequest(phone, setError)

  const edit = (setter) => (value) => {
    setter(value)
    setError('')
  }

  const afterLogin = (session) => {
    const number = phoneDigits(phone)
    try {
      window.localStorage.setItem(PHONE_KEY, number)
    } catch {
      // Storage can be blocked.
    }
    const next = session.driver.status === 'approved' ? '/jobs' : '/verification'
    navigate(next, { replace: true, onUpdate: () => signIn(session) })
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (register && name.trim().length < 2) return setError('Enter your full name')
    if (!isValidPhone(phone)) return setError('Enter a valid 10-digit mobile number')

    if (!register && usePassword) {
      if (!password) return setError('Enter the password your shop gave you')
      setBusy(true)
      setError('')
      try {
        const session = await api('/auth/password-login', {
          method: 'POST',
          body: { phone: phoneDigits(phone), password },
        })
        afterLogin(session)
      } catch (err) {
        setError(err.message)
        setBusy(false)
      }
      return undefined
    }

    if (otp.length < 4) {
      if (otpRequest.isSent) setError('Enter the 4-digit OTP')
      // Focusing the box sends the code; if it already has focus, send it here.
      if (document.activeElement !== otpRef.current) otpRef.current.focus()
      else if (!otpRequest.isSent) otpRequest.send()
      return undefined
    }

    setBusy(true)
    setError('')
    try {
      const number = phoneDigits(phone)
      const session = await api(register ? '/auth/register' : '/auth/login', {
        method: 'POST',
        body: { phone: number, otp, name: name.trim() },
      })
      afterLogin(session)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
    return undefined
  }

  return (
    <main className="screen auth">
      <header className={register ? 'auth__hero auth__hero--compact' : 'auth__hero'}>
        {register && (
          <button type="button" className="auth__back" aria-label="Back" onClick={() => back('/')}>
            <Icon name="back" size={22} strokeWidth={2.4} />
          </button>
        )}
        <Logo />
        <span className="auth__tag">Driver</span>
        <VanArt className="auth__art" />
      </header>

      <form className="auth__form" onSubmit={handleSubmit} noValidate>
        <h1>{register ? 'Become a driver' : 'Welcome back'}</h1>
        <p className="auth__intro">
          {register
            ? 'Create your account, then verify your identity.'
            : 'Your pickups and deliveries, one job at a time.'}
        </p>
        {register && (
          <label className="field">
            Full name
            <input
              autoComplete="name"
              maxLength={60}
              placeholder="As on your driving licence"
              value={name}
              onChange={(e) => edit(setName)(e.target.value)}
            />
          </label>
        )}
        <label className="field">
          {register ? 'Mobile number' : 'Registered mobile number'}
          <input
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            maxLength={10}
            placeholder="10-digit mobile number"
            value={phone}
            onChange={(e) => edit(setPhone)(tenDigits(e.target.value))}
          />
        </label>
        {!register && usePassword ? (
          <label className="field">
            Password from your shop
            <div className="field__input-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                maxLength={40}
                placeholder="Password your shop gave you"
                value={password}
                onChange={(e) => edit(setPassword)(e.target.value)}
              />
              <button
                type="button"
                className="field__toggle"
                tabIndex={-1}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((v) => !v)}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={19} strokeWidth={2} />
              </button>
            </div>
          </label>
        ) : (
          <OtpFields otp={otp} onChange={edit(setOtp)} request={otpRequest} inputRef={otpRef} />
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy ? <span className="spinner" aria-label="Please wait" /> : register ? 'Register' : 'Log in'}
        </button>
        {!register && (
          <button
            type="button"
            className="auth__switch"
            onClick={() => {
              setUsePassword((v) => !v)
              setError('')
            }}
          >
            {usePassword ? 'Log in with OTP instead' : 'Log in with a password from your shop instead'}
          </button>
        )}
        <button
          type="button"
          className="auth__switch"
          onClick={() =>
            navigate(register ? '/' : '/register', { transition: register ? 'back' : 'forward' })
          }
        >
          {register ? 'Already registered? Log in' : 'New driver? Register and get verified'}
        </button>
        <DriverAuthLegalBar />
      </form>
    </main>
  )
}
