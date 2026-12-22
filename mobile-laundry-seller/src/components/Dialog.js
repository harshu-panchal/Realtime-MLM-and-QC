import { useState } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, layout, radius, shadows } from '../theme';
import { useBackHandler } from '../hooks/useBackHandler';
import { Portal } from './Portal';
import { Button } from './Buttons';
import { H2, Muted } from './Txt';
import { Message } from './Message';

/**
 * `.ls-dialog`: a bottom sheet over a dimmed page. Like the web's <dialog>, a tap on the
 * dimmed area does nothing; the back button (Escape on the web) closes it.
 */
export function Sheet({ onClose, children, accessibilityLabel }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  useBackHandler(onClose);
  return (
    <Portal>
      <View style={styles.backdrop} accessibilityViewIsModal accessibilityLabel={accessibilityLabel}>
        <KeyboardAvoidingView behavior="padding" style={styles.avoid}>
          <View style={[styles.sheet, { paddingBottom: 22 + insets.bottom, maxHeight: height - insets.top - 24 }]}>
            <ScrollView
              bounces={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.content}
              style={styles.scroll}
            >
              {children}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Portal>
  );
}

/**
 * The web's laundry-seller Dialog: asks one thing and sends it. A failure shows inside it
 * so what was typed is kept; success closes it.
 */
export function Dialog({ title, message, submitLabel, danger, disabled, onSubmit, onClose, children }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit();
      setBusy(false);
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Sheet onClose={onClose} accessibilityLabel={title}>
      <H2>{title}</H2>
      {message ? <Muted>{message}</Muted> : null}
      {children}
      {error ? <Message kind="alert">{error}</Message> : null}
      <View style={styles.row}>
        <Button variant="ghost" label="Back" onPress={onClose} style={styles.flex} />
        <Button
          variant={danger ? 'danger' : 'primary'}
          label={busy ? 'Please wait…' : submitLabel}
          disabled={busy || disabled}
          onPress={submit}
          style={styles.flex}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(13, 15, 20, 0.5)' },
  avoid: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    width: '100%',
    maxWidth: layout.maxWidth,
    alignSelf: 'center',
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 22,
    paddingHorizontal: 20,
    backgroundColor: colors.white,
    boxShadow: shadows.sheet,
  },
  scroll: { flexGrow: 0 },
  content: { gap: 12 },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1, minWidth: 0 },
});
