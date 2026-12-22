import { StyleSheet, View } from 'react-native';
import { colors, radius, shadows } from '../theme';

/** `.ls-card` (as a section: a column with 12 px between children). `tone`: new | scheduled. */
export function Card({ children, style, tone, plain }) {
  return (
    <View
      style={[
        styles.card,
        !plain && styles.column,
        tone === 'new' && styles.newCard,
        tone === 'scheduled' && styles.scheduledCard,
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** `.ls-line`: a row with its ends pushed apart. */
export function Line({ children, style, divided, top }) {
  return <View style={[styles.line, top && styles.top, divided && styles.divided, style]}>{children}</View>;
}

/** `.ls-row`: equal columns with 10 px between. */
export function Row({ children, style }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export const cardStyles = StyleSheet.create({
  rowItem: { flex: 1, minWidth: 0 },
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    padding: 16,
    boxShadow: shadows.sm,
  },
  column: { flexDirection: 'column', gap: 12 },
  newCard: { borderColor: 'rgba(10, 85, 240, 0.26)', boxShadow: shadows.newCard },
  scheduledCard: { borderColor: 'rgba(124, 92, 255, 0.22)', backgroundColor: '#fbfaff', boxShadow: shadows.scheduledCard },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  top: { alignItems: 'flex-start' },
  divided: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12 },
  row: { flexDirection: 'row', gap: 10 },
});
