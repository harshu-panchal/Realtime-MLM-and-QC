import { useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { useAppActive } from './useAppActive';

const EVERY_MS = 15_000;
const IDLE = { status: 'starting', position: null, reply: null };
const OFF = { status: 'off', position: null, reply: null };

/**
 * The web's laundry-app/hooks/useLiveShare.js: while `active`, sends this phone's position
 * with `send`, at once when it is first known, then every 15 s so a driver standing still
 * stays live. Like a browser tab, it pauses while the app is in the background.
 *
 * `status` is 'off', 'starting', 'live', 'blocked' (permission refused) or 'lost' (no GPS).
 * `reply` is what the last send returned.
 */
export function useLiveShare(active, send) {
  const [state, setState] = useState(IDLE);
  const sendRef = useRef(send);
  const appActive = useAppActive();

  useEffect(() => {
    sendRef.current = send;
  }, [send]);

  useEffect(() => {
    if (!active || !appActive) return undefined;
    let last = null;
    let sentAt = 0;
    let stopped = false;
    let subscription = null;

    const push = async () => {
      if (!last) return;
      sentAt = Date.now();
      try {
        const reply = await sendRef.current(last);
        if (!stopped) setState((s) => ({ ...s, reply }));
      } catch {
        // The next position tries again.
      }
    };

    (async () => {
      const permission = await Location.requestForegroundPermissionsAsync().catch(() => ({ granted: false }));
      if (stopped) return;
      if (!permission.granted) {
        setState({ status: 'blocked', position: null, reply: null });
        return;
      }
      const enabled = await Location.hasServicesEnabledAsync().catch(() => true);
      if (stopped) return;
      if (!enabled) setState({ status: 'lost', position: null, reply: null });
      try {
        const sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 0 },
          ({ coords }) => {
            if (stopped) return;
            last = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy };
            setState((s) => ({ ...s, status: 'live', position: last }));
            if (Date.now() - sentAt >= EVERY_MS) push();
          },
          () => {
            // A slow fix keeps the last position; anything else drops it.
            if (stopped || last) return;
            setState({ status: 'lost', position: null, reply: null });
          },
        );
        if (stopped) sub.remove();
        else subscription = sub;
      } catch {
        if (!stopped) setState({ status: 'lost', position: null, reply: null });
      }
    })();

    const timer = setInterval(push, EVERY_MS);
    return () => {
      stopped = true;
      subscription?.remove();
      clearInterval(timer);
      setState(IDLE);
    };
  }, [active, appActive]);

  return active ? state : OFF;
}
