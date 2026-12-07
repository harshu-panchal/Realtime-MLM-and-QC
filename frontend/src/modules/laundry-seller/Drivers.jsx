import { useCallback, useEffect, useState } from 'react'
import { UserPlus, Users } from 'lucide-react'
import Dialog from './Dialog.jsx'

const VEHICLES = [
  ['', 'Vehicle type (optional)'],
  ['two_wheeler', 'Two wheeler'],
  ['three_wheeler', 'Three wheeler'],
  ['four_wheeler', 'Four wheeler'],
  ['van', 'Van'],
]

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
  const [removing, setRemoving] = useState(null)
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
      <button type="button" className="ls-primary" onClick={() => setAdding(true)}>
        <UserPlus size={18} /> Invite a driver
      </button>
      {notice && <p className="ls-info">{notice}</p>}
      {error && <p className="ls-alert">{error}</p>}
      {!drivers && !error && <span className="ls-spinner" role="status" aria-label="Loading" />}
      {drivers?.length === 0 && (
        <div className="ls-card ls-empty">
          <Users size={32} />
          <p>You have no drivers of your own yet. Invite one by mobile number. When you have none, you can still ask drivers in your zone.</p>
        </div>
      )}
      {waiting.length > 0 && <h2 className="ls-section">Invitations sent</h2>}
      {waiting.map((driver) => (
        <DriverCard key={driver.id} driver={driver} onRemove={() => setRemoving(driver)} />
      ))}
      {accepted.length > 0 && <h2 className="ls-section">My drivers</h2>}
      {accepted.map((driver) => (
        <DriverCard key={driver.id} driver={driver} onRemove={() => setRemoving(driver)} />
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

function DriverCard({ driver, onRemove }) {
  const [tone, label] = VERIFICATION[driver.verification] ?? VERIFICATION.pending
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
      <button type="button" className="ls-ghost ls-reject" onClick={onRemove}>
        Remove
      </button>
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
      <select aria-label="Vehicle type" {...bind('vehicleType')}>
        {VEHICLES.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <input maxLength={20} placeholder="Vehicle number (optional)" aria-label="Vehicle number" {...bind('vehiclePlate')} />
    </Dialog>
  )
}
