import { StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSession } from '../src/session/SessionContext';
import Auth from '../src/screens/Auth';
import Onboarding from '../src/screens/Onboarding';
import Dashboard from '../src/screens/Dashboard';
import { PageBackground } from '../src/components/Page';
import { Spinner } from '../src/components/Spinner';
import { Button } from '../src/components/Buttons';
import { Txt } from '../src/components/Txt';

/** The seller app (web: /laundaryseller). It picks the screen from the session, as SellerApp does. */
export default function SellerApp() {
  const { loaded, token, data, error, reload, signedIn } = useSession();
  if (!loaded) return null;
  if (!token) return <Auth onSignedIn={signedIn} />;

  const shop = data?.shop;
  if (!shop) {
    return (
      <View style={styles.screen}>
        <StatusBar style="dark" />
        <PageBackground />
        <View style={styles.center}>
          {!error && <Spinner />}
          {error ? (
            <>
              <Txt style={styles.centerText}>{error}</Txt>
              <Button label="Try again" onPress={reload} />
            </>
          ) : null}
        </View>
      </View>
    );
  }
  if (shop.status === 'approved') return <Dashboard />;
  return <Onboarding />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  centerText: { textAlign: 'center' },
});
