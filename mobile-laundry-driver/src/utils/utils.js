const TIME_ZONE = 'Asia/Kolkata'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const formatRupees = (amount) => {
  // Paise are shown only when there are some.
  const digits = Number.isInteger(amount) ? 0 : 2
  const number = Math.abs(amount).toLocaleString('en-IN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  return `${amount < 0 ? '−' : ''}₹${number}`
}

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

/** "99887 76655" */
export const spacedPhone = (phone) => phone.replace(/(\d{5})(\d+)/, '$1 $2')

export const phoneDigits = (value) => value.replace(/[\s-]/g, '').replace(/^\+91/, '')
export const isValidPhone = (value) => /^[6-9]\d{9}$/.test(phoneDigits(value))

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
export const dayKey = (date) => {
  const parsed = new Date(date)
  return Number.isNaN(parsed.getTime()) ? '' : dayFormat.format(parsed)
}

const dayParts = (day) => {
  const date = day ? new Date(`${day}T00:00:00Z`) : null
  if (!date || Number.isNaN(date.getTime())) return null
  return {
    date: date.getUTCDate(),
    month: MONTHS[date.getUTCMonth()],
    weekday: WEEKDAYS[date.getUTCDay()],
  }
}

/** "26 Nov" */
export const shortDate = (day) => {
  const parts = dayParts(day)
  return parts ? `${parts.date} ${parts.month}` : ''
}

/** "Thu, 26 Nov" */
export const longDate = (day) => {
  const parts = dayParts(day)
  return parts ? `${parts.weekday}, ${parts.date} ${parts.month}` : ''
}

export const dayLabel = (day, today) => (day === today ? 'Today' : shortDate(day))

/** "9:40 AM" */
export const clockTime = (date) => {
  const parsed = date ? new Date(date) : null
  if (!parsed || Number.isNaN(parsed.getTime())) return ''
  return new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' }).format(
    parsed,
  )
}

/** When an open job has to happen, e.g. "10 AM – 12 PM" or "By 6:30 PM". */
export function jobWindow(job, today = dayKey(Date.now())) {
  const dueText = job.dueAt ? clockTime(job.dueAt) : ''
  const startText = job.startAt ? clockTime(job.startAt) : ''
  const time =
    job.type === 'pickup'
      ? job.slotLabel || (startText ? `From ${startText}` : '')
      : dueText
        ? `By ${dueText}`
        : job.slotLabel || (startText ? `From ${startText}` : '')
  if (!job.day) return time || 'Scheduled'
  if (job.day === today) return time || 'Today'
  const dayText = shortDate(job.day)
  return dayText && time ? `${dayText}, ${time}` : dayText || time
}

/** A customer's address as one searchable line. */
const EARTH_RADIUS_KM = 6371
const ROAD_FACTOR = 1.3

export const hasCoords = (point) =>
  Boolean(point && Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng)))

export const toCoord = (point) =>
  hasCoords(point) ? { lat: Number(point.lat), lng: Number(point.lng) } : null

/** Estimated road distance in km between two map points, or null if either lacks coordinates. */
export function roadDistanceKm(from, to) {
  const a = toCoord(from)
  const b = toCoord(to)
  if (!a || !b) return null
  const rad = (degrees) => (degrees * Math.PI) / 180
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2
  const km = 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h)) * ROAD_FACTOR
  return Math.round(km * 10) / 10
}

export const destinationOf = ({ address = '', area = '' } = {}) => {
  if (!address) return area
  if (!area || address.includes(area)) return address
  return `${address}, ${area}`
}

/** Directions to the customer or shop: live point first, else pin, else written address. */
export const mapsUrl = (place = {}, live = null) => {
  const point = toCoord(live) ?? toCoord(place.location) ?? toCoord(place)
  const destination = point ? `${point.lat},${point.lng}` : destinationOf(place)
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`
}

const BEFORE_COLLECTION = new Set(['offered', 'accepted', 'heading_to_pickup', 'arrived_at_pickup'])

/** Builds map markers and route polylines for a pickup or delivery job. */
export function buildOrderMapData(job, { customerLive = null, driverPosition = null } = {}) {
  const isPickup = job?.type === 'pickup'
  const custPoint = toCoord(customerLive) ?? toCoord(job?.customer?.location)
  const shopPoint = toCoord(job?.shop)
  const driverPoint = toCoord(driverPosition)

  const custAddress = destinationOf(job?.customer)
  const markers = [
    custPoint && {
      id: customerLive ? 'customer-live' : 'customer-pin',
      position: custPoint,
      kind: 'customer',
      label: 'C',
      title: `${job.customer?.name || 'Customer'}${custAddress ? ` · ${custAddress}` : ''}`,
    },
    shopPoint && {
      id: 'shop-pin',
      position: shopPoint,
      kind: 'shop',
      label: 'S',
      title: `${job.shop?.name || 'Shop'}${job.shop?.address ? ` · ${job.shop.address}` : ''}`,
    },
    driverPoint && {
      id: 'driver-live',
      position: driverPoint,
      kind: 'driver',
      label: 'You',
      title: 'Your current location',
    },
  ].filter(Boolean)

  const routes = []
  if (custPoint && shopPoint) {
    routes.push({
      id: 'order-leg',
      points: isPickup ? [custPoint, shopPoint] : [shopPoint, custPoint],
      color: '#0a55f0',
      weight: 4,
      dashed: true,
    })
  }

  const headingToShop = isPickup
    ? !BEFORE_COLLECTION.has(job?.trip?.status ?? 'accepted')
    : BEFORE_COLLECTION.has(job?.trip?.status ?? 'accepted')
  const activeStop = headingToShop ? (shopPoint ?? custPoint) : (custPoint ?? shopPoint)
  if (driverPoint && activeStop) {
    routes.push({
      id: 'driver-approach',
      points: [driverPoint, activeStop],
      color: '#1750d6',
      weight: 3,
      opacity: 0.72,
    })
  }

  return { custPoint, shopPoint, driverPoint, markers, routes }
}

function outcome(job) {
  if (job.status === 'missed') return job.missedReason
  if (job.type === 'pickup') return plural(job.pieces, 'piece')

  const { method, cashStatus, collected } = job.payment
  if (method !== 'cod') return method === 'wallet' ? 'Paid by wallet' : 'Paid online'
  if (cashStatus === 'not_paid') return 'COD not paid'
  return `COD ${formatRupees(collected)}${cashStatus === 'partial' ? ' (partial)' : ''}`
}

/** Second line of a history row, e.g. "Today, 9:40 AM · COD ₹420". */
export function historyDetail(job, today) {
  const day = dayKey(job.closedAt)
  const when = day === today ? `Today, ${clockTime(job.closedAt)}` : shortDate(day)
  return `${when} · ${outcome(job)}`
}

export const jobTitle = (job) =>
  `${job.type === 'pickup' ? 'Pickup' : 'Delivery'} #${job.orderId}`

/** "RK" for "Ravi Kumar" */
export const initials = (name) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase()
