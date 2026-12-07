import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'

/**
 * A custom accessible dropdown matching the laundry-seller mobile layout.
 * `options` is `{ value: label }`. Optional `disabledValues` holds values shown
 * for historical context only and cannot be clicked.
 */
export default function Select({
  label,
  value,
  options,
  placeholder = 'Choose',
  disabled = false,
  loading = false,
  emptyText = 'No options available',
  disabledValues = [],
  onChange,
}) {
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const isOpen = open && !disabled && !loading
  const blockedSet = new Set(disabledValues)

  useEffect(() => {
    if (!isOpen) return undefined
    const outside = (e) => !root.current?.contains(e.target) && setOpen(false)
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [isOpen])

  const close = () => {
    setOpen(false)
    root.current?.firstChild?.focus()
  }

  const displayLabel = loading ? 'Loading…' : (options[value] ?? placeholder)
  const entries = Object.entries(options)

  return (
    <div ref={root} className="ls-select" onKeyDown={(e) => isOpen && e.key === 'Escape' && close()}>
      <button
        type="button"
        className="ls-select__field"
        disabled={disabled || loading}
        aria-expanded={isOpen}
        aria-label={`${label}: ${displayLabel}`}
        onClick={() => !disabled && !loading && setOpen(!open)}
      >
        <span className={!options[value] && !loading ? 'ls-select__placeholder' : undefined}>{displayLabel}</span>
        <ChevronDown size={18} />
      </button>
      {isOpen && (
        <div className="ls-select__list" role="group" aria-label={label}>
          {entries.length === 0 ? (
            <p className="ls-select__empty">{emptyText}</p>
          ) : (
            entries.map(([id, text]) => {
              const optionDisabled = blockedSet.has(id)
              return (
                <button
                  key={id}
                  type="button"
                  disabled={optionDisabled}
                  aria-pressed={id === value}
                  onClick={() => {
                    if (optionDisabled) return
                    close()
                    if (id !== value) onChange(id)
                  }}
                >
                  <span>{text}</span>
                  {id === value && <Check size={16} />}
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
