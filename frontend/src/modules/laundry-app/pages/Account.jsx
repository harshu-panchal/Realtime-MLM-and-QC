import { useEffect, useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useStore } from '../context/store.jsx'
import { useResource } from '../hooks/useResource.js'
import { momentOf, orderStatus } from '../utils/utils.js'
import AddressForm from '../components/AddressForm.jsx'
import Icon from '../components/Icon.jsx'
import Policies from '../components/Policies.jsx'
import ProfilePhoto from '../components/ProfilePhoto.jsx'
import Sheet from '../components/Sheet.jsx'
import { useToast } from '../components/Toast.jsx'

const SHEET_TITLES = {
  profile: 'Edit profile',
  address: 'Add address',
  help: 'Help and policies',
}

export default function Account() {
  const { navigate, exit } = useRouter()
  const { customer, catalog, locationState, actions, request } = useStore()
  const orders = useResource('/orders')
  const showToast = useToast()
  const [sheet, setSheet] = useState(null)
  const close = () => setSheet(null)

  useEffect(() => {
    if (locationState.status === 'idle') actions.refreshLocation()
  }, [locationState.status, actions])

  const menu = [
    { label: 'Wallet', onClick: () => navigate('/wallet') },
    { label: 'Notifications', onClick: () => navigate('/notifications') },
    { label: 'Offers & coupons', onClick: () => navigate('/offers') },
    { label: 'Order history', onClick: () => navigate('/orders?tab=past') },
    { label: 'Support & helpline', onClick: () => navigate('/support?tab=support') },
    { label: 'Terms, conditions & policies', onClick: () => navigate('/support?tab=terms') },
  ]

  const makeDefault = async (address) => {
    if (address.id === customer.defaultAddressId) return
    try {
      await request('/me/addresses/default', { method: 'PUT', body: { id: address.id } })
      showToast(`${address.label} is now your default address`)
    } catch (err) {
      showToast(err.message)
    }
  }

  const recent = orders.data?.orders.slice(0, 3) ?? []

  return (
    <main className="screen">
      <div className="screen__scroll account">
        <header className="profile">
          <ProfilePhoto />
          <div>
            <h1>{customer.name}</h1>
            <p>+91 {customer.phone}</p>
          </div>
          <button type="button" className="outline-button" onClick={() => setSheet('profile')}>
            Edit
          </button>
        </header>

        <section className="card current-loc-card" aria-label="Current location">
          <div className="current-loc-card__head">
            <span className="current-loc-card__title">
              <Icon name="pin" size={18} /> Current location
            </span>
            <button
              type="button"
              className="text-button"
              disabled={locationState.status === 'detecting'}
              onClick={() => actions.refreshLocation()}
            >
              {locationState.status === 'detecting' ? 'Detecting…' : 'Refresh'}
            </button>
          </div>
          {customer.currentLocation ? (
            <>
              <p className="current-loc-card__line">{customer.currentLocation.line}</p>
              <p className="muted">
                {[
                  customer.currentLocation.area,
                  locationState.zone && `Zone: ${locationState.zone}`,
                  locationState.outside && 'Outside service areas',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <p className="muted">
                GPS: {customer.currentLocation.lat.toFixed(5)}, {customer.currentLocation.lng.toFixed(5)}
              </p>
            </>
          ) : (
            <p className="muted">
              {locationState.status === 'detecting'
                ? 'Fetching your current GPS location…'
                : locationState.error || 'Location not detected yet.'}
            </p>
          )}
          {customer.currentLocation && locationState.status === 'error' && locationState.error && (
            <p className="form__error">{locationState.error}</p>
          )}
        </section>

        {recent.length > 0 && (
          <>
            <div className="section-head">
              <h2>Recent updates</h2>
            </div>
            <ul className="card rows">
              {recent.map((order) => (
                <li key={order.code}>
                  <button type="button" onClick={() => navigate(`/orders/${order.code}`)}>
                    <div>
                      <h3>
                        #{order.code} · {orderStatus(order).label}
                      </h3>
                      <p>{momentOf(order.times[order.stage] ?? order.placedAt)}</p>
                    </div>
                    <span aria-hidden="true">›</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="section-head">
          <h2>Saved addresses</h2>
          <button type="button" className="text-button" onClick={() => setSheet('address')}>
            + Add new
          </button>
        </div>
        <ul className="card rows">
          {customer.addresses.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => makeDefault(a)}>
                <div>
                  <h3>
                    {a.label}
                    {a.id === customer.defaultAddressId && ' · Default'}
                  </h3>
                  <p>{a.line}</p>
                  {catalog.areas?.[a.id]?.zone && <p>Service area: {catalog.areas[a.id].zone}</p>}
                  {catalog.areas?.[a.id]?.outside && <p>Outside our service areas</p>}
                </div>
              </button>
            </li>
          ))}
          {customer.addresses.length === 0 && <li>No saved addresses yet.</li>}
        </ul>

        <ul className="card rows menu">
          {menu.map((entry) => (
            <li key={entry.label}>
              <button type="button" onClick={entry.onClick}>
                <h3>{entry.label}</h3>
                <span aria-hidden="true">›</span>
              </button>
            </li>
          ))}
        </ul>

        <button type="button" className="logout" onClick={exit}>
          Back to shop
        </button>
      </div>

      <Sheet open={sheet !== null} title={SHEET_TITLES[sheet] ?? ''} onClose={close}>
        {sheet === 'profile' && <ProfileForm onSaved={close} />}
        {sheet === 'address' && <AddressForm onSaved={close} />}
        {sheet === 'help' && <Policies />}
      </Sheet>
    </main>
  )
}

function ProfileForm({ onSaved }) {
  const { customer, request } = useStore()
  const [name, setName] = useState(customer.name)
  const [error, setError] = useState('')

  const handleSubmit = async (event) => {
    event.preventDefault()
    try {
      await request('/me', { method: 'PATCH', body: { name: name.trim() } })
      onSaved()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <form className="form" onSubmit={handleSubmit} noValidate>
      <label>
        Name
        <input autoComplete="name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <p className="form__hint">Your mobile number +91 {customer.phone} is your login.</p>
      {error && (
        <p className="form__error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="primary-button">
        Save changes
      </button>
    </form>
  )
}
