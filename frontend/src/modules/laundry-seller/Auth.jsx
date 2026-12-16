import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { api } from './api.js'

export default function Auth({ onSignedIn }) {
  const [register, setRegister] = useState(false)
  const [form, setForm] = useState({ ownerName: '', phone: '', otp: '', password: '', confirmPassword: '' })
  const [sent, setSent] = useState(false)
  const [message, setMessage] = useState({ text: '', error: false })
  const [busy, setBusy] = useState(false)

  const say = (text, error = false) => setMessage({ text, error })

  const bind = (name) => ({
    value: form[name],
    onChange: (e) => {
      const { value } = e.target
      setForm((f) => ({ ...f, [name]: value }))
      // A code sent to one number is no use for another.
      if (name === 'phone' && sent) {
        setSent(false)
        setForm((f) => ({ ...f, otp: '' }))
      }
      say('')
    },
  })

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    say('')
    try {
      if (!register) {
        // Returning shops log in with their phone and password, no OTP.
        const data = await api('/auth/login', { method: 'POST', body: { phone: form.phone, password: form.password } })
        onSignedIn(data)
        return
      }
      if (!sent) {
        if (form.password.length < 6) {
          say('Password must be at least 6 characters', true)
          setBusy(false)
          return
        }
        if (form.password !== form.confirmPassword) {
          say('Passwords do not match', true)
          setBusy(false)
          return
        }
        const data = await api('/auth/otp', { method: 'POST', body: { phone: form.phone } })
        setSent(true)
        say(data.demoOtp ? `Demo OTP: ${data.demoOtp}` : 'OTP sent to your mobile.')
      } else {
        const data = await api('/auth/register', { method: 'POST', body: form })
        onSignedIn(data)
        return
      }
    } catch (err) {
      say(err.message, true)
    }
    setBusy(false)
  }

  const choose = (value) => {
    setRegister(value)
    setSent(false)
    say('')
    setForm((f) => ({ ...f, otp: '', password: '', confirmPassword: '' }))
  }

  return (
    <div className="ls-auth">
      <header className="ls-auth__hero">
        <span className="ls-auth__logo">
          <img src="/rlogo.png" alt="Realtime" style={{ width: 48, height: 'auto' }} />
        </span>
        <h1>Grow your laundry business</h1>
        <p>Get orders from customers near your shop.</p>
      </header>

      <main className="ls-auth__sheet">
        <div className="ls-segment" role="group" aria-label="Account">
          <button type="button" aria-pressed={!register} onClick={() => choose(false)}>
            Log in
          </button>
          <button type="button" aria-pressed={register} onClick={() => choose(true)}>
            Register shop
          </button>
        </div>

        <form className="ls-form" onSubmit={submit}>
          {register && (
            <label>
              Your name
              <input required minLength={2} maxLength={60} placeholder="Full name" autoComplete="name" {...bind('ownerName')} />
            </label>
          )}
          <label>
            Mobile number
            <span className="ls-phone">
              <span>+91</span>
              <input
                required
                type="tel"
                inputMode="numeric"
                maxLength={14}
                placeholder="10-digit number"
                {...bind('phone')}
              />
            </span>
          </label>

          {register && !sent && (
            <>
              <label>
                Create password
                <input
                  required
                  type="password"
                  minLength={6}
                  maxLength={40}
                  placeholder="At least 6 characters"
                  autoComplete="new-password"
                  {...bind('password')}
                />
              </label>
              <label>
                Confirm password
                <input
                  required
                  type="password"
                  minLength={6}
                  maxLength={40}
                  placeholder="Re-enter password"
                  autoComplete="new-password"
                  {...bind('confirmPassword')}
                />
              </label>
            </>
          )}

          {register && sent && (
            <label>
              4-digit OTP
              <input
                required
                autoFocus
                className="ls-otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{4}"
                maxLength={4}
                placeholder="••••"
                {...bind('otp')}
              />
            </label>
          )}

          {!register && (
            <label>
              Password
              <input
                required
                type="password"
                maxLength={40}
                placeholder="Your password"
                autoComplete="current-password"
                {...bind('password')}
              />
            </label>
          )}

          {message.text && (
            <p className={message.error ? 'ls-alert' : 'ls-info'} role="status">
              {message.text}
            </p>
          )}
          <button type="submit" className="ls-primary ls-cta" disabled={busy}>
            {busy
              ? 'Please wait…'
              : !register
                ? 'Log in'
                : !sent
                  ? 'Send OTP'
                  : 'Create account'}
            {!busy && <ArrowRight size={18} />}
          </button>
        </form>
      </main>
    </div>
  )
}
