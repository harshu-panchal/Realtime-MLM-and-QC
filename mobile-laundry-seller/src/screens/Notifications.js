import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { Bell, CheckCheck, X } from 'lucide-react-native';
import { colors, radius } from '../theme';
import { timeAgo } from '../utils/format';
import { TopBarAction } from '../components/TopBar';
import { Sheet } from '../components/Dialog';
import { Line } from '../components/Card';
import { H2, Muted } from '../components/Txt';
import { LinkButton } from '../components/Buttons';
import { IconBox } from '../components/Bits';

const POLL_MS = 15000;

/**
 * Top-bar bell and a sheet with the shop's notification inbox: customer bookings, change
 * requests, cancellations and driver alerts, reachable from any tab.
 */
export default function SellerNotifications({ request, onOpenOrders }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [marking, setMarking] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await request('/notifications');
      if (res) setData(res);
    } catch {
      // Polling fails silently; order polling continues on its own.
    }
  }, [request]);

  useEffect(() => {
    // Polling an outside source: state is only set after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const timer = setInterval(load, POLL_MS);
    // Back in the app: refresh at once (web: visibilitychange / focus).
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') load();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [load]);

  const markAllRead = async () => {
    if (!data?.unread || marking) return;
    setMarking(true);
    try {
      await request('/notifications/read', { method: 'POST', body: {} });
      setData((prev) =>
        prev ? { ...prev, unread: 0, notifications: prev.notifications.map((n) => ({ ...n, read: true })) } : prev,
      );
    } catch {
      // Not fatal.
    } finally {
      setMarking(false);
    }
  };

  const unread = data?.unread ?? 0;
  const recent = (data?.notifications ?? []).slice(0, 20);

  return (
    <>
      <TopBarAction
        icon={Bell}
        size={19}
        accessibilityLabel={unread > 0 ? `${unread} unread booking alerts` : 'Booking alerts'}
        onPress={() => {
          load();
          setOpen(true);
        }}
      >
        {unread > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
          </View>
        ) : null}
      </TopBarAction>

      {open && (
        <Sheet onClose={() => setOpen(false)} accessibilityLabel="Shop alerts">
          <Line>
            <H2>Booking alerts</H2>
            <View style={styles.actions}>
              {unread > 0 && <LinkButton icon={CheckCheck} label="Mark read" disabled={marking} onPress={markAllRead} />}
              <IconBox icon={X} accessibilityLabel="Close alerts" onPress={() => setOpen(false)} />
            </View>
          </Line>

          {recent.length === 0 ? (
            <Muted>No alerts yet. New orders and customer change requests appear here.</Muted>
          ) : (
            <View style={styles.list}>
              {recent.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  onPress={() => {
                    if (!item.read) markAllRead();
                    setOpen(false);
                    onOpenOrders?.();
                  }}
                  style={({ pressed }) => [
                    styles.item,
                    !item.read && styles.unread,
                    pressed && (item.read ? styles.pressed : styles.unreadPressed),
                  ]}
                >
                  <Line>
                    <Text style={styles.title}>{item.title}</Text>
                    <Muted>{timeAgo(item.at)}</Muted>
                  </Line>
                  {item.body ? <Muted>{item.body}</Muted> : null}
                </Pressable>
              ))}
            </View>
          )}
        </Sheet>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 99,
    backgroundColor: colors.badgeRed,
    boxShadow: `0px 0px 0px 2px ${colors.blueDark}`,
  },
  badgeText: { color: colors.white, fontSize: 10, lineHeight: 18, fontWeight: '800', textAlign: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  list: { gap: 8 },
  item: { gap: 3, width: '100%', borderRadius: radius.field, paddingVertical: 10, paddingHorizontal: 12, backgroundColor: colors.field },
  unread: { backgroundColor: colors.blueSoft },
  pressed: { backgroundColor: '#ebeef5' },
  unreadPressed: { backgroundColor: colors.blueSoftStrong },
  title: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.ink },
});
