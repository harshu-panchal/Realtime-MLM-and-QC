import { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

/**
 * Renders sheets above every screen, like the web's <dialog> top layer, while staying in
 * the app's own window (so keyboard handling keeps working).
 */
const PortalApi = createContext(null);

export function PortalProvider({ children }) {
  const listeners = useRef(new Set());
  const items = useRef(new Map());

  const api = useMemo(
    () => ({
      mount(key, element) {
        items.current.set(key, element);
        listeners.current.forEach((l) => l());
      },
      unmount(key) {
        items.current.delete(key);
        listeners.current.forEach((l) => l());
      },
      subscribe(listener) {
        listeners.current.add(listener);
        return () => listeners.current.delete(listener);
      },
      items: () => [...items.current.entries()],
    }),
    [],
  );

  return (
    <PortalApi.Provider value={api}>
      {children}
      <PortalHost api={api} />
    </PortalApi.Provider>
  );
}

function PortalHost({ api }) {
  const [, setVersion] = useState(0);
  useLayoutEffect(() => api.subscribe(() => setVersion((v) => v + 1)), [api]);
  const entries = api.items();
  if (!entries.length) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {entries.map(([key, element]) => (
        <View key={key} style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {element}
        </View>
      ))}
    </View>
  );
}

/** Shows `children` in the top layer while mounted. */
export function Portal({ children }) {
  const api = useContext(PortalApi);
  const key = useId();
  useLayoutEffect(() => {
    api.mount(key, children);
  });
  useLayoutEffect(() => () => api.unmount(key), [api, key]);
  return null;
}
