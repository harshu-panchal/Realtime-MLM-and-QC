import { useCallback, useEffect, useState } from 'react'
import { Redirect, useRouter } from '../routes/router.jsx'
import { useArea, useDefaultAddress, useStore } from '../context/store.jsx'
import { addDays, formatRupees, hasRegularOrDailyItem, longDate, priceCart, resolveSelectedDates, toggleMultiDate, turnaroundDays } from '../utils/utils.js'
import AreaNote from '../components/AreaNote.jsx'
import AddressForm from '../components/AddressForm.jsx'
import FlowHeader from '../components/FlowHeader.jsx'
import Icon from '../components/Icon.jsx'
import LoadState from '../components/LoadState.jsx'
import Sheet from '../components/Sheet.jsx'
import ShopPlace from '../components/ShopPlace.jsx'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const QUICK_NOTES = ['Use mild detergent', 'Ring the bell', 'Call before arriving', 'No starch', 'Separate whites']

const TEXT = {
  SELF_DROP_OFF: ["I'll drop off at the shop", 'I will personally visit the laundry shop and hand over my clothes.'],
  SELLER_PICKUP: ['Please pick up from my address', 'Please arrange a driver to collect my clothes from my location.'],
  SELF_COLLECTION: ["I'll collect from the shop", 'I will personally visit the laundry shop and collect my processed clothes.'],
  SELLER_DELIVERY: ['Please deliver to my address', 'Please arrange a driver to deliver my processed clothes to my address.'],
}
// How far forward a collection day may move when the shop is closed on the due day.
const MAX_FORWARD_DAYS = 7

const weekday = (iso) => WEEKDAYS[new Date(`${iso}T12:00:00`).getDay()]
const dayNumber = (iso) => Number(iso.slice(8, 10))
const openOn = (slot, day) => !slot.closedDays?.[day]

