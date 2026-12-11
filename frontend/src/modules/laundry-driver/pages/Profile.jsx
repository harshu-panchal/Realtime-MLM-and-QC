import { useEffect } from 'react'
import { Link } from '../routes/router.jsx'
import { useSession } from '../context/session.jsx'
import { useDriverLocation } from '../context/location.jsx'
import { useResource } from '../hooks/useResource.js'
import { initials, spacedPhone } from '../utils/utils.js'
import { STATE_TEXT, VEHICLE_TYPES, approvedAlerts, fullDate } from '../utils/verification.js'
import Header from '../components/Header.jsx'
import Icon from '../components/Icon.jsx'
import LoadState from '../components/LoadState.jsx'

export default function Profile() {
  const { data, error, reload } = useResource('/me')
  const { driver } = useSession()

  return (
    <main className="screen">
      <Header title="My profile" />
      {driver ? (
        <ProfileDetails driver={driver} />
      ) : (
        <div className="screen__scroll">
          <LoadState error={data ? null : error} onRetry={reload} />
        </div>
      )}
    </main>
  )
}

function ProfileDetails({ driver }) {
  const { signOut } = useSession()
  const { reply, accountLocation, refreshAccountLocation } = useDriverLocation()
  const { vehicle, personal, licence } = driver
  const alerts = driver.status === 'approved' ? approvedAlerts(driver) : []
  const status = STATE_TEXT[driver.verification.state]
  const currentLoc = driver.currentLocation
  const activeZone = reply?.zone || accountLocation.zone || currentLoc?.zone || ''

  useEffect(() => {
    if (accountLocation.status === 'idle') refreshAccountLocation()
  }, [accountLocation.status, refreshAccountLocation])

  const rows = [
    ['Current zone', activeZone],
    ['Vehicle', VEHICLE_TYPES.find((v) => v.id === vehicle.type)?.label],
    ['Number plate', vehicle.plate],
    ['Licence valid until', licence.expiresOn && fullDate(licence.expiresOn)],
    ['Date of birth', personal.dob && fullDate(personal.dob)],
    ['Address', personal.complete && `${personal.address}, ${personal.city} ${personal.pincode}`],
    ['Emergency contact', personal.emergencyPhone && `+91 ${spacedPhone(personal.emergencyPhone)}`],
  ].filter(([, value]) => value)

  return (
    <div className="screen__scroll stagger">
      <div className="profile">
        <span className="avatar avatar--large">{initials(driver.name)}</span>
        <div>
          <h2>{driver.name}</h2>
          <p>+91 {spacedPhone(driver.phone)}</p>
        </div>
      </div>

      {alerts.map((alert) => (
        <p key={alert.text} className={`status status--${alert.tone} status--compact`}>
          {alert.text}
        </p>
      ))}

      <Link to="/verification" className={`step-row step-row--${status.tone}`}>
        <span className="step-row__icon">
          <Icon name="shield" />
        </span>
        <span className="step-row__text">
          <strong>Identity verification</strong>
          <span>{status.title}</span>
        </span>
        <Icon name="chevron" size={16} strokeWidth={2.4} />
      </Link>

      <section className="card current-loc-card" aria-label="Current location">
        <div className="current-loc-card__head">
          <span className="current-loc-card__title">
            <Icon name="pin" size={18} /> Current location
          </span>
          <button
            type="button"
            className="text-button"
            disabled={accountLocation.status === 'detecting'}
            onClick={refreshAccountLocation}
          >
            {accountLocation.status === 'detecting' ? 'Detecting…' : 'Refresh'}
          </button>
        </div>
        {currentLoc ? (
          <>
            {currentLoc.address && <p className="current-loc-card__line">{currentLoc.address}</p>}
            <p className="current-loc-card__meta">
              {[
                currentLoc.area,
                currentLoc.city,
                activeZone
                  ? `Zone: ${activeZone}`
                  : accountLocation.inUse
                    ? 'Outside service zones'
                    : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p className="current-loc-card__meta">
              GPS: {currentLoc.lat.toFixed(5)}, {currentLoc.lng.toFixed(5)}
            </p>
          </>
        ) : (
          <p className="current-loc-card__meta">
            {accountLocation.status === 'detecting'
              ? 'Fetching your current GPS location…'
              : accountLocation.error || 'Location not detected yet.'}
          </p>
        )}
        {currentLoc && accountLocation.status === 'error' && accountLocation.error && (
          <p className="form-error">{accountLocation.error}</p>
        )}
      </section>

      <h2 className="section-title">Details</h2>
      <dl className="card details">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <h2 className="section-title">Help &amp; Policies</h2>
      <div className="card driver-profile-links">
        <Link to="/support?tab=support" transition="forward" className="driver-profile-link">
          <span className="driver-profile-link__icon">
            <Icon name="phone" size={18} />
          </span>
          <span className="driver-profile-link__text">
            <strong>Driver helpline &amp; support</strong>
            <small>Dispatch desk, WhatsApp &amp; partner FAQs</small>
          </span>
          <Icon name="chevron" size={18} />
        </Link>
        <Link to="/support?tab=terms" transition="forward" className="driver-profile-link">
          <span className="driver-profile-link__icon">
            <Icon name="file" size={18} />
          </span>
          <span className="driver-profile-link__text">
            <strong>Terms, conditions &amp; privacy</strong>
            <small>Partner guidelines &amp; location policy</small>
          </span>
          <Icon name="chevron" size={18} />
        </Link>
      </div>

      {/* Clearing the session sends the app back to the login screen. */}
      <button type="button" className="logout" onClick={signOut}>
        Log out
      </button>
    </div>
  )
}
