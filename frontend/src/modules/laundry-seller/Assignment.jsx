import { useCallback, useEffect, useState } from 'react'

const STATES = {
  AWAITING_ESTIMATE: ['amber', 'Set your time to find a driver'],
  PERSONAL_WINDOW: ['blue', 'Finding your own driver'],
  PERSONAL_ASSIGNMENT_EXPIRED: ['amber', 'Your time is over'],
  PERSONAL_ASSIGNED: ['blue', 'Waiting for your driver to accept'],
  BROADCASTING: ['blue', 'Asking drivers near you'],
  BROADCAST_FAILED: ['red', 'No driver took it'],
  DRIVER_ASSIGNED: ['green', 'Driver assigned'],
}

const clock = (value, now) => {
  const left = Math.max(Math.floor((new Date(value) - now) / 1000), 0)
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
}

const dayLabel = (day) =>
  day ? new Date(`${day}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''

/**
 * Who takes one trip of a booking, the pickup or the return delivery (`leg`):
 * the shop's own driver first, then drivers in the zone. All timing comes from
 * the server; this screen only shows it.
 */
export default function Assignment({ request, order, onChange, leg = 'pickup' }) {
  const isReturn = leg === 'delivery'
  const base = `/orders/${order.code}/${isReturn ? 'return-assignment' : 'assignment'}`
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [minutes, setMinutes] = useState('')
  // The server's clock, so a wrong phone clock cannot extend the window.
  const [skew, setSkew] = useState(0)
  const [now, setNow] = useState(() => new Date())

  const apply = useCallback((next) => {
    setView(next)
    setSkew(new Date(next.serverNow) - new Date())
  }, [])

  const load = useCallback(async () => {
    try {
      apply(await request(base))
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }, [request, base, apply])

  useEffect(() => {
    load()
    const timer = setInterval(load, 10000)
    const tick = setInterval(() => setNow(new Date(Date.now() + skew)), 1000)
    return () => {
      clearInterval(timer)
      clearInterval(tick)
    }
  }, [load, skew])

  const act = async (path, body) => {
    setBusy(true)
    setError('')
    try {
      apply(await request(`${base}${path}`, { method: 'POST', body: body ?? {} }))
      onChange?.()
    } catch (err) {
      setError(err.message)
      await load()
    }
    setBusy(false)
  }

  if (!view) return error ? <p className="ls-alert">{error}</p> : null
  const [tone, label] = STATES[view.state] ?? ['grey', view.state]
  const window = view.canSetEstimate
  const range = `${Math.min(5, view.longestMinutes)}–${view.longestMinutes}`

  return (
    <div className="ls-assign">
      <div className="ls-line">
        <strong>{isReturn ? 'Return delivery driver' : 'Pickup driver'}</strong>
        <span className={`ls-badge ls-badge--${tone}`}>{label}</span>
      </div>
      <p className="ls-muted">
        {isReturn ? 'Delivery' : 'Pickup'} {dayLabel(view.pickup.day)}
        {view.pickup.slotLabel ? ` · ${view.pickup.slotLabel}` : ''}
      </p>

      {view.driver && (
        <p>
          {view.driver.name} ({view.driver.type === 'personal' ? 'your driver' : view.driver.type === 'broadcast' ? 'zone driver' : 'platform driver'})
          {view.driver.trip?.label && ` · ${view.driver.trip.label}`}
          {view.driver.status === 'offered' && view.driver.offerExpiresAt && ` · answer due in ${clock(view.driver.offerExpiresAt, now)}`}
        </p>
      )}

      {view.state === 'AWAITING_ESTIMATE' && window && view.longestMinutes > 0 && (
        <form
          className="ls-form"
          onSubmit={(e) => {
            e.preventDefault()
            act('/estimate', { minutes: Number(minutes || view.defaultMinutes) })
          }}
        >
          <label>
            How long do you need to find your own driver? (minutes)
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={view.longestMinutes}
              placeholder={String(view.defaultMinutes)}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </label>
          <p className="ls-muted">You can ask for {range} minutes. After that, drivers in your zone can be asked.</p>
          <button type="submit" className="ls-primary" disabled={busy}>
            Start
          </button>
        </form>
      )}

      {view.state === 'PERSONAL_WINDOW' && view.deadlineAt && (
        <p className="ls-info">Time left to assign your own driver: {clock(view.deadlineAt, now)}</p>
      )}

      {view.canAssignPersonal && (
        <>
          {view.drivers.length === 0 && <p className="ls-muted">You have no drivers to assign. Invite one in the Drivers tab.</p>}
          {view.drivers.map((driver) => (
            <div key={driver.linkId} className="ls-line">
              <div>
                <strong>{driver.name}</strong>
                <div className="ls-muted">{driver.eligible ? `${driver.activeBookings} active · ${driver.online ? 'online' : 'offline'}` : driver.reason}</div>
              </div>
              <button type="button" className="ls-soft" disabled={busy || !driver.eligible} onClick={() => act('/personal', { linkId: driver.linkId })}>
                Assign
              </button>
            </div>
          ))}
        </>
      )}

      {view.broadcast?.current && (
        <p className="ls-info">
          Asked {view.broadcast.current.drivers} drivers · {view.broadcast.current.declined} declined · closes in{' '}
          {clock(view.broadcast.current.expiresAt, now)}
        </p>
      )}
      {!view.broadcast?.current && view.broadcast?.last && view.state === 'BROADCAST_FAILED' && (
        <p className="ls-muted">Last try: {view.broadcast.last.closeReason ?? 'no driver took it'}.</p>
      )}
      {view.broadcast?.escalated && <p className="ls-info">Our team has been told and will help find a driver.</p>}

      {view.broadcast?.canStart && (
        <>
          {view.broadcast.preview && (
            <p className="ls-muted">
              {view.broadcast.preview.problem ??
                `${view.broadcast.preview.eligibleDrivers} drivers can take this${
                  view.broadcast.preview.distanceKm ? ` · about ${view.broadcast.preview.distanceKm} km` : ''
                } · ${view.broadcast.attemptsLeft} of ${view.broadcast.maxAttempts} tries left`}
            </p>
          )}
          <button type="button" className="ls-primary" disabled={busy} onClick={() => act('/broadcast')}>
            {view.state === 'BROADCAST_FAILED' ? 'Ask drivers again' : 'Ask drivers in my zone'}
          </button>
        </>
      )}
      {view.broadcast?.canCancel && (
        <button type="button" className="ls-ghost" disabled={busy} onClick={() => act('/broadcast/cancel')}>
          Stop asking
        </button>
      )}
      {error && (
        <p className="ls-alert" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
