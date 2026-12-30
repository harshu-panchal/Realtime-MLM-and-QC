import Header from '../components/Header.jsx'
import { useSession } from '../context/session.jsx'
import { DRIVER_PRIVACY_INTRO, DRIVER_PRIVACY_SECTIONS, DRIVER_PRIVACY_UPDATED } from '../utils/privacyPolicy.js'

/** /driver/privacy (also Profile → Privacy Policy): how the driver app uses a partner's data. Opens signed in or out. */
export default function Privacy() {
  const { token } = useSession()

  return (
    <div className="screen screen--detail driver-support-page driver-privacy-page">
      <Header
        title="Privacy Policy"
        subtitle={`Last updated ${DRIVER_PRIVACY_UPDATED}`}
        fallback={token ? '/profile' : '/'}
      />

      <div className="driver-support-view">
        <div className="driver-support-stack">
          <section className="card driver-support-terms">
            <h2>Driver Privacy Policy</h2>
            <p className="muted">{DRIVER_PRIVACY_INTRO}</p>

            {DRIVER_PRIVACY_SECTIONS.map((section) => (
              <section key={section.title} className="driver-policies__block">
                <h3>{section.title}</h3>
                {section.text && <p>{section.text}</p>}
                {section.points && (
                  <ul className="driver-privacy__points">
                    {section.points.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </section>
        </div>
      </div>
    </div>
  )
}
