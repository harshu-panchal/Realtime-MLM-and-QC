import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors } from '../theme';
import { Button } from './Button';

/** The web's components/LoadState.jsx: shimmering placeholders while loading, or the error with "Try again". */
export default function LoadState({ error, onRetry, inScroll = false }) {
  if (!error) {
    return (
      <View style={[styles.state, inScroll && styles.inScroll]} accessibilityRole="progressbar" accessibilityLabel="Loading">
        <Skeleton height={140} />
        <Skeleton height={88} />
        <Skeleton height={88} />
      </View>
    );
  }

  return (
    <View style={[styles.state, styles.error, inScroll && styles.inScroll]} accessibilityRole="alert">
      <Text style={styles.errorText}>{error.message}</Text>
      <Button variant="soft" onPress={onRetry}>
        Try again
      </Button>
    </View>
  );
}

/** `.skeleton`: a light band sweeping across every 1.4 s. */
function Skeleton({ height }) {
  const [sweep] = useState(() => new Animated.Value(0));
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(sweep, { toValue: 1, duration: 1400, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [sweep]);
  return (
    <View style={[styles.skeleton, { height }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width ? (
        <Animated.View
          style={[
            styles.band,
            { width, transform: [{ translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: [-width, width] }) }] },
          ]}
        >
          <LinearGradient
            colors={[colors.fill, '#fafafb', colors.fill]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  state: { flex: 1, gap: 12, padding: 20 },
  inScroll: { padding: 0 },
  error: { alignItems: 'center', justifyContent: 'center', gap: 14 },
  errorText: { color: colors.subtle, fontSize: 14, fontWeight: '500', textAlign: 'center' },
  skeleton: { backgroundColor: colors.fill, borderRadius: 22, overflow: 'hidden' },
  band: { position: 'absolute', top: 0, bottom: 0 },
});
