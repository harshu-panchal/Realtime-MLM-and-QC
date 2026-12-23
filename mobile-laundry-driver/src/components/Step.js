import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import Icon from './Icon';

/** The web's components/Step.jsx: a numbered step; the number turns into a tick once done. */
export default function Step({ number, done = false, children, style }) {
  return (
    <View style={[styles.step, style]}>
      <View style={[styles.dot, done && styles.dotDone]}>
        {done ? <Tick /> : <Text style={styles.number}>{number}</Text>}
      </View>
      <Text style={styles.label}>{children}</Text>
    </View>
  );
}

/** The tick pops in (`pop` animation). */
function Tick() {
  const [pop] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(pop, { toValue: 1, duration: 360, easing: Easing.bezier(0.22, 1.4, 0.4, 1), useNativeDriver: true }).start();
  }, [pop]);
  return (
    <Animated.View
      style={{
        opacity: pop.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
        transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }],
      }}
    >
      <Icon name="check" size={14} strokeWidth={3.2} color={colors.white} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  dot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blue,
  },
  dotDone: { backgroundColor: colors.green },
  number: { color: colors.white, fontSize: 12, fontWeight: '700' },
  label: { flexShrink: 1, fontSize: 13.5, fontWeight: '700', color: colors.ink },
});
