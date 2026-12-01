import { useState } from 'react'
import { Link, useRouter } from '../routes/router.jsx'
import { useAction, useResource } from '../hooks/hooks.js'
import { VEHICLES, formatPhone, formatRupees, fullDay, shortDate } from '../utils/utils.js'
import { ConfirmModal, FormModal } from '../components/Modal.jsx'
import { Badge, LoadState, PageHeader, Stale, Table } from '../components/ui.jsx'
import DriverReview, { VERIFICATION_STATES } from './DriverReview.jsx'

const ACTIVITY = {
  on_delivery: ['blue', 'On delivery'],
  on_pickup: ['blue', 'On pickup'],
  free: ['green', 'Free'],
  offline: ['grey', 'Offline'],
  deactivated: ['red', 'Deactivated'],
}

const reviewPath = (id) => `/drivers?review=${id}`

export default function Drivers() {
  const { query } = useRouter()
  const reviewing = query.get('review')
  return reviewing ? <DriverReview key={reviewing} id={reviewing} /> : <DriverList />
}

function DriverList() {
  const { navigate } = useRouter()
  const { data, error, reload } = useResource('/drivers', { interval: 15_000 })
  const [run, busy] = useAction()
  const [dialog, setDialog] = useState(null)

  if (!data) return <LoadState error={error} onRetry={reload} />

  const close = () => setDialog(null)

  const act = async (path, body, message) => {
    const result = await run(path, { body, message })
    if (result) close()
    reload()
  }

  return (
    <>
      <PageHeader title="Drivers">
        <button type="button" className="button button--blue" onClick={() => setDialog({ type: 'add' })}>
          + Add driver
        </button>
      </PageHeader>
      <Stale error={error} />

      <h2 className="section-title">Waiting for verification ({data.waiting.length})</h2>
      {data.waiting.length === 0 ? (
        <p className="card empty">No applications are waiting.</p>
      ) : (
        <div className="applicants">
          {data.waiting.map((driver) => (
            <Applicant key={driver.id} driver={driver} action="Review documents">
              Submitted {shortDate(driver.submittedAt)} · {driver.verified} of {driver.total} verified
            </Applicant>
          ))}
        </div>
      )}

      {data.renewals.length > 0 && (
        <>
          <h2 className="section-title">Renewed documents to review ({data.renewals.length})</h2>
          <div className="applicants">
            {data.renewals.map((driver) => (
              <Applicant key={driver.id} driver={driver} action="Review">
                New: {driver.documents.join(', ')}
              </Applicant>
            ))}
          </div>
        </>
      )}

      {data.incomplete.length > 0 && (
        <>
          <h2 className="section-title">Not ready for review</h2>
          <Table columns={['Driver', 'Mobile', 'Verification', '']} empty="">
            {data.incomplete.map((driver) => {
              const [tone, label] = VERIFICATION_STATES[driver.state]
              return (
                <tr key={driver.id}>
                  <td className="strong">{driver.name}</td>
                  <td>{formatPhone(driver.phone)}</td>
                  <td>
                    <Badge tone={tone}>{label}</Badge>
                  </td>
                  <td>
                    <Link to={reviewPath(driver.id)} className="link">
                      View
                    </Link>
                  </td>
                </tr>
              )
            })}
          </Table>
        </>
      )}

      <h2 className="section-title">All drivers</h2>
      <Table
        columns={['Driver', 'Status', 'Licence', 'Jobs today', 'Completed (month)', 'On time', 'Cash held', 'Account']}
        empty="No approved drivers yet."
      >
        {data.drivers.map((driver) => {
          const [tone, label] = ACTIVITY[driver.activity]
          return (
            <tr key={driver.id}>
              <td className="strong">{driver.name}</td>
              <td>
                <Badge tone={tone}>{label}</Badge>
              </td>
              <td>
                <Licence {...driver.licence} />
              </td>
              <td>{driver.jobsToday}</td>
              <td>{driver.completedMonth}</td>
              <td>{driver.onTimePercent === null ? '–' : `${driver.onTimePercent}%`}</td>
              <td>{formatRupees(driver.cashHeld)}</td>
              <td>
                <div className="row-actions">
                  <button
                    type="button"
                    className="button button--soft button--small"
                    onClick={() => navigate(reviewPath(driver.id))}
                  >
                    Documents
                  </button>
                  <button
                    type="button"
                    className="button button--outline button--small"
                    disabled={busy}
                    onClick={() => setDialog({ type: driver.active ? 'deactivate' : 'activate', driver })}
                  >
                    {driver.active ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              </td>
            </tr>
          )
        })}
      </Table>

      {(dialog?.type === 'deactivate' || dialog?.type === 'activate') && (
        <ConfirmModal
          title={`${dialog.type === 'activate' ? 'Activate' : 'Deactivate'} ${dialog.driver.name}?`}
          message={
            dialog.type === 'activate'
              ? 'The driver can log in again.'
              : [
                  'The driver is logged out and their open jobs go back to unassigned.',
                  dialog.driver.cashHeld > 0 &&
                    `They still hold ${formatRupees(dialog.driver.cashHeld)} in cash.`,
                ]
                  .filter(Boolean)
                  .join(' ')
          }
          confirmLabel={dialog.type === 'activate' ? 'Activate' : 'Deactivate'}
          danger={dialog.type === 'deactivate'}
          busy={busy}
          onConfirm={() =>
            act(
              `/drivers/${dialog.driver.id}/active`,
              { active: dialog.type === 'activate' },
              dialog.type === 'activate' ? 'Driver activated' : 'Driver deactivated',
            )
          }
          onClose={close}
        />
      )}
      {dialog?.type === 'add' && (
        <FormModal
          title="Add driver"
          submitLabel="Add driver"
          busy={busy}
          fields={[
            { name: 'name', label: 'Full name', maxLength: 60 },
            { name: 'phone', label: 'Mobile number', type: 'tel', maxLength: 15 },
            { name: 'type', label: 'Vehicle type', options: Object.entries(VEHICLES) },
            { name: 'plate', label: 'Number plate', placeholder: 'MP09 AB 1234', maxLength: 14 },
          ]}
          onSubmit={(values) =>
            act('/drivers', values, 'Driver added. They now log in and complete verification.')
          }
          onClose={close}
        />
      )}
    </>
  )
}

function Applicant({ driver, action, children }) {
  const { navigate } = useRouter()
  return (
    <article className="card applicant">
      <h3>{driver.name}</h3>
      <p>
        {formatPhone(driver.phone)} · {VEHICLES[driver.vehicle.type]} ·{' '}
        {driver.vehicle.plate || 'No number plate'}
      </p>
      <p>{children}</p>
      <button
        type="button"
        className="button button--blue button--block"
        onClick={() => navigate(reviewPath(driver.id))}
      >
        {action}
      </button>
    </article>
  )
}

function Licence({ expiresOn, expired, expiring }) {
  if (!expiresOn) return <Badge tone="grey">No date on file</Badge>
  if (expired) return <Badge tone="red">Expired {fullDay(expiresOn)}</Badge>
  if (expiring) return <Badge tone="amber">Expires {fullDay(expiresOn)}</Badge>
  return fullDay(expiresOn)
}
