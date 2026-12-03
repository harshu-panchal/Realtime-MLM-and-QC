import { useCallback, useEffect, useState } from 'react'

const SEEN_KEY = 'laundry-seller-seen'
const EVERY_MS = 15_000

const readSeen = () => {
  try {
    return new Set(JSON.parse(window.localStorage.getItem(SEEN_KEY)) ?? [])
  } catch {
    return new Set()
  }
}

/** A short beep. Browsers allow it only after the owner has touched the page. */
function ring() {
  try {
    const audio = new window.AudioContext()
    const tone = audio.createOscillator()
    tone.frequency.value = 880
    tone.connect(audio.destination)
    tone.start()
    tone.stop(audio.currentTime + 0.4)
    tone.onended = () => audio.close()
    navigator.vibrate?.(300)
  } catch {
    // No sound on this device.
  }
}

/** The shop's orders, refreshed while the app is open, with an alert for new ones. */
export default function useOrders(request, viewing) {
  const [state, setState] = useState({ orders: null, error: '' })
  const [seen, setSeen] = useState(readSeen)
  const [alerted] = useState(() => new Set())

  const load = useCallback(async () => {
    try {
      const { orders } = await request('/orders')
      setState({ orders, error: '' })
    } catch (err) {
      setState((s) => ({ ...s, error: err.message }))
    }
  }, [request])

  useEffect(() => {
    load()
    const timer = setInterval(load, EVERY_MS)
    return () => clearInterval(timer)
  }, [load])

  const fresh = (state.orders ?? []).filter((o) => o.status !== 'Cancelled' && !seen.has(o.code))

  useEffect(() => {
    const news = fresh.filter((o) => !alerted.has(o.code))
    if (!news.length) return
    news.forEach((o) => alerted.add(o.code))
    ring()
    if (window.Notification?.permission === 'granted' && document.visibilityState !== 'visible') {
      try {
        new window.Notification('New laundry order', { body: news.map((o) => `#${o.code}`).join(', ') })
      } catch {
        // Some phones only allow notifications from a service worker.
      }
    }
  })

  // Opening the orders marks them as seen.
  useEffect(() => {
    if (!viewing || !fresh.length) return
    const next = new Set([...seen, ...fresh.map((o) => o.code)])
    setSeen(next)
    try {
      window.localStorage.setItem(SEEN_KEY, JSON.stringify([...next].slice(-300)))
    } catch {
      // Storage can be blocked.
    }
  }, [viewing, fresh, seen])

  return { ...state, load, unseen: fresh.length }
}
