import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { colors, radius } from '../theme';
import { useBackHandler } from '../hooks/useBackHandler';
import { Portal } from './Portal';

/**
 * `.field select`: the browser's own select. On Android it opens a centred list of
 * choices, so this does the same. `options` is `[{ id, label }]`.
 */
export function Select({ label, value, options, onChange, disabled = false }) {
  const [open, setOpen] = useState(false);
  useBackHandler(() => setOpen(false), open);
  const current = options.find((o) => o.id === value);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current?.label ?? ''}`}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[styles.field, disabled && styles.disabled]}
      >
        <Text numberOfLines={1} style={[styles.value, disabled && styles.valueDisabled]}>
          {current?.label ?? ''}
        </Text>
        <ChevronDown size={18} color={disabled ? colors.subtle : colors.ink} strokeWidth={2} />
      </Pressable>
      {open ? (
        <Portal>
          <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Close">
            <Pressable style={styles.dialog} accessibilityViewIsModal onPress={() => {}}>
              <Text style={styles.title}>{label}</Text>
              <ScrollView bounces={false}>
                {options.map((option) => {
                  const on = option.id === value;
                  return (
                    <Pressable
                      key={option.id}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      onPress={() => {
                        setOpen(false);
                        if (!on) onChange(option.id);
                      }}
                      style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
                    >
                      <Text style={styles.optionText}>{option.label}</Text>
                      <View style={[styles.radio, on && styles.radioOn]}>{on ? <View style={styles.dot} /> : null}</View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Portal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    width: '100%',
    height: 54,
    paddingHorizontal: 16,
    backgroundColor: colors.fill,
    borderRadius: radius.base,
  },
  disabled: { backgroundColor: colors.fill },
  value: { flex: 1, fontSize: 16, fontWeight: '500', color: colors.ink },
  valueDisabled: { color: colors.subtle },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  dialog: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '70%',
    paddingVertical: 12,
    backgroundColor: colors.white,
    borderRadius: 12,
  },
  title: { paddingHorizontal: 20, paddingVertical: 10, fontSize: 16, fontWeight: '700', color: colors.ink },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: 20,
  },
  optionPressed: { backgroundColor: colors.fill },
  optionText: { flex: 1, fontSize: 16, color: colors.ink },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#767676',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: colors.blue },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.blue },
});
