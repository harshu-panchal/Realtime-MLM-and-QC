import { useEffect, useRef, useState } from 'react'

const EVERY_MS = 15_000

// Browsers give out positions only over HTTPS or on this computer (localhost).
const unavailable = () => {
  if (!window.isSecureContext) return 'insecure'
  return navigator.geolocation ? null : 'unsupported'
}

/**
 * While `active`, sends this device's position with `send`: at once when it is
 * first known, then every few seconds so that someone standing still stays live.
 * Browsers pause this when the app is closed or the screen is off.
 *
 * `status` is 'off', 'starting', 'live', 'blocked', 'lost', 'insecure' or
 * 'unsupported'. `reply` is what the last send returned.
 */
export function useLiveShare(active, send) {
  const [state, setState] = useState({ status: 'starting', position: null, reply: null })
  const sendRef = useRef(send)

  useEffect(() => {
    sendRef.current = send
  }, [send])

  useEffect(() => {
    if (!active || unavailable()) return undefined
    let last = null
    let sentAt = 0
    let stopped = false

    const push = async () => {
      if (!last) return
      sentAt = Date.now()
      try {
        const reply = await sendRef.current(last)
        if (!stopped) setState((s) => ({ ...s, reply }))
      } catch {
        // The next position tries again.
      }
    }

    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        last = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }
        setState((s) => ({ ...s, status: 'live', position: last }))
        if (Date.now() - sentAt >= EVERY_MS) push()
      },
      (error) => {
        // A slow fix keeps the last position; anything else drops it.
        if (error.code === error.TIMEOUT && last) return
        last = null
        const status = error.code === error.PERMISSION_DENIED ? 'blocked' : 'lost'
        setState({ status, position: null, reply: null })
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
    )
    const timer = setInterval(push, EVERY_MS)
    const resume = () => document.visibilityState === 'visible' && push()
    document.addEventListener('visibilitychange', resume)

    return () => {
      stopped = true
      navigator.geolocation.clearWatch(watch)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
      setState({ status: 'starting', position: null, reply: null })
    }
  }, [active])

  if (!active) return { status: 'off', position: null, reply: null }
  const problem = unavailable()
  return problem ? { status: problem, position: null, reply: null } : state
}
