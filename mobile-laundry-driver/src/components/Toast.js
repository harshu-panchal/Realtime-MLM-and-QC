import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, shadows } from '../theme';

const ToastContext = createContext(() => {});

/** The web's components/Toast.jsx: one short message above the tab bar for 2.5 s. */
export function ToastProvider({ children }) {
  const [message, setMessage] = useState({ text: '', id: 0 });
  const timer = useRef(null);
  const insets = useSafeAreaInsets();

  const showToast = useCallback((text) => {
    clearTimeout(timer.current);
    setMessage((m) => ({ text, id: m.id + 1 }));
    timer.current = setTimeout(() => setMessage((m) => ({ ...m, text: '' })), 2500);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      <View
        pointerEvents="none"
        accessibilityLiveRegion="polite"
        style={[styles.region, { bottom: 112 + insets.bottom }]}
      >
        {message.text ? <ToastBubble key={message.id} text={message.text} /> : null}
      </View>
    </ToastContext.Provider>
  );
}

function ToastBubble({ text }) {
  const [enter] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(enter, {
      toValue: 1,
      duration: 380,
      easing: Easing.bezier(0.22, 1.4, 0.4, 1),
      useNativeDriver: true,
    }).start();
  }, [enter]);
  return (
    <Animated.View
      style={[
        styles.toast,
        {
          opacity: enter.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
          transform: [
            { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
            { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
          ],
        },
      ]}
    >
      <Text style={styles.text}>{text}</Text>
    </Animated.View>
  );
}

export const useToast = () => useContext(ToastContext);

const styles = StyleSheet.create({
  region: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 20 },
  toast: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    backgroundColor: colors.ink,
    borderRadius: 14,
    boxShadow: shadows.toast,
  },
  text: { color: colors.white, fontSize: 13, fontWeight: '600', textAlign: 'center' },
});
