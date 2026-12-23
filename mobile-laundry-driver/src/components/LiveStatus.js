import { StyleSheet, Text, View } from 'react-native';
import { colors, radius } from '../theme';
import { useDriverLocation } from '../context/location';

// The web's texts; "blocked" names the phone instead of the browser.
const PROBLEMS = {
  starting: 'Finding your location…',
  blocked: 'Location is blocked. Allow it in your phone settings to get orders automatically.',
  lost: 'Your location cannot be found. Turn on GPS to get orders.',
};

/** The web's components/LiveStatus.jsx: whether nearby orders can reach this driver. */
export default function LiveStatus() {
  const { status, reply } = useDriverLocation();
  if (status === 'off') return null;
  const live = status === 'live';

  return (
    <View style={[styles.box, live && styles.on]} accessibilityLiveRegion="polite">
      <Text style={[styles.strong, live && styles.onText]}>{live ? (reply ? 'Live location on' : 'Sending your location…') : PROBLEMS[status]}</Text>
      {live ? <Text style={[styles.text, styles.onText]}>Keep this app open to receive nearby orders.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    gap: 2,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 12,
    backgroundColor: colors.amberBg,
    borderRadius: radius.base,
  },
  on: { backgroundColor: colors.liveBg },
  strong: { color: colors.amberInk, fontSize: 13, fontWeight: '700' },
  text: { color: colors.amberInk, fontSize: 13, fontWeight: '500' },
  onText: { color: colors.liveInk },
});
