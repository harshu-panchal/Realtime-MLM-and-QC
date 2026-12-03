import { useEffect, useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useAudienceContent, cleanTel, whatsappUrl } from '../hooks/useAudienceContent.js'
import Header from '../components/Header.jsx'
import Icon from '../components/Icon.jsx'
import LoadState from '../components/LoadState.jsx'

export default function Support() {
  const { query, navigate } = useRouter()
  const initialTab = query.get('tab') === 'terms' ? 'terms' : 'support'
  const [tab, setTab] = useState(initialTab)
  const { data, error, reload } = useAudienceContent('driver')

  useEffect(() => {
    const requested = query.get('tab') === 'terms' ? 'terms' : 'support'
    setTab(requested)
  }, [query])

  const switchTab = (next) => {
    setTab(next)
    navigate(`/support?tab=${next}`, { replace: true, transition: 'none' })
  }

  return (
    <div className="screen screen--detail driver-support-page">
      <Header
        title={tab === 'terms' ? 'Driver Terms & Policies' : 'Driver Helpline & Support'}
        subtitle="Managed by operations admin"
        fallback="/profile"
      />

      <div className="driver-support-view">
        <div className="segmented" role="tablist" aria-label="Support and terms sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'support'}
            className={tab === 'support' ? 'is-active' : undefined}
            onClick={() => switchTab('support')}
          >
            Helpline &amp; FAQs
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'terms'}
            className={tab === 'terms' ? 'is-active' : undefined}
            onClick={() => switchTab('terms')}
          >
            Terms &amp; Privacy
          </button>
        </div>

        {!data ? (
          <LoadState error={error ? { message: 'Could not load driver support and terms.' } : null} onRetry={reload} />
        ) : tab === 'support' ? (
          <div className="driver-support-stack">
            <section className="card driver-support-hero">
              <h2>{data.supportTitle || 'Driver Partner Helpline'}</h2>
              {data.supportHours && <p className="muted">Support hours: {data.supportHours}</p>}
              {data.emergencyNote && <p className="driver-policies__note">{data.emergencyNote}</p>}
            </section>

            <section className="driver-support-actions" aria-label="Helpline contact options">
              {data.helplinePhone && (
                <a className="card driver-support-action" href={`tel:${cleanTel(data.helplinePhone)}`}>
                  <span className="driver-support-action__icon">
                    <Icon name="phone" size={18} />
                  </span>
                  <span>
                    <small>Call dispatch helpline</small>
                    <strong>{data.helplinePhone}</strong>
                  </span>
                </a>
              )}

              {data.whatsappNumber && (
                <a
                  className="card driver-support-action"
                  href={whatsappUrl(data.whatsappNumber)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="driver-support-action__icon">
                    <Icon name="bell" size={18} />
                  </span>
                  <span>
                    <small>WhatsApp partner desk</small>
                    <strong>{data.whatsappNumber}</strong>
                  </span>
                </a>
              )}

              {data.supportEmail && (
                <a className="card driver-support-action" href={`mailto:${data.supportEmail}`}>
                  <span className="driver-support-action__icon">
                    <Icon name="file" size={18} />
                  </span>
                  <span>
                    <small>Email partner support</small>
                    <strong>{data.supportEmail}</strong>
                  </span>
                </a>
              )}

              {data.officeAddress && (
                <div className="card driver-support-action driver-support-action--static">
                  <span className="driver-support-action__icon">
                    <Icon name="pin" size={18} />
                  </span>
                  <span>
                    <small>Hub &amp; dispatch office</small>
                    <strong>{data.officeAddress}</strong>
                  </span>
                </div>
              )}
            </section>

            {Array.isArray(data.faqs) && data.faqs.length > 0 && (
              <section className="driver-support-faqs">
                <h2 className="section-title">Partner FAQs</h2>
                <div className="card driver-support-faq-list">
                  {data.faqs.map((faq, idx) => (
                    <article key={`${faq.question}-${idx}`} className="driver-support-faq-item">
                      <h3>{faq.question}</h3>
                      <p>{faq.answer}</p>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : (
          <div className="driver-support-stack">
            <section className="card driver-support-terms">
              <h2>{data.termsTitle || 'Driver Partner Terms & Conditions'}</h2>
              {data.termsUpdatedAt && (
                <p className="muted">
                  Last updated{' '}
                  {new Date(data.termsUpdatedAt).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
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
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
