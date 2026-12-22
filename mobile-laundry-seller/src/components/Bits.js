import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { CircleCheck, FileUp, Upload } from 'lucide-react-native';
import { colors, radius } from '../theme';
import { photoUrl } from '../api/client';
import { Card } from './Card';

/** `.ls-avatar`: the shop's picture, or its first letter until one is added. */
export function Avatar({ shop, letterFrom, large, style }) {
  const size = large ? styles.large : styles.normal;
  if (shop?.photo) {
    return <Image source={{ uri: photoUrl(shop.photo) }} style={[styles.avatar, size, style]} accessibilityIgnoresInvertColors />;
  }
  const letter = String(letterFrom ?? shop?.name ?? '').charAt(0).toUpperCase();
  return (
    <View style={[styles.avatar, size, large && styles.largeBg, style]}>
      <Text style={[styles.letter, large && styles.largeLetter]}>{letter}</Text>
    </View>
  );
}

/** `.ls-empty` inside a card, with its round icon. */
export function EmptyCard({ icon: Icon, children, plain }) {
  const inner = (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon size={plain ? 24 : 26} color={colors.blue} strokeWidth={2} />
      </View>
      {typeof children === 'string' ? <Text style={styles.emptyText}>{children}</Text> : children}
    </View>
  );
  return plain ? inner : <Card plain style={styles.noPad}>{inner}</Card>;
}

export const emptyTextStyle = { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' };

/** `.ls-upload`: a dashed row that opens a file picker; solid green once done. */
export function UploadRow({ done, title, note, actionLabel, onPress, disabled, iconWhenEmpty = 'file', iconSize = 20 }) {
  const Icon = done ? CircleCheck : iconWhenEmpty === 'upload' ? Upload : FileUp;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${note}`}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.upload, done && styles.uploadDone, pressed && { borderColor: colors.blueLight }]}
    >
      <View style={[styles.uploadIcon, done && styles.uploadIconDone]}>
        <Icon size={iconSize} color={done ? colors.green : colors.blue} strokeWidth={2} />
      </View>
      <View style={styles.uploadText}>
        <Text style={styles.uploadTitle}>{title}</Text>
        <Text style={styles.uploadNote} numberOfLines={2}>
          {note}
        </Text>
      </View>
      {actionLabel ? (
        <View style={styles.uploadAction}>
          <Upload size={14} color={colors.blue} strokeWidth={2} />
          <Text style={styles.uploadActionText}>{actionLabel}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** `.ls-icon`: a 36 px rounded square holding an icon; pressable when given `onPress`. */
export function IconBox({ icon: Icon, tone = 'blue', size = 36, iconSize = 16, onPress, disabled, accessibilityLabel }) {
  const [bg, fg] =
    tone === 'green'
      ? [colors.greenSoft, colors.green]
      : tone === 'amber'
        ? [colors.amberSoft, colors.amber]
        : tone === 'danger'
          ? [colors.redSoft, colors.red]
          : [colors.blueSoft, colors.blue];
  const box = [styles.iconBox, { width: size, height: size, borderRadius: size === 32 ? 10 : 12, backgroundColor: bg }];
  if (!onPress) {
    return (
      <View style={box}>
        <Icon size={iconSize} color={fg} strokeWidth={2} />
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [box, pressed && { transform: [{ scale: 0.94 }] }, disabled && { opacity: 0.6 }]}
    >
      <Icon size={iconSize} color={fg} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: colors.white,
    boxShadow: '0px 0px 0px 2px rgba(255, 255, 255, 0.30)',
    flexShrink: 0,
  },
  normal: { width: 44, height: 44 },
  large: { width: 60, height: 60 },
  largeBg: { backgroundColor: colors.blueSoft },
  letter: { color: colors.blue, fontSize: 18, fontWeight: '800' },
  largeLetter: { fontSize: 25 },
  noPad: { padding: 16 },
  empty: { alignItems: 'center', gap: 12, paddingVertical: 32, paddingHorizontal: 16 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: emptyTextStyle,
  upload: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#d5d9e2',
    borderRadius: radius.lg,
    padding: 12,
  },
  uploadDone: { borderStyle: 'solid', borderColor: '#cdeee1', backgroundColor: '#f6fcf9' },
  uploadIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadIconDone: { backgroundColor: colors.greenSoft },
  uploadText: { flex: 1, minWidth: 0 },
  uploadTitle: { fontSize: 13, lineHeight: 19.5, fontWeight: '700', color: colors.ink },
  uploadNote: { fontSize: 13, lineHeight: 19.5, color: colors.muted },
  uploadAction: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  uploadActionText: { color: colors.blue, fontSize: 12, fontWeight: '700' },
  iconBox: { alignItems: 'center', justifyContent: 'center' },
});
