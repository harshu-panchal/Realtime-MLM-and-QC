import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Vibration } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAudioPlayer } from 'expo-audio';
import * as Notifications from 'expo-notifications';
import { CHANNEL_ID } from '../push';

// Same storage key and timing as the web's useOrders.
const SEEN_KEY = 'laundry-seller-seen';
const EVERY_MS = 15_000;
const BEEP = require('../../assets/new-order.wav');

/** The shop's orders, refreshed while the app is open, with an alert for new ones. */
export default function useOrders(request, viewing) {
  const [state, setState] = useState({ orders: null, error: '' });
  // null until read from storage, so saved "seen" orders do not ring again.
  const [seen, setSeen] = useState(null);
  const alerted = useRef(new Set());
  const player = useAudioPlayer(BEEP);

  useEffect(() => {
    AsyncStorage.getItem(SEEN_KEY)
      .then((raw) => setSeen(new Set(JSON.parse(raw) ?? [])))
      .catch(() => setSeen(new Set()));
  }, []);

  const load = useCallback(async () => {
    try {
      const { orders } = await request('/orders');
      setState({ orders, error: '' });
    } catch (err) {
      setState((s) => ({ ...s, error: err.message }));
    }
  }, [request]);

  useEffect(() => {
    load();
    const timer = setInterval(load, EVERY_MS);
    return () => clearInterval(timer);
  }, [load]);

  const fresh = useMemo(
    () => (seen ? (state.orders ?? []).filter((o) => o.status !== 'Cancelled' && !seen.has(o.code)) : []),
    [seen, state.orders],
  );

  /** A short beep and a buzz (web: AudioContext tone + navigator.vibrate). */
  const ring = useCallback(
    (news) => {
      try {
        player.seekTo(0);
        player.play();
      } catch {
        // No sound on this device.
      }
      Vibration.vibrate(300);
      // While the app is in the background, also show a system notification (web: new Notification).
      if (AppState.currentState !== 'active') {
        Notifications.getPermissionsAsync()
          .then(({ status }) => {
            if (status !== 'granted') return null;
            return Notifications.scheduleNotificationAsync({
              content: { title: 'New laundry order', body: news.map((o) => `#${o.code}`).join(', ') },
              trigger: { channelId: CHANNEL_ID },
            });
          })
          .catch(() => {});
      }
    },
    [player],
  );

  useEffect(() => {
    const news = fresh.filter((o) => !alerted.current.has(o.code));
    if (!news.length) return;
    news.forEach((o) => alerted.current.add(o.code));
    ring(news);
  });

  // Opening the orders marks them as seen.
  useEffect(() => {
    if (!viewing || !fresh.length || !seen) return;
    const next = new Set([...seen, ...fresh.map((o) => o.code)]);
    setSeen(next);
    AsyncStorage.setItem(SEEN_KEY, JSON.stringify([...next].slice(-300))).catch(() => {});
  }, [viewing, fresh, seen]);

  return { ...state, load, unseen: fresh.length };
}
