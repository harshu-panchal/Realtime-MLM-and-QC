import { useEffect, useRef, useState } from 'react'

/**
 * A bottom sheet that asks one thing and sends it. A failure is shown inside it,
 * so what was typed is not lost.
 */
export default function Dialog({ title, message, submitLabel, danger, disabled, onSubmit, onClose, children }) {
  const ref = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!ref.current.open) ref.current.showModal()
  }, [])

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onSubmit()
      onClose()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <dialog ref={ref} className="ls-dialog" aria-label={title} onClose={onClose}>
      <form className="ls-form" onSubmit={submit}>
        <h2>{title}</h2>
        {message && <p className="ls-muted">{message}</p>}
        {children}
        {error && (
          <p className="ls-alert" role="alert">
            {error}
          </p>
        )}
        <div className="ls-row">
          <button type="button" className="ls-ghost" onClick={onClose}>
            Back
          </button>
          <button type="submit" className={danger ? 'ls-primary ls-primary--danger' : 'ls-primary'} disabled={busy || disabled}>
            {busy ? 'Please wait…' : submitLabel}
          </button>
        </div>
      </form>
    </dialog>
  )
}
