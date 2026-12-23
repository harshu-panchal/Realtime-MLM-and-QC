import { Children, useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, layout } from '../theme';

/** `.screen`: a white page that fills the app, up to the web's 420 px width. */
export function Screen({ children, style }) {
  return <View style={[styles.screen, style]}>{children}</View>;
}

/**
 * `.screen__scroll`: the scrolling part of a page, 20 px padding. Inputs stay above the
 * keyboard. `tabs` leaves room for the tab bar's raised circle; `safeBottom` for pages
 * without a tab bar or footer.
 */
export function ScreenScroll({ children, tabs = false, safeTop = false, safeBottom = false, contentStyle, scrollRef }) {
  const insets = useSafeAreaInsets();
  const bottom = 20 + (tabs ? 34 : 0) + (safeBottom ? insets.bottom : 0);
  const top = safeTop ? { paddingTop: 20 + insets.top } : null;
  return (
    <KeyboardAwareScrollView
      ref={scrollRef}
      style={styles.scroll}
      contentContainerStyle={[styles.content, { paddingBottom: bottom }, top, contentStyle]}
      keyboardShouldPersistTaps="handled"
      bottomOffset={24}
    >
      {children}
    </KeyboardAwareScrollView>
  );
}

/** `rise-in` (380 ms): fades up 12 px. `index` staggers list items by 60 ms (`.stagger`). */
export function Rise({ index = 0, delay, duration = 380, children, style }) {
  const [rise] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(rise, {
      toValue: 1,
      duration,
      delay: delay ?? Math.min(index, 5) * 60,
      easing: Easing.bezier(0.22, 0.8, 0.3, 1),
      useNativeDriver: true,
    }).start();
    // Plays once, when the item appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: rise,
          transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** `.stagger`: each child rises in 60 ms after the one before. */
export function Stagger({ children }) {
  return Children.toArray(children).map((child, index) => (
    <Rise key={child.key ?? index} index={index}>
      {child}
    </Rise>
  ));
}

/** `.screen__footer`: the white bar under a form with its main button. */
export function ScreenFooter({ children }) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.footer, { paddingBottom: 18 + insets.bottom }]}>{children}</View>;
}

const styles = StyleSheet.create({
  footer: {
    paddingTop: 14,
    paddingHorizontal: 20,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.cardBorder,
  },
  screen: { flex: 1, minHeight: 0, width: '100%', maxWidth: layout.maxWidth, alignSelf: 'center', backgroundColor: colors.white },
  scroll: { flex: 1 },
  content: { flexGrow: 1, padding: 20 },
});
