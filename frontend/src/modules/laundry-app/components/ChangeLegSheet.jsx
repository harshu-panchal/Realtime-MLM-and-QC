import { useEffect, useState } from 'react'
import { useStore } from '../context/store.jsx'
import { formatRupees } from '../utils/utils.js'

const CHOICES = {
  pickup: [
    ['SELF_DROP_OFF', "I'll drop off at the shop"],
    ['SELLER_PICKUP', 'Pick up from my address'],
  ],
  return: [
    ['SELF_COLLECTION', "I'll collect from the shop"],
    ['SELLER_DELIVERY', 'Deliver to my address'],
  ],
}

/**
 * Changing how the clothes come in (`leg` pickup) or go back (`leg` return).
 * The server says what it would cost and whether the shop must approve; a higher
 * fee is sent only with the customer's confirmation of that exact amount.
 */
export default function ChangeLegSheet({ order, leg, onDone }) {
  const { customer, request } = useStore()
  const current = leg === 'pickup' ? order.pickupMethod : order.returnMethod
  const [method, setMethod] = useState(CHOICES[leg].find(([m]) => m !== current)[0])
  const [addressId, setAddressId] = useState(customer.addresses[0]?.id ?? '')
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const needsAddress = method === 'SELLER_PICKUP' || method === 'SELLER_DELIVERY'

  const body = { leg, method, ...(needsAddress && { addressId }) }

  // Choosing again clears the old preview first, in the handlers below.
  const pick = (next) => {
    setPreview(null)
    setError('')
    next()
  }

  useEffect(() => {
    let live = true
    request(`/orders/${order.code}/changes/preview`, { method: 'POST', body: { leg, method, ...(needsAddress && { addressId }) } })
      .then((res) => live && setPreview(res.change))
      .catch((err) => live && setError(err.message))
    return () => {
      live = false
    }
  }, [order.code, leg, method, addressId, needsAddress, request])

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await request(`/orders/${order.code}/changes`, {
        method: 'POST',
        body: { ...body, ...(preview?.amount > 0 && { confirmAmount: preview.amount }) },
      })
      onDone(res.applied ? 'Your booking is updated' : 'Sent to the shop for approval')
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  return (
    <div className="form">
      <div className="methods" role="radiogroup">
        {CHOICES[leg].map(([value, label]) => (
          <label key={value} className="method">
            <input type="radio" name="change-method" checked={method === value} onChange={() => pick(() => setMethod(value))} />
            <span>
              <strong>{label}</strong>
              {value === current && <small>Your current choice</small>}
            </span>
          </label>
        ))}
      </div>
      {needsAddress && (
        <label>
          Address
          <select value={addressId} onChange={(e) => pick(() => setAddressId(e.target.value))}>
            {customer.addresses.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}: {a.line}
              </option>
            ))}
          </select>
        </label>
      )}
      {preview && (
        <p className="form__hint">
          {preview.slot?.label && `${preview.day ?? ''} · ${preview.slot.label}. `}
          {preview.amount > 0
            ? `This costs ${formatRupees(preview.amount)} more, paid at the final hand-over.`
            : preview.amount < 0
              ? `You get ${formatRupees(-preview.amount)} back.`
              : 'No change in price.'}{' '}
          {preview.needsApproval ? 'The shop must approve it first.' : 'It applies straight away.'}
        </p>
      )}
      {error && (
        <p className="form__error" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="primary-button" disabled={busy || !preview} onClick={submit}>
        {preview?.amount > 0 ? `Confirm ${formatRupees(preview.amount)} and ${preview.needsApproval ? 'ask' : 'change'}` : preview?.needsApproval ? 'Ask the shop' : 'Change'}
      </button>
    </div>
  )
}
