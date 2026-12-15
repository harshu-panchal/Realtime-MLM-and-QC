import { useEffect, useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useResource } from '../hooks/useResource.js'
import Sheet from './Sheet.jsx'
import ReturnChoiceSheet from './ReturnChoiceSheet.jsx'

const choiceKey = (order) => `${order.code}:${order.returnChoiceRequestedAt ?? ''}`

/**
 * Watches active customer orders and automatically opens the driver-vs-self-collection
 * popup once a seller marks an order's laundry processing complete.
 */
export default function ReturnChoiceNotice() {
  const { pathname, navigate } = useRouter()
  const { data, reload } = useResource('/orders', { interval: 10_000 })
  const [dismissed, setDismissed] = useState(() => new Set())

  useEffect(() => {
    const sync = () => reload()
    window.addEventListener('laundry:orders-updated', sync)
    return () => window.removeEventListener('laundry:orders-updated', sync)
  }, [reload])

  const pending = data?.orders?.find(
    (o) => o.status === 'active' && o.awaitingReturnChoice && !dismissed.has(choiceKey(o)),
  )

  if (!pending) return null

  const dismiss = () => {
    setDismissed((prev) => new Set([...prev, choiceKey(pending)]))
  }

  const handleDone = async (updated) => {
    await reload()
    if (updated && pathname !== `/orders/${pending.code}`) {
      navigate(`/orders/${pending.code}`)
    }
  }

  return (
    <Sheet open title="Clothes are ready!" onClose={dismiss}>
      <ReturnChoiceSheet key={choiceKey(pending)} orderCode={pending.code} onDone={handleDone} />
    </Sheet>
  )
}
