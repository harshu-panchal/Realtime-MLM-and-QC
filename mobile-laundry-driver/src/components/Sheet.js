import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, layout, radius } from '../theme';
import { useBackHandler } from '../hooks/useBackHandler';
import { Portal } from './Portal';
import { TextButton } from './Button';

/**
 * The web's components/Sheet.jsx (a bottom <dialog>): a title with "Close", the content
 * below, a dimmed page behind. A tap on the dimmed page or the back button closes it.
 */
export default function Sheet({ open, title, onClose, children }) {
  if (!open) return null;
  return (
    <SheetBody title={title} onClose={onClose}>
      {children}
    </SheetBody>
  );
}

function SheetBody({ title, onClose, children }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [rise] = useState(() => new Animated.Value(1));
  useBackHandler(onClose);

  useEffect(() => {
    Animated.timing(rise, {
      toValue: 0,
      duration: 280,
      easing: Easing.bezier(0.22, 0.8, 0.3, 1),
      useNativeDriver: true,
    }).start();
  }, [rise]);

  const maxHeight = height * 0.85;
  return (
    <Portal>
      <View style={styles.backdrop} accessibilityViewIsModal accessibilityLabel={title}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <KeyboardAvoidingView behavior="padding" style={styles.avoid} pointerEvents="box-none">
          <Animated.View
            style={[
              styles.sheet,
              { maxHeight, transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [0, maxHeight] }) }] },
            ]}
          >
            <ScrollView
              bounces={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[styles.body, { paddingBottom: 22 + insets.bottom }]}
            >
              <View style={styles.head}>
                <Text accessibilityRole="header" style={styles.title}>
                  {title}
                </Text>
                <TextButton onPress={onClose}>Close</TextButton>
              </View>
              {children}
            </ScrollView>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Portal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.backdrop },
  avoid: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    width: '100%',
    maxWidth: layout.maxWidth,
    alignSelf: 'center',
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    overflow: 'hidden',
  },
  body: { paddingTop: 20, paddingHorizontal: 20 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 },
  title: { flex: 1, fontSize: 18, fontWeight: '700', color: colors.ink },
});
