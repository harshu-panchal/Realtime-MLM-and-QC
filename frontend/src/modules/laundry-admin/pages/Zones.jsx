import { useState } from 'react'
import { Link, useRouter } from '../routes/router.jsx'
import { useAction, useResource } from '../hooks/hooks.js'
import { formatRupees, plural } from '../utils/utils.js'
import { ConfirmModal } from '../components/Modal.jsx'
import ShopLocation from '../components/ShopLocation.jsx'
import ZoneMap from '../components/ZoneMap.jsx'
import { Badge, LoadState, PageHeader, Stale, Table } from '../components/ui.jsx'

const AMOUNTS = [
  ['minOrder', 'Minimum order (₹)', { step: '1' }],
  ['pickupPerKm', 'Pickup rate per km (₹)', { step: '0.01' }],
  ['deliveryPerKm', 'Delivery rate per km (₹)', { step: '0.01' }],
]

export default function Zones() {
  const { query } = useRouter()
  const editing = query.get('edit')
  const { data, error, reload, replace } = useResource('/zones', {
    // The list shows who is in each zone; the editor must not change under the admin.
    interval: editing ? undefined : 15_000,
  })

  if (!data) return <LoadState error={error} onRetry={reload} />

  if (editing) {
    const zone = data.zones.find((z) => z.id === editing)
    return <ZoneEditor key={editing} zone={zone} data={data} onSaved={replace} />
  }

  return (
    <>
      <PageHeader
        title="Service zones"
        subtitle="The areas you serve, with their own minimum order, driver rates, shop and pickup times."
      >
        <Link to="/zones?edit=new" className="button button--blue">
          + New zone
        </Link>
      </PageHeader>
      <Stale error={error} />
      <Table
        columns={['Zone', 'Status', 'Its own settings', 'Drivers here now', '']}
        empty="No zones yet. Until you add one, every address is accepted with the general settings."
      >
        {data.zones.map((zone) => (
          <tr key={zone.id}>
            <td className="strong">{zone.name}</td>
            <td>
              <Badge tone={zone.active ? 'green' : 'grey'}>{zone.active ? 'Active' : 'Off'}</Badge>
            </td>
            <td>{summaryOf(zone) || 'Same as general'}</td>
            <td title={zone.driversNow.join(', ')}>
              {zone.driversNow.length ? plural(zone.driversNow.length, 'driver') : 'None'}
            </td>
            <td>
              <Link to={`/zones?edit=${zone.id}`} className="link">
                Edit
              </Link>
            </td>
          </tr>
        ))}
      </Table>
    </>
  )
}

function summaryOf(zone) {
  return [
    zone.minOrder !== null && `minimum ${formatRupees(zone.minOrder)}`,
    zone.pickupPerKm !== null && `pickup ${formatRupees(zone.pickupPerKm)}/km`,
    zone.deliveryPerKm !== null && `drop ${formatRupees(zone.deliveryPerKm)}/km`,
    zone.shop && 'own shop',
    zone.slots.length > 0 && plural(zone.slots.length, 'pickup time'),
  ]
    .filter(Boolean)
    .join(' · ')
}

