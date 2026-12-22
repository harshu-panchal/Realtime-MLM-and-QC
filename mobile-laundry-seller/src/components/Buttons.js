import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, dangerGradient, primaryGradient, radius, shadows } from '../theme';

/**
 * `.ls-primary`, `.ls-soft`, `.ls-ghost` (and `.ls-primary--danger`, `.ls-reject`).
 * `cta` is `.ls-cta`; `inCard` applies the tighter padding the web gives buttons inside cards.
 */
export function Button({
  variant = 'primary',
  label,
  children,
  icon: Icon,
  iconSize = 16,
  iconAfter = false,
  onPress,
  disabled,
  cta,
  inCard,
  reject,
  style,
  textStyle,
  accessibilityLabel,
}) {
  const gradient = variant === 'primary' ? primaryGradient : variant === 'danger' ? dangerGradient : null;
  const textColor =
    variant === 'primary' || variant === 'danger'
      ? colors.white
      : variant === 'soft'
        ? colors.blueDark
        : reject
          ? colors.red
          : colors.ink;
  const content = (
    <>
      {Icon && !iconAfter ? <Icon size={iconSize} color={textColor} strokeWidth={2} /> : null}
      {label != null || typeof children === 'string' ? (
        <Text
          style={[styles.text, cta && styles.ctaText, inCard && styles.inCardText, { color: textColor }, textStyle]}
          numberOfLines={inCard ? 3 : 2}
        >
          {label ?? children}
        </Text>
      ) : (
        children
      )}
      {Icon && iconAfter ? <Icon size={iconSize + 2} color={textColor} strokeWidth={2} /> : null}
    </>
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        cta && styles.cta,
        inCard && styles.inCard,
        variant === 'soft' && styles.soft,
        variant === 'ghost' && styles.ghost,
        variant === 'primary' && styles.primaryShadow,
        pressed && !disabled && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      {gradient ? (
        <LinearGradient
          colors={gradient.colors}
          locations={gradient.locations}
          start={gradient.start}
          end={gradient.end}
          style={[StyleSheet.absoluteFill, styles.gradient]}
        />
      ) : null}
      <View style={styles.row}>{content}</View>
    </Pressable>
  );
}

/** `.ls-link`: a text button in brand blue. */
export function LinkButton({ label, icon: Icon, onPress, disabled, style, textStyle, size = 13 }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      style={({ pressed }) => [styles.link, pressed && { opacity: 0.7 }, disabled && styles.disabled, style]}
    >
      {Icon ? <Icon size={14} color={colors.blue} strokeWidth={2} /> : null}
      <Text style={[styles.linkText, { fontSize: size }, textStyle]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 42,
    borderRadius: radius.pill,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderColor: 'transparent',
    justifyContent: 'center',
    overflow: 'visible',
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  gradient: { borderRadius: radius.pill },
  cta: { minHeight: 50 },
  inCard: { paddingVertical: 8, paddingHorizontal: 16 },
  text: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
  ctaText: { fontSize: 15 },
  inCardText: { lineHeight: 17.5 },
  soft: { backgroundColor: colors.blueSoft },
  ghost: { backgroundColor: colors.white, borderColor: colors.ghostLine },
  primaryShadow: { boxShadow: shadows.brand },
  pressed: { transform: [{ scale: 0.97 }] },
  disabled: { opacity: 0.6 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start' },
  linkText: { color: colors.blue, fontWeight: '700' },
});
