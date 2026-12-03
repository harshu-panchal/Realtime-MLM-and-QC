import { useState } from 'react'
import { Link, useRouter } from '../routes/router.jsx'
import { useSession } from '../context/session.jsx'
import { useResource } from '../hooks/useResource.js'
import { plural } from '../utils/utils.js'
import { STATE_TEXT, STEPS, isStepDone, stepStatus } from '../utils/verification.js'
import Header from '../components/Header.jsx'
import Icon from '../components/Icon.jsx'
import LoadState from '../components/LoadState.jsx'
import { useToast } from '../components/Toast.jsx'

/** The verification checklist: what is done, what is left and what was rejected. */
export default function Verification() {
  // Refreshes, so the admin's decisions appear while the screen is open.
  const { error, reload } = useResource('/me', { interval: 10_000 })
  const { driver } = useSession()

  return (
    <main className="screen">
      <Header title="Verification" />
      {driver ? (
        <Checklist driver={driver} />
      ) : (
        <div className="screen__scroll">
          <LoadState error={error} onRetry={reload} />
        </div>
      )}
    </main>
  )
}

function Checklist({ driver }) {
  const { request } = useSession()
  const { navigate } = useRouter()
  const showToast = useToast()
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const { state, note } = driver.verification
  const status = STATE_TEXT[state]
  const done = STEPS.filter((step) => isStepDone(driver, step.id)).length
  const canSubmit = driver.status === 'pending' && (state === 'draft' || state === 'changes_requested')
  const ready = done === STEPS.length

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      await request('/me/submit', { method: 'POST', body: { consent } })
      showToast('Sent for verification')
      navigate('/jobs', { replace: true, transition: 'back' })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <>
      <div className="screen__scroll stagger">
        <div className={`status status--${status.tone}`}>
          <h2>{status.title}</h2>
          {note && <p className="status__note">{note}</p>}
          <p>{status.text}</p>
        </div>

        <div className="steps-head">
          <h2 className="section-title">Your steps</h2>
          <span>
            {done} of {STEPS.length} done
          </span>
        </div>
        <div
          className={ready ? 'progress progress--done' : 'progress'}
          role="progressbar"
          aria-label="Verification progress"
          aria-valuemin={0}
          aria-valuemax={STEPS.length}
          aria-valuenow={done}
        >
          <span style={{ width: `${(done / STEPS.length) * 100}%` }} />
        </div>

        <ul className="steps">
          {STEPS.map((step) => {
            const { tone, label, detail } = stepStatus(driver, step)
            return (
              <li key={step.id}>
                <Link to={`/verification/${step.id}`} className={`step-row step-row--${tone}`}>
                  <span className="step-row__icon">
                    <Icon name={tone === 'green' ? 'check' : step.icon} />
                  </span>
                  <span className="step-row__text">
                    <strong>{step.label}</strong>
                    <span>{detail}</span>
                  </span>
                  <span className={`badge badge--${tone}`}>{label}</span>
                  <Icon name="chevron" size={16} strokeWidth={2.4} />
                </Link>
              </li>
            )
          })}
        </ul>
      </div>

      {canSubmit && (
        <footer className="screen__footer submit">
          <label className="consent">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            My details and documents are true and belong to me. I agree to them being checked.
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button
            type="button"
            className="button button--large button--ink"
            disabled={!ready || !consent || busy}
            onClick={submit}
          >
            {ready ? 'Submit for verification' : `${plural(STEPS.length - done, 'step')} left`}
          </button>
        </footer>
      )}
    </>
  )
}