/** Two independent choices, A: how the clothes reach the shop, B: how they come back. */
export default function ScheduleLegs() {
  const { navigate } = useRouter()
  const { booking, catalog, customer, actions, request } = useStore()
  const defaultAddress = useDefaultAddress()
  const [sheet, setSheet] = useState(null) // 'pickup' | 'return' | 'new-pickup' | 'new-return'
  const [options, setOptions] = useState({ data: null, error: null })
  const [emptyCart] = useState(() => priceCart(booking.cart, catalog.services).count === 0)

  const address = customer.addresses.find((a) => a.id === booking.addressId) ?? defaultAddress
  const returnAddress = customer.addresses.find((a) => a.id === booking.returnAddressId) ?? address
  const area = useArea(address)

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        shopId: booking.shopId,
        ...(address && { addressId: address.id }),
        ...(returnAddress && { returnAddressId: returnAddress.id }),
      })
      setOptions({ data: await request(`/logistics/options?${params}`), error: null })
    } catch (error) {
      setOptions({ data: null, error })
    }
  }, [booking.shopId, address, returnAddress, request])

  useEffect(() => {
    if (!emptyCart) load()
  }, [load, emptyCart])

  if (emptyCart) return <Redirect to="/home" />
  const data = options.data
  if (!data) {
    return (
      <main className="screen">
        <FlowHeader title="Pickup & delivery" step={2} fallback="/items" />
        <LoadState error={options.error} onRetry={load} />
      </main>
    )
  }

  const pickupChoices = data.pickup
  const returnChoices = data.return
  // Nothing is chosen for the customer unless there is only one way.
  const only = (list) => (list.filter((m) => m.enabled).length === 1 ? list.find((m) => m.enabled).method : null)
  const valid = (list, method) => list.find((m) => m.method === method && m.enabled)?.method ?? null
  const pickupMethod = valid(pickupChoices, booking.pickupMethod) ?? only(pickupChoices)
  const returnMethod = valid(returnChoices, booking.returnMethod) ?? only(returnChoices)
  const pickupOpt = pickupChoices.find((m) => m.method === pickupMethod)
  const returnOpt = returnChoices.find((m) => m.method === returnMethod)

  // A: day and time of the first leg.
  const firstSlots = pickupOpt?.slots ?? []
  const days = data.days.map((day, i) => ({
    date: day,
    label: i === 0 ? 'Today' : weekday(day),
    day: dayNumber(day),
    disabled: !firstSlots.some((s) => openOn(s, day)),
  }))
  const autoMultiDay = hasRegularOrDailyItem(booking.cart, catalog)
  const multiDay = booking.multiDay ?? autoMultiDay
  const validDays = days.filter((d) => !d.disabled).map((d) => d.date)
  const fallbackDate = days.find((d) => d.date === booking.date && !d.disabled)?.date ?? validDays[0] ?? null
  const selectedDates = resolveSelectedDates({ bookingDates: booking.dates, fallbackDate, validDays, multiDay })
  const date = selectedDates[0] ?? fallbackDate
  const slotOpenAcrossDays = (s) => selectedDates.length > 0 && selectedDates.every((d) => openOn(s, d))
  const slot =
    selectedDates.length > 0 &&
    (firstSlots.find((s) => s.id === booking.slot && slotOpenAcrossDays(s)) ?? firstSlots.find(slotOpenAcrossDays))

  // B: the return day follows from the clothes' turnaround; a collection moves to a day the shop is open.
  const turnaround = turnaroundDays(booking.cart, catalog.services)
  let returnDay = date ? addDays(date, turnaround) : null
  const backSlots = returnOpt?.slots ?? []
  if (returnDay && returnMethod === 'SELF_COLLECTION') {
    for (let i = 0; i <= MAX_FORWARD_DAYS; i += 1) {
      const candidate = addDays(date, turnaround + i)
      if (backSlots.some((s) => openOn(s, candidate))) {
        returnDay = candidate
        break
      }
    }
  }
  const backOpen = returnDay ? backSlots.filter((s) => openOn(s, returnDay)) : []
  const returnSlot =
    backOpen.find((s) => s.id === booking.returnSlot) ?? backOpen.find((s) => s.id === slot?.id) ?? backOpen[0]

  const short = area.minOrder - priceCart(booking.cart, catalog.services).subtotal
  const needsPickupAddress = pickupMethod === 'SELLER_PICKUP'
  const needsReturnAddress = returnMethod === 'SELLER_DELIVERY'
  const ready = Boolean(address && pickupMethod && returnMethod && selectedDates.length > 0 && slot && returnSlot && short <= 0)

  const notes = booking.instructions.split(', ').filter(Boolean)
  const toggleNote = (note) => {
    const next = notes.includes(note) ? notes.filter((n) => n !== note) : [...notes, note]
    const instructions = next.join(', ')
    if (instructions.length <= 200) actions.setBooking({ instructions })
  }

  const choose = (field) => (id) => {
    actions.setBooking(field === 'pickup' ? { addressId: id, addressChosen: true } : { returnAddressId: id })
    setSheet(null)
  }

  const review = () =>
    navigate('/review', {
      onUpdate: () =>
        actions.setBooking({
          pickupMethod,
          returnMethod,
          date,
          dates: selectedDates,
          multiDay,
          slot: slot.id,
          returnSlot: returnSlot.id,
          addressId: address.id,
          returnAddressId: needsReturnAddress ? returnAddress.id : null,
          // What the review screen shows; the server checks and prices it again.
          legs: {
            pickupDate: date,
            pickupDates: selectedDates,
            pickupSlotLabel: slot.label,
            returnDate: returnDay,
            returnSlotLabel: returnSlot.label,
          },
        }),
    })

  const methodCards = (list, current, field) => (
    <div className="methods" role="radiogroup">
      {list.map((choice) => (
        <label key={choice.method} className={`method${choice.enabled ? '' : ' method--off'}`}>
          <input
            type="radio"
            name={field}
            value={choice.method}
            checked={current === choice.method}
            disabled={!choice.enabled}
            onChange={() => actions.setBooking({ [field]: choice.method })}
          />
          <span>
            <strong>{TEXT[choice.method][0]}</strong>
            <small>{choice.enabled ? TEXT[choice.method][1] : choice.reason}</small>
          </span>
        </label>
      ))}
    </div>
  )

  const addressCard = (which, addr, title) => (
    <section className="card address">
      <Icon name="pin" />
      <div>
        <h2>{addr?.label ?? title}</h2>
        <p>{addr?.line ?? 'Add the address we should come to.'}</p>
      </div>
      <button type="button" className="text-button" onClick={() => setSheet(addr ? which : `new-${which}`)}>
        {addr ? 'Change' : 'Add'}
      </button>
    </section>
  )

  return (
    <main className="screen">
      <FlowHeader title="Pickup & delivery" step={2} fallback="/items" />

      <div className="screen__scroll">
        <h2 className="section-title">A. How would you like to send your clothes?</h2>
        {methodCards(pickupChoices, pickupMethod, 'pickupMethod')}

        {pickupMethod === 'SELF_DROP_OFF' && data.shop && (
          <>
            <ShopPlace {...data.shop} />
            {addressCard('pickup', address, 'Your address')}
            <p className="muted">We keep your address for contact only. Nobody comes to collect.</p>
          </>
        )}
        {needsPickupAddress && (
          <>
            {addressCard('pickup', address, 'Pickup address')}
            {address && <AreaNote area={area} />}
          </>
        )}

        {pickupMethod && (
          <>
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
            <h3 className="section-title">
              {pickupMethod === 'SELF_DROP_OFF' ? 'Drop-off day' : 'Pickup day'}
              {multiDay ? 's (multi-select)' : ''}
            </h3>
            <div className="days" role="group" aria-label="Day">
              {days.map((d) => {
                const pressed = selectedDates.includes(d.date)
                return (
                  <button
                    key={d.date}
                    type="button"
                    className="option"
                    disabled={d.disabled}
                    aria-pressed={pressed}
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
                )
              })}
            </div>
            {multiDay && selectedDates.length > 1 && (
              <p className="muted">
                {selectedDates.length} separate bookings will be created: {selectedDates.map(longDate).join(', ')}
              </p>
            )}
            <h3 className="section-title">{pickupMethod === 'SELF_DROP_OFF' ? 'Drop-off time' : 'Pickup time'}</h3>
            {!slot && (
              <p className="muted">
                {selectedDates.length === 0
                  ? 'Select at least 1 day above.'
                  : 'No common times are open across all selected days. Try adjusting the days.'}
              </p>
            )}
            <div className="slots" role="group" aria-label="Time">
              {firstSlots.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="option"
                  disabled={!slotOpenAcrossDays(s)}
                  title={
                    selectedDates.find((d) => s.closedDays?.[d])
                      ? s.closedDays[selectedDates.find((d) => s.closedDays?.[d])]
                      : ''
                  }
                  aria-pressed={s.id === slot?.id}
                  onClick={() => actions.setBooking({ date, dates: selectedDates, slot: s.id })}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </>
        )}

        <h2 className="section-title">B. How would you like to receive your clothes?</h2>
        {methodCards(returnChoices, returnMethod, 'returnMethod')}

        {returnMethod === 'SELF_COLLECTION' && data.shop && (
          <ShopPlace {...data.shop} instructions={data.shop.collectionInstructions} showMap={pickupMethod !== 'SELF_DROP_OFF'} />
        )}
        {needsReturnAddress && addressCard('return', returnAddress, 'Delivery address')}
        {returnMethod && returnDay && (
          <>
            <h3 className="section-title">
              {returnMethod === 'SELF_COLLECTION' ? 'Preferred collection time' : 'Delivery time'} · {longDate(returnDay)}
            </h3>
            {!backOpen.length && <p className="muted">No times are open that day.</p>}
            <div className="slots" role="group" aria-label="Return time">
              {backOpen.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="option"
                  aria-pressed={s.id === returnSlot?.id}
                  onClick={() => actions.setBooking({ returnSlot: s.id })}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </>
        )}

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
          placeholder="e.g. Use mild detergent"
          value={booking.instructions}
          onChange={(e) => actions.setBooking({ instructions: e.target.value })}
        />
      </div>

      <footer className="screen__footer">
        <button type="button" className="primary-button" disabled={!ready} onClick={review}>
          {!pickupMethod
            ? 'Choose how to send your clothes'
            : !returnMethod
              ? 'Choose how to get them back'
              : !address
                ? 'Add an address to continue'
                : short > 0
                  ? `Add ${formatRupees(short)} more for this area`
                  : selectedDates.length === 0
                    ? 'Choose at least 1 day'
                    : !slot || !returnSlot
                      ? 'Choose a time'
                      : selectedDates.length > 1
                        ? `Review ${selectedDates.length} orders`
                        : 'Review order'}
        </button>
      </footer>

      <Sheet
        open={sheet !== null}
        title={sheet?.startsWith('new') ? 'Add address' : 'Choose address'}
        onClose={() => setSheet(null)}
      >
        {sheet?.startsWith('new') ? (
          <AddressForm onSaved={choose(sheet === 'new-return' ? 'return' : 'pickup')} />
        ) : (
          sheet && (
            <div className="choices">
              {customer.addresses.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className="choice"
                  aria-pressed={a.id === (sheet === 'return' ? returnAddress : address)?.id}
                  onClick={() => choose(sheet)(a.id)}
                >
                  <strong>{a.label}</strong>
                  <small>{a.line}</small>
                </button>
              ))}
              <button type="button" className="text-button" onClick={() => setSheet(`new-${sheet}`)}>
                + Add new address
              </button>
            </div>
          )
        )}
      </Sheet>
    </main>
  )
}
