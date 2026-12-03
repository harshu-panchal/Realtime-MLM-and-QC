// The animated delivery van from the customer app's welcome screen.
import { DeliveryVan } from '../components/LaundryArt.jsx'
import '../components/LaundryScene.css'

export default function VanArt({ className }) {
  return (
    <div className={className} aria-hidden="true">
      <DeliveryVan />
    </div>
  )
}
