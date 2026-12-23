import { useEffect, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import Icon from './Icon';

/**
 * The web's `.offer` panel (shared by OfferSheet and ZoneRequestSheet): docked above the
 * tab bar, it slides up; the details scroll, the answer buttons stay put.
 */
export function OfferFrame({ head, aside, body, actions }) {
  const [enter] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: 280, easing: Easing.bezier(0.22, 1, 0.36, 1), useNativeDriver: true }).start();
  }, [enter]);

  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      style={[
        styles.offer,
        { transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [400, 0] }) }] },
      ]}
    >
      <View style={styles.top}>
        <RingingBell />
        <View style={styles.head}>{head}</View>
        {aside}
      </View>
      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} nestedScrollEnabled>
        {body}
      </ScrollView>
      <View style={styles.actions}>{actions}</View>
    </Animated.View>
  );
}

/** The blue bell that rings (rotates ±16°) every 1.8 s. */
function RingingBell() {
  const [ring] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(ring, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [ring]);
  const rotate = ring.interpolate({
    inputRange: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 1],
    outputRange: ['0deg', '16deg', '-16deg', '16deg', '-16deg', '0deg', '0deg'],
  });
  return (
    <View style={styles.icon}>
      {/* Rotates about a point near the top of the bell (transform-origin 50% 12%). */}
      <Animated.View style={{ transform: [{ translateY: -9 }, { rotate }, { translateY: 9 }] }}>
        <Icon name="bell" color={colors.white} />
      </Animated.View>
    </View>
  );
}

/** `<dl class="offer__details">`: label on the left, value on the right. */
export function DetailRows({ rows }) {
  return (
    <View>
      {rows.map(([label, value, key]) => (
        <View key={key ?? label} style={styles.row}>
          <Text style={styles.dt}>{label}</Text>
          <Text style={styles.dd}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

export const offerStyles = StyleSheet.create({
  h2: { fontSize: 15, fontWeight: '700', color: colors.ink },
  p: { color: colors.subtle, fontSize: 12.5, fontWeight: '500' },
  h3: { marginTop: 12, marginBottom: 6, fontSize: 13, fontWeight: '700', color: colors.ink },
});

const styles = StyleSheet.create({
  offer: {
    flexShrink: 0,
    maxHeight: '82%',
    // Room for the tab bar's raised circle.
    paddingTop: 16,
    paddingHorizontal: 16,
    paddingBottom: 28,
    backgroundColor: colors.blueSoft,
    borderTopWidth: 1.5,
    borderTopColor: colors.blue,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    boxShadow: '0 -8px 24px rgba(15, 27, 51, 0.14)',
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  head: { flex: 1, minWidth: 0 },
  body: { flexShrink: 1, marginTop: 12, backgroundColor: colors.white, borderRadius: 16 },
  bodyContent: { paddingVertical: 12, paddingHorizontal: 14 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 4 },
  dt: { color: colors.subtle, fontSize: 13 },
  dd: { flexShrink: 1, minWidth: 0, textAlign: 'right', fontSize: 13, fontWeight: '600', color: colors.ink },
});
