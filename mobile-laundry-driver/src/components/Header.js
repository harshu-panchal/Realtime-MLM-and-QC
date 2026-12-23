import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from '../router';
import { colors } from '../theme';
import Icon from './Icon';

/** The web's components/Header.jsx: a back button and the title, used by the detail screens. */
export default function Header({ title, subtitle, fallback = '/jobs' }) {
  const { back } = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.header, { paddingTop: 18 + insets.top }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={() => back(fallback)}
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}
      >
        <Icon name="back" size={22} strokeWidth={2.4} color={colors.ink} />
      </Pressable>
      <View style={styles.text}>
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 14,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardBorder,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill,
  },
  pressed: { transform: [{ scale: 0.97 }] },
  text: { flex: 1, minWidth: 0 },
  title: { fontSize: 18.5, fontWeight: '700', lineHeight: 24, color: colors.ink },
  subtitle: { color: colors.subtle, fontSize: 12, fontWeight: '500' },
});
