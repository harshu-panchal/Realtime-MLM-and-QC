import { formatRupees } from '../utils/utils.js'

/** The fee's own line items: a flat per-km trip is one line; a tiered one
 * (base fee + included km + extra per km) is the base, then the extra km
 * charge, so the two match what the admin or seller configured. */
function feeRows(pay, feeLabel) {
  const tiered = pay.baseFee > 0 || pay.perKmAfter > 0
  if (!tiered) {
    const label = pay.perKm > 0 ? `${feeLabel} (${pay.distanceKm} km × ${formatRupees(pay.perKm)})` : feeLabel
    return [[label, pay.gross]]
  }
  const extraKm = pay.distanceKm != null ? Math.max(0, pay.distanceKm - pay.includedKm) : null
  const extraAmount = Math.max((pay.gross ?? 0) - (pay.baseFee ?? 0), 0)
  const rows = [[`${feeLabel} — base fee`, pay.baseFee]]
  if (pay.perKmAfter > 0 || extraAmount > 0) {
    rows.push([
      extraKm != null
        ? `${pay.includedKm} km included, ${extraKm} extra km × ${formatRupees(pay.perKmAfter)}`
        : `Extra km × ${formatRupees(pay.perKmAfter)}`,
      extraAmount,
    ])
  }
  return rows
}

/** How a trip fee, or a week of them, becomes what the driver receives. */
export default function PayBreakdown({ pay, feeLabel = 'Trip fee', totalLabel = 'You receive', total }) {
  const rows = [
    ...feeRows(pay, feeLabel),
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
