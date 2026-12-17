/** Whether the chosen address is within our service radius. */
export default function AreaNote({ area }) {
  if (!area.outside) return null
  return (
    <p className="note note--warn">
      {area.pinned
        ? 'This address is outside our service area.'
        : 'This address has no map pin, so we cannot confirm your area.'}{' '}
      {area.pinned ? 'Choose another address to book.' : 'Add a map pin to book.'}
    </p>
  )
}
