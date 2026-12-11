import { useState } from 'react'
import { useAction, useResource } from '../hooks/hooks.js'
import { dateTime } from '../utils/utils.js'
import { LoadState, PageHeader, Stale, Table } from '../components/ui.jsx'

export default function AssignmentSettings() {
  const { data, error, reload, replace } = useResource('/assignments/settings')
  const [run, busy] = useAction()

  if (!data) return <LoadState error={error} onRetry={reload} />

  const save = async (body) => {
    const result = await run('/assignments/settings', { method: 'PUT', body, message: 'Settings saved' })
    if (result) replace(result)
  }

  return (
    <>
      <PageHeader
        title="Driver & assignment settings"
        subtitle="Rules for seller personal drivers and zone broadcasts. Changes apply to bookings from now on."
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
  const labels = Object.fromEntries([...fields.flags, ...fields.numbers].map((f) => [f.key, f.label]))
  if (entry.action === 'driver_service_updated') return 'Changed where a driver works'
  return Object.entries(entry.changes)
    .map(([key, { from, to }]) => `${labels[key] ?? key}: ${String(from)} → ${String(to)}`)
    .join('; ')
}

function SettingsForm({ data, busy, onSave }) {
  const [values, setValues] = useState(data.values)
  const set = (key, value) => setValues((v) => ({ ...v, [key]: value }))

  const problem = data.fields.numbers.find(({ key, min, max }) => {
    const n = Number(values[key])
    return values[key] === '' || !Number.isInteger(n) || n < min || n > max
  })
  const order = Number(values.personalMinutesDefault) > Number(values.personalMinutesMax)

  return (
    <form
      className="billing"
      onSubmit={(event) => {
        event.preventDefault()
        onSave(
          Object.fromEntries(
            Object.entries(values).map(([key, value]) => [
              key,
              typeof value === 'boolean' ? value : Number(value),
            ]),
          ),
        )
      }}
    >
      <section className="card block">
        <h2>Who can take bookings</h2>
        <div className="choice-list">
          {data.fields.flags.map(({ key, label }) => (
            <label key={key} className="check">
              <input type="checkbox" checked={values[key]} onChange={(e) => set(key, e.target.checked)} />
              {label}
            </label>
          ))}
        </div>
      </section>

      <section className="card block">
        <h2>Timing and limits</h2>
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
        {order && <p className="form-error">The default window cannot be longer than the longest window.</p>}
      </section>

      <button type="submit" className="button button--blue button--block" disabled={busy || Boolean(problem) || order}>
        Save settings
      </button>
      {problem && (
        <p className="form-error">
          {problem.label} must be a whole number from {problem.min} to {problem.max}.
        </p>
      )}
    </form>
  )
}
