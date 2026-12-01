import { useState } from 'react'
import { Link } from '../routes/router.jsx'
import { useAction, useResource } from '../hooks/hooks.js'
import { VEHICLES, dateTime, formatPhone, fullDay, todayKey } from '../utils/utils.js'
import FileViewer, { useProtectedFile } from '../components/FileViewer.jsx'
import { ConfirmModal } from '../components/Modal.jsx'
import ReasonModal from '../components/ReasonModal.jsx'
import { Badge, LoadState, PageHeader, Stale } from '../components/ui.jsx'

export const VERIFICATION_STATES = {
  draft: ['grey', 'Not submitted'],
  submitted: ['amber', 'Waiting for review'],
  changes_requested: ['blue', 'Changes requested'],
  approved: ['green', 'Verified'],
  rejected: ['red', 'Rejected'],
}

const DOCUMENT_STATUS = {
  missing: ['grey', 'Not uploaded'],
  pending: ['amber', 'To review'],
  verified: ['green', 'Verified'],
  rejected: ['red', 'Rejected'],
}

// What the admin confirms before a document can be marked as verified.
const CHECKS = {
  selfie: ['The face is clear and fully visible', 'It matches the photo on the ID and licence'],
  identity: [
    'The photos are sharp and show the whole card',
    'The name and date of birth match the details',
    'The number matches the card',
  ],
  licence: [
    'The name and photo match this driver',
    'The licence number and expiry date match',
    'It covers this vehicle type',
  ],
  registration: ['The number plate matches the RC', 'The RC is readable and valid'],
}

const REASONS = [
  'Photo is blurred or unreadable',
  'Part of the document is cut off',
  'Name does not match',
  'Number or date does not match',
  'Document has expired',
  'Wrong document uploaded',
]

