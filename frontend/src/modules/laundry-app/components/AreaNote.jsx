/** Whether the chosen address is in a service zone. Silent while no zones exist. */
export default function AreaNote({ area }) {
  if (area.outside) {
    return (
      <p className="note note--warn">
        {area.pinned
          ? 'This address is outside our service areas.'
          : 'This address has no map pin, so we cannot confirm your area.'}{' '}
        You can still order; our team will confirm your pickup.
      </p>
    )
  }
  return area.zone ? <p className="note">We serve this area: {area.zone}</p> : null
}
