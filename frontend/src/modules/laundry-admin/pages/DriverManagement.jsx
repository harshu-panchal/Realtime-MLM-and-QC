import { useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useAction, useResource } from '../hooks/hooks.js'
import { dateTime, formatPhone } from '../utils/utils.js'
import Modal from '../components/Modal.jsx'
import { Badge, Chips, LoadState, PageHeader, Stale, Stats, Table } from '../components/ui.jsx'

const VIEWS = [
  ['drivers', 'Drivers'],
  ['broadcasts', 'Broadcast history'],
  ['escalations', 'Needs attention'],
]

const FILTERS = [
  ['all', 'All'],
  ['pending', 'Pending'],
  ['verified', 'Verified'],
  ['rejected', 'Rejected'],
  ['suspended', 'Suspended'],
  ['personal', 'Seller personal'],
  ['independent', 'Independent'],
]

const REVIEW = {
  pending: ['amber', 'Pending'],
  verified: ['green', 'Verified'],
  rejected: ['red', 'Rejected'],
  suspended: ['red', 'Suspended'],
}

const BROADCAST = {
  active: ['blue', 'Running'],
  accepted: ['green', 'Accepted'],
  expired: ['amber', 'Expired'],
  cancelled: ['grey', 'Cancelled'],
}

const matches = (driver, filter) =>
  filter === 'all' || driver.review === filter || driver.kind === filter

export default function DriverManagement() {
  const [view, setView] = useState('drivers')

  return (
    <>
      <PageHeader
        title="Driver management"
        subtitle="Seller personal drivers and independent drivers, where they work, and how bookings were assigned."
      />
      <Chips label="Section" options={VIEWS} value={view} onChange={setView} />
      {view === 'drivers' && <Drivers />}
      {view === 'broadcasts' && <Broadcasts />}
      {view === 'escalations' && <Escalations />}
    </>
  )
}

