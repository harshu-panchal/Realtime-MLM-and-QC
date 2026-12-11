import { useDriverLocation } from '../context/location.jsx'

const PROBLEMS = {
  starting: 'Finding your location…',
  blocked: 'Location is blocked. Allow it in your browser to get orders automatically.',
  lost: 'Your location cannot be found. Turn on GPS to get orders.',
  insecure: 'Live location needs a secure (https) address on this phone.',
  unsupported: 'This browser cannot share your location.',
}

function liveText(reply) {
  if (!reply) return 'Sending your location…'
  if (reply.zone) return `Live location on · You are in ${reply.zone}`
  return reply.inUse ? 'Live location on · Outside the service zones' : 'Live location on'
}

/** Whether nearby orders can reach this driver. */
export default function LiveStatus() {
  const { status, reply } = useDriverLocation()
  if (status === 'off') return null
  const live = status === 'live'

  return (
    <div className={`live-status${live ? ' live-status--on' : ''}`} role="status">
      <strong>{live ? liveText(reply) : PROBLEMS[status]}</strong>
      {live && <span>Keep this app open to receive nearby orders.</span>}
    </div>
  )
}
