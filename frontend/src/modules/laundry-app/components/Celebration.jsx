import { useEffect, useRef } from 'react'
import './Celebration.css'

const AUTO_VIEW_MS = 3500

/** A washer drum for a new booking, or a folded pile for a delivery. */
function Art({ type }) {
  return (
    <svg className="celebrate__art" viewBox="0 0 260 230" aria-hidden="true">
      <g className="celebrate__pop">
        <circle cx="130" cy="115" r="78" fill="#e8f0ff" />
        {type === 'booked' ? (
          <>
            <circle className="celebrate__drum" cx="130" cy="115" r="64" />
            <circle cx="130" cy="115" r="52" fill="#0a55f0" />
            <path
              className="celebrate__water"
              d="M82 130q12-10 24 0t24 0 24 0 24 0a52 52 0 0 1-96 0z"
              fill="#5b9bff"
            />
          </>
        ) : (
          <g className="celebrate__pile">
            <rect x="80" y="140" width="100" height="24" rx="10" fill="#0433c2" />
            <rect x="86" y="114" width="88" height="24" rx="10" fill="#5b9bff" />
            <rect x="92" y="78" width="76" height="34" rx="10" fill="#0a55f0" />
            <path d="M116 78l14 14 14-14z" fill="#fff" />
          </g>
        )}
      </g>
      <g className={`celebrate__badge celebrate__badge--${type}`}>
        <circle r="30" />
        <path className="celebrate__check" d="M-13 1l9 9 18-19" pathLength="1" />
      </g>
    </svg>
  )
}

function copyFor(type, order) {
  if (type === 'booked') {
    const selfDrop = order?.pickupMethod === 'SELF_DROP_OFF'
    return [
      'Booking confirmed',
      selfDrop
        ? 'Bring your clothes to the shop during your chosen slot and share your Receive OTP.'
        : 'Your pickup is booked. Keep your clothes ready for our partner.',
    ]
  }
  const selfCollect = order?.returnMethod === 'SELF_COLLECTION'
  return selfCollect
    ? ['Collected!', 'Thank you for picking up your clean clothes.']
    : ['Delivered!', 'Your clothes are back, fresh and clean. Thank you for choosing us.']
}

/** The full-screen page shown when an order is booked or delivered. */
export default function Celebration({ type, order, onHome, onView }) {
  const ref = useRef(null)
  const [title, message] = copyFor(type, order)
  const slotPrefix = order?.pickupMethod === 'SELF_DROP_OFF' ? 'Drop-off' : 'Pickup'

  useEffect(() => {
    if (!ref.current.open) ref.current.showModal()
  }, [])

  // After booking, move to the booking status page; after delivery/collection, return Home.
  const onDone = useRef(type === 'booked' ? onView : onHome)
  useEffect(() => {
    onDone.current = type === 'booked' ? onView : onHome
  }, [type, onView, onHome])
  useEffect(() => {
    const timer = setTimeout(() => onDone.current(), AUTO_VIEW_MS)
    return () => clearTimeout(timer)
  }, [type])

  return (
    <dialog
      ref={ref}
      className="celebrate"
      aria-labelledby="celebrate-title"
      onCancel={(event) => {
        event.preventDefault()
        if (type === 'booked') onView()
        else onHome()
      }}
    >
      <div className="celebrate__body">
        <Art type={type} />
        <h2 id="celebrate-title">{title}</h2>
        <p>{message}</p>
        <span className="celebrate__chip">
          Order #{order.code}
          {type === 'booked' && order.slotLabel && ` · ${slotPrefix} ${order.slotLabel}`}
        </span>
      </div>
      <div className="celebrate__actions">
        {type === 'booked' ? (
          <>
            <button type="button" className="celebrate__primary" onClick={onView} autoFocus>
              View booking status
            </button>
            <button type="button" className="text-button" onClick={onHome}>
              Back home
            </button>
          </>
        ) : (
          <>
            <button type="button" className="celebrate__primary" onClick={onHome} autoFocus>
              Back home
            </button>
            <button type="button" className="text-button" onClick={onView}>
              View order
            </button>
          </>
        )}
      </div>
    </dialog>
  )
}
