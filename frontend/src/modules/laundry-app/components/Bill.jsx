import { formatRupees } from '../utils/utils.js'

const round = (value) => Math.round(value * 100) / 100

/** The bill of a quote or an order: items, eligible amount, offer, fees, GST, wallet split and final payable. */
export default function Bill({ items = [], bill }) {
  const gst = bill.gst ?? { enabled: false }
  const cgst = round((gst.serviceCgst ?? 0) + (gst.feeCgst ?? 0))
  const sgst = round((gst.serviceSgst ?? 0) + (gst.feeSgst ?? 0))
  const signed = (amount) => `${amount < 0 ? '− ' : ''}${formatRupees(amount)}`
  const freeDelivery = bill.freeDeliveryAbove > 0 && bill.subtotal >= bill.freeDeliveryAbove
  const hasDiscount = (bill.discount ?? 0) > 0
  const showEligible = hasDiscount && bill.eligibleAmount > 0
  const walletDeduction = bill.walletDeduction ?? 0
  const finalPayable = bill.finalPayable ?? Math.max(0, bill.total - walletDeduction)

  // [label, shown value, style]
  const rows = [
    ['Original service amount', formatRupees(bill.subtotal), 'bill__subtotal'],
    showEligible && ['Eligible service amount', formatRupees(bill.eligibleAmount), 'bill__muted'],
    hasDiscount && [
      `Offer ${bill.offerCode || bill.offerName || ''}${bill.autoApplied ? ' (Auto)' : ''}`,
      signed(-bill.discount),
      'bill__offer',
    ],
    hasDiscount && [
      'Discounted service amount',
      formatRupees(bill.discountedServiceAmount ?? bill.subtotal - bill.discount),
      'bill__muted',
    ],
    bill.platformFee > 0 && ['Platform fee', formatRupees(bill.platformFee), 'bill__muted'],
    bill.pickupFee > 0 && ['Pickup charges', formatRupees(bill.pickupFee), 'bill__muted'],
    bill.deliveryFee > 0 && ['Delivery charges', formatRupees(bill.deliveryFee), 'bill__muted'],
    freeDelivery && bill.deliveryFee === 0 && ['Delivery charges', 'Free', 'bill__offer'],
    gst.enabled && ['CGST', formatRupees(cgst), 'bill__muted'],
    gst.enabled && ['SGST', formatRupees(sgst), 'bill__muted'],
    !gst.enabled && bill.tax > 0 && ['Applicable taxes', formatRupees(bill.tax), 'bill__muted'],
    bill.roundOff !== 0 && ['Round off', signed(bill.roundOff), 'bill__muted'],
    [walletDeduction > 0 ? 'Bill total' : 'Final payable amount', formatRupees(bill.total), 'bill__total'],
    walletDeduction > 0 && ['Wallet deduction', signed(-walletDeduction), 'bill__offer'],
    walletDeduction > 0 && ['Final payable amount', formatRupees(finalPayable), 'bill__total'],
  ].filter(Boolean)

  return (
    <dl className="card bill">
      {items.map((item) => (
        <div key={item.id || item.name}>
          <dt>
            {item.name} × {item.qty}
            {hasDiscount && item.isOfferEligible && <span className="bill__eligible-pill">Eligible</span>}
          </dt>
          <dd>{formatRupees(item.amount)}</dd>
        </div>
      ))}
      {rows.map(([label, value, style]) => (
        <div key={label} className={style}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
