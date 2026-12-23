import { Image, StyleSheet, Text, View } from 'react-native';

const LOGO = require('../../assets/rlogo.png');

/** The web's components/Logo.jsx: the Realtime logo (28 px high) and the word "Realtime". */
export default function Logo({ color = '#ffffff' }) {
  return (
    <View style={styles.logo} accessibilityRole="image" accessibilityLabel="Realtime">
      <Image source={LOGO} style={styles.image} resizeMode="contain" />
      <Text style={[styles.text, { color }]}>Realtime</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  logo: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // rlogo.png is 966 × 644; the web shows it 28 px high with its own width.
  image: { height: 28, width: 42 },
  text: { fontSize: 20, fontWeight: '600', letterSpacing: -0.3 },
});
