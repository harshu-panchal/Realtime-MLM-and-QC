import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { colors } from '../theme';

/** `.ls-spinner`: a 30 px ring turning every 0.8 s. */
export function Spinner({ style, label = 'Loading' }) {
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(turn, { toValue: 1, duration: 800, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [turn]);
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return (
    <Animated.View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={[styles.ring, { transform: [{ rotate }] }, style]}
    />
  );
}

const styles = StyleSheet.create({
  ring: {
    alignSelf: 'center',
    width: 30,
    height: 30,
    borderWidth: 3,
    borderColor: colors.blueSoft,
    borderTopColor: colors.blue,
    borderRadius: 15,
  },
});