export default function DriverReview({ id }) {
  const { data, error, reload, replace } = useResource(`/drivers/${id}`, { interval: 15_000 })
  const [run, busy] = useAction()
  const [dialog, setDialog] = useState(null)
  const [viewing, setViewing] = useState(null)

  if (!data) return <LoadState error={error} onRetry={reload} />

  const { driver, duplicates } = data
  const { verification, documents } = driver
  const close = () => setDialog(null)

  /** Every decision returns the updated driver. A refusal reloads what changed. */
  const decide = async (path, body, message) => {
    const result = await run(`/drivers/${id}${path}`, { body, message })
    if (result) {
      replace(result)
      close()
    } else reload()
  }

  const review = (document, decision, reason) =>
    decide(
      `/documents/${document.type}/review`,
      { decision, reason, uploadedAt: document.uploadedAt },
      `${document.label} ${decision}`,
    )

  const [tone, label] =
    driver.status === 'blocked' ? ['red', 'Deactivated'] : VERIFICATION_STATES[verification.state]

  return (
    <>
      <Link to="/drivers" className="back-link">
        ‹ All drivers
      </Link>
      <PageHeader
        title={driver.name}
        subtitle={[
          formatPhone(driver.phone),
          VEHICLES[driver.vehicle.type],
          driver.vehicle.plate || 'No number plate',
        ].join(' · ')}
      >
        <Badge tone={tone}>{label}</Badge>
      </PageHeader>
      <Stale error={error} />

      {duplicates.length > 0 && (
        <div className="notice notice--wide" role="alert">
          <strong>Check for duplicate accounts.</strong>
          <ul>
            {duplicates.map((d) => (
              <li key={`${d.field}-${d.id}`}>
                {d.field} is also used by{' '}
                <Link to={`/drivers?review=${d.id}`} className="link">
                  {d.name} ({d.phone})
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="split split--review">
        <div className="review-documents">
          {documents.map((document) => (
            // A new upload starts with an empty checklist.
            <DocumentCard
              key={`${document.type}-${document.uploadedAt}`}
              driverId={id}
              document={document}
              busy={busy}
              onView={setViewing}
              onVerify={() => review(document, 'verified')}
              onReject={() => setDialog({ type: 'document', document })}
            />
          ))}
        </div>

        <div>
          <Decision driver={driver} busy={busy} onAction={(type) => setDialog({ type })} />
          <PersonalDetails personal={driver.personal} />
          <History entries={verification.history} />
        </div>
      </div>

      {dialog?.type === 'document' && (
        <ReasonModal
          title={`Reject ${dialog.document.label}?`}
          message="The driver will be asked to upload it again."
          presets={REASONS}
          confirmLabel="Reject document"
          danger
          busy={busy}
          onSubmit={(reason) => review(dialog.document, 'rejected', reason)}
          onClose={close}
        />
      )}
      {dialog?.type === 'approve' && (
        <ConfirmModal
          title={`Approve ${driver.name}?`}
          message="Every document is verified. The driver can go online and receive jobs."
          confirmLabel="Approve driver"
          busy={busy}
          onConfirm={() => decide('/approve', {}, `${driver.name} is approved`)}
          onClose={close}
        />
      )}
      {dialog?.type === 'changes' && (
        <ReasonModal
          title="Send back for changes"
          message="The driver fixes the rejected items and submits again."
          optional={documents.some((d) => d.status === 'rejected')}
          confirmLabel="Send back"
          busy={busy}
          onSubmit={(note) => decide('/request-changes', { note }, 'Sent back to the driver')}
          onClose={close}
        />
      )}
      {dialog?.type === 'reject' && (
        <ReasonModal
          title="Reject application?"
          message="The driver cannot submit again unless you allow it."
          confirmLabel="Reject application"
          danger
          busy={busy}
          onSubmit={(reason) => decide('/reject', { reason }, 'Application rejected')}
          onClose={close}
        />
      )}
      {dialog?.type === 'reverify' && (
        <ReasonModal
          title={driver.status === 'approved' ? 'Require re-verification?' : 'Allow to apply again?'}
          message={
            driver.status === 'approved'
              ? 'The driver goes offline, their open jobs return to unassigned, and they cannot take jobs until approved again.'
              : 'The driver can fix their details and submit again.'
          }
          choices={documents.filter((d) => d.status !== 'missing').map((d) => [d.type, d.label])}
          choicesRequired={driver.status === 'approved'}
          confirmLabel="Confirm"
          danger={driver.status === 'approved'}
          busy={busy}
          onSubmit={(reason, picked) =>
            decide('/reverify', { reason, documents: picked }, 'Sent back for verification')
          }
          onClose={close}
        />
      )}
      {viewing && <FileViewer {...viewing} onClose={() => setViewing(null)} />}
    </>
  )
}

function DocumentCard({ driverId, document, busy, onView, onVerify, onReject }) {
  const { type, label, status, reviewable, number, idLabel, expiresOn } = document
  const [ticked, setTicked] = useState([])
  const [tone, statusLabel] = DOCUMENT_STATUS[status]
  const checks = CHECKS[type]
  const checking = reviewable && status !== 'verified'

  const photos = [
    document.hasFront && ['front', type === 'selfie' ? 'Selfie' : 'Front'],
    document.hasBack && ['back', 'Back'],
  ].filter(Boolean)

  const facts = [
    ['ID type', idLabel],
    [type === 'registration' ? 'Number plate' : 'Number', number],
    ['Valid until', expiresOn && fullDay(expiresOn)],
    ['Uploaded', document.uploadedAt && dateTime(document.uploadedAt)],
    [
      status === 'rejected' ? 'Rejected by' : 'Verified by',
      document.reviewedBy && ['verified', 'rejected'].includes(status) && document.reviewedBy,
    ],
  ].filter(([, value]) => value)

  return (
    <article className="card block review-card">
      <div className="card__head">
        <h2>{label}</h2>
        <Badge tone={tone}>{statusLabel}</Badge>
      </div>

      {status === 'missing' ? (
        <p className="hint">The driver has not uploaded this yet.</p>
      ) : (
        <>
          <div className="review-photos">
            {photos.map(([side, name]) => (
              <Photo
                key={side}
                title={`${label} (${name.toLowerCase()})`}
                name={name}
                path={`/drivers/${driverId}/documents/${type}?side=${side}&v=${document.uploadedAt}`}
                onView={onView}
              />
            ))}
          </div>
          <dl className="facts">
            {facts.map(([name, value]) => (
              <div key={name}>
                <dt>{name}:</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {expiresOn && expiresOn < todayKey() && <p className="form-error">This licence has expired.</p>}
          {status === 'rejected' && <p className="form-error">Reason: {document.reason}</p>}
        </>
      )}

      {checking && (
        <fieldset className="choice-list">
          <legend>Confirm before verifying</legend>
          {checks.map((check) => (
            <label key={check} className="check">
              <input
                type="checkbox"
                checked={ticked.includes(check)}
                onChange={() =>
                  setTicked((list) =>
                    list.includes(check) ? list.filter((c) => c !== check) : [...list, check],
                  )
                }
              />
              {check}
            </label>
          ))}
        </fieldset>
      )}

      {reviewable && (
        <div className="review-actions">
          {status !== 'rejected' && (
            <button type="button" className="button button--danger-outline" disabled={busy} onClick={onReject}>
              Reject
            </button>
          )}
          {status !== 'verified' && (
            <button
              type="button"
              className="button button--green"
              disabled={busy || ticked.length < checks.length}
              onClick={onVerify}
            >
              Verify
            </button>
          )}
        </div>
      )}
    </article>
  )
}

/** A thumbnail that opens full size. PDFs show as a labelled tile. */
function Photo({ title, name, path, onView }) {
  const { url, type, error } = useProtectedFile(path)

  return (
    <button type="button" className="review-photo" onClick={() => onView({ title, path })}>
      {url && type.startsWith('image/') ? (
        <img src={url} alt={title} />
      ) : (
        <span>{error ? 'File not available' : url ? 'Open PDF' : 'Loading…'}</span>
      )}
      <small>{name} · View</small>
    </button>
  )
}

function Decision({ driver, busy, onAction }) {
  const { status, verification, documents, personal, licence } = driver
  const { state, note, decidedBy, decidedAt } = verification
  const verified = documents.filter((d) => d.status === 'verified').length
  const rejected = documents.some((d) => d.status === 'rejected')
  const renewals = documents.filter((d) => d.status === 'pending').length
  const canApprove = verified === documents.length && personal.complete && !licence.expired

  const button = (type, text, look, disabled) => (
    <button
      type="button"
      className={`button button--block ${look}`}
      disabled={busy || disabled}
      onClick={() => onAction(type)}
    >
      {text}
    </button>
  )

  let body
  if (status === 'blocked') {
    body = <p className="hint">This account is deactivated. Activate it from the drivers list.</p>
  } else if (status === 'approved') {
    body = (
      <>
        <p className="hint">
          {renewals
            ? `${renewals} new document${renewals === 1 ? '' : 's'} to review.`
            : 'This driver is approved.'}
          {licence.expiresOn && ` Licence ${licence.expired ? 'expired' : 'valid until'} ${fullDay(licence.expiresOn)}.`}
        </p>
        {button('reverify', 'Require re-verification', 'button--danger-outline')}
      </>
    )
  } else if (state === 'submitted') {
    body = (
      <>
        <p className="hint">
          {verified} of {documents.length} documents verified.
          {!canApprove && ' Verify all of them to approve.'}
        </p>
        {button('approve', 'Approve driver', 'button--green', !canApprove)}
        {button('changes', 'Send back for changes', 'button--soft')}
        {!rejected && <p className="hint">Reject a document to say exactly what to redo.</p>}
        {button('reject', 'Reject application', 'button--danger-outline')}
      </>
    )
  } else if (state === 'changes_requested') {
    body = (
      <>
        <p className="hint">Waiting for the driver to make changes and submit again.</p>
        {button('reject', 'Reject application', 'button--danger-outline')}
      </>
    )
  } else if (state === 'rejected') {
    body = (
      <>
        <p className="hint">This application was rejected.</p>
        {button('reverify', 'Allow to apply again', 'button--soft')}
      </>
    )
  } else {
    body = <p className="hint">The driver has not submitted for verification yet.</p>
  }

  return (
    <section className="card block decision">
      <h2>Decision</h2>
      {note && <p className="notice">{note}</p>}
      {body}
      {decidedAt && (
        <p className="hint">
          Last decision {dateTime(decidedAt)} by {decidedBy}
        </p>
      )}
    </section>
  )
}

function PersonalDetails({ personal }) {
  return (
    <section className="card block">
      <h2>Personal details</h2>
      {personal.complete ? (
        <dl className="facts facts--stacked">
          <div>
            <dt>Date of birth</dt>
            <dd>{fullDay(personal.dob)}</dd>
          </div>
          <div>
            <dt>Address</dt>
            <dd>
              {personal.address}, {personal.city} {personal.pincode}
            </dd>
          </div>
          <div>
            <dt>Emergency contact</dt>
            <dd>{formatPhone(personal.emergencyPhone)}</dd>
          </div>
        </dl>
      ) : (
        <p className="hint">Not filled in yet.</p>
      )}
    </section>
  )
}

function History({ entries }) {
  return (
    <section className="card block">
      <h2>Verification history</h2>
      {entries.length === 0 ? (
        <p className="hint">Nothing recorded yet.</p>
      ) : (
        <ol className="history">
          {entries.map((entry, i) => (
            <li key={`${entry.at}-${i}`}>
              <strong>{entry.action}</strong>
              {entry.note && <p>{entry.note}</p>}
              <span>
                {dateTime(entry.at)} · {entry.by === 'driver' ? 'Driver' : entry.by}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
