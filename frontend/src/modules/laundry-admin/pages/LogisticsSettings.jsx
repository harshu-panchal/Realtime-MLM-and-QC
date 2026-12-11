import { useState } from 'react'
import { useAction, useResource } from '../hooks/hooks.js'
import { dateTime } from '../utils/utils.js'
import { LoadState, PageHeader, Stale, Table } from '../components/ui.jsx'

/**
 * Admin → Laundry Logistics Settings: which pickup and return methods customers
 * can choose, the default fees, booking lead time, reminders and change rules.
 * Sellers choose within these; the server enforces every rule.
 */
export default function LogisticsSettings() {
  const { data, error, reload, replace } = useResource('/logistics/settings')
  const [run, busy] = useAction()

  if (!data) return <LoadState error={error} onRetry={reload} />

  const save = async (body) => {
    const result = await run('/logistics/settings', { method: 'PUT', body, message: 'Logistics settings saved' })
    if (result) replace(result)
  }

  return (
    <>
      <PageHeader
        title="Laundry logistics settings"
        subtitle="How customers send clothes to a shop and get them back. Bookings already placed keep their methods and charges."
      />
      <Stale error={error} />
      <div className="split">
        <SettingsForm key={JSON.stringify(data.values)} data={data} busy={busy} onSave={save} />
        <section className="card block">
          <h2>Recent changes</h2>
          <Table columns={['When', 'Who', 'Changed']} empty="Nothing has been changed yet.">
            {data.audit.map((entry) => (
              <tr key={entry.id}>
                <td>{dateTime(entry.at)}</td>
                <td>{entry.actor}</td>
                <td>{describe(entry, data.fields)}</td>
              </tr>
            ))}
          </Table>
        </section>
      </div>
    </>
  )
}

function describe(entry, fields) {
  const labels = Object.fromEntries([...fields.flags, ...fields.numbers, ...fields.fees].map((f) => [f.key, f.label]))
  const changes = Object.entries(entry.changes ?? {}).filter(([key]) => key !== 'shop')
  const text = changes
    .map(([key, { from, to }]) => `${labels[key] ?? key}: ${JSON.stringify(from)} → ${JSON.stringify(to)}`)
    .join('; ')
  return entry.action === 'seller_logistics_updated' ? `A seller's preferences: ${text}` : text
}

const METHOD_FLAGS = ['selfDropOffEnabled', 'sellerPickupEnabled', 'selfCollectionEnabled', 'sellerDeliveryEnabled']
const ZONE_FLAGS = ['sellerZoneOverride']
const CHANGE_FLAGS = ['customerChangesEnabled', 'returnChangeAfterHandover']
const CHARGE_FLAGS = ['pickupChargesEnabled', 'returnChargesEnabled']

function SettingsForm({ data, busy, onSave }) {
  const [values, setValues] = useState(data.values)
  const set = (key, value) => setValues((v) => ({ ...v, [key]: value }))
  const flag = (key) => data.fields.flags.find((f) => f.key === key)

  const badNumber = data.fields.numbers.find(({ key, min, max }) => {
    const n = Number(values[key])
    return values[key] === '' || !Number.isInteger(n) || n < min || n > max
  })
  const noWayIn = !values.selfDropOffEnabled && !values.sellerPickupEnabled
  const noWayBack = !values.selfCollectionEnabled && !values.sellerDeliveryEnabled
  const problem = badNumber
    ? `${badNumber.label} must be a whole number from ${badNumber.min} to ${badNumber.max}.`
    : noWayIn
      ? 'Keep at least one way for clothes to reach the shop.'
      : noWayBack
        ? 'Keep at least one way for clothes to go back.'
        : ''

  const checks = (keys) =>
    keys.map((key) => (
      <label key={key} className="check">
        <input type="checkbox" checked={values[key]} onChange={(e) => set(key, e.target.checked)} />
        {flag(key)?.label ?? key}
      </label>
    ))

  return (
    <form
      className="billing"
      onSubmit={(event) => {
        event.preventDefault()
        onSave(
          Object.fromEntries(
            Object.entries(values).map(([key, value]) => [key, typeof value === 'boolean' ? value : Number(value)]),
          ),
        )
      }}
    >
      <section className="card block">
        <h2>Methods customers can choose</h2>
        <p className="muted">Switching one off hides it at checkout for every seller. Sellers cannot switch it back on.</p>
        <div className="choice-list">{checks(METHOD_FLAGS)}</div>
      </section>

      <section className="card block">
        <h2>Service areas</h2>
        <div className="choice-list">{checks(ZONE_FLAGS)}</div>
      </section>

      <section className="card block">
        <h2>Customer pickup &amp; delivery fees</h2>
        <p className="muted">
          Off by default: customers pay no booking charges and commission is deducted from the seller. Switch one
          on only once its rate card is set in Billing.
        </p>
        <div className="choice-list">{checks(CHARGE_FLAGS)}</div>
      </section>

      <section className="card block">
        <h2>Booking, reminders and changes</h2>
        <div className="choice-list">{checks(CHANGE_FLAGS)}</div>
        <div className="billing__fields">
          {data.fields.numbers.map(({ key, label, min, max }) => (
            <label key={key} className="field">
              {label}
              <input
                type="number"
                inputMode="numeric"
                min={min}
                max={max}
                step={1}
                value={values[key]}
                onChange={(e) => set(key, e.target.value)}
              />
            </label>
          ))}
        </div>
      </section>

      <button type="submit" className="button button--blue button--block" disabled={busy || Boolean(problem)}>
        Save settings
      </button>
      {problem && <p className="form-error">{problem}</p>}
    </form>
  )
}
