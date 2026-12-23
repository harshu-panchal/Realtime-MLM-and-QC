import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { colors } from '../theme';

/** The web's components/Countdown.jsx: time left to answer, aligned to server time when given. */
export default function Countdown({ until, serverNow }) {
  const skewRef = useRef(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const serverMs = serverNow ? new Date(serverNow).getTime() : NaN;
    skewRef.current = Number.isFinite(serverMs) ? serverMs - Date.now() : 0;
  }, [serverNow]);

  useEffect(() => {
    const targetMs = new Date(until).getTime();
    if (!Number.isFinite(targetMs)) return undefined;
    let prevLeft = null;
    const sync = () => {
      const currentNow = Date.now() + skewRef.current;
      const nextLeft = Math.max(0, Math.ceil((targetMs - currentNow) / 1000));
      if (nextLeft !== prevLeft) {
        prevLeft = nextLeft;
        setNow(currentNow);
      }
    };
    const timer = setInterval(sync, 250);
    return () => clearInterval(timer);
  }, [until]);

  const ms = new Date(until).getTime() - now;
  const seconds = Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000)) : 0;
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return <Text style={styles.timer}>Answer within {clock}</Text>;
}

const styles = StyleSheet.create({
  timer: { marginTop: 4, fontSize: 13, fontWeight: '700', color: colors.ink },
});
