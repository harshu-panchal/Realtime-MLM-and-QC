import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

/**
 * While `active`, the Android back button runs `handler` instead of leaving the screen.
 * The newest handler wins, so an open dropdown or sheet closes before anything behind it.
 */
export function useBackHandler(handler, active = true) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  }, [handler]);
  useEffect(() => {
    if (!active) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      ref.current();
      return true;
    });
    return () => sub.remove();
  }, [active]);
}
