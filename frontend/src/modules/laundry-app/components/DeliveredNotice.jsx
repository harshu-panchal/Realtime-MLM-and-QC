import { useEffect, useState } from 'react'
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

/** Shows the delivered page one time, however many orders have just arrived. */
export default function DeliveredNotice() {
  const { navigate } = useRouter()
  const { data } = useResource('/orders', { interval: 15_000 })
  const [order, setOrder] = useState(null)

  useEffect(() => {
    if (!data) return
    const seen = readSeen()
    const arrived = data.orders.filter(
      (o) =>
        o.status === 'delivered' &&
        !seen.includes(o.code) &&
        Date.now() - new Date(o.times[6]) < RECENT_MS,
    )
    if (!arrived.length) return
    // Remembered as soon as it shows, so a reload does not bring it back.
    try {
      const next = [...seen, ...arrived.map((o) => o.code)].slice(-100)
      window.localStorage.setItem(SEEN_KEY, JSON.stringify(next))
    } catch {
      // Storage can be blocked; it then shows again next visit.
    }
    setOrder(arrived[0])
  }, [data])

  if (!order) return null

  const close = (to) => {
    setOrder(null)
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
