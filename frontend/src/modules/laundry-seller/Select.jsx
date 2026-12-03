import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'

/**
 * A dropdown drawn by the app. The browser's own list ignores the app's design
 * and can open wider than the screen. `options` is { value: label }.
 */
export default function Select({ label, value, options, placeholder = 'Choose', onChange }) {
  const [open, setOpen] = useState(false)
  const root = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const outside = (e) => !root.current.contains(e.target) && setOpen(false)
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const close = () => {
    setOpen(false)
    root.current.firstChild.focus()
  }

  return (
    <div ref={root} className="ls-select" onKeyDown={(e) => open && e.key === 'Escape' && close()}>
      <button
        type="button"
        className="ls-select__field"
        aria-expanded={open}
        aria-label={`${label}: ${options[value] ?? placeholder}`}
        onClick={() => setOpen(!open)}
      >
        <span>{options[value] ?? placeholder}</span>
        <ChevronDown size={18} />
      </button>
      {open && (
        <div className="ls-select__list" role="group" aria-label={label}>
          {Object.entries(options).map(([id, text]) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === value}
              onClick={() => {
                close()
                if (id !== value) onChange(id)
              }}
            >
              {text}
              {id === value && <Check size={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
