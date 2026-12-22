import { StyleSheet, Text } from 'react-native';
import { colors, type } from '../theme';

/** Text with the web page's defaults: ink colour, 16 px, 1.5 line height. */
export function Txt({ style, ...props }) {
  return <Text {...props} style={[styles.base, style]} />;
}

/** `.ls-muted` */
export function Muted({ style, ...props }) {
  return <Text {...props} style={[styles.base, styles.muted, style]} />;
}

/** `h1` inside the seller app. */
export function H1({ style, ...props }) {
  return <Text accessibilityRole="header" {...props} style={[styles.base, type.h1, style]} />;
}

/** `h2` inside the seller app. */
export function H2({ style, ...props }) {
  return <Text accessibilityRole="header" {...props} style={[styles.base, type.h2, style]} />;
}

/** `<strong>` */
export function B({ style, ...props }) {
  return <Text {...props} style={[styles.bold, style]} />;
}

const styles = StyleSheet.create({
  base: { color: colors.ink, ...type.body },
  muted: { color: colors.muted, ...type.muted },
  bold: { fontWeight: '700' },
});
