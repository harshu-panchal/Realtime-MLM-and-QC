import { useState } from 'react'
import Sheet from './Sheet.jsx'
import { useAudienceContent, cleanTel, whatsappUrl } from '../hooks/useAudienceContent.js'

/**
 * Dynamic Driver Terms, Privacy & Partner Helpline content loaded from Admin settings.
 */
export default function DriverPolicies({ mode = 'all' }) {
  const { data, error, reload } = useAudienceContent('driver')

  if (error && !data) {
    return (
      <div className="driver-policies">
        <p className="muted">Could not load driver policies and helpline right now.</p>
        <button type="button" className="text-button" onClick={reload}>
          Try again
        </button>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="driver-policies">
        <p className="muted">Loading latest partner terms and helpline...</p>
      </div>
    )
  }

  const showSupport = mode === 'all' || mode === 'support'
  const showTerms = mode === 'all' || mode === 'terms'

  return (
    <div className="driver-policies">
      {showSupport && (
        <section className="driver-policies__support">
          <h3>{data.supportTitle || 'Driver Partner Support'}</h3>
          <div className="driver-policies__links">
            {data.helplinePhone && (
              <a href={`tel:${cleanTel(data.helplinePhone)}`}>
                <span>Helpline</span>
                <strong>{data.helplinePhone}</strong>
              </a>
            )}
            {data.whatsappNumber && (
              <a href={whatsappUrl(data.whatsappNumber)} target="_blank" rel="noreferrer">
                <span>WhatsApp Dispatch</span>
                <strong>{data.whatsappNumber}</strong>
              </a>
            )}
            {data.supportEmail && (
              <a href={`mailto:${data.supportEmail}`}>
                <span>Partner Email</span>
                <strong>{data.supportEmail}</strong>
              </a>
            )}
          </div>
          {data.supportHours && <p className="muted">Hours: {data.supportHours}</p>}
          {data.emergencyNote && <p className="driver-policies__note">{data.emergencyNote}</p>}
          {data.officeAddress && <p className="muted">Hub: {data.officeAddress}</p>}
        </section>
      )}

      {showTerms && (
        <>
          {data.termsUpdatedAt && (
            <p className="muted">
              Updated {new Date(data.termsUpdatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
            </p>
          )}
          {(data.termsSections || []).map((section, idx) => (
            <section key={`${section.heading}-${idx}`} className="driver-policies__block">
              <h3>{section.heading}</h3>
              <p>{section.body}</p>
            </section>
          ))}
          {data.privacyPolicy && (
            <section className="driver-policies__block">
              <h3>Driver Privacy &amp; Location Policy</h3>
              <p>{data.privacyPolicy}</p>
            </section>
          )}
        </>
      )}
    </div>
  )
}

/**
 * Compact pre-login legal and partner helpline bar rendered on Driver AuthScreen.
 */
export function DriverAuthLegalBar() {
  const [sheet, setSheet] = useState(null)

  return (
    <>
      <p className="auth__legal">
        By continuing, you agree to the{' '}
        <button type="button" className="text-button" onClick={() => setSheet('terms')}>
          Driver Terms &amp; Conditions
        </button>
        . Need onboarding help?{' '}
        <button type="button" className="text-button" onClick={() => setSheet('support')}>
          Partner Helpline
        </button>
      </p>

      <Sheet
        open={Boolean(sheet)}
        title={sheet === 'support' ? 'Partner Helpline & Support' : 'Driver Terms & Policies'}
        onClose={() => setSheet(null)}
      >
        <DriverPolicies mode={sheet || 'all'} />
      </Sheet>
    </>
  )
}
