import { Ban, Check, Clock, LogOut, RefreshCw, TriangleAlert } from 'lucide-react'
import ShopForm from './ShopForm.jsx'
import Documents from './Documents.jsx'

const STATUSES = {
  draft: ['Finish setting up', 'Upload your documents and add your shop details.', Clock, 'blue'],
  pending: ['Waiting for approval', 'The admin is checking your shop. You can add your menu once it is approved.', Clock, 'amber'],
  rejected: ['Not approved', 'Correct the details below and send them again.', TriangleAlert, 'red'],
  blocked: ['Shop blocked', 'Customers cannot see your shop. Contact support.', Ban, 'red'],
}

/** What a shop sees until it is approved. */
export default function Onboarding({ shop, act, error, onReload, onLogout }) {
  const [title, note, Icon, tone] = STATUSES[shop?.status] ?? STATUSES.draft
  const documents = Array.isArray(shop?.documents) ? shop.documents : []
  const uploaded = documents.filter((d) => d.required).every((d) => d.uploadedAt)
  const sent = shop.status === 'pending'
  const steps = [
    ['Documents', uploaded],
    ['Shop details', Boolean(shop.location)],
    ['Approval', false],
  ]

  return (
    <div className="ls-shell">
      <header className="ls-topbar">
        <div className="ls-topbar__in">
          <span className="ls-avatar">{(shop.name || shop.ownerName).charAt(0)}</span>
          <div className="ls-topbar__name">
            <h1>{shop.name || `Hi, ${shop.ownerName}`}</h1>
            <p>+91 {shop.phone}</p>
          </div>
          <button type="button" className="ls-topbar__action" aria-label="Log out" onClick={onLogout}>
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <main className="ls-page">
        {error && (
          <p className="ls-alert" role="alert">
            {error}
          </p>
        )}

        {shop.status !== 'blocked' && (
          <ol className="ls-steps">
            {steps.map(([label, done], index) => (
              <li key={label} className={done ? 'is-done' : index === 2 && sent ? 'is-current' : undefined}>
                <span>{done ? <Check size={15} /> : index + 1}</span>
                {label}
              </li>
            ))}
          </ol>
        )}

        <section className={`ls-status ls-status--${tone}`}>
          <Icon size={26} />
          <div>
            <h2>{title}</h2>
            <p>{note}</p>
            {shop.note && <p>Reason: {shop.note}</p>}
            {(sent || shop.status === 'rejected') && (
              <button type="button" className="ls-link" onClick={onReload}>
                <RefreshCw size={14} /> Check again
              </button>
            )}
          </div>
        </section>

        {shop.status !== 'blocked' && (
          <>
            <Documents shop={shop} act={act} />
            <ShopForm shop={shop} act={act} />
          </>
        )}
      </main>
    </div>
  )
}
