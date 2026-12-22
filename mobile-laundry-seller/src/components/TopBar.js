import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, heroGradient, layout, shadows } from '../theme';

/** `.ls-topbar`: the blue bar fixed at the top, under the status bar. */
export function TopBar({ children }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.bar}>
      <LinearGradient
        colors={heroGradient.colors}
        locations={heroGradient.locations}
        start={heroGradient.start}
        end={heroGradient.end}
        style={StyleSheet.absoluteFill}
      />
      <View style={[styles.inner, { paddingTop: 16 + insets.top }]}>{children}</View>
    </View>
  );
}

/** `.ls-topbar__name`: the shop name and its line underneath. */
export function TopBarName({ title, subtitle }) {
  return (
    <View style={styles.name}>
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <Text style={styles.subtitle} numberOfLines={1}>
        {subtitle}
      </Text>
    </View>
  );
}

/** `.ls-topbar__action`: a round translucent icon button. */
export function TopBarAction({ icon: Icon, onPress, accessibilityLabel, children, size = 18 }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
    >
      <Icon size={size} color={colors.white} strokeWidth={2} />
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { zIndex: 10, boxShadow: `${shadows.md}, inset 0px -1px 0px rgba(255, 255, 255, 0.08)`, overflow: 'hidden' },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    maxWidth: layout.maxWidth,
    alignSelf: 'center',
    padding: 16,
  },
  name: { flex: 1, minWidth: 0 },
  title: { color: colors.white, fontSize: 18, lineHeight: 22.5, fontWeight: '800', letterSpacing: -0.36 },
  subtitle: { color: colors.white, opacity: 0.8, fontSize: 12, lineHeight: 18 },
  action: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  actionPressed: { backgroundColor: 'rgba(255, 255, 255, 0.24)' },
});
