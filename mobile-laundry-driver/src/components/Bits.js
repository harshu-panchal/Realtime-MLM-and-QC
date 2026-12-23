import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius } from '../theme';

const BADGE = {
  plain: { bg: 'transparent', fg: colors.ink },
  blue: { bg: colors.blueSoft, fg: colors.blueText },
  green: { bg: colors.successBg, fg: colors.successInk },
  amber: { bg: colors.amberBg, fg: colors.amberInk },
  red: { bg: colors.errorBg, fg: colors.error },
  grey: { bg: colors.fillStrong, fg: colors.subtle },
  white: { bg: colors.white, fg: colors.blue },
  late: { bg: colors.errorBg, fg: colors.lateInk },
};

/** `.badge` (`--blue`, `--green`, `--amber`, `--red`, `--grey`). */
export function Badge({ tone = 'plain', children, style }) {
  const t = BADGE[tone] ?? BADGE.plain;
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }, style]}>
      <Text style={[styles.badgeText, { color: t.fg }]}>{children}</Text>
    </View>
  );
}

/** `.banner`: amber note (or `prepaid` green with an icon). */
export function Banner({ children, tone = 'amber', icon, style, textStyle }) {
  const green = tone === 'green';
  return (
    <View style={[styles.banner, green && styles.bannerGreen, icon && styles.bannerRow, style]}>
      {icon}
      {typeof children === 'string' || Array.isArray(children) ? (
        <Text style={[styles.bannerText, green && styles.bannerTextGreen, icon && styles.flex, textStyle]}>{children}</Text>
      ) : (
        children
      )}
    </View>
  );
}

const STATUS = {
  blue: { bg: colors.blueSoft, fg: colors.blueText },
  amber: { bg: colors.amberBg, fg: colors.amberInk },
  red: { bg: colors.errorBg, fg: colors.errorInk },
  green: { bg: colors.successBg, fg: colors.successInk },
};

/** `.status--{tone}` box: an optional title, a bold note and text. `compact` = `.status--compact`. */
export function Status({ tone = 'blue', title, note, text, compact = false, onPress, style, children }) {
  const t = STATUS[tone] ?? STATUS.blue;
  const body = (
    <>
      {title ? <Text style={[styles.statusTitle, { color: t.fg }]}>{title}</Text> : null}
      {note ? <Text style={[styles.statusText, styles.statusNote, title && styles.statusGap, { color: t.fg }]}>{note}</Text> : null}
      {text ? (
        <Text style={[styles.statusText, compact && styles.statusCompactText, (title || note) && styles.statusGap, { color: t.fg }]}>
          {text}
        </Text>
      ) : null}
      {children}
    </>
  );
  const boxStyle = [styles.status, { backgroundColor: t.bg }, compact && styles.statusCompact, style];
  if (onPress) {
    return (
      <Pressable accessibilityRole="link" onPress={onPress} style={({ pressed }) => [boxStyle, pressed && styles.pressed]}>
        {body}
      </Pressable>
    );
  }
  return <View style={boxStyle}>{body}</View>;
}

/** `.card`: light grey panel with 22 px corners. */
export function Card({ style, children }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** `.form-error`: red text that shakes once when it appears. */
export function FormError({ children, style }) {
  const [shake] = useState(() => new Animated.Value(0));
  useEffect(() => {
    shake.setValue(0);
    Animated.timing(shake, { toValue: 1, duration: 360, easing: Easing.linear, useNativeDriver: true }).start();
  }, [children, shake]);
  return (
    <Animated.Text
      accessibilityRole="alert"
      style={[
        styles.formError,
        {
          transform: [
            {
              translateX: shake.interpolate({
                inputRange: [0, 0.2, 0.4, 0.6, 0.8, 1],
                outputRange: [0, -6, 6, -6, 6, 0],
              }),
            },
          ],
        },
        style,
      ]}
    >
      {children}
    </Animated.Text>
  );
}

/** `.section-title` */
export function SectionTitle({ children, style }) {
  return (
    <Text accessibilityRole="header" style={[styles.sectionTitle, style]}>
      {children}
    </Text>
  );
}

/** `.page-title` */
export function PageTitle({ children }) {
  return (
    <Text accessibilityRole="header" style={styles.pageTitle}>
      {children}
    </Text>
  );
}

/** `.muted` text inside policies (12–13 px grey). */
export function Muted({ children, style }) {
  return <Text style={[styles.muted, style]}>{children}</Text>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  badge: { flexShrink: 0, alignSelf: 'flex-start', paddingVertical: 5, paddingHorizontal: 11, borderRadius: 20 },
  badgeText: { fontSize: 11.5, fontWeight: '700' },
  banner: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 12,
    backgroundColor: colors.amberBg,
    borderRadius: radius.base,
  },
  bannerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bannerGreen: { backgroundColor: colors.successBg },
  bannerText: { color: colors.amberInk, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  bannerTextGreen: { color: colors.successInk },
  status: { paddingVertical: 14, paddingHorizontal: 16, borderRadius: radius.base },
  statusCompact: { marginBottom: 10 },
  statusTitle: { fontSize: 15.5, fontWeight: '700', lineHeight: 22 },
  statusText: { fontSize: 13, fontWeight: '500', lineHeight: 19 },
  statusCompactText: { fontWeight: '600' },
  statusNote: { fontWeight: '700' },
  statusGap: { marginTop: 3 },
  pressed: { transform: [{ scale: 0.98 }] },
  card: { backgroundColor: colors.fill, borderRadius: radius.card },
  formError: { color: colors.error, fontSize: 12.5, fontWeight: '600' },
  sectionTitle: { marginTop: 18, marginBottom: 10, fontSize: 15, fontWeight: '700', color: colors.ink },
  pageTitle: { marginBottom: 16, fontSize: 26, fontWeight: '700', letterSpacing: -0.5, color: colors.ink },
  muted: { color: colors.muted, fontSize: 13 },
});
