import { STAGES } from '../data/data.js'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DELIVERY_DAYS = 2

export const formatRupees = (amount) => {
  // Paise are shown only when there are some.
  const digits = Number.isInteger(amount) ? 0 : 2
  const number = Math.abs(amount).toLocaleString('en-IN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  return `₹${number}`
}

// Dates are handled as local "YYYY-MM-DD" strings to avoid timezone shifts.
export const toISODate = (date) => {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

const fromISODate = (iso) => {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export const addDays = (iso, days) => {
  const date = fromISODate(iso)
  date.setDate(date.getDate() + days)
  return toISODate(date)
}

export const shortDate = (iso) => {
  const date = fromISODate(iso)
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`
}

export const longDate = (iso) => `${WEEKDAYS[fromISODate(iso).getDay()]} ${shortDate(iso)}`

/** "26 Nov" for a moment sent by the server. */
export const dayOf = (moment) => shortDate(toISODate(new Date(moment)))

/** "26 Nov, 8:10 AM" */
export const momentOf = (moment) => {
  const date = new Date(moment)
  const time = `${date.getHours() % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')}`
  return `${dayOf(moment)}, ${time} ${date.getHours() < 12 ? 'AM' : 'PM'}`
}

export const initials = (name) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

/** The basket priced from the catalogue. Items no longer sold are left out. */
export function priceCart(cart, services) {
  const lines = services
    .filter((service) => cart[service.id] > 0)
    .map((service) => ({
      id: service.id,
      name: service.name,
      qty: cart[service.id],
      amount: service.price * cart[service.id],
    }))
  return {
    lines,
    count: lines.reduce((sum, line) => sum + line.qty, 0),
    subtotal: lines.reduce((sum, line) => sum + line.amount, 0),
  }
}

export function orderStatus(order) {
  if (order.status === 'cancelled') return { label: 'Cancelled', tone: 'red' }
  if (order.status === 'delivered') {
    const label = !order.legacy && order.returnMethod === 'SELF_COLLECTION' && order.statusLabel ? order.statusLabel : 'Delivered'
    return { label, tone: 'green' }
  }
  // A booking with chosen methods has its own detailed status, e.g. "Ready for collection".
  const label =
    (!order.legacy && order.statusLabel) || (order.shopStatus ?? (order.stage === 3 ? 'Processing' : STAGES[order.stage]))
  return { label, tone: order.stage === 3 ? 'amber' : 'blue' }
}

/** Leg-aware schedule summary for active booking cards across customer views. */
export function orderTimingLabel(order) {
  if (order.status !== 'active') return ''
  if (order.awaitingReturnChoice) return 'Ready · Choose delivery or collection'
  if (order.statusKey === 'AWAITING_DROP_OFF' && order.pickupDay) {
    return `Drop-off ${longDate(order.pickupDay)}${order.slotLabel ? `, ${order.slotLabel}` : ''}`
  }
  if (!order.deliveryDay) return ''
  return order.returnMethod === 'SELF_COLLECTION'
    ? `Collect on ${longDate(order.deliveryDay)}${order.returnLeg?.slotLabel ? `, ${order.returnLeg.slotLabel}` : ''}`
    : `Delivery by ${longDate(order.deliveryDay)}`
}

/** Resolves the pickup day and time, skipping slots that have already started. */
/** Days from pickup to delivery: the slowest item in the basket decides. */
export const turnaroundDays = (cart, services) =>
  Math.max(0, ...services.filter((s) => cart[s.id] > 0).map((s) => s.days ?? DELIVERY_DAYS)) || DELIVERY_DAYS

/** True when any item in the basket comes from a Regular or Daily laundry category. */
export function hasRegularOrDailyItem(cart, catalog) {
  if (!cart || !catalog?.services?.length) return false
  const categories = catalog.shopCategories ?? []
  return catalog.services.some((s) => {
    if (!((cart[s.id] ?? 0) > 0)) return false
    const cat = categories.find((c) => c.id === s.category)
    const haystack = [s.categoryName, s.serviceType, s.category, cat?.label, cat?.type].filter(Boolean).join(' ')
    return /\b(regular|daily)\b/i.test(haystack)
  })
}

export function resolveSelectedDates({ bookingDates, fallbackDate, validDays, multiDay }) {
  const validSet = new Set(validDays)
  const chosen = Array.isArray(bookingDates) ? [...new Set(bookingDates.filter((d) => validSet.has(d)))].sort() : []
  if (!multiDay) return chosen[0] ? [chosen[0]] : fallbackDate && validSet.has(fallbackDate) ? [fallbackDate] : []
  if (chosen.length) return chosen
  return fallbackDate && validSet.has(fallbackDate) ? [fallbackDate] : []
}

export function toggleMultiDate(list, date) {
  return list.includes(date) ? list.filter((d) => d !== date) : [...list, date].sort()
}

export function getSchedule(booking, openSlots, turnaround = DELIVERY_DAYS, now = new Date()) {
  const today = toISODate(now)
  const pad = (n) => String(n).padStart(2, '0')
  const clock = `${pad(now.getHours())}:${pad(now.getMinutes())}`
  const isOpen = (date, slot) =>
    (date !== today || clock < slot.start) && !slot.fullDays?.includes(date)

  const days = [0, 1, 2, 3].map((offset) => {
    const date = addDays(today, offset)
    return {
      date,
      label: offset === 0 ? 'Today' : WEEKDAYS[fromISODate(date).getDay()],
      day: fromISODate(date).getDate(),
      disabled: !openSlots.some((slot) => isOpen(date, slot)),
    }
  })

  const day = days.find((d) => d.date === booking.date && !d.disabled) ?? days.find((d) => !d.disabled)
  const validDays = days.filter((d) => !d.disabled).map((d) => d.date)
  const selectedDates = booking.multiDay
    ? resolveSelectedDates({ bookingDates: booking.dates, fallbackDate: day?.date, validDays, multiDay: true })
    : day?.date
      ? [day.date]
      : []
  const slots = openSlots.map((slot) => ({
    ...slot,
    disabled: !selectedDates.length || !selectedDates.every((d) => isOpen(d, slot)),
  }))
  const slot =
    slots.find((s) => s.id === booking.slot && !s.disabled) ?? slots.find((s) => !s.disabled)

  return {
    days,
    selectedDates,
    isOpen,
    slots,
    date: selectedDates[0] ?? day?.date,
    slot,
    deliveryDate: (selectedDates[0] ?? day?.date) && addDays(selectedDates[0] ?? day?.date, turnaround),
  }
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export async function shareInvite(code, showToast) {
  const url = `${window.location.origin}/laundry?ref=${code}`
  const text = `Join Realtime with my code ${code}`

  if (navigator.share) {
    try {
      await navigator.share({ title: 'Realtime', text, url })
      return
    } catch (err) {
      if (err.name === 'AbortError') return
    }
  }
  const copied = await copyText(`${text}: ${url}`)
  showToast(copied ? 'Invite link copied' : 'Could not copy the invite link')
}
