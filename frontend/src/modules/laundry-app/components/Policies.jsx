import { cleanTel, useAudienceContent, whatsappUrl } from '../hooks/useAudienceContent.js'

export default function Policies({ mode = 'all' }) {
  const { data, error } = useAudienceContent('user')

  if (!data && !error) return <p className="muted">Loading terms and support details…</p>
  if (!data && error) return <p className="form__error">{error.message}</p>

  const showTerms = mode === 'all' || mode === 'terms'
  const showSupport = mode === 'all' || mode === 'support'

  return (
    <div className="policies">
      {showSupport && (
        <div className="policies__support">
          <h3>{data.supportTitle || 'Customer Support & Helpline'}</h3>
          {data.supportHours && <p>{data.supportHours}</p>}
          <div className="policies__links">
            {data.helplinePhone && (
              <a className="soft-button" href={`tel:${cleanTel(data.helplinePhone)}`}>
                Call {data.helplinePhone}
              </a>
            )}
            {data.whatsappNumber && (
              <a
                className="outline-button"
                href={whatsappUrl(data.whatsappNumber)}
                target="_blank"
                rel="noreferrer"
              >
                WhatsApp
              </a>
            )}
            {data.supportEmail && (
              <a className="outline-button" href={`mailto:${data.supportEmail}`}>
                {data.supportEmail}
              </a>
            )}
          </div>
          {data.emergencyNote && <p>{data.emergencyNote}</p>}
          {data.officeAddress && <p>Office: {data.officeAddress}</p>}
        </div>
      )}

      {showTerms && (
        <>
          {data.termsSections.map((sec, idx) => (
            <div key={idx}>
              <h3>{sec.heading}</h3>
              <p>{sec.body}</p>
            </div>
          ))}
          {data.privacyPolicy && (
            <div>
              <h3>Privacy Policy</h3>
              <p>{data.privacyPolicy}</p>
            </div>
          )}
        </>
      )}
    </div>
  )
}
