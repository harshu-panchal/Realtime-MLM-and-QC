import WalletPage from '@modules/customer/pages/WalletPage'
import { useRouter } from '../routes/router.jsx'

/**
 * Renders the shared customer wallet inside the Laundry shell (/laundry/wallet)
 * so customers can view Quick Commerce, E-commerce, and Laundry data without
 * leaving Laundry navigation.
 */
export default function Wallet() {
  const { back } = useRouter()

  return (
    <main className="screen">
      <WalletPage embedded onBack={() => back('/home')} />
    </main>
  )
}
