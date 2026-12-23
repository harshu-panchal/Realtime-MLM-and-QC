import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler } from 'react-native';

/**
 * The web's laundry-driver/routes/router.jsx for the phone: the same paths ("/jobs",
 * "/jobs/:id/navigate?to=shop", …) kept in an in-app history instead of the address bar.
 * `navigate(to, { replace, transition })`, `back(fallback)`. The Android back button is
 * `back()`; on the first screen of the history it leaves the app, like closing the tab.
 */
const RouterContext = createContext(null);

const split = (url) => {
  const [pathname, search = ''] = url.split('?');
  return { pathname: pathname || '/', query: new URLSearchParamsLite(search) };
};

/** URLSearchParams.get(), which is all the screens use. */
class URLSearchParamsLite {
  constructor(search) {
    this.values = {};
    search
      .split('&')
      .filter(Boolean)
      .forEach((pair) => {
        const [key, value = ''] = pair.split('=');
        this.values[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, ' '));
      });
  }

  get(key) {
    return key in this.values ? this.values[key] : null;
  }
}

export function Router({ initialUrl = '/', children }) {
  const [history, setHistory] = useState(() => ({ stack: [initialUrl], transition: 'none', seq: 0 }));
  const stackRef = useRef(history.stack);

  const update = useCallback((compute, transition) => {
    setHistory((h) => {
      const stack = compute(h.stack);
      if (stack === h.stack) return h;
      stackRef.current = stack;
      return { stack, transition, seq: h.seq + 1 };
    });
  }, []);

  const navigate = useCallback(
    (to, { replace = false, transition = 'forward', onUpdate } = {}) => {
      if (to === stackRef.current[stackRef.current.length - 1]) return;
      onUpdate?.();
      update((stack) => (replace ? [...stack.slice(0, -1), to] : [...stack, to]), transition);
    },
    [update],
  );

  const back = useCallback(
    (fallback = '/jobs') => {
      if (stackRef.current.length > 1) update((stack) => stack.slice(0, -1), 'back');
      else navigate(fallback, { replace: true, transition: 'back' });
    },
    [navigate, update],
  );

  // Back button: one screen back; on the first screen, Android's default (leave the app).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stackRef.current.length > 1) {
        update((stack) => stack.slice(0, -1), 'back');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [update]);

  const url = history.stack[history.stack.length - 1];
  const value = useMemo(() => {
    const { pathname, query } = split(url);
    return { url, pathname, query, navigate, back, transition: history.transition, seq: history.seq };
  }, [url, navigate, back, history.transition, history.seq]);

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export const useRouter = () => useContext(RouterContext);

/** Moves to `to` once, replacing the current entry (web: <Redirect>). */
export function Redirect({ to }) {
  const { navigate } = useRouter();
  useEffect(() => {
    navigate(to, { replace: true, transition: 'none' });
  }, [to, navigate]);
  return null;
}
