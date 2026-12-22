import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius } from '../theme';

const TONES = {
  alert: { backgroundColor: colors.redSoft, borderColor: 'rgba(192, 54, 44, 0.14)', color: colors.red },
  info: { backgroundColor: colors.blueSoft, borderColor: 'rgba(10, 85, 240, 0.12)', color: colors.blueDark },
  note: { backgroundColor: colors.amberSoft, borderColor: 'rgba(169, 105, 15, 0.16)', color: colors.amber },
  success: { backgroundColor: colors.greenSoft, borderColor: 'rgba(11, 138, 102, 0.14)', color: colors.greenText },
};

/**
 * `.ls-alert`, `.ls-info`, `.ls-note`, `.ls-success`. With `onPress` it is the web's
 * full-width banner button (`.ls-newbar`). Children may be a string or nodes.
 */
export function Message({ kind = 'info', children, onPress, style, textStyle, bold }) {
  const tone = TONES[kind];
  const body =
    typeof children === 'string' || typeof children === 'number' || Array.isArray(children) ? (
      <Text
        style={[
          styles.text,
          { color: tone.color },
          kind === 'success' && styles.semi,
          (bold || onPress) && styles.bold,
          textStyle,
        ]}
      >
        {children}
      </Text>
    ) : (
      children
    );
  const boxStyle = [styles.box, { backgroundColor: tone.backgroundColor, borderColor: tone.borderColor }, style];
  if (onPress) {
    return (
      <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [boxStyle, pressed && { opacity: 0.85 }]}>
        {body}
      </Pressable>
    );
  }
  return (
    <View accessibilityRole={kind === 'alert' ? 'alert' : undefined} style={boxStyle}>
      {body}
    </View>
  );
}

/** Text coloured for a given message tone, for mixed content inside a Message. */
export function MessageText({ kind = 'info', style, ...props }) {
  return <Text {...props} style={[styles.text, { color: TONES[kind].color }, style]} />;
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.field, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1 },
  text: { fontSize: 13, lineHeight: 19.5, fontWeight: '500' },
  semi: { fontWeight: '600' },
  bold: { fontWeight: '700' },
});
