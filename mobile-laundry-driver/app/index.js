import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { useSession } from '../src/context/session';
import { LocationProvider } from '../src/context/location';
import { RequestsProvider } from '../src/context/requests';
import { Redirect, Router, useRouter } from '../src/router';
import { ToastProvider } from '../src/components/Toast';
import TabBar, { TAB_PATHS } from '../src/components/TabBar';
import Login from '../src/screens/Login';
import Register from '../src/screens/Register';
import Jobs from '../src/screens/Jobs';
import JobDetail from '../src/screens/JobDetail';
import Navigate from '../src/screens/Navigate';
import Requests from '../src/screens/Requests';
import History from '../src/screens/History';
import Profile from '../src/screens/Profile';
import Verification from '../src/screens/Verification';
import VerificationStep from '../src/screens/VerificationStep';
import Support from '../src/screens/Support';
import Privacy from '../src/screens/Privacy';

const PUBLIC_ROUTES = { '/': Login, '/register': Register };
const PRIVATE_ROUTES = {
  '/jobs': Jobs,
  '/requests': Requests,
  '/history': History,
  '/profile': Profile,
  '/verification': Verification,
  '/support': Support,
  '/privacy': Privacy,
};

/** The laundry driver app (web: /driver, DriverApp.jsx). It has its own login. */
export default function DriverApp() {
  const { loaded } = useSession();
  if (!loaded) return null;
  return (
    <LocationProvider>
      <RequestsProvider>
        <Router initialUrl="/">
          <ToastProvider>
            <PushOpener />
            <App />
          </ToastProvider>
        </Router>
      </RequestsProvider>
    </LocationProvider>
  );
}

/** The web's App.jsx: the same route table and sign-in guards. */
function App() {
  const { pathname, query, transition } = useRouter();
  const { token } = useSession();

  const jobId = pathname.match(/^\/jobs\/([\w-]+)$/)?.[1];
  const navId = pathname.match(/^\/jobs\/([\w-]+)\/navigate$/)?.[1];
  const stepId = pathname.match(/^\/verification\/([\w-]+)$/)?.[1];
  // A push opens /requests/<id>; the list shows it, or says it is gone.
  const requestOpen = /^\/requests\/[\w-]+$/.test(pathname);
  const detail = requestOpen ? Requests : navId ? Navigate : jobId ? JobDetail : stepId ? VerificationStep : null;
  const Page = detail ?? PRIVATE_ROUTES[pathname] ?? PUBLIC_ROUTES[pathname];

  if (!Page) return <Redirect to={token ? '/jobs' : '/'} />;
  const isPublic = pathname in PUBLIC_ROUTES;
  if (token && isPublic) return <Redirect to="/jobs" />;
  if (!token && !isPublic) return <Redirect to="/" />;

  return (
    <View style={styles.app}>
      <StatusBar style={isPublic ? 'light' : 'dark'} />
      <Screen key={pathname} transition={transition}>
        <Page jobId={navId ?? jobId} stepId={stepId} toShop={query.get('to') === 'shop'} />
      </Screen>
      {TAB_PATHS.includes(pathname) ? <TabBar /> : null}
    </View>
  );
}

/**
 * The web's page transitions: forward slides in from the right, back from the left
 * (from -28 %, faded), fade rises in; 340 ms with the app's ease curve.
 */
function Screen({ transition, children }) {
  const [progress] = useState(() => new Animated.Value(transition === 'none' ? 1 : 0));
  const [width, setWidth] = useState(0);

  useEffect(() => {
    if (transition === 'none') return;
    const fade = transition === 'fade';
    Animated.timing(progress, {
      toValue: 1,
      duration: fade ? 300 : 340,
      delay: fade ? 60 : 0,
      easing: fade ? Easing.ease : Easing.bezier(0.22, 0.8, 0.3, 1),
      useNativeDriver: true,
    }).start();
    // Runs once, when the screen appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  let motion = null;
  if (transition === 'forward') {
    motion = { transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [width || 420, 0] }) }] };
  } else if (transition === 'back') {
    motion = {
      opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }),
      transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-0.28 * (width || 420), 0] }) }],
    };
  } else if (transition === 'fade') {
    motion = {
      opacity: progress,
      transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
    };
  }

  return (
    <Animated.View style={[styles.screen, motion]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {children}
    </Animated.View>
  );
}

/** A tapped booking alert opens its screen (the push's `link`, e.g. /driver/jobs/<id>). */
function PushOpener() {
  const { navigate } = useRouter();
  const { token } = useSession();

  useEffect(() => {
    if (!token) return undefined;
    const open = (response) => {
      const link = response?.notification?.request?.content?.data?.link;
      const to = typeof link === 'string' && link.startsWith('/driver') ? link.slice('/driver'.length) || '/jobs' : '/jobs';
      navigate(to);
    };
    // The alert that started the app, if any.
    const last = Notifications.getLastNotificationResponse();
    if (last) {
      Notifications.clearLastNotificationResponse();
      open(last);
    }
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      Notifications.clearLastNotificationResponse();
      open(response);
    });
    return () => subscription.remove();
  }, [token, navigate]);

  return null;
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: '#ffffff', overflow: 'hidden' },
  screen: { flex: 1, minHeight: 0, backgroundColor: '#ffffff' },
});
