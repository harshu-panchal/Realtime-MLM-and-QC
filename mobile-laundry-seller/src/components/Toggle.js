import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { colors, radius } from '../theme';

const EASE = Easing.bezier(0.34, 1.25, 0.5, 1);

/** The knob of `.ls-switch` (and `.ls-switch--light` in the top bar), sliding 0.2 s. */
export function SwitchTrack({ on, light }) {
  const [x] = useState(() => new Animated.Value(on ? 1 : 0));
  useEffect(() => {
    Animated.timing(x, { toValue: on ? 1 : 0, duration: 200, easing: EASE, useNativeDriver: true }).start();
  }, [on, x]);
  const travel = light ? 16 : 22;
  return (
    <View style={[light ? styles.lightTrack : styles.track, on && styles.on]}>
      <Animated.View
        style={[
          light ? styles.lightKnob : styles.knob,
          { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, travel] }) }] },
        ]}
      />
    </View>
  );
}

/** `.ls-switch` as its own button (role switch). */
export function Toggle({ value, onChange, disabled, accessibilityLabel }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: Boolean(value), disabled: Boolean(disabled) }}
      disabled={disabled}
      hitSlop={6}
      onPress={() => onChange(!value)}
      style={disabled && styles.disabled}
    >
      <SwitchTrack on={value} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { width: 50, height: 28, borderRadius: radius.pill, backgroundColor: colors.switchOff, flexShrink: 0 },
  knob: {
    position: 'absolute',
    top: 3,
    left: 3,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.white,
    boxShadow: '0px 1px 4px rgba(0, 0, 0, 0.20)',
  },
  lightTrack: { width: 36, height: 20, borderRadius: radius.pill, backgroundColor: 'rgba(255, 255, 255, 0.28)' },
  lightKnob: {
    position: 'absolute',
    top: 2,
    left: 2,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.white,
    boxShadow: '0px 1px 4px rgba(0, 0, 0, 0.20)',
  },
  on: { backgroundColor: colors.green },
  disabled: { opacity: 0.45 },
});
