import { StyleSheet, Text, View } from 'react-native';
import { ShieldCheck } from 'lucide-react-native';
import { colors } from '../theme';
import { Card } from '../components/Card';
import { H2, Muted } from '../components/Txt';
import { SELLER_PRIVACY_INTRO, SELLER_PRIVACY_SECTIONS, SELLER_PRIVACY_UPDATED } from '../privacyPolicy';

/** Profile → Privacy Policy (web PrivacyPolicy.jsx): how the seller app uses a shop's data. */
export default function PrivacyPolicy() {
  return (
    <Card>
      <View style={styles.head}>
        <View style={styles.icon}>
          <ShieldCheck size={18} color={colors.blue} strokeWidth={2} />
        </View>
        <View style={styles.flex}>
          <H2>Privacy Policy</H2>
          <Muted>Last updated {SELLER_PRIVACY_UPDATED}</Muted>
        </View>
      </View>
      <Text style={styles.text}>{SELLER_PRIVACY_INTRO}</Text>
      {SELLER_PRIVACY_SECTIONS.map((section) => (
        <View key={section.title} style={styles.block}>
          <Text accessibilityRole="header" style={styles.title}>
            {section.title}
          </Text>
          {section.text ? <Text style={styles.text}>{section.text}</Text> : null}
          {section.points
            ? section.points.map((point) => (
                <View key={point} style={styles.point}>
                  <Text style={styles.bullet}>{'\u2022'}</Text>
                  <Text style={[styles.text, styles.flex]}>{point}</Text>
                </View>
              ))
            : null}
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  block: { gap: 6 },
  title: { fontSize: 14, lineHeight: 21, fontWeight: '700', color: colors.ink },
  text: { fontSize: 13.5, lineHeight: 21.6, color: colors.muted },
  point: { flexDirection: 'row', gap: 8, paddingLeft: 4 },
  bullet: { fontSize: 13.5, lineHeight: 21.6, color: colors.muted },
});
