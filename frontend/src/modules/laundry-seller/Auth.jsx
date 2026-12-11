import { useState } from 'react'
import { ArrowRight, Shirt } from 'lucide-react'
import { api } from './api.js'

export default function Auth({ onSignedIn }) {
  const [register, setRegister] = useState(false)
  const [form, setForm] = useState({ ownerName: '', phone: '', otp: '' })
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
      if (!sent) {
        const data = await api('/auth/otp', { method: 'POST', body: { phone: form.phone } })
        setSent(true)
        say(data.demoOtp ? `Demo OTP: ${data.demoOtp}` : 'OTP sent to your mobile.')
      } else {
        const data = await api(register ? '/auth/register' : '/auth/login', { method: 'POST', body: form })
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
    setForm((f) => ({ ...f, otp: '' }))
  }

  return (
    <div className="ls-auth">
      <header className="ls-auth__hero">
        <span className="ls-auth__logo">
          <Shirt size={30} />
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
          {sent && (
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
          {message.text && (
            <p className={message.error ? 'ls-alert' : 'ls-info'} role="status">
              {message.text}
            </p>
          )}
          <button type="submit" className="ls-primary ls-cta" disabled={busy}>
            {busy ? 'Please wait…' : !sent ? 'Send OTP' : register ? 'Create account' : 'Log in'}
            {!busy && <ArrowRight size={18} />}
          </button>
        </form>
      </main>
    </div>
  )
}
