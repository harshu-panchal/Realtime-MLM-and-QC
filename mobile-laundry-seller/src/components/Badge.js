import { StyleSheet, Text, View } from 'react-native';
import { colors, radius } from '../theme';

const TONES = {
  green: [colors.greenSoft, colors.greenText],
  grey: [colors.greySoft, colors.grey],
  blue: [colors.blueSoft, colors.blueDark],
  red: [colors.redSoft, colors.red],
  amber: [colors.amberSoft, colors.amber],
  violet: [colors.violetSoft, colors.violetText],
};

/** `.ls-badge--{tone}` */
export function Badge({ tone = 'grey', label, style }) {
  const [bg, fg] = TONES[tone] ?? TONES.grey;
  return (
    <View style={[styles.badge, { backgroundColor: bg }, style]}>
      <Text style={[styles.text, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** `.ls-badges`: badges that wrap and sit at the end of a row (or the start with `start`). */
export function Badges({ children, start, style }) {
  return <View style={[styles.badges, start && styles.start, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  badge: { borderRadius: radius.pill, paddingVertical: 4, paddingHorizontal: 11, flexShrink: 0, alignSelf: 'flex-start' },
  text: { fontSize: 11, lineHeight: 14, fontWeight: '700' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6, flexShrink: 1 },
  start: { justifyContent: 'flex-start', marginTop: 6 },
});
