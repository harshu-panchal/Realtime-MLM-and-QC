import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SessionProvider, useSession } from '../src/session/SessionContext';
import { PortalProvider } from '../src/components/Portal';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { emitTouch } from '../src/touch';
import { ensureChannel } from '../src/push';

// Kept up until the saved login has been read, so the login screen never flashes.
SplashScreen.preventAutoHideAsync().catch(() => {});

// Notifications that arrive while the app is open show as a banner, as the Flutter app did.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function SplashGate() {
  const { loaded } = useSession();
  useEffect(() => {
    if (loaded) SplashScreen.hideAsync().catch(() => {});
  }, [loaded]);
  return null;
}

export default function RootLayout() {
  useEffect(() => {
    ensureChannel().catch(() => {});
  }, []);

  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        <SessionProvider>
          <PortalProvider>
            <View style={styles.root} onTouchStart={emitTouch}>
              <ErrorBoundary>
                <SplashGate />
                <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#eef1f8' } }} />
              </ErrorBoundary>
            </View>
          </PortalProvider>
        </SessionProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
