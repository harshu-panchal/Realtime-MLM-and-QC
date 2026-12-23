import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useZoneRequests } from '../context/requests';
import { useRouter } from '../router';
import { colors } from '../theme';
import Icon from './Icon';

const TABS = [
  { label: 'Jobs', icon: 'truck', path: '/jobs' },
  { label: 'Requests', icon: 'bell', path: '/requests' },
  { label: 'History', icon: 'receipt', path: '/history' },
  { label: 'Profile', icon: 'user', path: '/profile' },
];

// The profile screen has its own back button and save bar, so no tabs there.
export const TAB_PATHS = ['/jobs', '/requests', '/history'];

// Keeps the notch of the first and last tab clear of the rounded corners.
const INSET = 26;
// cubic-bezier(0.34, 1.25, 0.5, 1) over 420 ms: a slide with a little overshoot.
const SLIDE = { duration: 420, easing: Easing.bezier(0.34, 1.25, 0.5, 1), useNativeDriver: true };

/**
 * The web's TabBar: a white bar; the selected tab's icon lifts into a circle that sits in
 * a notch, and both slide along when the tab changes. Requests shows a red count.
 */
export default function TabBar() {
  const { pathname, navigate } = useRouter();
  const { requests, invitations } = useZoneRequests() ?? { requests: [], invitations: [] };
  const insets = useSafeAreaInsets();
  const active = TABS.findIndex((tab) => tab.path === pathname);
  const requestBadge = requests.length + invitations.length;
  const [width, setWidth] = useState(0);
  const tabWidth = width ? (width - 2 * INSET) / TABS.length : 0;
  const [cursor] = useState(() => new Animated.Value(Math.max(active, 0)));
  const [placed, setPlaced] = useState(false);

  useEffect(() => {
    if (active < 0) return;
    Animated.timing(cursor, { toValue: active, ...SLIDE }).start();
  }, [active, cursor]);

  return (
    <View style={[styles.tabbar, { paddingBottom: 12 + insets.bottom }]}>
      <View
        style={styles.bar}
        onLayout={(e) => {
          setWidth(e.nativeEvent.layout.width);
          setPlaced(true);
        }}
      >
        {placed && active >= 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.cursor,
              { width: tabWidth, transform: [{ translateX: Animated.multiply(cursor, tabWidth) }] },
            ]}
          >
            <Svg width={78} height={28} viewBox="0 0 78 28" style={[styles.notch, { left: tabWidth / 2 - 39 }]}>
              <Path d="M0 0H78V.5C70 .5 65.5 4 64 9.5C61 20 51.5 27.5 39 27.5S17 20 14 9.5C12.5 4 8 .5 0 .5Z" fill={colors.white} />
              <Path
                d="M0 .5C8 .5 12.5 4 14 9.5C17 20 26.5 27.5 39 27.5S61 20 64 9.5C65.5 4 70 .5 78 .5"
                fill="none"
                stroke={colors.border}
              />
            </Svg>
            <View style={[styles.bubble, { left: tabWidth / 2 - 21 }]} />
          </Animated.View>
        ) : null}

        {TABS.map((tab, index) => (
          <TabLink
            key={tab.path}
            tab={tab}
            current={index === active}
            badge={tab.path === '/requests' ? requestBadge : 0}
            onPress={() => navigate(tab.path, { transition: tab.path === '/profile' ? 'forward' : 'fade' })}
          />
        ))}
      </View>
    </View>
  );
}

function TabLink({ tab, current, badge, onPress }) {
  const [lift] = useState(() => new Animated.Value(current ? 1 : 0));

  useEffect(() => {
    Animated.timing(lift, { toValue: current ? 1 : 0, ...SLIDE }).start();
  }, [current, lift]);

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={tab.label}
      accessibilityState={{ selected: current }}
      onPress={onPress}
      style={styles.tab}
    >
      <Animated.View
        style={[styles.icon, { transform: [{ translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -23] }) }] }]}
      >
        <Icon
          name={tab.icon}
          size={24}
          strokeWidth={1.8}
          color={current ? colors.blue : colors.subtle}
          fill={current ? '#c9dbff' : 'transparent'}
        />
      </Animated.View>
      <Text style={[styles.label, current && styles.labelCurrent]} numberOfLines={1}>
        {tab.label}
      </Text>
      {badge > 0 ? (
        <View style={styles.count} accessibilityLabel={`${badge} pending requests`}>
          <Text style={styles.countText}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tabbar: { paddingHorizontal: 10, backgroundColor: colors.white },
  bar: {
    flexDirection: 'row',
    height: 62,
    paddingHorizontal: INSET,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    boxShadow: '0 6px 18px rgba(16, 16, 18, 0.10)',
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
    borderColor: colors.cardBorder,
    borderRadius: 21,
    boxShadow: '0 4px 14px rgba(10, 85, 240, 0.18)',
  },
  tab: { flex: 1, minWidth: 0, alignItems: 'center', gap: 5, paddingTop: 11, borderRadius: 14 },
  icon: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.subtle, fontSize: 11, fontWeight: '500', lineHeight: 14 },
  labelCurrent: { color: colors.ink, fontWeight: '700' },
  count: {
    position: 'absolute',
    top: 6,
    left: '50%',
    marginLeft: 4,
    zIndex: 1,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 99,
    backgroundColor: '#e5383b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { color: colors.white, fontSize: 11, fontWeight: '700', lineHeight: 18 },
});
