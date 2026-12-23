import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';

/** `.spinner`: an 18 px ring turning every 0.7 s (white on dark buttons, ink on a disabled large one). */
export function Spinner({ dark = false, label = 'Please wait' }) {
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(turn, { toValue: 1, duration: 700, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [turn]);
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return (
    <Animated.View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={[styles.ring, dark && styles.dark, { transform: [{ rotate }] }]}
    />
  );
}

const styles = StyleSheet.create({
  ring: {
    width: 18,
    height: 18,
    borderWidth: 2.5,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    borderTopColor: '#ffffff',
    borderRadius: 9,
  },
  dark: { borderColor: 'rgba(16, 16, 18, 0.18)', borderTopColor: '#101012' },
});
