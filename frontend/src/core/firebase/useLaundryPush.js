import { useEffect } from 'react'
import { getDevicePushToken, startForegroundPushListener } from './pushClient'

const keyFor = (app) => `laundry-push-token:${app}`

/**
 * Saves this device with the laundry service for the signed-in person. `request`
 * is that app's own API call, or null while signed out.
 */
export function useLaundryPush(app, request) {
  useEffect(() => {
    if (!request) return undefined
    let done = false
    const register = async () => {
      if (done) return
      done = true
      try {
        const token = await getDevicePushToken()
        await request('/push', { method: 'POST', body: { token } })
        window.localStorage.setItem(keyFor(app), token)
        await startForegroundPushListener()
      } catch (err) {
        // Refused or unsupported. The app works without notifications.
        console.warn('Notifications are off:', err.message)
      }
    }
    // Browsers ask for permission only after the person touches the page.
    if (window.Notification?.permission === 'granted' || window.Flutter) register()
    else window.addEventListener('pointerdown', register, { once: true })
    return () => window.removeEventListener('pointerdown', register)
  }, [app, request])
}

/** Stops notifications to this device. Call before signing out. */
export async function removeLaundryPush(app, request) {
  try {
    const token = window.localStorage.getItem(keyFor(app))
    if (!token) return
    await request('/push', { method: 'DELETE', body: { token } })
    window.localStorage.removeItem(keyFor(app))
  } catch {
    // Signing out matters more.
  }
}
