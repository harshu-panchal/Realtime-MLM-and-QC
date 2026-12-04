import { useRouter } from '../routes/router.jsx'
import { useStore } from '../context/store.jsx'

/** Refills the basket from a past order and opens the item list. */
export function useBookAgain() {
  const { navigate } = useRouter()
  const { actions } = useStore()
  return (order) => {
    const cart = Object.fromEntries(order.items.filter((i) => i.id).map((i) => [i.id, i.qty]))
    navigate('/items', {
      onUpdate: () => {
        actions.chooseShop(order.shop?.id ?? null)
        actions.setBooking({ cart })
      },
    })
  }
}