function ZoneEditor({ zone, data, onSaved }) {
  const { navigate } = useRouter()
  const [run, busy] = useAction()
  const [deleting, setDeleting] = useState(false)
  const [values, setValues] = useState(() => ({
    name: zone?.name ?? '',
    active: zone?.active ?? true,
    boundary: zone?.boundary.map(({ lat, lng }) => ({ lat, lng })) ?? [],
    ...Object.fromEntries(AMOUNTS.map(([key]) => [key, zone?.[key] ?? ''])),
    shop: zone?.shop ?? null,
    slots: zone?.slots ?? [],
  }))
  const [ownTimes, setOwnTimes] = useState(Boolean(zone?.slots.length))
  const set = (changes) => setValues((v) => ({ ...v, ...changes }))
  const { general } = data

  const leave = (result) => {
    if (!result) return
    onSaved(result)
    navigate('/zones', { replace: true })
  }

  const save = async (event) => {
    event.preventDefault()
    const body = { ...values, slots: ownTimes ? values.slots : [] }
    leave(
      await run(zone ? `/zones/${zone.id}` : '/zones', {
        method: zone ? 'PUT' : 'POST',
        body,
        message: 'Zone saved',
      }),
    )
  }

  const toggleSlot = (id) =>
    set({
      slots: values.slots.includes(id)
        ? values.slots.filter((s) => s !== id)
        : [...values.slots, id],
    })

  return (
    <>
      <Link to="/zones" className="back-link">
        ‹ All zones
      </Link>
      <PageHeader title={zone ? zone.name : 'New zone'} />
      <form className="billing zone-form" onSubmit={save}>
        <section className="card block">
          <h2>Area</h2>
          <div className="billing__fields">
            <label className="field">
              Zone name
              <input
                required
                maxLength={40}
                placeholder="Vijay Nagar"
                value={values.name}
                onChange={(e) => set({ name: e.target.value })}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={values.active}
                onChange={(e) => set({ active: e.target.checked })}
              />
              Accept new orders in this zone
            </label>
          </div>
          <ZoneMap
            points={values.boundary}
            others={data.zones.filter((z) => z.id !== zone?.id)}
            center={general.shop ? { lat: general.shop.lat, lng: general.shop.lng } : undefined}
            onChange={(boundary) => set({ boundary })}
          />
        </section>

        <section className="card block">
          <h2>Minimum order and driver rates</h2>
          <p className="hint">Leave a box empty to use the general setting shown in it.</p>
          <div className="billing__fields">
            {AMOUNTS.map(([key, label, props]) => (
              <label key={key} className="field">
                {label}
                <input
                  {...props}
                  type="number"
                  min={0}
                  placeholder={`General: ${general[key]}`}
                  value={values[key]}
                  onChange={(e) => set({ [key]: e.target.value })}
                />
              </label>
            ))}
          </div>
        </section>

        <section className="card block">
          <h2>Pickup times</h2>
          <label className="check billing__switch">
            <input type="checkbox" checked={ownTimes} onChange={(e) => setOwnTimes(e.target.checked)} />
            Choose pickup times for this zone
          </label>
          {ownTimes ? (
            <div className="zone-form__slots">
              {general.slots.map((slot) => (
                <label key={slot.id} className="check">
                  <input
                    type="checkbox"
                    checked={values.slots.includes(slot.id)}
                    onChange={() => toggleSlot(slot.id)}
                  />
                  {slot.label}
                </label>
              ))}
            </div>
          ) : (
            <p className="hint">
              Uses the general pickup times:{' '}
              {general.slots
                .filter((s) => s.open)
                .map((s) => s.label)
                .join(', ') || 'none open'}
              .
            </p>
          )}
        </section>

        <label className="check card block">
          <input
            type="checkbox"
            checked={Boolean(values.shop)}
            onChange={(e) => set({ shop: e.target.checked ? { address: '' } : null })}
          />
          This zone has its own shop. Trip distances are measured from it.
        </label>
        {values.shop && (
          <ShopLocation
            title="Zone shop"
            note="The branch that serves this zone."
            shop={values.shop}
            onChange={(changes) =>
              setValues((v) => ({ ...v, shop: { ...v.shop, ...changes } }))
            }
          />
        )}

        <button type="submit" className="button button--blue button--block" disabled={busy}>
          Save zone
        </button>
        {zone && (
          <button
            type="button"
            className="button button--danger-outline"
            disabled={busy}
            onClick={() => setDeleting(true)}
          >
            Delete zone
          </button>
        )}
      </form>

      {deleting && (
        <ConfirmModal
          title={`Delete ${zone.name}?`}
          message="Open orders in this zone will use the general minimum order, driver rates and shop for their next trips. To only stop new orders, switch the zone off instead."
          confirmLabel="Delete zone"
          danger
          busy={busy}
          onConfirm={async () => {
            leave(await run(`/zones/${zone.id}`, { method: 'DELETE', message: 'Zone deleted' }))
            setDeleting(false)
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  )
}
