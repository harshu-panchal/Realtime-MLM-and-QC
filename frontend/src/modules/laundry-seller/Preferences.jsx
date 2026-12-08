import { useCallback, useEffect, useState } from 'react'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const METHODS = [
  ['selfDropOff', 'SELF_DROP_OFF', 'Customer self drop-off', 'Customers bring their clothes to your shop.'],
  ['sellerPickup', 'SELLER_PICKUP', 'Seller pickup', 'Your driver, or a zone driver, collects from the customer.'],
  ['selfCollection', 'SELF_COLLECTION', 'Customer self collection', 'Customers collect clean clothes from your shop.'],
  ['sellerDelivery', 'SELLER_DELIVERY', 'Seller delivery', 'Your driver, or a zone driver, delivers to the customer.'],
]

const toForm = (values) => ({
  ...values,
  pickupFee: values.pickupFee ?? '',
  returnFee: values.returnFee ?? '',
})

/**
 * Seller → Settings → Pickup & Delivery Preferences. The seller chooses within
 * what the admin allows; the server checks every rule and explains a refusal.
 */
export default function Preferences({ request }) {
  const [data, setData] = useState(null)
  const [form, setForm] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const apply = useCallback((next) => {
    setData(next)
    setForm(toForm(next.values))
  }, [])

  useEffect(() => {
    request('/logistics')
      .then(apply)
      .catch((err) => setError(err.message))
  }, [request, apply])

  if (!form) {
    return error ? <p className="ls-alert">{error}</p> : <span className="ls-spinner" role="status" aria-label="Loading" />
  }

  const change = (patch) => {
    setForm((f) => ({ ...f, ...patch }))
    setNotice('')
    setError('')
  }
  const toggleIn = (key, id) =>
    change({ [key]: form[key].includes(id) ? form[key].filter((x) => x !== id) : [...form[key], id] })

  const hoursSet = form.hours.length > 0
  const hourOf = (day) => form.hours.find((h) => h.day === day) ?? { day, closed: true, open: '09:00', close: '21:00' }
  const setHour = (day, patch) =>
    change({ hours: [...form.hours.filter((h) => h.day !== day), { ...hourOf(day), ...patch }].sort((a, b) => a.day - b.day) })

  const save = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const body = {
        ...form,
        pickupFee: form.pickupFee === '' ? null : Number(form.pickupFee),
        returnFee: form.returnFee === '' ? null : Number(form.returnFee),
        pickupPrepMinutes: Number(form.pickupPrepMinutes),
        returnPrepMinutes: Number(form.returnPrepMinutes),
      }
      apply(await request('/logistics', { method: 'PUT', body }))
      setNotice('Preferences saved')
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  const { allowed, effective, platform, shop } = data

  return (
    <form className="ls-form" onSubmit={save}>
      <section className="ls-card ls-form">
        <h2>Your shop</h2>
        <p className="ls-muted">
          {shop.name} · {shop.address || 'No address yet'}
          {shop.zone ? ` · ${shop.zone.name}` : ' · outside our zones'}
        </p>
        {!shop.addressValid && (
          <p className="ls-alert">Add your shop address and map pin in Profile → Shop details before customers can come to you.</p>
        )}
        <p className="ls-note">Change the shop name, address or map pin in Profile → Shop details. That sends the shop for approval again.</p>
      </section>

      <section className="ls-card ls-form">
        <h2>How customers send and get back clothes</h2>
        {METHODS.map(([key, method, label, note]) => {
          const adminOff = !allowed[key]
          return (
            <div key={key} className="ls-line">
              <div>
                <strong>{label}</strong>
                <p className="ls-muted">
                  {adminOff ? 'Switched off for the platform by the admin.' : note}
                  {!adminOff && form[key] && !effective[method]?.enabled && effective[method]?.reason
                    ? ` Not shown to customers: ${effective[method].reason}.`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form[key] && !adminOff}
                aria-label={label}
                className="ls-switch"
                disabled={adminOff}
                onClick={() => change({ [key]: !form[key] })}
              />
            </div>
          )
        })}
      </section>

      <section className="ls-card ls-form">
        <h2>Opening hours</h2>
        <div className="ls-line">
          <span className="ls-muted">
            {hoursSet ? 'Drop-off and collection times follow these hours.' : 'Open whenever a platform time slot is open.'}
          </span>
          <button
            type="button"
            className="ls-soft"
            onClick={() =>
              change({ hours: hoursSet ? [] : DAYS.map((_, day) => ({ day, closed: false, open: '09:00', close: '21:00' })) })
            }
          >
            {hoursSet ? 'Use platform times' : 'Set my hours'}
          </button>
        </div>
        {hoursSet &&
          DAYS.map((name, day) => {
            const h = hourOf(day)
            return (
              <div key={name} className="ls-line ls-hours">
                <label className="ls-check">
                  <input type="checkbox" checked={!h.closed} onChange={(e) => setHour(day, { closed: !e.target.checked })} />
                  {name}
                </label>
                <span>
                  <input type="time" aria-label={`${name} opens`} disabled={h.closed} value={h.open} onChange={(e) => setHour(day, { open: e.target.value })} />
                  {' – '}
                  <input type="time" aria-label={`${name} closes`} disabled={h.closed} value={h.close} onChange={(e) => setHour(day, { close: e.target.value })} />
                </span>
              </div>
            )
          })}
      </section>

      <section className="ls-card ls-form">
        <h2>Drop-off and collection times</h2>
        <p className="ls-muted">None chosen means every open platform time inside your hours.</p>
        {[
          ['dropOffSlots', 'Drop-off times'],
          ['collectionSlots', 'Collection times'],
        ].map(([key, label]) => (
          <div key={key} className="ls-field">
            {label}
            <div className="ls-chips" role="group" aria-label={label}>
              {data.slots.map((slot) => (
                <button key={slot.id} type="button" aria-pressed={form[key].includes(slot.id)} onClick={() => toggleIn(key, slot.id)}>
                  {slot.label}
                </button>
              ))}
            </div>
          </div>
        ))}
        <label>
          Collection instructions for customers
          <textarea
            rows={2}
            maxLength={300}
            placeholder="e.g. Ask at the counter, bring your collection code"
            value={form.collectionInstructions}
            onChange={(e) => change({ collectionInstructions: e.target.value })}
          />
        </label>
      </section>

      <section className="ls-card ls-form">
        <h2>Pickup and delivery</h2>
        {allowed.extraZones ? (
          [
            ['pickupZones', 'Extra pickup zones'],
            ['deliveryZones', 'Extra delivery zones'],
          ].map(([key, label]) => (
            <div key={key} className="ls-field">
              {label}
              <div className="ls-chips" role="group" aria-label={label}>
                {data.zones
                  .filter((z) => !z.own)
                  .map((zone) => (
                    <button key={zone.id} type="button" aria-pressed={form[key].includes(zone.id)} onClick={() => toggleIn(key, zone.id)}>
                      {zone.name}
                    </button>
                  ))}
              </div>
            </div>
          ))
        ) : (
          <p className="ls-muted">You pick up and deliver in your own zone{shop.zone ? `: ${shop.zone.name}` : ''}.</p>
        )}
        {[
          ['pickupFee', 'Pickup charge (₹)', platform.pickupFee, platform.pickupChargesEnabled],
          ['returnFee', 'Return delivery charge (₹)', platform.deliveryFee, platform.returnChargesEnabled],
        ].map(([key, label, fallback, charged]) => (
          <label key={key}>
            {label}
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={10000}
              step="0.01"
              disabled={!allowed.ownFees || !charged}
              placeholder={`Platform: ₹${fallback}`}
              value={form[key]}
              onChange={(e) => change({ [key]: e.target.value })}
            />
            <span className="ls-muted">
              {!charged ? 'The platform does not charge for this right now.' : allowed.ownFees ? 'Leave empty for the platform charge.' : 'The platform charge applies.'}
            </span>
          </label>
        ))}
        {[
          ['pickupPrepMinutes', 'Minimum notice before a pickup or drop-off (minutes)'],
          ['returnPrepMinutes', 'Minimum time after ready before a delivery (minutes)'],
        ].map(([key, label]) => (
          <label key={key}>
            {label}
            <input type="number" inputMode="numeric" min={0} max={2880} step={1} value={form[key]} onChange={(e) => change({ [key]: e.target.value })} />
          </label>
        ))}
      </section>

      {error && (
        <p className="ls-alert" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="ls-success" role="status">
          {notice}
        </p>
      )}
      <button type="submit" className="ls-primary" disabled={busy}>
        {busy ? 'Saving…' : 'Save preferences'}
      </button>
    </form>
  )
}
