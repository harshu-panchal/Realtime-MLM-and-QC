// Fixed labels. Prices, slots and orders come from the backend.

export const CATEGORIES = [
  { id: 'wash-iron', label: 'Wash & iron', note: 'Priced per piece' },
  { id: 'by-weight', label: 'By weight', note: 'Priced per kilogram' },
  { id: 'dry-clean', label: 'Dry clean', note: 'Priced per piece' },
  { id: 'packages', label: 'Packages', note: 'Priced per package' },
  { id: 'ironing', label: 'Ironing', note: 'Priced per piece' },
  { id: 'premium', label: 'Premium', note: 'Priced per piece' },
]

export const STAGES = [
  'Booking confirmed',
  'Pickup assigned',
  'Picked up',
  'Processing / washing',
  'Ready for delivery',
  'Out for delivery',
  'Delivered',
]

export const PAYMENT_METHODS = {
  cod: { label: 'Cash on delivery', short: 'Cash on delivery' },
  wallet: { label: 'Main wallet', short: 'Paid by main wallet' },
  rewardWallet: { label: 'Reward wallet', short: 'Paid by reward wallet' },
  // Kept so past orders that were paid online still display correctly.
  online: { label: 'Online', short: 'Paid online' },
}
