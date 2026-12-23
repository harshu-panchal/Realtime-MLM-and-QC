import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

/** Whether the app is on screen (web: document.visibilityState === 'visible'). */
export function useAppActive() {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}

/** Calls `callback` each time the app comes back on screen (web: visibilitychange → visible). */
export function useOnResume(callback, enabled = true) {
  const ref = useRef(callback);
  useEffect(() => {
    ref.current = callback;
  }, [callback]);
  useEffect(() => {
    if (!enabled) return undefined;
    let last = AppState.currentState;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && last !== 'active') ref.current();
      last = state;
    });
    return () => sub.remove();
  }, [enabled]);
}

/** isActive() for timers that should skip work while the app is in the background. */
export const isAppActive = () => AppState.currentState === 'active';
