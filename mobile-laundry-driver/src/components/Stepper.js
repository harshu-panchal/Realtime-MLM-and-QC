import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

/** The web's components/Stepper.jsx: label, then − value +. `hideLabel` = the add-ons sheet look. */
export default function Stepper({ label, value, min, max, onChange, hideLabel = false, framed = false }) {
  return (
    <View style={styles.stepper} accessibilityRole="adjustable" accessibilityLabel={label}>
      {hideLabel ? null : <Text style={styles.label}>{label}</Text>}
      <View style={[styles.control, framed && styles.framed]}>
        <StepButton text="−" label={`Decrease ${label}`} disabled={value <= min} onPress={() => onChange(value - 1)} />
        <View style={styles.output}>
          <Bump key={value} value={value} />
        </View>
        <StepButton text="+" label={`Increase ${label}`} disabled={value >= max} onPress={() => onChange(value + 1)} />
      </View>
    </View>
  );
}

function StepButton({ text, label, disabled, onPress }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && !disabled && styles.pressed]}
    >
      <Text style={[styles.buttonText, disabled && styles.buttonDisabled]}>{text}</Text>
    </Pressable>
  );
}

/** A new key replays the bump each time the number changes. */
function Bump({ value }) {
  const [bump] = useState(() => new Animated.Value(1.5));
  useEffect(() => {
    Animated.timing(bump, { toValue: 1, duration: 240, easing: Easing.bezier(0.22, 1.4, 0.4, 1), useNativeDriver: true }).start();
  }, [bump]);
  return <Animated.Text style={[styles.value, { transform: [{ scale: bump }] }]}>{value}</Animated.Text>;
}

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  label: { flexShrink: 1, fontSize: 13.5, fontWeight: '600', color: colors.ink },
  control: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 128,
    height: 44,
    backgroundColor: colors.white,
    borderRadius: 16,
  },
  framed: { backgroundColor: colors.fill, borderWidth: 1, borderColor: colors.border },
  button: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'center' },
  pressed: { transform: [{ scale: 0.97 }] },
  buttonText: { fontSize: 21, fontWeight: '600', color: colors.ink },
  buttonDisabled: { color: colors.disabledText },
  output: { minWidth: 34, alignItems: 'center' },
  value: { fontSize: 15, fontWeight: '700', color: colors.ink },
});