function Drivers() {
  const { navigate } = useRouter()
  const { data, error, reload } = useResource('/assignments/drivers', { interval: 20000 })
  const [filter, setFilter] = useState('all')
  const [editing, setEditing] = useState(null)

  if (!data) return <LoadState error={error} onRetry={reload} />

  const rows = data.drivers.filter((d) => matches(d, filter))
  const count = (id) => data.drivers.filter((d) => matches(d, id)).length

  return (
    <>
      <Stale error={error} />
      <Chips
        label="Filter drivers"
        options={FILTERS.map(([id, label]) => [id, `${label} (${count(id)})`])}
        value={filter}
        onChange={setFilter}
      />
      <Table columns={['Driver', 'Type', 'Review', 'Laundry trips', 'Now', 'Bookings', '']} empty="No drivers match this filter.">
        {rows.map((driver) => {
          const [tone, label] = REVIEW[driver.review]
          return (
            <tr key={driver.id}>
              <td className="strong">
                {driver.name}
                <div className="muted">{formatPhone(driver.phone)}</div>
              </td>
              <td>
                {driver.kind === 'personal' ? (
                  <Badge tone="blue">Personal · {driver.sellers.join(', ')}</Badge>
                ) : (
                  <Badge tone="grey">Independent</Badge>
                )}
              </td>
              <td>
                <Badge tone={tone}>{label}</Badge>
              </td>
              <td>{driver.laundryEnabled ? <Badge tone="green">On</Badge> : <Badge tone="grey">Off</Badge>}</td>
              <td>{driver.online ? <Badge tone="green">Online</Badge> : <Badge tone="grey">Offline</Badge>}</td>
              <td>{driver.activeBookings}</td>
              <td>
                <div className="row-actions">
                  <button type="button" className="button button--soft button--small" onClick={() => setEditing(driver)}>
                    Laundry trips
                  </button>
                  <button
                    type="button"
                    className="button button--outline button--small"
                    onClick={() => navigate(`/drivers?review=${driver.id}`)}
                  >
                    Documents
                  </button>
                </div>
              </td>
            </tr>
          )
        })}
      </Table>
      <p className="hint">
        Approve, reject or suspend a driver from Documents, or from the Drivers page. A driver who
        works for a seller can also take broadcast bookings unless laundry is switched off.
      </p>
      {editing && (
        <ServiceModal
          driver={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}
    </>
  )
}

function ServiceModal({ driver, onClose, onSaved }) {
  const [run, busy] = useAction()
  const [enabled, setEnabled] = useState(driver.laundryEnabled)

  const save = async () => {
    const done = await run(`/assignments/drivers/${driver.id}/service`, {
      body: { laundryEnabled: enabled },
      message: 'Saved',
    })
    if (done) onSaved()
  }

  return (
    <Modal title={`${driver.name}'s laundry trips`} onClose={onClose}>
      <label className="check">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Takes laundry trips
      </label>
      <div className="row-actions">
        <button type="button" className="button button--outline" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="button button--blue" disabled={busy} onClick={save}>
          Save
        </button>
      </div>
    </Modal>
  )
}

function Broadcasts() {
  const { navigate } = useRouter()
  const [status, setStatus] = useState('')
  const { data, error, reload } = useResource(`/assignments/broadcasts?limit=100${status && `&status=${status}`}`, {
    interval: 15000,
  })
  const [trail, setTrail] = useState(null)
  if (!data) return <LoadState error={error} onRetry={reload} />

  return (
    <>
      <Stale error={error} />
      <Chips
        label="Broadcast status"
        options={[['', 'All'], ...Object.entries(BROADCAST).map(([id, [, label]]) => [id, label])]}
        value={status}
        onChange={setStatus}
      />
      <Stats items={[{ label: 'Broadcasts', value: data.total }]} />
      <Table columns={['Booking', 'Attempt', 'Status', 'Drivers asked', 'Started', 'Result', '']} empty="No broadcasts yet.">
        {data.broadcasts.map((b) => {
          const [tone, label] = BROADCAST[b.status]
          return (
            <tr key={b.id}>
              <td className="strong">#{b.booking}</td>
              <td>{b.attempt}</td>
              <td>
                <Badge tone={tone}>{label}</Badge>
              </td>
              <td>{b.drivers}</td>
              <td>{dateTime(b.startedAt)}</td>
              <td>{b.acceptedBy ? b.acceptedBy.name : b.closeReason || '–'}</td>
              <td>
                <button type="button" className="button button--soft button--small" onClick={() => setTrail(b.booking)}>
                  History
                </button>
              </td>
            </tr>
          )
        })}
      </Table>
      {trail && <HistoryModal code={trail} onClose={() => setTrail(null)} onOrder={() => navigate(`/orders?code=${trail}`)} />}
    </>
  )
}

function HistoryModal({ code, onClose }) {
  const { data, error, reload } = useResource(`/assignments/history/${code}`)

  return (
    <Modal title={`Assignment history · #${code}`} onClose={onClose} wide>
      {!data ? (
        <LoadState error={error} onRetry={reload} />
      ) : (
        <Table columns={['When', 'What', 'Driver', 'By']} empty="Nothing recorded yet.">
          {data.events.map((e, i) => (
            <tr key={i}>
              <td>{dateTime(e.at)}</td>
              <td>
                {e.label ?? e.action.replaceAll('_', ' ')}
                {e.note && <div className="muted">{e.note}</div>}
              </td>
              <td>{e.driver?.name ?? '–'}</td>
              <td>{e.actor}</td>
            </tr>
          ))}
        </Table>
      )}
    </Modal>
  )
}

function Escalations() {
  const { data, error, reload } = useResource('/assignments/escalations', { interval: 20000 })
  if (!data) return <LoadState error={error} onRetry={reload} />

  return (
    <>
      <Stale error={error} />
      <Table
        columns={['Booking', 'Shop', 'Area', 'Pickup day', 'Broadcasts tried']}
        empty="No bookings are waiting for a driver."
      >
        {data.bookings.map((b) => (
          <tr key={b.code}>
            <td className="strong">#{b.code}</td>
            <td>{b.shop}</td>
            <td>{b.area}</td>
            <td>{b.pickupDay ?? '–'}</td>
            <td>{b.broadcasts}</td>
          </tr>
        ))}
      </Table>
      <p className="hint">
        These bookings had a broadcast that nobody took. Assign a driver from Live Map &amp; Dispatch, or
        contact the seller.
      </p>
    </>
  )
}
