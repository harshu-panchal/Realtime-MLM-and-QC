import { BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';
import { Button } from './components/Button';

/**
 * Shown instead of the app when the previous launch crashed, so the cause can be
 * screenshotted and fixed. Contains only the error and stack trace (no user data).
 */
export default function CrashReport({ text, onClear }) {
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>The app closed unexpectedly last time</Text>
      <Text style={styles.note}>Please take a screenshot of this screen and send it to support.</Text>
      <ScrollView style={styles.box} contentContainerStyle={styles.boxContent}>
        <Text selectable style={styles.trace}>
          {text}
        </Text>
      </ScrollView>
      <Button
        variant="primary"
        large
        onPress={() => {
          onClear();
          BackHandler.exitApp();
        }}
      >
        Clear and close
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.white, paddingHorizontal: 16, paddingTop: 56, paddingBottom: 32, gap: 12 },
  title: { fontSize: 18, fontWeight: '800', color: colors.ink },
  note: { fontSize: 14, color: colors.muted },
  box: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.fill },
  boxContent: { padding: 12 },
  trace: { fontSize: 11, lineHeight: 15, color: colors.ink, fontFamily: 'monospace' },
});
