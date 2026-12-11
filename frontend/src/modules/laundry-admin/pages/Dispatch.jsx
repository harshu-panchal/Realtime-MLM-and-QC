import { useMemo, useState } from 'react'
import { useAction, useResource } from '../hooks/hooks.js'
import { dateTime, formatPhone, plural } from '../utils/utils.js'
import LiveMap from '../maps/LiveMap.jsx'
import { Badge, LoadState, PageHeader, Stale, Table } from '../components/ui.jsx'

export default function Dispatch() {
  const { data, error, reload, replace } = useResource('/live', { interval: 10_000 })
  const [run, busy] = useAction()

  // Kept between renders so the map only redraws when the data changes.
  const markers = useMemo(() => (data ? markersOf(data) : []), [data])
  const zones = data?.zones ?? []

  if (!data) return <LoadState error={error} onRetry={reload} />

  const save = async (body) => {
    const result = await run('/live/dispatch', { method: 'PUT', body, message: 'Dispatch settings saved' })
    if (result) replace(result)
  }

  return (
    <>
      <PageHeader
        title="Live map & dispatch"
        subtitle="Online drivers where they are now. Numbers are drivers, S is a shop."
      />
      <Stale error={error} />
      <div className="split">
        <div>
          <div className="card block">
            <LiveMap markers={markers} zones={zones} className="live-map--tall" />
          </div>
          <h2 className="section-title zone-form__heading">Online drivers</h2>
          <Table
            columns={['#', 'Driver', 'Mobile', 'Zone now', 'Open jobs', 'Location']}
            empty="No driver is online."
          >
            {data.drivers.map((driver, i) => (
              <tr key={driver.id}>
                <td>{i + 1}</td>
                <td className="strong">{driver.name}</td>
                <td>{formatPhone(driver.phone)}</td>
                <td>{driver.live ? driver.zone || 'Outside zones' : '–'}</td>
                <td>{plural(driver.openJobs, 'job')}</td>
                <td>
                  {driver.live ? (
                    <Badge tone="green">Live</Badge>
                  ) : (
                    <Badge tone="amber">
                      {driver.seenAt ? `Last seen ${dateTime(driver.seenAt)}` : 'Not shared'}
                    </Badge>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </div>
        <div>
          <Settings
            key={JSON.stringify(data.dispatch)}
            settings={data.dispatch}
            busy={busy}
            onSave={save}
          />
        </div>
      </div>
    </>
  )
}

function markersOf({ drivers, shops }) {
  return [
    ...shops.map((shop) => ({
      id: shop.name,
      position: { lat: shop.lat, lng: shop.lng },
      kind: 'shop',
      label: 'S',
      title: shop.name,
    })),
    ...drivers
      .map((driver, i) => ({ driver, number: String(i + 1) }))
      .filter(({ driver }) => driver.location)
      .map(({ driver, number }) => ({
        id: driver.id,
        position: driver.location,
        kind: driver.live ? 'driver' : 'stale',
        label: number,
        title: driver.name,
      })),
  ]
}

function Settings({ settings, busy, onSave }) {
  const [values, setValues] = useState(settings)
  const bind = (name) => ({
    type: 'number',
    value: values[name],
    onChange: (e) => setValues((v) => ({ ...v, [name]: e.target.value })),
  })

  return (
    <form
      className="card block form"
      onSubmit={(event) => {
        event.preventDefault()
        onSave(values)
      }}
    >
      <h2>Automatic assignment</h2>
      <p className="hint">
        Each trip is offered to the nearest online driver inside the order&apos;s zone. The search radius
        applies only to orders without a zone. If they decline or do not answer, the next nearest is asked.
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={values.enabled}
          onChange={(e) => setValues((v) => ({ ...v, enabled: e.target.checked }))}
        />
        Assign drivers automatically
      </label>
      <label className="field">
        Search radius (km)
        <input {...bind('radiusKm')} min={0.5} max={100} step="0.1" />
      </label>
      <label className="field">
        Time to answer (seconds)
        <input {...bind('offerSeconds')} min={30} max={900} step="1" />
      </label>
      <label className="field">
        Start searching before pickup time (minutes)
        <input {...bind('leadMinutes')} min={0} max={1440} step="1" />
      </label>
      <button type="submit" className="button button--blue button--block" disabled={busy}>
        Save
      </button>
    </form>
  )
}
