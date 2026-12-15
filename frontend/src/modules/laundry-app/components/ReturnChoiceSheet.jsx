import { useCallback, useEffect, useState } from 'react'
import { useStore } from '../context/store.jsx'
import { useToast } from './Toast.jsx'
import { formatRupees, longDate } from '../utils/utils.js'

const CHOICES = [
  ['SELLER_DELIVERY', 'Deliver with a driver', 'Our delivery partner drops your clothes at your address'],
  ['SELF_COLLECTION', 'Collect by myself', 'Visit the laundry shop and collect your clothes with your OTP'],
]

function priceLabel(option) {
  if (!option?.enabled) return null
  if (option.amount > 0) return `+${formatRupees(option.amount)}`
  if (option.amount < 0) return `Save ${formatRupees(-option.amount)}`
  if (option.fee > 0) return formatRupees(option.fee)
  return 'Free'
}

/**
 * Customer popup body shown when laundry processing completes:
 * lets them choose whether a driver should deliver the clothes or they will collect from the seller.
 */
export default function ReturnChoiceSheet({ orderCode, onDone }) {
  const { customer, request } = useStore()
  const showToast = useToast()
  const [addressId, setAddressId] = useState('')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [method, setMethod] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [busy, setBusy] = useState(false)

  const loadOptions = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const q = addressId ? `?addressId=${encodeURIComponent(addressId)}` : ''
      const res = await request(`/orders/${orderCode}/return-choice${q}`)
      setData(res)
      if (!res.awaiting) {
        onDone?.(null)
        return
      }
      setMethod((current) => {
        if (current && res.options?.[current]?.enabled) return current
        if (res.preferredMethod && res.options?.[res.preferredMethod]?.enabled) return res.preferredMethod
        return CHOICES.find(([m]) => res.options?.[m]?.enabled)?.[0] ?? 'SELLER_DELIVERY'
      })
    } catch (err) {
      setLoadError(err.message)
    } finally {
      setLoading(false)
    }
  }, [orderCode, addressId, request, onDone])

  useEffect(() => {
    loadOptions()
  }, [loadOptions])

  const selected = data?.options?.[method]
  const canConfirm = Boolean(selected?.enabled && !loading && !busy)

  const submit = async () => {
    if (!canConfirm) return
    setBusy(true)
    setSubmitError('')
    try {
      const body = {
        method,
        ...(method === 'SELLER_DELIVERY' && addressId ? { addressId } : {}),
        ...(selected.amount > 0 ? { confirmAmount: selected.amount } : {}),
      }
      const res = await request(`/orders/${orderCode}/return-choice`, { method: 'POST', body })
      showToast(
        method === 'SELF_COLLECTION'
          ? 'Self-collection confirmed. Show your OTP at the shop.'
          : 'Driver delivery confirmed. The shop is arranging your driver.',
      )
      window.dispatchEvent(new CustomEvent('laundry:orders-updated', { detail: { code: orderCode } }))
      onDone?.(res.order)
    } catch (err) {
      setSubmitError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (loading && !data) {
    return (
      <div className="form">
        <p className="muted">Loading delivery and shop pickup options…</p>
      </div>
    )
  }

  if (loadError && !data) {
    return (
      <div className="form">
        <p className="form__error">{loadError}</p>
        <button type="button" className="secondary-button" onClick={loadOptions}>
          Try again
        </button>
      </div>
    )
  }

  if (!data) return null

  return (
    <div className="form">
      <p className="form__hint">
        Your laundry for <strong>#{orderCode}</strong>
        {data.shop?.name ? ` from ${data.shop.name}` : ''} is ready. Choose how you would like to receive it:
      </p>

      <div className="methods" role="radiogroup" aria-label="Return option">
        {CHOICES.map(([value, title, fallbackDesc]) => {
          const opt = data.options?.[value]
          const disabled = !opt?.enabled
          const feeTag = priceLabel(opt)
          const when = opt?.day ? `${longDate(opt.day)}${opt.slot?.label ? `, ${opt.slot.label}` : ''}` : ''
          let subtitle = fallbackDesc
          if (disabled) {
            subtitle = opt?.reason || 'Not available right now'
          } else if (value === 'SELLER_DELIVERY') {
            subtitle = `${opt.address || 'Your delivery address'}${when ? ` · ${when}` : ''}`
          } else {
            const addr = opt.shopAddress || data.shop?.address || 'Shop counter'
            const openHint = data.shop?.open === false ? ' · Shop closed right now' : ''
            subtitle = `${addr}${when ? ` · ${when}` : ''}${openHint}`
          }

          return (
            <label key={value} className={`method${disabled ? ' method--off' : ''}`}>
              <input
                type="radio"
                name={`return-choice-${orderCode}`}
                checked={method === value}
                disabled={disabled}
                onChange={() => {
                  setSubmitError('')
                  setMethod(value)
                }}
              />
              <span>
                <strong>
                  {title}
                  {feeTag && <em>{feeTag}</em>}
                </strong>
                <small>{subtitle}</small>
              </span>
            </label>
          )
        })}
      </div>

      {method === 'SELLER_DELIVERY' && customer?.addresses?.length > 0 && (
        <label>
          Delivery address
          <select
            value={addressId}
            onChange={(e) => {
              setSubmitError('')
              setAddressId(e.target.value)
            }}
          >
            <option value="">Default order address</option>
            {customer.addresses.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}: {a.line}
              </option>
            ))}
          </select>
        </label>
      )}

      {selected?.enabled && selected.amount !== 0 && (
        <p className="form__hint">
          {selected.amount > 0
            ? `Additional fee of ${formatRupees(selected.amount)} will be collected at delivery.`
            : `${formatRupees(-selected.amount)} difference will be refunded or adjusted.`}
        </p>
      )}

      {(submitError || loadError) && <p className="form__error">{submitError || loadError}</p>}

      <button type="button" className="primary-button" disabled={!canConfirm} onClick={submit}>
        {busy ? 'Confirming…' : method === 'SELF_COLLECTION' ? 'Confirm self-collection' : 'Confirm driver delivery'}
      </button>
    </div>
  )
}
