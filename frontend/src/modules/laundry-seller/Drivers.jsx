import { useCallback, useEffect, useState } from 'react'
import { KeyRound, UserPlus, Users } from 'lucide-react'
import Dialog from './Dialog.jsx'
import Select from './Select.jsx'

const VEHICLES = {
  two_wheeler: 'Two wheeler',
  three_wheeler: 'Three wheeler',
  four_wheeler: 'Four wheeler',
  van: 'Van',
}

const VERIFICATION = {
  not_registered: ['grey', 'Not registered yet'],
  pending: ['amber', 'Waiting for admin approval'],
  approved: ['green', 'Verified'],
  blocked: ['red', 'Suspended'],
}

/** The shop's own drivers. The shop can only invite a number; the driver accepts in their app. */
export default function Drivers({ request }) {
  const [state, setState] = useState({ drivers: null, error: '' })
  const [adding, setAdding] = useState(false)
  const [creating, setCreating] = useState(false)
  const [removing, setRemoving] = useState(null)
  const [resetting, setResetting] = useState(null)
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    try {
      const { drivers } = await request('/drivers')
      setState({ drivers, error: '' })
    } catch (err) {
      setState((s) => ({ ...s, error: err.message }))
    }
  }, [request])

  useEffect(() => {
    load()
    const timer = setInterval(load, 20000)
    return () => clearInterval(timer)
  }, [load])

  const { drivers, error } = state
  const accepted = drivers?.filter((d) => d.invitation === 'accepted') ?? []
  const waiting = drivers?.filter((d) => d.invitation === 'pending') ?? []

  return (
    <>
      <DriverSettings request={request} />
      <div className="ls-card__secondary">
        <button type="button" className="ls-primary" onClick={() => setAdding(true)}>
          <UserPlus size={18} /> Invite a driver
        </button>
        <button type="button" className="ls-ghost" onClick={() => setCreating(true)}>
          <KeyRound size={18} /> Create a driver login
        </button>
      </div>
      {notice && <p className="ls-info">{notice}</p>}
      {error && <p className="ls-alert">{error}</p>}
      {!drivers && !error && <span className="ls-spinner" role="status" aria-label="Loading" />}
      {drivers?.length === 0 && (
        <div className="ls-card ls-empty">
          <span className="ls-empty__icon">
            <Users size={26} />
          </span>
          <p>
            You have no drivers of your own yet. Invite one by mobile number, or create a login with a password for
            them yourself. When you have none, you can still ask drivers in your zone.
          </p>
        </div>
      )}
      {waiting.length > 0 && <h2 className="ls-section">Invitations sent</h2>}
      {waiting.map((driver) => (
        <DriverCard key={driver.id} driver={driver} onRemove={() => setRemoving(driver)} onResetPassword={() => setResetting(driver)} />
      ))}
      {accepted.length > 0 && <h2 className="ls-section">My drivers</h2>}
      {accepted.map((driver) => (
        <DriverCard key={driver.id} driver={driver} onRemove={() => setRemoving(driver)} onResetPassword={() => setResetting(driver)} />
      ))}
      {adding && (
        <InviteDialog
          onClose={() => setAdding(false)}
          onSend={async (body) => {
            const result = await request('/drivers', { method: 'POST', body })
            setNotice(result.message)
            await load()
          }}
        />
      )}
      {creating && (
        <CreateLoginDialog
          onClose={() => setCreating(false)}
          onCreate={async (body) => {
            const result = await request('/drivers/credentials', { method: 'POST', body })
            await load()
            return result
          }}
        />
      )}
      {resetting && (
        <ResetPasswordDialog
          driver={resetting}
          onClose={() => setResetting(null)}
          onReset={async (body) => {
            const result = await request(`/drivers/${resetting.id}/password`, { method: 'PUT', body })
            await load()
            return result
          }}
        />
      )}
      {removing && (
        <Dialog
          danger
          title={`Remove ${removing.name}?`}
          message="They stop appearing when you assign a booking. Bookings they already accepted stay with them."
          submitLabel="Remove driver"
          onSubmit={async () => {
            await request(`/drivers/${removing.id}`, { method: 'DELETE' })
            await load()
          }}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  )
}

/** What the seller's own drivers are paid, and how long they get priority
 * over independent drivers, before a booking is broadcast more widely. The
 * platform never pays this money out: it is settled by the seller directly. */
function DriverSettings({ request }) {
  const [open, setOpen] = useState(false)
  const [settings, setSettings] = useState(null)
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState({ text: '', error: false })

  useEffect(() => {
    if (!open || settings) return
    request('/drivers/pricing')
      .then((data) => {
        setSettings(data)
        setForm({
          pickup: { baseFee: String(data.pickup.baseFee), includedKm: String(data.pickup.includedKm), perKmAfter: String(data.pickup.perKmAfter) },
          delivery: { baseFee: String(data.delivery.baseFee), includedKm: String(data.delivery.includedKm), perKmAfter: String(data.delivery.perKmAfter) },
          priorityWaitMinutes: data.priorityWaitMinutes === null ? '' : String(data.priorityWaitMinutes),
        })
      })
      .catch((err) => setMessage({ text: err.message, error: true }))
  }, [open, settings, request])

  const setRate = (leg, field, value) =>
    setForm((f) => ({ ...f, [leg]: { ...f[leg], [field]: value } }))

  const save = async () => {
    setSaving(true)
    setMessage({ text: '', error: false })
    try {
      const body = {
        pickup: { baseFee: Number(form.pickup.baseFee) || 0, includedKm: Number(form.pickup.includedKm) || 0, perKmAfter: Number(form.pickup.perKmAfter) || 0 },
        delivery: { baseFee: Number(form.delivery.baseFee) || 0, includedKm: Number(form.delivery.includedKm) || 0, perKmAfter: Number(form.delivery.perKmAfter) || 0 },
        priorityWaitMinutes: form.priorityWaitMinutes === '' ? null : Number(form.priorityWaitMinutes),
      }
      const updated = await request('/drivers/pricing', { method: 'PUT', body })
      setSettings(updated)
      setMessage({ text: 'Saved.', error: false })
    } catch (err) {
      setMessage({ text: err.message, error: true })
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="ls-card">
      <button type="button" className="ls-ghost" onClick={() => setOpen((v) => !v)}>
        Driver settings {open ? '▲' : '▼'}
      </button>
      {open && (
        <>
          <p className="ls-muted">
            What you pay your own drivers, and how long they get first chance at a booking before it goes to any
            available driver. You settle this with your drivers yourself, outside the app.
          </p>
          {!form ? (
            <span className="ls-spinner" role="status" aria-label="Loading" />
          ) : (
            <div className="ls-form">
              {['pickup', 'delivery'].map((leg) => (
                <div key={leg}>
                  <h3 className="ls-section">{leg === 'pickup' ? 'Pickup' : 'Delivery'}</h3>
                  <label>
                    Base fee (₹)
                    <input
                      inputMode="decimal"
                      value={form[leg].baseFee}
                      onChange={(e) => setRate(leg, 'baseFee', e.target.value)}
                    />
                  </label>
                  <label>
                    Included distance (km)
                    <input
                      inputMode="decimal"
                      value={form[leg].includedKm}
                      onChange={(e) => setRate(leg, 'includedKm', e.target.value)}
                    />
                  </label>
                  <label>
                    Extra per km after that (₹)
                    <input
                      inputMode="decimal"
                      value={form[leg].perKmAfter}
                      onChange={(e) => setRate(leg, 'perKmAfter', e.target.value)}
                    />
                  </label>
                </div>
              ))}
              <label>
                Priority wait time (minutes)
                <input
                  inputMode="numeric"
                  placeholder={`Platform default: ${settings?.defaultPriorityWaitMinutes ?? 15}`}
                  value={form.priorityWaitMinutes}
                  onChange={(e) => setForm((f) => ({ ...f, priorityWaitMinutes: e.target.value }))}
                />
              </label>
              {message.text && <p className={message.error ? 'ls-alert' : 'ls-info'}>{message.text}</p>}
              <button type="button" className="ls-primary" disabled={saving} onClick={save}>
                {saving ? 'Saving…' : 'Save driver settings'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function DriverCard({ driver, onRemove, onResetPassword }) {
  const [tone, label] = VERIFICATION[driver.verification] ?? VERIFICATION.pending
  const [showPassword, setShowPassword] = useState(false)
  const hasLogin = driver.loginMethod === 'password' && driver.password
  return (
    <section className="ls-card">
      <div className="ls-line">
        <div>
          <h2>{driver.name}</h2>
          <span className="ls-muted">+91 {driver.phone}</span>
        </div>
        <div className="ls-badges">
          {driver.invitation === 'pending' ? (
            <span className="ls-badge ls-badge--amber">Invitation sent</span>
          ) : (
            <span className={`ls-badge ls-badge--${driver.online ? 'green' : 'grey'}`}>
              {driver.online ? 'Online' : 'Offline'}
            </span>
          )}
        </div>
      </div>
      <p className="ls-muted">
        <span className={`ls-badge ls-badge--${tone}`}>{label}</span>
        {driver.vehicle.type && ` · ${driver.vehicle.type.replace('_', ' ')}`}
        {driver.vehicle.plate && ` · ${driver.vehicle.plate}`}
      </p>
      {driver.invitation === 'accepted' && (
        <p className="ls-muted">
          {driver.activeBookings} active {driver.activeBookings === 1 ? 'booking' : 'bookings'}
          {!driver.usable && ' · cannot be assigned until verified'}
        </p>
      )}
      {hasLogin && (
        <div className="ls-credentials">
          <span className="ls-muted">Driver app login</span>
          <div className="ls-credentials__row">
            <span>
              Phone: <strong>+91 {driver.phone}</strong>
            </span>
            <span>
              Password: <strong>{showPassword ? driver.password : '••••••••'}</strong>
            </span>
            <button type="button" className="ls-link" onClick={() => setShowPassword((v) => !v)}>
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>
      )}
      <div className="ls-card__secondary">
        {hasLogin && (
          <button type="button" className="ls-ghost" onClick={onResetPassword}>
            Reset password
          </button>
        )}
        <button type="button" className="ls-ghost ls-reject" onClick={onRemove}>
          Remove
        </button>
      </div>
    </section>
  )
}

function InviteDialog({ onSend, onClose }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '', vehicleType: '', vehiclePlate: '' })
  const bind = (name) => ({ value: form[name], onChange: (e) => setForm((f) => ({ ...f, [name]: e.target.value })) })
  const valid = form.name.trim().length >= 2 && form.phone.replace(/\D/g, '').length >= 10

  return (
    <Dialog
      title="Invite a driver"
      message="The driver gets this in their driver app, or after they register with this number. An admin still has to verify them."
      submitLabel="Send invitation"
      disabled={!valid}
      onSubmit={() => onSend({ ...form, name: form.name.trim(), phone: form.phone.replace(/\D/g, '').slice(-10) })}
      onClose={onClose}
    >
      <input required minLength={2} maxLength={60} placeholder="Driver's full name" aria-label="Name" autoFocus {...bind('name')} />
      <input
        required
        inputMode="numeric"
        maxLength={15}
        placeholder="Mobile number"
        aria-label="Mobile number"
        {...bind('phone')}
      />
      <input type="email" maxLength={120} placeholder="Email (optional)" aria-label="Email" {...bind('email')} />
      <Select
        label="Vehicle type"
        value={form.vehicleType}
        options={VEHICLES}
        placeholder="Vehicle type (optional)"
        onChange={(vehicleType) => setForm((f) => ({ ...f, vehicleType }))}
      />
      <input maxLength={20} placeholder="Vehicle number (optional)" aria-label="Vehicle number" {...bind('vehiclePlate')} />
    </Dialog>
  )
}

const PASSWORD_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const generatePassword = () =>
  Array.from({ length: 8 }, () => PASSWORD_CHARS[Math.floor(Math.random() * PASSWORD_CHARS.length)]).join('')

/** Creates a driver's login directly: phone + a password the seller sets, no OTP. */
function CreateLoginDialog({ onCreate, onClose }) {
  const [form, setForm] = useState({ name: '', phone: '', password: generatePassword() })
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const bind = (name) => ({ value: form[name], onChange: (e) => setForm((f) => ({ ...f, [name]: e.target.value })) })
  const valid = form.name.trim().length >= 2 && form.phone.replace(/\D/g, '').length >= 10 && form.password.length >= 6

  if (result) {
    return (
      <Dialog title="Driver login created" message="" submitLabel="Done" onSubmit={async () => {}} onClose={onClose}>
        <p className="ls-info">Give these to the driver. They log in with them, under “Log in with a password from your shop instead”.</p>
        <p>
          Phone: <strong>+91 {form.phone.replace(/\D/g, '').slice(-10)}</strong>
        </p>
        <p>
          Password: <strong>{result.password}</strong>
        </p>
        <p className="ls-muted">You can see this again any time on this driver's card, or reset it if needed.</p>
      </Dialog>
    )
  }

  return (
    <Dialog
      title="Create a driver login"
      message="You set the phone number and password yourself; the driver logs in with them directly, no OTP needed. An admin still has to verify them before they can take bookings."
      submitLabel="Create login"
      disabled={!valid}
      onSubmit={async () => {
        setError('')
        try {
          const res = await onCreate({ ...form, name: form.name.trim(), phone: form.phone.replace(/\D/g, '').slice(-10) })
          setResult(res)
        } catch (err) {
          setError(err.message)
        }
      }}
      onClose={onClose}
    >
      <input required minLength={2} maxLength={60} placeholder="Driver's full name" aria-label="Name" autoFocus {...bind('name')} />
      <input required inputMode="numeric" maxLength={15} placeholder="Mobile number" aria-label="Mobile number" {...bind('phone')} />
      <div className="ls-line">
        <input required minLength={6} maxLength={40} placeholder="Password" aria-label="Password" {...bind('password')} />
        <button type="button" className="ls-link" onClick={() => setForm((f) => ({ ...f, password: generatePassword() }))}>
          Generate
        </button>
      </div>
      {error && <p className="ls-alert">{error}</p>}
    </Dialog>
  )
}

/** Resets the password for a driver login the seller created. */
function ResetPasswordDialog({ driver, onReset, onClose }) {
  const [password, setPassword] = useState(generatePassword())
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  if (result) {
    return (
      <Dialog title="Password reset" message="" submitLabel="Done" onSubmit={async () => {}} onClose={onClose}>
        <p className="ls-info">{driver.name}'s old password no longer works.</p>
        <p>
          Phone: <strong>+91 {driver.phone}</strong>
        </p>
        <p>
          New password: <strong>{result.password}</strong>
        </p>
      </Dialog>
    )
  }

  return (
    <Dialog
      title={`Reset ${driver.name}'s password`}
      message="The old password stops working as soon as you set this one."
      submitLabel="Reset password"
      disabled={password.length < 6}
      onSubmit={async () => {
        setError('')
        try {
          setResult(await onReset({ password }))
        } catch (err) {
          setError(err.message)
        }
      }}
      onClose={onClose}
    >
      <div className="ls-line">
        <input required minLength={6} maxLength={40} placeholder="New password" aria-label="New password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="button" className="ls-link" onClick={() => setPassword(generatePassword())}>
          Generate
        </button>
      </div>
      {error && <p className="ls-alert">{error}</p>}
    </Dialog>
  )
}
