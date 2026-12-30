import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import Header from '../components/Header';
import { Card } from '../components/Bits';
import { Screen } from '../components/Screen';
import { DRIVER_PRIVACY_INTRO, DRIVER_PRIVACY_SECTIONS, DRIVER_PRIVACY_UPDATED } from '../utils/privacyPolicy';

/** The web's pages/Privacy.jsx: Profile → Privacy Policy, how the driver app uses a partner's data. */
export default function Privacy() {
  const insets = useSafeAreaInsets();

  return (
    <Screen>
      <Header title="Privacy Policy" subtitle={`Last updated ${DRIVER_PRIVACY_UPDATED}`} fallback="/profile" />

      <ScrollView contentContainerStyle={[styles.view, { paddingBottom: 28 + insets.bottom }]}>
        <Card style={styles.terms}>
          <Text accessibilityRole="header" style={styles.heroTitle}>
            Driver Privacy Policy
          </Text>
          <Text style={styles.blockText}>{DRIVER_PRIVACY_INTRO}</Text>

          {DRIVER_PRIVACY_SECTIONS.map((section) => (
            <View key={section.title}>
              <Text accessibilityRole="header" style={styles.blockTitle}>
                {section.title}
              </Text>
              {section.text ? <Text style={styles.blockText}>{section.text}</Text> : null}
              {section.points ? (
                <View style={styles.points}>
                  {section.points.map((point) => (
                    <View key={point} style={styles.point}>
                      <Text style={styles.blockText}>{'\u2022'}</Text>
                      <Text style={[styles.blockText, styles.flex]}>{point}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ))}
        </Card>
      </ScrollView>
    </Screen>
  );
}

// Same look as the Support screen's "Terms & Privacy" card.
const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  view: { gap: 14, paddingTop: 16, paddingHorizontal: 18 },
  terms: { gap: 14, padding: 18 },
  heroTitle: { fontSize: 17, fontWeight: '700', letterSpacing: -0.3, color: colors.ink },
  blockTitle: { marginBottom: 5, fontSize: 14, fontWeight: '700', color: colors.ink },
  blockText: { color: colors.muted, fontSize: 13.5, lineHeight: 21 },
  points: { gap: 6, marginTop: 6 },
  point: { flexDirection: 'row', gap: 8, paddingLeft: 4 },
});
