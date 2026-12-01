import { useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { cleanTel, useAudienceContent, whatsappUrl } from '../hooks/useAudienceContent.js'
import { dayOf } from '../utils/utils.js'
import FlowHeader from '../components/FlowHeader.jsx'
import Icon from '../components/Icon.jsx'
import LoadState from '../components/LoadState.jsx'

export default function Support() {
  const { query, navigate } = useRouter()
  const initialTab = query.get('tab') === 'terms' ? 'terms' : 'support'
  const [tab, setTab] = useState(initialTab)
  const { data, error, reload } = useAudienceContent('user')

  const switchTab = (next) => {
    setTab(next)
    navigate(`/support?tab=${next}`, { replace: true })
  }

  return (
    <main className="screen">
      <FlowHeader
        title={tab === 'support' ? 'Support & helpline' : 'Terms & policies'}
        fallback="/account"
      />

      <div className="screen__scroll">
        <div className="segmented" role="group" aria-label="Support and terms">
          <button type="button" aria-pressed={tab === 'support'} onClick={() => switchTab('support')}>
            Support &amp; Helpline
          </button>
          <button type="button" aria-pressed={tab === 'terms'} onClick={() => switchTab('terms')}>
            Terms &amp; Policies
          </button>
        </div>

        {!data ? (
          <LoadState error={error} onRetry={reload} />
        ) : tab === 'support' ? (
          <div className="support-view">
            <section className="support-hero">
              <h2>{data.supportTitle || 'Customer Support & Helpline'}</h2>
              {data.supportHours && <p>{data.supportHours}</p>}
              {data.emergencyNote && <p className="support-hero__note">{data.emergencyNote}</p>}
            </section>

            <div className="support-actions">
              {data.helplinePhone && (
                <a className="card support-action" href={`tel:${cleanTel(data.helplinePhone)}`}>
                  <Icon name="phone" size={20} />
                  <div>
                    <strong>Call helpline</strong>
                    <small>{data.helplinePhone}</small>
                  </div>
                  <span aria-hidden="true">›</span>
                </a>
              )}
              {data.whatsappNumber && (
                <a
                  className="card support-action"
                  href={whatsappUrl(data.whatsappNumber)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Icon name="bell" size={20} />
                  <div>
                    <strong>WhatsApp support</strong>
                    <small>{data.whatsappNumber}</small>
                  </div>
                  <span aria-hidden="true">›</span>
                </a>
              )}
              {data.supportEmail && (
                <a className="card support-action" href={`mailto:${data.supportEmail}`}>
                  <Icon name="receipt" size={20} />
                  <div>
                    <strong>Email support</strong>
                    <small>{data.supportEmail}</small>
                  </div>
                  <span aria-hidden="true">›</span>
                </a>
              )}
            </div>

            {data.officeAddress && (
              <section className="card address" style={{ marginTop: 12 }}>
                <Icon name="pin" />
                <div>
                  <h2>Support office</h2>
                  <p>{data.officeAddress}</p>
                </div>
              </section>
            )}

            {data.faqs?.length > 0 && (
              <>
                <h2 className="section-title">Frequently asked questions</h2>
                <ul className="card rows support-faqs">
                  {data.faqs.map((faq, idx) => (
                    <li key={idx}>
                      <div>
                        <h3>{faq.question}</h3>
                        <p>{faq.answer}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        ) : (
          <div className="card block support-terms">
            <h2>{data.termsTitle || 'Customer Terms & Conditions'}</h2>
            {data.termsUpdatedAt && (
              <p className="muted">
                Updated {dayOf(data.termsUpdatedAt)} {new Date(data.termsUpdatedAt).getFullYear()}
              </p>
            )}
            <div className="policies">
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
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
