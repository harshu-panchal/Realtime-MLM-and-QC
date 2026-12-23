import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { formatRupees } from '../utils/utils';

/** The fee's own line items (same rules as the web's PayBreakdown.jsx). */
function feeRows(pay, feeLabel) {
  const tiered = pay.baseFee > 0 || pay.perKmAfter > 0;
  if (!tiered) {
    const label = pay.perKm > 0 ? `${feeLabel} (${pay.distanceKm} km × ${formatRupees(pay.perKm)})` : feeLabel;
    return [[label, pay.gross]];
  }
  const extraKm = pay.distanceKm != null ? Math.max(0, pay.distanceKm - pay.includedKm) : null;
  const extraAmount = Math.max((pay.gross ?? 0) - (pay.baseFee ?? 0), 0);
  const rows = [[`${feeLabel} — base fee`, pay.baseFee]];
  if (pay.perKmAfter > 0 || extraAmount > 0) {
    rows.push([
      extraKm != null
        ? `${pay.includedKm} km included, ${extraKm} extra km × ${formatRupees(pay.perKmAfter)}`
        : `Extra km × ${formatRupees(pay.perKmAfter)}`,
      extraAmount,
    ]);
  }
  return rows;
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
  ].filter(Boolean);

  return (
    <View>
      {rows.map(([label, amount]) => (
        <View key={label} style={styles.row}>
          <Text style={styles.label}>{label}</Text>
          <Text style={styles.amount}>{formatRupees(amount)}</Text>
        </View>
      ))}
      <View style={[styles.row, styles.total]}>
        <Text style={[styles.totalText, styles.totalLabel]}>{totalLabel}</Text>
        <Text style={styles.totalText}>{formatRupees(total ?? pay.net)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 14, paddingVertical: 3 },
  label: { flex: 1, color: colors.subtle, fontSize: 13, fontWeight: '500' },
  amount: { color: colors.ink, fontSize: 13, fontWeight: '500', fontVariant: ['tabular-nums'] },
  total: { marginTop: 6, paddingTop: 9, borderTopWidth: 1, borderTopColor: colors.border },
  totalText: { color: colors.ink, fontSize: 15.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  totalLabel: { flex: 1 },
});
