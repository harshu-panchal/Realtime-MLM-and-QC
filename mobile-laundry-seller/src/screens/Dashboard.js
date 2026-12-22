import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { ClipboardList, LayoutGrid, Truck, UserRound, Wallet } from 'lucide-react-native';
import { useSession } from '../session/SessionContext';
import { layout } from '../theme';
import { PageBackground, ScrollPage } from '../components/Page';
import { TopBar, TopBarName } from '../components/TopBar';
import { BottomNav } from '../components/BottomNav';
import { Avatar } from '../components/Bits';
import { Badge } from '../components/Badge';
import { SwitchTrack } from '../components/Toggle';
import { Message } from '../components/Message';
import SellerNotifications from './Notifications';
import Services from './Services';
import Orders from './Orders';
import Drivers from './Drivers';
import Earnings from './Earnings';
import Profile from './Profile';
import useOrders from '../hooks/useOrders';

const TABS = [
  ['services', 'Services', LayoutGrid],
  ['orders', 'Orders', ClipboardList],
  ['drivers', 'Drivers', Truck],
  ['earnings', 'Earnings', Wallet],
  ['profile', 'Profile', UserRound],
];

/** The approved shop's app: top bar, the five tabs and the bottom navigation (web Dashboard.jsx). */
export default function Dashboard() {
  const { data, act, request, error, logout, openOrders, ordersOpened } = useSession();
  const { shop } = data;
  const [services, setServices] = useState([]);
  const [legacyCategories, setLegacyCategories] = useState(() => shop.categories ?? []);
  const [loadingServices, setLoadingServices] = useState(true);
  const [servicesError, setServicesError] = useState('');
  const [tab, setTab] = useState(() =>
    (shop.categories ?? []).some((c) => (c.items ?? []).some((i) => i.available)) ? 'orders' : 'services',
  );
  const orders = useOrders(request, tab === 'orders');

  const refreshServices = useCallback(async () => {
    setServicesError('');
    try {
      const res = await request('/services');
      setServices(res?.services ?? []);
      if (res?.legacyCategories) setLegacyCategories(res.legacyCategories);
    } catch (err) {
      setServicesError(err.message);
    } finally {
      setLoadingServices(false);
    }
  }, [request]);

  useEffect(() => {
    // Fetching from the server, as the web does on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refreshServices();
  }, [refreshServices]);

  // A tapped push notification (an outside event) opens the orders.
  useEffect(() => {
    if (!openOrders) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTab('orders');
    ordersOpened();
  }, [openOrders, ordersOpened]);

  // null until the first load (or while it keeps failing): nothing to count yet.
  const loaded = orders.orders ?? [];
  const pendingRequests = loaded.filter((o) => o.pendingChange?.canDecide).length;
  const awaitAccept = loaded.filter((o) => o.status !== 'Cancelled' && !o.legacy && !o.accepted && o.stage === 0).length;

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <PageBackground />
      <TopBar>
        <Pressable accessibilityRole="button" accessibilityLabel="Open profile" onPress={() => setTab('profile')}>
          <Avatar shop={shop} />
        </Pressable>
        <TopBarName title={shop.name} subtitle={shop.phone} />
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: Boolean(shop.open) }}
          accessibilityLabel={shop.open ? 'Shop is open, tap to close' : 'Shop is closed, tap to open'}
          hitSlop={6}
          onPress={() => act('/me/open', { method: 'PATCH', body: { open: !shop.open } })}
          style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
        >
          <Badge tone={shop.open ? 'green' : 'grey'} label={shop.open ? 'Open' : 'Closed'} />
          <SwitchTrack on={Boolean(shop.open)} light />
        </Pressable>
        <SellerNotifications request={request} onOpenOrders={() => setTab('orders')} />
      </TopBar>

      <View style={styles.main}>
        <ScrollPage key={tab} bottomSpace={layout.navSpace}>
          {error ? <Message kind="alert">{error}</Message> : null}
          {tab === 'services' && (
            <Services
              services={services}
              legacyCategories={legacyCategories}
              loading={loadingServices}
              error={servicesError}
              onReload={refreshServices}
              onServicesChange={setServices}
              request={request}
            />
          )}
          {orders.unseen > 0 && tab !== 'orders' && (
            <Message kind="info" onPress={() => setTab('orders')}>
              {`${orders.unseen} new ${orders.unseen === 1 ? 'order' : 'orders'}. Tap to view.`}
            </Message>
          )}
          {tab !== 'orders' && pendingRequests > 0 && (
            <Message kind="note" onPress={() => setTab('orders')}>
              {`${pendingRequests} customer change ${pendingRequests === 1 ? 'request' : 'requests'} waiting for reply. Tap to review.`}
            </Message>
          )}
          {tab !== 'orders' && awaitAccept > 0 && orders.unseen === 0 && (
            <Message kind="info" onPress={() => setTab('orders')}>
              {`${awaitAccept} ${awaitAccept === 1 ? 'booking awaits' : 'bookings await'} acceptance. Tap to confirm.`}
            </Message>
          )}
          {tab === 'orders' && (
            <Orders
              request={request}
              {...orders}
              commissionHold={shop.commissionHold}
              onGoToEarnings={() => setTab('earnings')}
            />
          )}
          {tab === 'drivers' && <Drivers request={request} />}
          {tab === 'earnings' && <Earnings request={request} />}
          {tab === 'profile' && <Profile shop={shop} act={act} request={request} onLogout={logout} />}
        </ScrollPage>
      </View>

      <BottomNav tabs={TABS} active={tab} onChange={setTab} counts={{ orders: orders.unseen }} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  main: { flex: 1 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pressed: { opacity: 0.85 },
});
