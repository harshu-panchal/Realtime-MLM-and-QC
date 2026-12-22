import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, layout, radius, shadows } from '../theme';

const INSET = 26;
const SLIDE = { duration: 420, easing: Easing.bezier(0.34, 1.25, 0.5, 1), useNativeDriver: true };

/**
 * `.ls-nav`: the customer app's tab bar. A notch and a circle slide to the open tab, and its
 * icon rises into the circle. `tabs` is [[id, label, Icon]]; `counts` puts a red count on a tab.
 */
export function BottomNav({ tabs, active, onChange, counts = {} }) {
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, tabs.findIndex(([id]) => id === active));
  const [position] = useState(() => new Animated.Value(index));

  useEffect(() => {
    Animated.timing(position, { toValue: index, ...SLIDE }).start();
  }, [index, position]);

  const tabWidth = width > 0 ? (width - 2 * INSET) / tabs.length : 0;

  return (
    <View style={[styles.nav, { paddingBottom: 12 + insets.bottom }]} pointerEvents="box-none">
      <View
        style={styles.bar}
        accessibilityRole="tablist"
        accessibilityLabel="Sections"
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {tabWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.cursor,
              {
                width: tabWidth,
                transform: [
                  { translateX: position.interpolate({ inputRange: [0, 1], outputRange: [0, tabWidth] }) },
                ],
              },
            ]}
          >
            <Svg width={78} height={28} viewBox="0 0 78 28" style={[styles.notch, { left: tabWidth / 2 - 39 }]}>
              <Path d="M0 0H78V.5C70 .5 65.5 4 64 9.5C61 20 51.5 27.5 39 27.5S17 20 14 9.5C12.5 4 8 .5 0 .5Z" fill={colors.white} />
              <Path
                d="M0 .5C8 .5 12.5 4 14 9.5C17 20 26.5 27.5 39 27.5S61 20 64 9.5C65.5 4 70 .5 78 .5"
                fill="none"
                stroke={colors.line}
              />
            </Svg>
            <View style={[styles.bubble, { left: tabWidth / 2 - 21 }]} />
          </Animated.View>
        )}
        {tabs.map(([id, label, Icon], i) => {
          const on = id === active;
          const rise = position.interpolate({
            inputRange: [i - 1, i, i + 1],
            outputRange: [0, -23, 0],
            extrapolate: 'clamp',
          });
          const count = counts[id] ?? 0;
          return (
            <Pressable
              key={id}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={count > 0 ? `${label}, ${count} new` : label}
              onPress={() => onChange(id)}
              style={styles.tab}
            >
              <Animated.View style={[styles.icon, { transform: [{ translateY: rise }] }]}>
                <Icon
                  size={24}
                  strokeWidth={1.8}
                  color={on ? colors.blue : colors.mutedSoft}
                  fill={on ? colors.blueSoftStrong : 'transparent'}
                />
              </Animated.View>
              <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1}>
                {label}
              </Text>
              {count > 0 && tabWidth > 0 ? (
                <View style={[styles.count, { right: tabWidth / 2 - 22 }]}>
                  <Text style={styles.countText}>{count}</Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  nav: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  bar: {
    width: '100%',
    maxWidth: layout.maxWidth - 20,
    flexDirection: 'row',
    height: 62,
    paddingHorizontal: INSET,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.nav,
    boxShadow: shadows.lg,
  },
  cursor: { position: 'absolute', top: 0, left: INSET, height: 0 },
  notch: { position: 'absolute', top: -1 },
  bubble: {
    position: 'absolute',
    top: -21,
    width: 42,
    height: 42,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 21,
    boxShadow: shadows.brand,
  },
  tab: { flex: 1, minWidth: 0, alignItems: 'center', gap: 5, paddingTop: 11, borderRadius: 14 },
  icon: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.mutedSoft, fontSize: 11, lineHeight: 14, fontWeight: '500' },
  labelOn: { color: colors.ink, fontWeight: '700' },
  count: {
    position: 'absolute',
    top: 6,
    zIndex: 1,
    minWidth: 18,
    paddingHorizontal: 5,
    borderRadius: 99,
    backgroundColor: colors.badgeRed,
    boxShadow: '0px 0px 0px 2px #ffffff',
  },
  countText: { color: colors.white, fontSize: 11, lineHeight: 18, fontWeight: '700', textAlign: 'center' },
});
