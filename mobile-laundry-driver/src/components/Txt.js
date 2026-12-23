import { StyleSheet, Text } from 'react-native';
import { colors } from '../theme';

/** Text with the driver app's defaults: ink colour, 16 px system font (`.driver-app`). */
export function Txt({ style, ...props }) {
  return <Text {...props} style={[styles.base, style]} />;
}

/** A heading (h1/h2/h3): bold, announced as a header. */
export function H({ style, ...props }) {
  return <Text accessibilityRole="header" {...props} style={[styles.base, styles.bold, style]} />;
}

const styles = StyleSheet.create({
  base: { color: colors.ink, fontSize: 16 },
  bold: { fontWeight: '700' },
});
