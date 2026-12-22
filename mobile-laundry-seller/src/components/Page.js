import { createContext, useContext, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, layout } from '../theme';

/**
 * The page background of `.laundry-seller`: #eef1f8 with two soft radial glows that stay
 * put while the content scrolls (background-attachment: fixed).
 */
export function PageBackground() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="glowBlue" cx="12%" cy="-8%" rx="640" ry="320" gradientUnits="userSpaceOnUse" fx="12%" fy="-8%">
            <Stop offset="0" stopColor="#0a55f0" stopOpacity="0.10" />
            <Stop offset="0.6" stopColor="#0a55f0" stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="glowGreen" cx="110%" cy="0%" rx="520" ry="280" gradientUnits="userSpaceOnUse" fx="110%" fy="0%">
            <Stop offset="0" stopColor="#0b8a66" stopOpacity="0.07" />
            <Stop offset="0.6" stopColor="#0b8a66" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={colors.page} />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#glowBlue)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#glowGreen)" />
      </Svg>
    </View>
  );
}

/** Lets a map inside a page stop the page from scrolling while it is dragged. */
const ScrollLock = createContext(() => {});
export const useScrollLock = () => useContext(ScrollLock);

/**
 * `.ls-page`: the scrolling column, at most 560 px wide, 16 px padding, 14 px between blocks.
 * The focused input is kept above the keyboard.
 */
export function ScrollPage({ children, bottomSpace = 32, contentStyle, scrollRef }) {
  const insets = useSafeAreaInsets();
  const [locked, setLocked] = useState(false);
  const lock = useMemo(() => (value) => setLocked(Boolean(value)), []);
  return (
    <ScrollLock.Provider value={lock}>
      <KeyboardAwareScrollView
        ref={scrollRef}
        style={styles.scroll}
        scrollEnabled={!locked}
        keyboardShouldPersistTaps="handled"
        bottomOffset={24}
        contentContainerStyle={[styles.content, { paddingBottom: layout.pagePadding + bottomSpace + insets.bottom }, contentStyle]}
      >
        {children}
      </KeyboardAwareScrollView>
    </ScrollLock.Provider>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: {
    width: '100%',
    maxWidth: layout.maxWidth,
    alignSelf: 'center',
    padding: layout.pagePadding,
    gap: layout.gap,
  },
});
