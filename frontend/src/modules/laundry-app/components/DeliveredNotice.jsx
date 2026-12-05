import { useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useResource } from '../hooks/useResource.js'
import Celebration from './Celebration.jsx'

const SEEN_KEY = 'freshfold-delivered-seen'
// Older deliveries are not announced, e.g. on a new phone.
const RECENT_MS = 24 * 60 * 60 * 1000

function readSeen() {
  try {
    return JSON.parse(window.localStorage.getItem(SEEN_KEY)) ?? []
  } catch {
    return []
  }
}

/** Shows the delivered page once for each order, whichever screen is open. */
export default function DeliveredNotice() {
  const { navigate } = useRouter()
  const { data } = useResource('/orders', { interval: 15_000 })
  const [seen, setSeen] = useState(readSeen)

  const order = data?.orders.find(
    (o) =>
      o.status === 'delivered' &&
      !seen.includes(o.code) &&
      Date.now() - new Date(o.times[6]) < RECENT_MS,
  )
  if (!order) return null

  const close = (to) => {
    const next = [...seen, order.code].slice(-50)
    try {
      window.localStorage.setItem(SEEN_KEY, JSON.stringify(next))
    } catch {
      // Storage can be blocked; it then shows again next visit.
    }
    setSeen(next)
    navigate(to)
  }

  return (
    <Celebration
      key={order.code}
      type="delivered"
      order={order}
      onHome={() => close('/home')}
      onView={() => close(`/orders/${order.code}`)}
    />
  )
}
