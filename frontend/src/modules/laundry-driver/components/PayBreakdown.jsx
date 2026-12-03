import { formatRupees } from '../utils/utils.js'

/** How a trip fee, or a week of them, becomes what the driver receives. */
export default function PayBreakdown({ pay, feeLabel = 'Trip fee', totalLabel = 'You receive', total }) {
  // A single trip paid by distance shows how its fee was reached.
  const label =
    pay.perKm > 0 ? `${feeLabel} (${pay.distanceKm} km × ${formatRupees(pay.perKm)})` : feeLabel

  const rows = [
    [label, pay.gross],
    pay.commission > 0 && [
      pay.commissionRate ? `Platform commission (${pay.commissionRate}%)` : 'Platform commission',
      -pay.commission,
    ],
    pay.commissionGst > 0 && [
      pay.commissionGstRate ? `GST on commission (${pay.commissionGstRate}%)` : 'GST on commission',
      -pay.commissionGst,
    ],
    pay.incentives > 0 && ['Incentives', pay.incentives],
  ].filter(Boolean)

  return (
    <dl className="pay">
      {rows.map(([label, amount]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{formatRupees(amount)}</dd>
        </div>
      ))}
      <div className="pay__total">
        <dt>{totalLabel}</dt>
        <dd>{formatRupees(total ?? pay.net)}</dd>
      </div>
    </dl>
  )
}
