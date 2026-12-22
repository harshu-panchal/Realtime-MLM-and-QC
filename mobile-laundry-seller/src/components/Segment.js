import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, shadows } from '../theme';

/** `.ls-segment`: pill buttons of equal width; `items` is [[value, label]]. */
export function Segment({ items, value, onChange, accessibilityLabel }) {
  return (
    <View style={styles.segment} accessibilityLabel={accessibilityLabel}>
      {items.map(([key, label]) => {
        const on = key === value;
        return (
          <Pressable
            key={String(key)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(key)}
            style={[styles.item, on && styles.on]}
          >
            <Text style={[styles.text, on && styles.onText]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** `.ls-chips`: wrapping toggle chips. `items` is [[value, label]]; `isOn(value)` marks pressed ones. */
export function Chips({ items, isOn, onPress, accessibilityLabel }) {
  return (
    <View style={styles.chips} accessibilityLabel={accessibilityLabel}>
      {items.map(([key, label]) => {
        const on = isOn(key);
        return (
          <Pressable
            key={String(key)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onPress(key)}
            style={[styles.chip, on && styles.chipOn]}
          >
            <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: radius.pill, backgroundColor: '#e9ecf3' },
  item: { flex: 1, minHeight: 38, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  on: { backgroundColor: colors.white, boxShadow: shadows.xs },
  text: { color: colors.muted, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  onText: { color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 34,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.chipLine,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  chipOn: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.muted },
  chipTextOn: { color: colors.blueDark, fontWeight: '700' },
});
