import { useEffect, useRef, useState } from 'react'
import { Redirect, useRouter } from '../routes/router.jsx'
import { useArea, useDefaultAddress, useStore } from '../context/store.jsx'
import { describePosition, getPosition, metresBetween } from '../api/geo.js'
import { formatRupees, getSchedule, hasRegularOrDailyItem, longDate, priceCart, toggleMultiDate, turnaroundDays } from '../utils/utils.js'
import AreaNote from '../components/AreaNote.jsx'
import AddressForm from '../components/AddressForm.jsx'
import FlowHeader from '../components/FlowHeader.jsx'
import Icon from '../components/Icon.jsx'
import Sheet from '../components/Sheet.jsx'
import ScheduleLegs from './ScheduleLegs.jsx'

// A saved address this close counts as where the customer is.
const SAME_PLACE_METRES = 100

const QUICK_NOTES = ['Use mild detergent', 'Ring the bell', 'Call before arriving', 'No starch', 'Separate whites']

/**
 * A partner shop's booking lets the customer choose how the clothes travel each
 * way; a general booking is collected and delivered by a driver as before.
 */
export default function Schedule() {
  const { booking } = useStore()
  return booking.shopId ? <ScheduleLegs /> : <DriverSchedule />
}

function DriverSchedule() {
  const { navigate } = useRouter()
  const { booking, catalog, customer, actions, request, reload } = useStore()
  const defaultAddress = useDefaultAddress()
  const [sheet, setSheet] = useState(null)
  const [emptyCart] = useState(() => priceCart(booking.cart, catalog.services).count === 0)

  const [detect, setDetect] = useState({ busy: false, message: '' })
  // Set once the customer picks an address, so detection does not replace it.
  const chosen = useRef(booking.addressChosen)
  const detected = useRef(false)
  const address = customer.addresses.find((a) => a.id === booking.addressId) ?? defaultAddress
  const area = useArea(address)

  const choose = (addressId) => {
    chosen.current = true
    actions.setBooking({ addressId, addressChosen: true })
    setSheet(null)
  }

  /** Makes where the customer is now the pickup address. */
  const detectLocation = async ({ automatic = false } = {}) => {
    if (!automatic) chosen.current = false
    setDetect({ busy: true, message: 'Finding your current location…' })
    try {
      const location = await getPosition()
      const near = customer.addresses.find(
        (a) =>
          a.location &&
          a.label !== 'Current location' &&
          metresBetween(a.location, location) <= SAME_PLACE_METRES,
      )
      let addressId = near?.id
      if (!addressId) {
        const fields = await describePosition(location)
        const saved = await request('/me/addresses/current', {
          method: 'POST',
          body: { ...fields, location },
        })
        addressId = saved.addressId
        await reload()
      }
      if (chosen.current) return setDetect({ busy: false, message: '' })
      actions.setBooking({ addressId, addressChosen: false })
      setDetect({
        busy: false,
        message: near
          ? `You are at ${near.label}, so pickup is set there.`
          : 'Pickup is set to where you are now. Add your flat number in the instructions.',
      })
    } catch (err) {
      setDetect({ busy: false, message: `${err.message} Choose a saved address.` })
    }
    return undefined
  }

  useEffect(() => {
    // The service area and pickup times may have changed.
    reload()
    if (emptyCart || chosen.current || detected.current) return
    detected.current = true
    detectLocation({ automatic: true })
    // Runs once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (emptyCart) return <Redirect to="/home" />

  const autoMultiDay = hasRegularOrDailyItem(booking.cart, catalog)
  const multiDay = booking.multiDay ?? autoMultiDay
  const turnaround = turnaroundDays(booking.cart, catalog.services)
  const { days, selectedDates, slots, date, slot, deliveryDate } = getSchedule(
    { ...booking, multiDay },
    area.slots,
    turnaround,
  )
  const short = area.minOrder - priceCart(booking.cart, catalog.services).subtotal

  const notes = booking.instructions.split(', ').filter(Boolean)
  const toggleNote = (note) => {
    const next = notes.includes(note) ? notes.filter((n) => n !== note) : [...notes, note]
    const instructions = next.join(', ')
    if (instructions.length <= 200) actions.setBooking({ instructions })
  }

  const review = () => {
    // A late detection must not change the address under review.
    chosen.current = true
    navigate('/review', {
      onUpdate: () =>
        actions.setBooking({
          date,
          dates: selectedDates,
          multiDay,
          slot: slot.id,
          addressId: address.id,
        }),
    })
  }

  return (
    <main className="screen">
      <FlowHeader title="Pickup & delivery" step={2} fallback="/items" />

      <div className="screen__scroll">
        <section className="card address">
          <Icon name="pin" />
          <div>
            <h2>{address?.label ?? 'Pickup address'}</h2>
            <p>{address?.line ?? 'Add the address we should come to.'}</p>
            {address && <p>Same address for delivery</p>}
          </div>
          <button type="button" className="text-button" onClick={() => setSheet(address ? 'pick' : 'new')}>
            {address ? 'Change' : 'Add'}
          </button>
        </section>

        <button
          type="button"
          className="soft-button current-location"
          disabled={detect.busy}
          onClick={() => detectLocation()}
        >
          <Icon name="pin" size={18} />
          {detect.busy ? 'Finding you…' : 'Pick up from my current location'}
        </button>
        {detect.message && (
          <p className="muted" role="status">
            {detect.message}
          </p>
        )}
        {address && <AreaNote area={area} />}

        <label className="card wallet-toggle">
          <input
            type="checkbox"
            checked={multiDay}
            onChange={(e) => {
              const nextMulti = e.target.checked
              const nextDates = nextMulti ? selectedDates : date ? [date] : []
              actions.setBooking({ multiDay: nextMulti, dates: nextDates, ...(nextDates[0] && { date: nextDates[0] }) })
            }}
          />
          <div>
            <strong>
              Multi-day booking (Regular / Daily)
              {multiDay && selectedDates.length > 1 ? ` · ${selectedDates.length} days` : ''}
            </strong>
            <small>
              {autoMultiDay
                ? 'Auto-enabled for Regular / Daily laundry. Tap days below to select multiple.'
                : 'Select multiple days at once with the same items and time slot.'}
            </small>
          </div>
        </label>

        <h2 className="section-title">Pickup {multiDay ? 'days (multi-select)' : 'day'}</h2>
        <div className="days" role="group" aria-label="Pickup day">
          {days.map((d) => (
            <button
              key={d.date}
              type="button"
              className="option"
              disabled={d.disabled}
              aria-pressed={selectedDates.includes(d.date)}
              onClick={() => {
                if (!multiDay) {
                  actions.setBooking({ date: d.date, dates: [d.date] })
                } else {
                  const next = toggleMultiDate(selectedDates, d.date)
                  actions.setBooking({ multiDay: true, dates: next, ...(next[0] && { date: next[0] }) })
                }
              }}
            >
              <small>{d.label}</small>
              <strong>{d.day}</strong>
            </button>
          ))}
        </div>
        {multiDay && selectedDates.length > 1 && (
          <p className="muted">
            {selectedDates.length} separate bookings will be created: {selectedDates.map(longDate).join(', ')}
          </p>
        )}

        <h2 className="section-title">Pickup time</h2>
        {slots.length === 0 && <p className="muted">No pickup times are open right now.</p>}
        <div className="slots" role="group" aria-label="Pickup time">
          {slots.map((s) => (
            <button
              key={s.id}
              type="button"
              className="option"
              disabled={s.disabled}
              aria-pressed={s.id === slot?.id}
              onClick={() => actions.setBooking({ date, slot: s.id })}
            >
              {s.label}
            </button>
          ))}
        </div>

        <p className="delivery-note">
          <strong>Estimated delivery:</strong>{' '}
          {slot && deliveryDate
            ? `${longDate(deliveryDate)}, ${slot.label}`
            : `${turnaround} ${turnaround === 1 ? 'day' : 'days'} after pickup`}
        </p>

        <label className="section-title" htmlFor="instructions">
          Special instructions
        </label>
        <div className="quick-notes" role="group" aria-label="Common instructions">
          {QUICK_NOTES.map((note) => (
            <button key={note} type="button" aria-pressed={notes.includes(note)} onClick={() => toggleNote(note)}>
              {note}
            </button>
          ))}
        </div>
        <textarea
          id="instructions"
          className="instructions"
          rows={3}
          maxLength={200}
          placeholder="e.g. Use mild detergent, ring the bell twice"
          value={booking.instructions}
          onChange={(e) => actions.setBooking({ instructions: e.target.value })}
        />
      </div>

      <footer className="screen__footer">
        <button
          type="button"
          className="primary-button"
          disabled={!address || !selectedDates.length || !slot || short > 0}
          onClick={review}
        >
          {!address
            ? 'Add an address to continue'
            : short > 0
              ? `Add ${formatRupees(short)} more for this area`
              : selectedDates.length === 0
                ? 'Choose at least 1 day'
                : selectedDates.length > 1
                  ? `Review ${selectedDates.length} orders`
                  : 'Review order'}
        </button>
      </footer>

      <Sheet
        open={sheet !== null}
        title={sheet === 'new' ? 'Add address' : 'Choose address'}
        onClose={() => setSheet(null)}
      >
        {sheet === 'new' ? (
          <AddressForm onSaved={choose} />
        ) : (
          <div className="choices">
            {customer.addresses.map((a) => (
              <button
                key={a.id}
                type="button"
                className="choice"
                aria-pressed={a.id === address?.id}
                onClick={() => choose(a.id)}
              >
                <strong>{a.label}</strong>
                <small>{a.line}</small>
              </button>
            ))}
            <button type="button" className="text-button" onClick={() => setSheet('new')}>
              + Add new address
            </button>
          </div>
        )}
      </Sheet>
    </main>
  )
}
