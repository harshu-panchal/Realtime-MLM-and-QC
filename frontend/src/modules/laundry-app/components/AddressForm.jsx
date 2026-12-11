import { useCallback, useEffect, useRef, useState } from 'react'
import { describePosition, getPosition } from '../api/geo.js'
import { hasMapsKey } from '../api/maps.js'
import { useStore } from '../context/store.jsx'
import Icon from './Icon.jsx'
import LocationPicker from './LocationPicker.jsx'

const AREA_MAX_LENGTH = 30

export default function AddressForm({ onSaved }) {
  const { request, reload } = useStore()
  const [busy, setBusy] = useState(false)
  const [locating, setLocating] = useState(false)
  const [fields, setFields] = useState({ label: '', line: '', area: '' })
  const [location, setLocation] = useState(null)
  const [error, setError] = useState('')
  // Whether the pinned spot is in a service zone.
  const [check, setCheck] = useState(null)
  const autoTriedRef = useRef(false)

  const detectCurrent = useCallback(async ({ silent = false } = {}) => {
    setLocating(true)
    if (!silent) setError('')
    try {
      const pos = await getPosition()
      const described = await describePosition(pos)
      setLocation(pos)
      setFields((f) => ({
        ...f,
        line: silent && f.line.trim() ? f.line : described.line,
        area: silent && f.area.trim() ? f.area : described.area.slice(0, AREA_MAX_LENGTH),
      }))
    } catch (err) {
      if (!silent) setError(err.message)
    } finally {
      setLocating(false)
    }
  }, [])

  useEffect(() => {
    if (autoTriedRef.current) return
    autoTriedRef.current = true
    detectCurrent({ silent: true })
  }, [detectCurrent])

  useEffect(() => {
    if (!location) return undefined
    let current = true
    request(`/zones/check?lat=${location.lat}&lng=${location.lng}`)
      .then((result) => current && setCheck(result))
      .catch(() => current && setCheck(null))
    return () => {
      current = false
    }
  }, [location, request])

  const handlePick = ({ location, line, area }) => {
    setLocation(location)
    if (line === undefined) return
    setFields((f) => ({ ...f, line, area: area.slice(0, AREA_MAX_LENGTH) }))
    setError('')
  }

  const bind = (name) => ({
    value: fields[name],
    onChange: (e) => {
      setFields((f) => ({ ...f, [name]: e.target.value }))
      setError('')
    },
  })

  const handleSubmit = async (event) => {
    event.preventDefault()
    const address = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.trim()]))
    if (Object.values(address).some((v) => !v)) return setError('Fill in all three fields')
    setBusy(true)
    try {
      const { customer } = await request('/me/addresses', {
        method: 'POST',
        body: { ...address, location },
      })
      // Refreshes the zone details for the new address.
      await reload()
      onSaved(customer.addresses.at(-1).id)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
    return undefined
  }

  return (
    <form className="form" onSubmit={handleSubmit} noValidate>
      <label>
        Name
        <input placeholder="Home, Office…" maxLength={20} {...bind('label')} />
      </label>
      <button
        type="button"
        className="soft-button"
        disabled={locating || busy}
        onClick={() => detectCurrent({ silent: false })}
      >
        <Icon name="pin" size={16} />
        {locating ? 'Detecting current location…' : 'Use my current location'}
      </button>
      {hasMapsKey && <LocationPicker onPick={handlePick} />}
      {check?.inUse && (
        <p className={check.zone ? 'note' : 'note note--warn'} role="status">
          {check.zone
            ? `We serve this area: ${check.zone}`
            : 'This spot is outside our service areas, so pickups cannot be booked here yet.'}
        </p>
      )}
      <label>
        Address
        <input placeholder="Flat, building, street" autoComplete="street-address" {...bind('line')} />
      </label>
      <label>
        Area
        <input placeholder="Locality" maxLength={AREA_MAX_LENGTH} {...bind('area')} />
      </label>
      {error && (
        <p className="form__error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="primary-button" disabled={busy}>
        Save address
      </button>
    </form>
  )
}
