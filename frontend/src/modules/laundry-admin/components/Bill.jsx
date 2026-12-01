import { formatRupees } from '../utils/utils.js'

/** The lines of an order's bill, from item total to the amount charged. */
export default function Bill({ bill }) {
  const gst = bill.gst ?? { enabled: false }
  const cgst = (gst.serviceCgst ?? 0) + (gst.feeCgst ?? 0)
  const sgst = (gst.serviceSgst ?? 0) + (gst.feeSgst ?? 0)
  const hasServiceSplit = bill.discount > 0 && bill.eligibleAmount > 0 && bill.eligibleAmount !== bill.subtotal

  const rows = [
    ['Original service amount', bill.subtotal],
    hasServiceSplit && ['Eligible service amount', bill.eligibleAmount],
    bill.discount > 0 && [`Offer ${bill.offerCode || bill.offerName || ''}`, -bill.discount],
    bill.discount > 0 && ['Discounted service amount', bill.discountedServiceAmount ?? bill.subtotal - bill.discount],
    bill.platformFee > 0 && ['Platform fee', bill.platformFee],
    bill.pickupFee > 0 && ['Pickup charges', bill.pickupFee],
    bill.deliveryFee > 0 && ['Delivery fee', bill.deliveryFee],
    gst.enabled && ['CGST', cgst],
    gst.enabled && ['SGST', sgst],
    !gst.enabled && bill.tax > 0 && ['Tax', bill.tax],
    bill.roundOff !== 0 && ['Round off', bill.roundOff],
  ].filter(Boolean)

  return (
    <dl className="bill">
      {rows.map(([label, amount]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{formatRupees(Math.round(amount * 100) / 100)}</dd>
        </div>
      ))}
      <div className="bill__total">
        <dt>Total</dt>
        <dd>{formatRupees(bill.total)}</dd>
      </div>
      {bill.walletDeduction > 0 && (
        <>
          <div>
            <dt>Wallet deduction</dt>
            <dd>{formatRupees(-bill.walletDeduction)}</dd>
          </div>
          <div className="bill__total">
            <dt>Final payable</dt>
            <dd>{formatRupees(bill.finalPayable ?? Math.max(0, bill.total - bill.walletDeduction))}</dd>
          </div>
        </>
      )}
    </dl>
  )
}
