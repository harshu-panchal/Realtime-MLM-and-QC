import { ShieldCheck } from 'lucide-react'
import { SELLER_PRIVACY_INTRO, SELLER_PRIVACY_SECTIONS, SELLER_PRIVACY_UPDATED } from './privacyPolicy.js'

/** Profile → Privacy Policy: how the seller app uses a shop's data. */
export default function PrivacyPolicy() {
  return (
    <section className="ls-card ls-privacy">
      <div className="ls-privacy__head">
        <span className="ls-menu__icon">
          <ShieldCheck size={18} />
        </span>
        <div>
          <h2>Privacy Policy</h2>
          <p className="ls-muted">Last updated {SELLER_PRIVACY_UPDATED}</p>
        </div>
      </div>
      <p className="ls-privacy__text">{SELLER_PRIVACY_INTRO}</p>
      {SELLER_PRIVACY_SECTIONS.map((section) => (
        <div key={section.title} className="ls-privacy__block">
          <h3>{section.title}</h3>
          {section.text && <p className="ls-privacy__text">{section.text}</p>}
          {section.points && (
            <ul>
              {section.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </section>
  )
}
