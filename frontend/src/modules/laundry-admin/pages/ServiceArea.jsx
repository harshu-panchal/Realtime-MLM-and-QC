import { useState } from 'react'
import { useAction, useResource } from '../hooks/hooks.js'
import { LoadState, PageHeader, Stale } from '../components/ui.jsx'

export default function ServiceArea() {
  const { data, error, reload, replace } = useResource('/service-area')
  const [run, busy] = useAction()
  const [radiusKm, setRadiusKm] = useState(null)

  if (!data) return <LoadState error={error} onRetry={reload} />
  const value = radiusKm ?? data.radiusKm

  const save = async (event) => {
    event.preventDefault()
    const result = await run('/service-area', { method: 'PUT', body: { radiusKm: value }, message: 'Service radius saved' })
    if (result) {
      replace(result)
      setRadiusKm(null)
    }
  }

  return (
    <>
      <PageHeader
        title="Service area"
        subtitle="The one radius that decides which shops a customer can see, measured from their live location."
      />
      <Stale error={error} />
      <form className="billing" onSubmit={save}>
        <section className="card block">
          <h2>Service radius</h2>
          <p className="hint">
            A customer only sees laundry shops within this many kilometres of their live location. Any approved shop
            may register anywhere; this radius alone decides who can see it.
          </p>
          <div className="billing__fields">
            <label className="field">
              Radius (km)
              <input
                required
                type="number"
                min={1}
                max={100}
                step="0.5"
                value={value}
                onChange={(e) => setRadiusKm(e.target.value)}
              />
            </label>
          </div>
          <button type="submit" className="button button--blue" disabled={busy}>
            Save
          </button>
        </section>
      </form>
    </>
  )
}
