/** Shown while data is loading, or when it could not be loaded. */
export default function LoadState({ error, onRetry }) {
  if (!error) {
    return (
      <div className="load-state" role="status">
        <span className="spinner spinner--dark" aria-label="Loading" />
      </div>
    )
  }
  return (
    <div className="load-state" role="alert">
      <p>{error.message}</p>
      <button type="button" className="soft-button" onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}
