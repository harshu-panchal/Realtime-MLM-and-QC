import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '../context/session';
import { isAppActive, useOnResume } from './useAppActive';

/**
 * The web's hooks/useResource.js: loads data from the API. With `interval`, it also
 * refreshes while the app is on screen, so new requests show up without a manual reload.
 */
export function useResource(path, { interval } = {}) {
  const { request } = useSession();
  const [state, setState] = useState({ data: null, error: null });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const id = ++latest.current;
    try {
      const data = await request(path);
      // A slower, older response must not replace a newer one.
      if (id === latest.current) setState({ data, error: null });
    } catch (error) {
      // Keep showing the last good data if a refresh fails.
      if (id === latest.current) setState((s) => ({ data: s.data, error }));
    }
  }, [path, request]);

  useEffect(() => {
    reload();
    if (!interval) return undefined;
    const timer = setInterval(() => isAppActive() && reload(), interval);
    return () => clearInterval(timer);
  }, [reload, interval]);

  useOnResume(reload, Boolean(interval));

  return { ...state, reload };
}
