import WalletPage from '@modules/customer/pages/WalletPage'
import { useRouter } from '../routes/router.jsx'

/**
 * Renders the shared customer wallet inside the Laundry shell (/laundry/wallet)
 * so customers can view Quick Commerce, E-commerce, and Laundry data without
 * leaving Laundry navigation. laundryMode swaps the Weekly Subscription card's
 * data source and pay buttons to laundry's own subscription (status/order/
 * verify/wallet-pay), kept apart from the quick/e-com one.
 */
export default function Wallet() {
  const { back } = useRouter()

  return (
    <main className="screen">
      <WalletPage embedded laundryMode onBack={() => back('/home')} />
    </main>
  )
}
