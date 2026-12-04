/** The − quantity + control of one price list item. */
export default function Stepper({ name, qty, onChange }) {
  return (
    <div className="stepper">
      <button type="button" aria-label={`Remove one ${name}`} onClick={() => onChange(qty - 1)}>
        −
      </button>
      <output aria-label={`${name} quantity`}>{qty}</output>
      <button type="button" aria-label={`Add one ${name}`} onClick={() => onChange(qty + 1)}>
        +
      </button>
    </div>
  )
}
