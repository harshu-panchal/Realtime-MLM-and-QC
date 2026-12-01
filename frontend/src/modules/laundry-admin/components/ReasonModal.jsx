import { useState } from 'react'
import Modal from './Modal.jsx'

/**
 * Asks why. `presets` fill the box in one tap. `choices` adds a list of
 * checkboxes; the ticked ids are passed as the second argument of `onSubmit`.
 */
export default function ReasonModal({
  title,
  message,
  presets = [],
  choices,
  choicesRequired,
  optional,
  confirmLabel,
  danger,
  busy,
  onSubmit,
  onClose,
}) {
  const [reason, setReason] = useState('')
  const [picked, setPicked] = useState([])
  const [problem, setProblem] = useState('')

  const toggle = (id) => {
    setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))
    setProblem('')
  }

  const submit = (event) => {
    event.preventDefault()
    const text = reason.trim()
    if (choices && choicesRequired && !picked.length) return setProblem('Choose at least one document')
    if (text.length < 3 && !(optional && !text)) return setProblem('Enter a reason')
    return onSubmit(text, picked)
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <p className="modal__message modal__message--flush">{message}</p>
        {choices && (
          <fieldset className="choice-list">
            <legend>Documents to upload again</legend>
            {choices.map(([id, label]) => (
              <label key={id} className="check">
                <input type="checkbox" checked={picked.includes(id)} onChange={() => toggle(id)} />
                {label}
              </label>
            ))}
          </fieldset>
        )}
        {presets.length > 0 && (
          <div className="presets">
            {presets.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setReason(preset)
                  setProblem('')
                }}
              >
                {preset}
              </button>
            ))}
          </div>
        )}
        <label className="field">
          {optional ? 'Note to the driver (optional)' : 'Reason (the driver sees this)'}
          <textarea
            rows={3}
            maxLength={200}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value)
              setProblem('')
            }}
          />
        </label>
        {problem && (
          <p className="form-error" role="alert">
            {problem}
          </p>
        )}
        <button
          type="submit"
          className={`button button--block ${danger ? 'button--danger' : 'button--blue'}`}
          disabled={busy}
        >
          {confirmLabel}
        </button>
      </form>
    </Modal>
  )
}
