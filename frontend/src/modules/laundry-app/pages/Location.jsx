import { useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useDefaultAddress, useStore } from '../context/store.jsx'
import { describePosition, getPosition } from '../api/geo.js'
import AddressForm from '../components/AddressForm.jsx'
import FlowHeader from '../components/FlowHeader.jsx'
import Icon from '../components/Icon.jsx'
import Sheet from '../components/Sheet.jsx'
import { useToast } from '../components/Toast.jsx'

/** Sets the pickup address shown on Home, reached from its location icon. */
export default function Location() {
  const { back } = useRouter()
  const { customer, request, reload } = useStore()
  const defaultAddress = useDefaultAddress()
  const showToast = useToast()
  const [detecting, setDetecting] = useState(false)
  const [detectError, setDetectError] = useState('')
  const [adding, setAdding] = useState(false)

  const setDefault = (id) => request('/me/addresses/default', { method: 'PUT', body: { id } })

  const chooseSaved = async (address) => {
    if (address.id === customer.defaultAddressId) return back()
    try {
      await setDefault(address.id)
      showToast(`Pickup location set to ${address.label}`)
      back()
    } catch (err) {
      showToast(err.message)
    }
  }

  const useCurrentLocation = async () => {
    setDetecting(true)
    setDetectError('')
    try {
      const position = await getPosition()
      const fields = await describePosition(position)
      const saved = await request('/me/addresses/current', {
        method: 'POST',
        body: { line: fields.line, area: fields.area, location: position },
      })
      if (saved.addressId) await setDefault(saved.addressId)
      await reload()
      showToast('Pickup set to your current location')
      back()
    } catch (err) {
      setDetectError(err.message)
    } finally {
      setDetecting(false)
    }
  }

  const saveNewAddress = async (addressId) => {
    setAdding(false)
    const address = customer.addresses.find((a) => a.id === addressId)
    try {
      await setDefault(addressId)
      showToast(`Pickup location set to ${address?.label ?? 'your new address'}`)
    } catch (err) {
      showToast(err.message)
    }
    back()
  }

  return (
    <main className="screen">
      <FlowHeader title="Pickup location" fallback="/home" />

      <div className="screen__scroll">
        <button
          type="button"
          className="soft-button current-location"
          disabled={detecting}
          onClick={useCurrentLocation}
        >
          <Icon name="pin" size={18} />
          {detecting ? 'Finding you…' : 'Use my current location'}
        </button>
        {detectError && !detecting && (
          <p className="muted" role="status">
            {detectError}
          </p>
        )}

        <h2 className="section-title">Saved addresses</h2>
        <div className="choices">
          {customer.addresses.map((a) => (
            <button
              key={a.id}
              type="button"
              className="choice"
              aria-pressed={a.id === defaultAddress?.id}
              onClick={() => chooseSaved(a)}
            >
              <strong>{a.label}</strong>
              <small>{a.line}</small>
            </button>
          ))}
          {customer.addresses.length === 0 && <p className="muted">No saved addresses yet.</p>}
          <button type="button" className="text-button" onClick={() => setAdding(true)}>
            + Add new address
          </button>
        </div>
      </div>

      <Sheet open={adding} title="Add address" onClose={() => setAdding(false)}>
        <AddressForm onSaved={saveNewAddress} />
      </Sheet>
    </main>
  )
}
