import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { blueGradient, colors, inkGradient, radius, shadows } from '../theme';
import Icon from './Icon';

const TEXT = {
  primary: colors.white,
  ink: colors.white,
  blue: colors.white,
  soft: colors.blue,
  outline: colors.ink,
};

/**
 * `.button` with `--primary` / `--ink` (dark gradient), `--blue`, `--soft`, `--outline`,
 * `--small` and `--large`. `children` may be text or elements; `icon` is an Icon name.
 * A large button gives a small bounce when it turns enabled, as on the web.
 */
export function Button({
  variant = 'primary',
  large = false,
  small = false,
  icon,
  iconSize = 18,
  children,
  onPress,
  disabled = false,
  style,
  textStyle,
  accessibilityLabel,
  color: colorOverride,
}) {
  const greyed = large && disabled;
  const gradient = greyed ? null : variant === 'blue' ? blueGradient : variant === 'primary' || variant === 'ink' ? inkGradient : null;
  const color = greyed ? colors.subtle : (colorOverride ?? TEXT[variant]);
  const [bounce] = useState(() => new Animated.Value(1));
  const wasDisabled = useRef(disabled);

  useEffect(() => {
    if (large && wasDisabled.current && !disabled) {
      Animated.sequence([
        Animated.timing(bounce, { toValue: 1.03, duration: 210, useNativeDriver: true }),
        Animated.spring(bounce, { toValue: 1, useNativeDriver: true }),
      ]).start();
    }
    wasDisabled.current = disabled;
  }, [disabled, large, bounce]);

  const content =
    typeof children === 'string' || typeof children === 'number' || Array.isArray(children) ? (
      <Text style={[styles.text, small && styles.smallText, large && styles.largeText, { color }, textStyle]}>
        {children}
      </Text>
    ) : (
      children
    );

  // Placement (flex, margins, width) belongs to the outer view; the look to the button.
  const { outer, inner } = splitStyle(style);

  return (
    <Animated.View style={[large && styles.largeWrap, outer, { transform: [{ scale: bounce }] }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled: Boolean(disabled) }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.base,
          small && styles.small,
          large && styles.large,
          variant === 'soft' && styles.soft,
          variant === 'outline' && styles.outline,
          variant === 'blue' && !greyed && styles.blueShadow,
          greyed && styles.greyed,
          disabled && !greyed && styles.disabled,
          pressed && !disabled && styles.pressed,
          inner,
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
        <View style={styles.row}>
          {icon ? <Icon name={icon} size={iconSize} color={color} /> : null}
          {content}
        </View>
      </Pressable>
    </Animated.View>
  );
}

const OUTER_KEYS = new Set([
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'alignSelf',
  'width',
  'minWidth',
  'maxWidth',
  'margin',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'marginHorizontal',
  'marginVertical',
]);

function splitStyle(style) {
  const flat = StyleSheet.flatten(style) ?? {};
  const outer = {};
  const inner = {};
  Object.entries(flat).forEach(([key, value]) => {
    (OUTER_KEYS.has(key) ? outer : inner)[key] = value;
  });
  return { outer, inner };
}

/** `.text-button`: blue, bold, no background. */
export function TextButton({ children, onPress, disabled, style, textStyle, accessibilityLabel }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      style={({ pressed }) => [pressed && !disabled && styles.pressed, disabled && styles.disabled, style]}
    >
      <Text style={[styles.textButton, textStyle]}>{children}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 46,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: radius.base,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  gradient: { borderRadius: radius.base },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  text: { fontSize: 13.5, fontWeight: '600', textAlign: 'center' },
  small: { minHeight: 34, paddingHorizontal: 12 },
  smallText: { fontSize: 12 },
  largeWrap: { alignSelf: 'stretch' },
  large: { minHeight: 55 },
  largeText: { fontSize: 15 },
  soft: { backgroundColor: colors.blueSoft },
  outline: { backgroundColor: colors.white, borderColor: colors.border },
  blueShadow: { boxShadow: shadows.blueButton, overflow: 'visible' },
  greyed: { backgroundColor: colors.fillStrong },
  disabled: { opacity: 0.55 },
  pressed: { transform: [{ scale: 0.97 }] },
  textButton: { color: colors.blue, fontSize: 13, fontWeight: '700' },
});
