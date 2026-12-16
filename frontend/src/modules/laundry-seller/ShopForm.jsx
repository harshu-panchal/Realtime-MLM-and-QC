import { useState } from 'react'
import { LocateFixed } from 'lucide-react'
import { hasMapsKey } from '../laundry-admin/maps/maps.js'
import LocationPicker from '../laundry-admin/maps/LocationPicker.jsx'

/** The shop's details. Sending them asks the admin for approval. */
export default function ShopForm({ shop, act }) {
  const [form, setForm] = useState({
    ownerName: shop.ownerName,
    name: shop.name,
    address: shop.address,
    manualAddress: shop.address,
    gstin: shop.gstin,
    lat: shop.location?.lat ?? '',
    lng: shop.location?.lng ?? '',
  })
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  // Remounts the map when the position comes from the device.
  const [mapKey, setMapKey] = useState(0)

  const change = (patch) => {
    setForm((f) => ({ ...f, ...patch }))
    setMessage('')
  }
  const bind = (name) => ({ value: form[name], onChange: (e) => change({ [name]: e.target.value }) })
  const pinned = form.lat !== '' && form.lng !== ''

  const locate = () => {
    if (!navigator.geolocation) return setMessage('This device cannot share its location.')
    setMessage('Finding you…')
    return navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        change({ lat: coords.latitude, lng: coords.longitude })
        setMapKey((k) => k + 1)
      },
      () => setMessage('Could not read your location. Allow location access and try again.'),
      { enableHighAccuracy: true, timeout: 15_000 },
    )
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!pinned) return setMessage('Set your shop location first.')
    setBusy(true)
    const { ownerName, name, address, manualAddress, gstin, lat, lng } = form
    const finalAddress = (manualAddress || '').trim() || address
    await act('/me', {
      method: 'PUT',
      body: { ownerName, name, address: finalAddress, gstin, location: { lat: Number(lat), lng: Number(lng) } },
    })
    return setBusy(false)
  }

  return (
    <form className="ls-card ls-form" onSubmit={submit}>
      <h2>Shop details</h2>
      <label>
        Owner name
        <input required minLength={2} maxLength={60} {...bind('ownerName')} />
      </label>
      <label>
        Shop name
        <input required minLength={2} maxLength={60} {...bind('name')} />
      </label>
      {!hasMapsKey && (
        <button type="button" className="ls-soft" onClick={locate}>
          <LocateFixed size={16} /> Use my current location
        </button>
      )}
      {hasMapsKey && (
        <LocationPicker
          key={mapKey}
          initial={pinned ? { lat: Number(form.lat), lng: Number(form.lng) } : undefined}
          onPick={({ location, line }) => change({ ...location, ...(line && { address: line.slice(0, 200) }) })}
        />
      )}
      <details className="ls-coords" open={!hasMapsKey}>
        <summary>{pinned ? 'Location pinned · edit coordinates' : 'Enter coordinates'}</summary>
        <div className="ls-row">
          <label>
            Latitude
            <input type="number" step="any" min={-90} max={90} {...bind('lat')} />
          </label>
          <label>
            Longitude
            <input type="number" step="any" min={-180} max={180} {...bind('lng')} />
          </label>
        </div>
      </details>
      <label>
        Shop address (auto-filled from location)
        <input minLength={5} maxLength={200} {...bind('address')} />
      </label>
      <label>
        Shop address (type manually)
        <input required minLength={5} maxLength={200} placeholder="Enter your shop address" {...bind('manualAddress')} />
      </label>
      <label>
        GSTIN (optional)
        <input maxLength={15} {...bind('gstin')} />
      </label>
      {message && (
        <p className="ls-info" role="status">
          {message}
        </p>
      )}
      <button type="submit" className="ls-primary" disabled={busy}>
        {shop.status === 'pending' ? 'Update details' : shop.status === 'approved' ? 'Save' : 'Send for approval'}
      </button>
    </form>
  )
}
