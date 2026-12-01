import { formatRupees } from '../../utils/utils.js'

export const OFFER_TYPES = [
  ['percentage', 'Percentage Discount'],
  ['flat', 'Flat Discount'],
  ['service_specific', 'Service-Specific Discount'],
  ['welcome', 'Welcome Offer'],
  ['first_booking', 'First Booking Discount'],
  ['automatic', 'Automatic Discount'],
  ['quantity_based', 'Quantity-Based Discount'],
  ['buy_x_get_y', 'Buy X Get Y'],
  ['package_discount', 'Package Discount'],
  ['seasonal', 'Seasonal Offer'],
]

export const OFFER_TYPE_LABELS = Object.fromEntries(OFFER_TYPES)

export const STATUS_BADGES = {
  active: { label: 'Active', tone: 'green' },
  scheduled: { label: 'Scheduled', tone: 'blue' },
  inactive: { label: 'Paused', tone: 'amber' },
  expired: { label: 'Expired', tone: 'grey' },
  archived: { label: 'Archived', tone: 'red' },
}

export const REDEMPTION_BADGES = {
  reserved: { label: 'Reserved', tone: 'amber' },
  redeemed: { label: 'Redeemed', tone: 'green' },
  released: { label: 'Released', tone: 'grey' },
  expired: { label: 'Expired', tone: 'grey' },
  reversed: { label: 'Reversed', tone: 'red' },
}

export const WEEKDAYS = [
  [1, 'Mon'],
  [2, 'Tue'],
  [3, 'Wed'],
  [4, 'Thu'],
  [5, 'Fri'],
  [6, 'Sat'],
  [0, 'Sun'],
]

export const ELIGIBILITY_OPTIONS = [
  ['all', 'All customers'],
  ['new', 'New customers'],
  ['existing', 'Existing customers'],
  ['selected', 'Selected customers'],
  ['inactive_recent', 'Customers who have not booked recently'],
  ['missing_service', 'Customers who have not booked a particular service'],
]

export function formatDiscountSummary(offer) {
  if (offer.discountType === 'buy_x_get_y' || offer.offerType === 'buy_x_get_y') {
    const b = offer.buyXGetY ?? { buyQty: 2, getQty: 1, getDiscountPercent: 100 }
    const reward = b.getDiscountPercent === 100 ? 'Free' : `${b.getDiscountPercent}% off`
    return `Buy ${b.buyQty} Get ${b.getQty} ${reward}`
  }
  const base =
    offer.discountType === 'flat' ? `${formatRupees(offer.value)} off` : `${offer.value}% off`
  const cap = offer.maxDiscount ? ` (up to ${formatRupees(offer.maxDiscount)})` : ''
  return `${base}${cap}`
}
