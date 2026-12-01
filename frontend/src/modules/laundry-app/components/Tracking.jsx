import { useStore } from '../context/store.jsx'
import { useResource } from '../hooks/useResource.js'
import { useToast } from './Toast.jsx'
import LiveMap from './LiveMap.jsx'

const SHARE_PROBLEMS = {
  starting: 'Finding your location…',
  blocked: 'Location is blocked. Allow it in your browser to share it.',
  lost: 'Your location cannot be found. Turn on GPS.',
  insecure: 'Live location needs a secure (https) address on this phone.',
  unsupported: 'This browser cannot share your location.',
}

/** The driver on the way to this order, on a live map. */
export default function Tracking({ code }) {
  const { data } = useResource(`/orders/${code}/tracking`, { interval: 10_000 })
  const { sharing, shareStatus, actions, request } = useStore()
  const showToast = useToast()
  const trip = data?.trip
  if (!trip) return null

  const { driver, destination, type } = trip
  const mine = sharing === code
  const markers = [
    destination && { id: 'home', position: destination, kind: 'customer', label: 'H', title: 'Your address' },
    driver.location && { id: 'driver', position: driver.location, kind: 'driver', label: 'D', title: driver.name },
  ].filter(Boolean)

  const toggle = async () => {
    if (!mine) return actions.setSharing(code)
    actions.setSharing(null)
    try {
      await request(`/orders/${code}/location`, { method: 'DELETE' })
    } catch (err) {
      showToast(err.message)
    }
    return undefined
  }

  return (
    <section className="card tracking">
      <h2>
        {driver.name} is on the way for your {type}
      </h2>
      {markers.length > 0 && <LiveMap markers={markers} />}
      <p className="muted">
        {driver.location
          ? 'D is your driver. The map updates every few seconds.'
          : "Waiting for the driver's live location."}
      </p>
      <button type="button" className={mine ? 'outline-button' : 'soft-button'} onClick={toggle}>
        {mine ? 'Stop sharing my location' : 'Share my live location with the driver'}
      </button>
      {mine && (
        <p className="muted" role="status">
          {SHARE_PROBLEMS[shareStatus] ?? 'Sharing. Keep this app open until the driver arrives.'}
        </p>
      )}
    </section>
  )
}
