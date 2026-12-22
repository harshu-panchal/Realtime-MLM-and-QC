import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import { api } from '../api/client';
import { useLaundryPush, removeLaundryPush } from '../push';

// Same key as the web's localStorage entry.
const TOKEN_KEY = 'laundry-seller-token';

function extractCommissionHold(response) {
  if (typeof response?.commissionHold === 'boolean') return response.commissionHold;
  if (typeof response?.wallet?.commissionHold === 'boolean') return response.wallet.commissionHold;
  return null;
}

const SessionContext = createContext(null);

/**
 * The signed-in shop, as the web's SellerApp keeps it: the token, the /me payload,
 * `request` (an API call as the shop; a 401 signs out), `act` (one change at a time
 * with its error shown) and `reload`.
 */
export function SessionProvider({ children }) {
  const [loaded, setLoaded] = useState(false);
  const [token, setToken] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  // Set when a notification is tapped, so the dashboard opens the Orders tab once.
  const [openOrders, setOpenOrders] = useState(false);
  const ordersOpened = useCallback(() => setOpenOrders(false), []);
  const running = useRef(false);

  useEffect(() => {
    SecureStore.getItemAsync(TOKEN_KEY)
      .then((saved) => setToken(saved || null))
      .catch(() => setToken(null))
      .finally(() => setLoaded(true));
  }, []);

  const signOut = useCallback(() => {
    SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
    setToken(null);
    setData(null);
    setError('');
  }, []);

  const request = useCallback(
    async (path, options) => {
      try {
        const response = await api(path, { ...options, token });
        // Only full shop payloads carry `shop.status`; sub-endpoints like /logistics also return a summary `shop`.
        if (response?.shop?.status) {
          setData(response);
        } else {
          const hold = extractCommissionHold(response);
          if (hold !== null) {
            setData((prev) =>
              prev?.shop && prev.shop.commissionHold !== hold
                ? { ...prev, shop: { ...prev.shop, commissionHold: hold } }
                : prev,
            );
          }
        }
        return response;
      } catch (err) {
        if (err.status === 401) signOut();
        throw err;
      }
    },
    [token, signOut],
  );

  const act = useCallback(
    async (path, options) => {
      if (running.current) return false;
      running.current = true;
      setError('');
      try {
        await request(path, options);
        return true;
      } catch (err) {
        setError(err.message);
        return false;
      } finally {
        running.current = false;
      }
    },
    [request],
  );

  const reload = useCallback(() => {
    setError('');
    request('/me').catch((err) => setError(err.message));
  }, [request]);

  useEffect(() => {
    // Loads the shop from the server whenever a token is set (web SellerApp does the same).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (token) reload();
  }, [token, reload]);

  const signedIn = useCallback((response) => {
    SecureStore.setItemAsync(TOKEN_KEY, response.token).catch(() => {});
    setToken(response.token);
    setData(response);
  }, []);

  const registerPush = useLaundryPush(token ? request : null);

  const logout = useCallback(async () => {
    await removeLaundryPush(request);
    await request('/auth/logout', { method: 'POST' }).catch(() => {});
    signOut();
  }, [request, signOut]);

  // A tapped notification opens the orders, whether the app was open or closed.
  useEffect(() => {
    const open = () => setOpenOrders(true);
    try {
      if (Notifications.getLastNotificationResponse()) {
        open();
        Notifications.clearLastNotificationResponse();
      }
    } catch {
      // Nothing was tapped.
    }
    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    return () => subscription.remove();
  }, []);

  const value = useMemo(
    () => ({ loaded, token, data, error, request, act, reload, signedIn, logout, registerPush, openOrders, ordersOpened }),
    [loaded, token, data, error, request, act, reload, signedIn, logout, registerPush, openOrders, ordersOpened],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  return useContext(SessionContext);
}
