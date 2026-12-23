import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { api } from '../api/client';
import { removeLaundryPush, useLaundryPush } from '../push';

// Same key as the web's localStorage entry.
const TOKEN_KEY = 'freshfold-driver-token';
const SessionContext = createContext(null);

/**
 * The web's context/session.jsx: the token (kept in SecureStore), the signed-in driver,
 * `request` (an API call as the driver; a 401 signs out), `signIn` and `signOut`.
 * `loaded` is false until the saved token has been read.
 */
export function SessionProvider({ children }) {
  const [loaded, setLoaded] = useState(false);
  const [token, setToken] = useState(null);
  const [driver, setDriver] = useState(null);

  useEffect(() => {
    SecureStore.getItemAsync(TOKEN_KEY)
      .then((saved) => setToken(saved || null))
      .catch(() => setToken(null))
      .finally(() => setLoaded(true));
  }, []);

  const signIn = useCallback((session) => {
    SecureStore.setItemAsync(TOKEN_KEY, session.token).catch(() => {});
    setToken(session.token);
    setDriver(session.driver);
  }, []);

  const clear = useCallback(() => {
    SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
    setToken(null);
    setDriver(null);
  }, []);

  /** An API call made as the signed-in driver. An expired session signs out. */
  const request = useCallback(
    async (path, options) => {
      try {
        const data = await api(path, { ...options, token });
        if (data?.driver) setDriver(data.driver);
        return data;
      } catch (err) {
        if (err.status === 401) clear();
        throw err;
      }
    },
    [token, clear],
  );

  const signOut = useCallback(async () => {
    await removeLaundryPush(request);
    // Sign out on this phone even if the server cannot be reached.
    await request('/auth/logout', { method: 'POST' }).catch(() => {});
    clear();
  }, [request, clear]);

  useLaundryPush(token ? request : null);

  // Hydrate the driver profile even when opening directly onto /requests or /history.
  useEffect(() => {
    if (token && !driver) {
      // Loading the profile is what this effect is for.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      request('/me').catch(() => {});
    }
  }, [token, driver, request]);

  const value = useMemo(
    () => ({ loaded, token, driver, signIn, signOut, request }),
    [loaded, token, driver, signIn, signOut, request],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export const useSession = () => useContext(SessionContext);
